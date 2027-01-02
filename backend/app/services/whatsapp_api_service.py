"""Official WhatsApp Business API (Meta Cloud API): send an approved message template to riders.

Admins queue a send from the dashboard; a background thread sends a few messages at a time, keeps under the
daily limit Meta gives the account (250 people a day for a new one, raised as it sends), and pauses on Meta's
rate or account errors instead of failing every rider. A rider never gets the same template twice.
The access token and phone number ID are secrets in the host's environment; the template settings (which
template, its language, whether it takes the rider's name, the daily limit) are kept in app_settings.
"""
import logging
import re
import threading
import time
from datetime import datetime, timedelta
from typing import Iterable, List, Optional

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.all_models import AppSetting, Rider, RiderStatus, User, WhatsAppMessage
from app.services.audit_service import log_admin_action

log = logging.getLogger(__name__)

TEMPLATE_KEY = "whatsapp_api_template"
LANGUAGE_KEY = "whatsapp_api_language"
NAME_PARAM_KEY = "whatsapp_api_name_param"
DAILY_LIMIT_KEY = "whatsapp_api_daily_limit"
DEFAULT_LANGUAGE = "en"
DEFAULT_DAILY_LIMIT = 250
MAX_DAILY_LIMIT = 100000
TEMPLATE_RE = re.compile(r"^[a-z0-9_]{1,120}$")
LANGUAGE_RE = re.compile(r"^[a-z]{2,3}(_[A-Z]{2})?$")
PHONE_RE = re.compile(r"^[6-9]\d{9}$")
DEFAULT_STATUSES = [s.value for s in RiderStatus if s != RiderStatus.REJECTED]
ACTIVE = ("QUEUED", "SENDING", "SENT")  # a rider with one of these for a template is not queued again

BATCH = 5  # messages per run of the background loop
INTERVAL_SECONDS = 15
PAUSE_MINUTES = 30
STALE_CLAIM_MINUTES = 5
# Errors about one recipient: that rider's message fails, the rest carry on. Anything else (rate limits, a bad
# token, a template that isn't approved, Meta being down) pauses the whole send and keeps the queue.
RECIPIENT_ERRORS = {
    131026,  # not a WhatsApp number / can't receive
    131049,  # Meta chose not to deliver (marketing limit per person)
    131050,  # the person stopped marketing messages
    131030,  # not in the test number's allowed list
    131021,  # sending to the business's own number
    131051,  # unsupported message type for this person
}

_state = {"paused_until": None, "last_error": None}
_lock = threading.Lock()
_started = False


class WhatsAppApiError(ValueError):
    """Reported to the admin as a 400 response."""


def configured() -> bool:
    return bool(settings.WHATSAPP_API_TOKEN and settings.WHATSAPP_PHONE_NUMBER_ID)


def normalize_phone(raw: Optional[str]) -> Optional[str]:
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if PHONE_RE.match(digits) else None


def _get(db: Session, key: str) -> Optional[str]:
    row = db.get(AppSetting, key)
    return row.value if row else None


def _set(db: Session, key: str, value: Optional[str], admin: User) -> None:
    row = db.get(AppSetting, key)
    if row is None:
        row = AppSetting(key=key)
        db.add(row)
    row.value = value
    row.updated_by_id = admin.id
    row.updated_at = datetime.utcnow()


def template_config(db: Session) -> dict:
    try:
        limit = int(_get(db, DAILY_LIMIT_KEY) or DEFAULT_DAILY_LIMIT)
    except ValueError:
        limit = DEFAULT_DAILY_LIMIT
    return {
        "template_name": _get(db, TEMPLATE_KEY) or "",
        "language": _get(db, LANGUAGE_KEY) or DEFAULT_LANGUAGE,
        "name_param": (_get(db, NAME_PARAM_KEY) or "1") == "1",
        "daily_limit": limit,
    }


def save_template_config(db: Session, admin: User, template_name: str, language: str, name_param: bool,
                         daily_limit: int) -> dict:
    name = (template_name or "").strip()
    lang = (language or "").strip() or DEFAULT_LANGUAGE
    if name and not TEMPLATE_RE.match(name):
        raise WhatsAppApiError("Template name: copy it from Meta exactly (small letters, numbers and _ only).")
    if not LANGUAGE_RE.match(lang):
        raise WhatsAppApiError("Language: the template's language code from Meta, e.g. en, en_US or hi.")
    if not 1 <= int(daily_limit or 0) <= MAX_DAILY_LIMIT:
        raise WhatsAppApiError("Daily limit: between 1 and 100000 (Meta starts new accounts at 250).")
    _set(db, TEMPLATE_KEY, name or None, admin)
    _set(db, LANGUAGE_KEY, lang, admin)
    _set(db, NAME_PARAM_KEY, "1" if name_param else "0", admin)
    _set(db, DAILY_LIMIT_KEY, str(int(daily_limit)), admin)
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="WHATSAPP_API_SETTINGS_UPDATED", target_type="SETTINGS",
                     target_id=TEMPLATE_KEY, details=f"WhatsApp API template set to {name or '(none)'} ({lang})")
    return template_config(db)


def _first_name(full_name: Optional[str]) -> str:
    return (full_name or "").strip().split(" ")[0] or "Rider"


def _statuses(statuses: Optional[Iterable[str]]) -> List[str]:
    allowed = {s.value for s in RiderStatus}
    chosen = [s for s in (statuses if statuses is not None else DEFAULT_STATUSES) if s in allowed]
    if not chosen:
        raise WhatsAppApiError("Pick at least one rider status.")
    return chosen


def recipients(db: Session, template_name: str, statuses: Optional[Iterable[str]] = None) -> List[tuple]:
    """(rider id, 10-digit phone) for every matching rider not already sent (or queued) this template."""
    done = {
        rid for (rid,) in db.query(WhatsAppMessage.rider_id)
        .filter(WhatsAppMessage.template_name == template_name, WhatsAppMessage.status.in_(ACTIVE))
    }
    done_phones = {
        p for (p,) in db.query(WhatsAppMessage.phone)
        .filter(WhatsAppMessage.template_name == template_name, WhatsAppMessage.status.in_(ACTIVE))
    }
    out, seen = [], set(done_phones)
    rows = (
        db.query(Rider.id, Rider.mobile_number)
        .filter(Rider.archived_at.is_(None), Rider.status.in_(_statuses(statuses)))
        .order_by(Rider.id)
    )
    for rid, mobile in rows:
        phone = normalize_phone(mobile)
        if rid in done or not phone or phone in seen:
            continue
        seen.add(phone)
        out.append((rid, phone))
    return out


def _require_ready(db: Session) -> dict:
    if not configured():
        raise WhatsAppApiError("The WhatsApp Business API isn't connected yet: add the access token and phone "
                               "number ID on the server first.")
    cfg = template_config(db)
    if not cfg["template_name"]:
        raise WhatsAppApiError("Enter the name of your approved WhatsApp template first.")
    return cfg


def queue_broadcast(db: Session, admin: User, statuses: Optional[Iterable[str]] = None,
                    preview: bool = False) -> int:
    cfg = _require_ready(db)
    people = recipients(db, cfg["template_name"], statuses)
    if preview or not people:
        return len(people)
    now = datetime.utcnow()
    db.add_all(WhatsAppMessage(rider_id=rid, phone=phone, template_name=cfg["template_name"], status="QUEUED",
                               created_by_id=admin.id, created_at=now) for rid, phone in people)
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="WHATSAPP_API_BROADCAST_QUEUED", target_type="SETTINGS",
                     target_id=TEMPLATE_KEY,
                     details=f"WhatsApp template {cfg['template_name']} queued for {len(people)} riders")
    with _lock:
        _state["paused_until"] = None
        _state["last_error"] = None
    return len(people)


def cancel_queued(db: Session, admin: User) -> int:
    n = (db.query(WhatsAppMessage).filter(WhatsAppMessage.status == "QUEUED")
         .update({WhatsAppMessage.status: "CANCELLED"}, synchronize_session=False))
    db.commit()
    if n:
        log_admin_action(db=db, admin_user=admin, action="WHATSAPP_API_BROADCAST_CANCELLED", target_type="SETTINGS",
                         target_id=TEMPLATE_KEY, details=f"{n} queued WhatsApp messages cancelled")
    return n


def _payload(phone: str, first_name: str, cfg: dict) -> dict:
    template = {"name": cfg["template_name"], "language": {"code": cfg["language"]}}
    if cfg["name_param"]:
        template["components"] = [{"type": "body", "parameters": [{"type": "text", "text": first_name}]}]
    return {"messaging_product": "whatsapp", "to": "91" + phone, "type": "template", "template": template}


def _post(payload: dict) -> tuple:
    """(ok, message id or error text, error code or None)."""
    url = (f"{settings.WHATSAPP_API_BASE_URL.rstrip('/')}/{settings.WHATSAPP_API_VERSION}/"
           f"{settings.WHATSAPP_PHONE_NUMBER_ID}/messages")
    try:
        r = httpx.post(url, json=payload, timeout=20,
                       headers={"Authorization": f"Bearer {settings.WHATSAPP_API_TOKEN}"})
    except httpx.HTTPError as exc:
        return False, f"Could not reach WhatsApp: {exc.__class__.__name__}", None
    try:
        body = r.json()
    except ValueError:
        body = {}
    if r.status_code < 300 and body.get("messages"):
        return True, body["messages"][0].get("id", ""), None
    err = body.get("error") or {}
    detail = (err.get("error_data") or {}).get("details") or err.get("message") or f"HTTP {r.status_code}"
    code = err.get("code")
    return False, f"({code}) {detail}" if code else detail, code


def send_test(db: Session, admin: User, phone: str) -> dict:
    cfg = _require_ready(db)
    number = normalize_phone(phone)
    if not number:
        raise WhatsAppApiError("Enter a 10-digit Indian mobile number.")
    ok, info, _code = _post(_payload(number, _first_name(getattr(admin, "full_name", "")), cfg))
    log_admin_action(db=db, admin_user=admin, action="WHATSAPP_API_TEST_SENT", target_type="SETTINGS",
                     target_id=TEMPLATE_KEY, details=f"Test of {cfg['template_name']}: {'sent' if ok else 'failed'}")
    if not ok:
        raise WhatsAppApiError(f"WhatsApp refused the test message: {info}")
    return {"sent": True}


def _sent_last_day(db: Session) -> int:
    since = datetime.utcnow() - timedelta(hours=24)
    return db.query(func.count(WhatsAppMessage.id)).filter(WhatsAppMessage.status == "SENT",
                                                           WhatsAppMessage.sent_at >= since).scalar() or 0


def process(db: Session, limit: int = BATCH) -> int:
    """Send up to `limit` queued messages. Returns how many were sent."""
    if not configured():
        return 0
    with _lock:
        paused = _state["paused_until"]
    if paused and paused > datetime.utcnow():
        return 0
    # A message left SENDING by a restart mid-send goes back to the queue after a while (Meta may have sent it;
    # a rare repeat is better than a rider never getting it).
    stale = datetime.utcnow() - timedelta(minutes=STALE_CLAIM_MINUTES)
    if db.query(WhatsAppMessage.id).filter(WhatsAppMessage.status == "SENDING",
                                           WhatsAppMessage.claimed_at < stale).first():
        db.query(WhatsAppMessage).filter(WhatsAppMessage.status == "SENDING", WhatsAppMessage.claimed_at < stale) \
            .update({WhatsAppMessage.status: "QUEUED"}, synchronize_session=False)
        db.commit()
    cfg = template_config(db)
    room = cfg["daily_limit"] - _sent_last_day(db)
    if room <= 0:
        return 0
    ids = [i for (i,) in db.query(WhatsAppMessage.id).filter(WhatsAppMessage.status == "QUEUED")
           .order_by(WhatsAppMessage.id).limit(min(limit, room))]
    sent = 0
    for mid in ids:
        # Claim the row first, so two server processes never send the same message.
        claimed = (db.query(WhatsAppMessage).filter(WhatsAppMessage.id == mid, WhatsAppMessage.status == "QUEUED")
                   .update({WhatsAppMessage.status: "SENDING", WhatsAppMessage.claimed_at: datetime.utcnow()},
                           synchronize_session=False))
        db.commit()
        if not claimed:
            continue
        msg = db.get(WhatsAppMessage, mid)
        rider = db.get(Rider, msg.rider_id)
        msg_cfg = dict(cfg, template_name=msg.template_name)
        ok, info, code = _post(_payload(msg.phone, _first_name(rider.full_name if rider else ""), msg_cfg))
        if ok:
            msg.status, msg.wa_message_id, msg.sent_at, msg.error = "SENT", info, datetime.utcnow(), None
            sent += 1
            db.commit()
            continue
        if code in RECIPIENT_ERRORS:
            msg.status, msg.error = "FAILED", info
            db.commit()
            continue
        # Account-wide problem: put it back and pause everything.
        msg.status, msg.error = "QUEUED", info
        db.commit()
        with _lock:
            _state["paused_until"] = datetime.utcnow() + timedelta(minutes=PAUSE_MINUTES)
            _state["last_error"] = info
        log.warning("WhatsApp API send paused for %s minutes: %s", PAUSE_MINUTES, info)
        break
    return sent


def resume() -> None:
    with _lock:
        _state["paused_until"] = None
        _state["last_error"] = None


def status(db: Session) -> dict:
    cfg = template_config(db)
    counts = dict(db.query(WhatsAppMessage.status, func.count(WhatsAppMessage.id))
                  .group_by(WhatsAppMessage.status).all())
    failures = (db.query(WhatsAppMessage.error, func.count(WhatsAppMessage.id))
                .filter(WhatsAppMessage.status == "FAILED").group_by(WhatsAppMessage.error)
                .order_by(func.count(WhatsAppMessage.id).desc()).limit(5).all())
    with _lock:
        paused = _state["paused_until"]
        last_error = _state["last_error"]
    if paused and paused <= datetime.utcnow():
        paused = None
    return {
        "configured": configured(),
        **cfg,
        "queued": counts.get("QUEUED", 0) + counts.get("SENDING", 0),
        "sent": counts.get("SENT", 0),
        "failed": counts.get("FAILED", 0),
        "cancelled": counts.get("CANCELLED", 0),
        "sent_last_24h": _sent_last_day(db),
        "paused_until": paused.isoformat() + "Z" if paused else None,
        "last_error": last_error,
        "failure_reasons": [{"reason": r or "Unknown", "count": n} for r, n in failures],
    }


def start_background_loop(session_factory) -> None:
    """Sends queued messages every INTERVAL_SECONDS (once per process; only when the API is connected)."""
    global _started
    if _started or not configured() or settings.VERCEL:
        return
    _started = True

    def loop():
        while True:
            db = session_factory()
            try:
                process(db)
            except Exception:  # never let one bad run stop the sender
                log.exception("WhatsApp API send run failed")
                db.rollback()
            finally:
                db.close()
            time.sleep(INTERVAL_SECONDS)

    threading.Thread(target=loop, name="whatsapp-api", daemon=True).start()
