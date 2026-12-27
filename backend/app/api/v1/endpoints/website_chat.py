"""Website chat: visitors chat with the FlexRiders team from flexriders.in, and admins answer from the
admin dashboard (Enquiries). Each chat is a website enquiry (lead) with a message thread.

The visitor's browser keeps a random token (sent in the X-Chat-Token header); only its SHA-256 is stored,
so the token alone gives access to that one chat. Admin replies are also emailed to the visitor when they
left an email address and email sending (Resend) is set up. Same spam limits as the enquiry form."""
import hashlib
import html
import secrets
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.api.v1.endpoints.enquiries import (
    EMAIL_RE, KINDS, PER_ADDRESS_PER_HOUR, PER_NUMBER_PER_DAY, _clean, _client_key, _dict, _get,
)
from app.core.config import settings
from app.core.database import get_db
from app.models.all_models import BrandEnquiry, EnquiryMessage, EnquiryStatus, User
from app.services import email_service as mail
from app.services.audit_service import log_admin_action
from app.services.notification_service import send_notification

public_router = APIRouter()
admin_router = APIRouter()

VISITOR, ADMIN = "VISITOR", "ADMIN"
TEAM_NAME = "FlexRiders team"
MAX_BODY = 2000
VISITOR_MESSAGES_PER_HOUR = 30


class ChatStartIn(BaseModel):
    kind: str = Field("business", max_length=20)
    name: str = Field(..., max_length=120)
    phone: str = Field(..., max_length=24)
    email: Optional[str] = Field(None, max_length=160)
    company_name: Optional[str] = Field(None, max_length=160)
    message: str = Field(..., max_length=MAX_BODY)
    website: Optional[str] = Field(None, max_length=200)  # Honeypot


class ChatMessageIn(BaseModel):
    body: str = Field(..., max_length=MAX_BODY)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _message(m: EnquiryMessage) -> dict:
    return {"id": m.id, "from": m.sender_type, "name": m.sender_name, "body": m.body, "emailed": m.emailed, "created_at": m.created_at}


def _thread(db: Session, e: BrandEnquiry, after: int = 0) -> list:
    rows = (db.query(EnquiryMessage).filter(EnquiryMessage.enquiry_id == e.id, EnquiryMessage.id > after)
            .order_by(EnquiryMessage.id).limit(500).all())
    return [_message(m) for m in rows]


def _body(text: Optional[str]) -> str:
    body = (text or "").strip()
    if not body:
        raise HTTPException(status_code=422, detail="Type a message first.")
    return body


def _by_token(db: Session, token: Optional[str]) -> BrandEnquiry:
    e = db.query(BrandEnquiry).filter(BrandEnquiry.chat_token_hash == _hash(token)).first() if token else None
    if not e:
        raise HTTPException(status_code=404, detail="This chat has ended. Start a new one.")
    return e


def _alert_admins(db: Session, e: BrandEnquiry, m: EnquiryMessage, first: bool) -> None:
    """Admin bell notification (and optional email) when a visitor writes. Follow-ups only alert again once
    the team has answered, so a visitor sending several lines in a row makes one notification."""
    if not first:
        last_admin = (db.query(func.max(EnquiryMessage.id))
                      .filter(EnquiryMessage.enquiry_id == e.id, EnquiryMessage.sender_type == ADMIN).scalar())
        earlier_visitor = (db.query(func.count(EnquiryMessage.id))
                           .filter(EnquiryMessage.enquiry_id == e.id, EnquiryMessage.sender_type == VISITOR,
                                   EnquiryMessage.id > (last_admin or 0), EnquiryMessage.id < m.id).scalar())
        if earlier_visitor:
            return
    who = e.company_name or e.name
    send_notification(
        db=db, is_admin=True, category="ENQUIRY", reference_id=str(e.id),
        title="New website chat" if first else "New chat message",
        message=f"{who} ({e.phone}): {m.body[:120]}",
        dedupe_key=f"CHAT:{e.id}:{m.id}",
    )
    if settings.CHAT_ALERT_EMAIL and mail.delivery_available():
        text = f"{who} ({e.phone}) wrote on the website chat:\n\n{m.body}\n\nReply in the admin dashboard → Enquiries."
        mail.send(settings.CHAT_ALERT_EMAIL, f"Website chat: {who}", text,
                  f"<p><b>{html.escape(who)}</b> ({html.escape(e.phone)}) wrote on the website chat:</p>"
                  f"<p style=\"white-space:pre-wrap\">{html.escape(m.body)}</p><p>Reply in the admin dashboard → Enquiries.</p>")


# --------------------------------------------------------------------------- website (public)

@public_router.post("/chat/start")
def start_chat(data: ChatStartIn, request: Request, db: Session = Depends(get_db)):
    if _clean(data.website):
        raise HTTPException(status_code=400, detail="Could not start the chat.")  # Bots fill the hidden field
    kind = (data.kind or "business").strip().lower()
    if kind not in KINDS:
        raise HTTPException(status_code=422, detail="Choose brand, rider or auto driver.")
    name = _clean(data.name)
    if not name or len(name) < 2:
        raise HTTPException(status_code=422, detail="Please enter your name.")
    digits = "".join(ch for ch in (data.phone or "") if ch.isdigit())
    if len(digits) < 10 or len(digits) > 13:
        raise HTTPException(status_code=422, detail="Please enter a valid 10-digit phone number.")
    phone = digits[-10:]
    email = _clean(data.email)
    if email and not EMAIL_RE.match(email):
        raise HTTPException(status_code=422, detail="Please enter a valid email address.")
    body = _body(data.message)

    now = datetime.utcnow()
    key = _client_key(request)
    same_number = db.query(func.count(BrandEnquiry.id)).filter(BrandEnquiry.phone == phone, BrandEnquiry.created_at >= now - timedelta(days=1)).scalar()
    same_address = db.query(func.count(BrandEnquiry.id)).filter(BrandEnquiry.source_key == key, BrandEnquiry.created_at >= now - timedelta(hours=1)).scalar()
    if same_number >= PER_NUMBER_PER_DAY or same_address >= PER_ADDRESS_PER_HOUR:
        raise HTTPException(status_code=429, detail="You've started several chats already. Please continue in your open chat, or try again later.")

    token = secrets.token_urlsafe(24)
    e = BrandEnquiry(kind=kind, intent="chat", name=name, company_name=_clean(data.company_name) if kind == "business" else None,
                     phone=phone, email=email, message=body, source_key=key, chat_token_hash=_hash(token),
                     last_message_at=now, created_at=now, updated_at=now)
    db.add(e)
    db.flush()
    m = EnquiryMessage(enquiry_id=e.id, sender_type=VISITOR, sender_name=name, body=body, created_at=now)
    db.add(m)
    db.commit()
    _alert_admins(db, e, m, first=True)
    return {"token": token, "name": name, "email": email, "messages": _thread(db, e)}


@public_router.get("/chat")
def read_chat(after: int = 0, x_chat_token: Optional[str] = Header(None), db: Session = Depends(get_db)):
    e = _by_token(db, x_chat_token)
    return {"name": e.name, "email": e.email, "closed": e.status == EnquiryStatus.CLOSED, "messages": _thread(db, e, after)}


@public_router.post("/chat/messages")
def visitor_message(data: ChatMessageIn, x_chat_token: Optional[str] = Header(None), db: Session = Depends(get_db)):
    e = _by_token(db, x_chat_token)
    body = _body(data.body)
    now = datetime.utcnow()
    recent = (db.query(func.count(EnquiryMessage.id))
              .filter(EnquiryMessage.enquiry_id == e.id, EnquiryMessage.sender_type == VISITOR,
                      EnquiryMessage.created_at >= now - timedelta(hours=1)).scalar())
    if recent >= VISITOR_MESSAGES_PER_HOUR:
        raise HTTPException(status_code=429, detail="Too many messages. Please wait for our reply.")
    m = EnquiryMessage(enquiry_id=e.id, sender_type=VISITOR, sender_name=e.name, body=body, created_at=now)
    db.add(m)
    if e.status == EnquiryStatus.CLOSED:
        e.status = EnquiryStatus.IN_PROGRESS  # Writing again reopens the chat for the team
    e.last_message_at = e.updated_at = now
    db.commit()
    _alert_admins(db, e, m, first=False)
    return _message(m)


# --------------------------------------------------------------------------- admin dashboard

def _reply_email(e: BrandEnquiry, body: str) -> bool:
    link = f"{settings.WEBSITE_URL.rstrip('/')}/?chat=open"
    text = (f"Hi {e.name},\n\n{body}\n\n— {TEAM_NAME}\n\nReply in the chat on our website: {link}\n"
            "(This email address doesn't receive replies.)")
    page = (f"<p>Hi {html.escape(e.name)},</p><p style=\"white-space:pre-wrap\">{html.escape(body)}</p>"
            f"<p>— {TEAM_NAME}</p><p><a href=\"{link}\">Reply in the chat on our website</a></p>"
            "<p style=\"color:#888;font-size:12px\">This email address doesn't receive replies.</p>")
    return mail.send(e.email, "Reply from FlexRiders", text, page)


@admin_router.get("/{enquiry_id}/messages")
def admin_thread(enquiry_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    e = _get(db, enquiry_id)
    messages = _thread(db, e)
    newest = messages[-1]["id"] if messages else 0
    if newest > (e.admin_last_read_id or 0):
        e.admin_last_read_id = newest
        db.commit()
    return {"enquiry": _dict(e), "messages": messages, "can_email": bool(e.email) and mail.delivery_available()}


@admin_router.post("/{enquiry_id}/messages")
def admin_reply(enquiry_id: int, data: ChatMessageIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    e = _get(db, enquiry_id)
    body = _body(data.body)
    now = datetime.utcnow()
    m = EnquiryMessage(enquiry_id=e.id, sender_type=ADMIN, sender_name=TEAM_NAME, body=body, created_at=now)
    db.add(m)
    if e.status == EnquiryStatus.NEW:
        e.status = EnquiryStatus.CONTACTED
    e.last_message_at = e.updated_at = now
    e.handled_by_email = admin.email
    db.flush()
    e.admin_last_read_id = m.id
    db.commit()
    if e.email and mail.delivery_available():
        m.emailed = _reply_email(e, body)
        db.commit()
    log_admin_action(db=db, admin_user=admin, action="ENQUIRY_CHAT_REPLY", target_type="ENQUIRY", target_id=str(e.id),
                     details=f"Chat reply to enquiry #{e.id} ({e.company_name or e.name})" + (" (also emailed)" if m.emailed else ""))
    return _message(m)
