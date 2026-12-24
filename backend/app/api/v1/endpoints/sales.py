"""AI sales command centre (admin Sales section).

admin_router: admins only (the normal admin login). agent_router: the scheduled Scout and Founder Report
jobs, protected by the X-Sales-Agent-Token header. Nothing here sends a message to a brand: admins copy
drafts into WhatsApp / Gmail themselves. The AI never sees or writes prices; deal values are typed by admins."""
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.core.config import settings
from app.core.database import Base, engine, get_db, lock_down_public_api
from app.models.all_models import User
from app.models.sales_models import SalesBrief, SalesConversation, SalesKnowledge, SalesLead, SalesReport, SalesStage
from app.services import sales_agent_service as agent
from app.services.audit_service import log_admin_action
from app.services.notification_service import send_notification

_tables_ready = False


def ensure_sales_tables() -> None:
    """Vercel runs no startup migrations, so the five sales tables create themselves (with RLS on Supabase)
    the first time the Sales section is used. Only these tables; nothing else is touched."""
    global _tables_ready
    if _tables_ready:
        return
    tables = [SalesLead.__table__, SalesConversation.__table__, SalesBrief.__table__, SalesKnowledge.__table__, SalesReport.__table__]
    Base.metadata.create_all(bind=engine, tables=tables, checkfirst=True)
    lock_down_public_api()
    _tables_ready = True


admin_router = APIRouter(dependencies=[Depends(ensure_sales_tables)])
agent_router = APIRouter(dependencies=[Depends(ensure_sales_tables)])

IST = timezone(timedelta(hours=5, minutes=30))
# API field (camelCase, as the dashboard and jobs use it) -> column
LEAD_FIELDS = {
    "name": "name", "category": "category", "area": "area", "zone": "zone", "phone": "phone", "email": "email",
    "address": "address", "website": "website", "contactRole": "contact_role", "source": "source", "verify": "verify",
    "reach": "reach", "isNew": "is_new", "openedOn": "opened_on", "newWhat": "new_what", "newWhatEn": "new_what_en",
    "score": "score", "tier": "tier", "scoreWhy": "score_why", "channel": "channel", "stage": "stage",
    "addedOn": "added_on", "sentOn": "sent_on", "lastContact": "last_contact", "nextFollowUp": "next_follow_up",
    "followUps": "follow_ups", "note": "note", "dealValue": "deal_value", "addedBy": "added_by",
}
LINK_FIELDS = {"source", "website"}  # skipped by the Scout price check
ADMIN_EDITABLE = {"stage", "sentOn", "lastContact", "nextFollowUp", "followUps", "note", "dealValue", "channel", "name", "phone", "email", "area", "category"}
BRIEF_STATUSES = ["Draft", "Awaiting founder review", "Approved", "Human discussion done", "Commercial proposal pending"]
REQ_LABELS = [("contactPerson", "Contact person"), ("format", "Format (bike / auto / both)"), ("vehicles", "Approx. vehicles"),
              ("duration", "Campaign duration"), ("start", "Preferred start"), ("areas", "Target areas"), ("objective", "Objective"),
              ("special", "Special branding needs"), ("phone", "Contact number"), ("email", "Email"), ("callTime", "Best time to talk")]


def today() -> str:
    return datetime.now(IST).strftime("%Y-%m-%d")


def _now_iso() -> str:
    return datetime.utcnow().isoformat() + "Z"


def _new_id(prefix: str) -> str:
    return f"{prefix}-{datetime.utcnow().strftime('%y%m%d%H%M%S')}{secrets.token_hex(2)}"


def lead_dict(l: SalesLead) -> dict:
    d = {"id": l.id}
    for key, col in LEAD_FIELDS.items():
        d[key] = getattr(l, col)
    d["updatedAt"] = l.updated_at.isoformat() + "Z" if l.updated_at else None
    return d


def convo_dict(c: SalesConversation) -> dict:
    return {"id": c.id, "leadId": c.lead_id, "name": c.name, "phone": c.phone, "email": c.email, "channel": c.channel,
            "status": c.status, "intent": c.intent, "aiPaused": c.ai_paused, "messages": c.messages or [],
            "requirements": c.requirements or {}, "escalation": c.escalation, "draft": c.draft,
            "createdAt": c.created_at.isoformat() + "Z", "updatedAt": c.updated_at.isoformat() + "Z"}


def brief_dict(b: SalesBrief) -> dict:
    return {"id": b.id, "convoId": b.convo_id, "leadId": b.lead_id, "name": b.name, "status": b.status, "text": b.text,
            "createdAt": b.created_at.isoformat() + "Z"}


def knowledge(db: Session) -> dict:
    k = db.query(SalesKnowledge).order_by(SalesKnowledge.version.desc()).first()
    if not k:
        return dict(agent.DEFAULT_KNOWLEDGE, version=0, updatedAt=None)
    return {"intro": k.intro, "entries": k.entries or [], "version": k.version, "updatedAt": k.created_at.isoformat() + "Z", "savedBy": k.saved_by}


def _set_lead_fields(lead: SalesLead, data: Dict[str, Any], allowed: set) -> List[str]:
    changed = []
    for key, value in data.items():
        if key not in allowed or key not in LEAD_FIELDS:
            continue
        col = LEAD_FIELDS[key]
        if key == "stage" and value not in SalesStage.ALL:
            raise HTTPException(status_code=400, detail="Unknown stage.")
        if key in ("followUps", "score"):
            value = int(value or 0)
        if key == "dealValue":
            value = int(re.sub(r"\D", "", str(value)) or 0) or None
        if key == "isNew":
            value = bool(value)
        if isinstance(value, str):
            value = value.strip()[:600] or None
        if getattr(lead, col) != value:
            setattr(lead, col, value)
            changed.append(key)
    if changed:
        lead.updated_at = datetime.utcnow()
    return changed


def _escalate_notify(db: Session, c: SalesConversation) -> None:
    reason = (c.escalation or {}).get("reason") or "Needs a founder"
    send_notification(db=db, is_admin=True, category="SALES", reference_id=c.id, title=f"Sales: {c.name} needs you",
                      message=f"{reason}. Open Sales → Brand inbox.", dedupe_key=f"SALES:{c.id}:{len(c.messages or [])}")


def _run_agent(db: Session, c: SalesConversation, sender: str) -> Optional[str]:
    """Drafts a reply into c. Returns an error message for the admin if drafting was unavailable."""
    if c.ai_paused:
        return None
    lead = db.get(SalesLead, c.lead_id) if c.lead_id else None
    try:
        out = agent.draft_reply(convo_dict(c), lead_dict(lead) if lead else None, knowledge(db), sender)
    except agent.AgentUnavailable as e:
        return str(e)
    c.draft, c.intent, c.requirements = out["draft"], out["intent"], out["requirements"]
    if out["escalation"]:
        c.status, c.escalation = "Needs human", out["escalation"]
    c.updated_at = datetime.utcnow()
    if lead and lead.stage not in ("Won", "Do Not Contact"):
        to = agent.stage_after_intent(lead.stage, out["intent"])
        if to and to != lead.stage:
            lead.stage, lead.next_follow_up, lead.updated_at = to, None, datetime.utcnow()
    db.commit()
    if out["escalation"]:
        _escalate_notify(db, c)
    return None


def _brief_text(c: SalesConversation, lead: Optional[SalesLead]) -> str:
    r = c.requirements or {}
    missing = [label for key, label in REQ_LABELS if not r.get(key)]
    hist = "\n".join(
        f"{c.name if m.get('from') == 'brand' else 'FlexRiders'}: {' '.join(str(m.get('text', '')).split())[:220]}"
        for m in (c.messages or [])[-8:] if m.get("from") != "note"
    )
    overview = f"{(lead.category if lead else None) or '—'} in {(lead.area if lead else None) or 'Gurugram'}"
    if lead and lead.score_why:
        overview += f" ({lead.score_why})"
    q = "\n".join(f"• Confirm: {m}" for m in missing) if missing else "• All requirement fields captured."
    return f"""INTERNAL DRAFT — HUMAN COMMERCIAL DISCUSSION REQUIRED

Business: {c.name}
Overview: {overview}{chr(10) + 'Website: ' + lead.website if lead and lead.website else ''}
Contact: {r.get('contactPerson') or '—'} · {r.get('phone') or (lead.phone if lead else None) or c.phone or '—'} · {r.get('email') or (lead.email if lead else None) or '—'}

Campaign objective: {r.get('objective') or 'not stated yet'}
Format: {r.get('format') or 'not stated yet'}
Approximate quantity: {r.get('vehicles') or 'not stated yet'}
Duration: {r.get('duration') or 'not stated yet'}
Target locations: {r.get('areas') or 'not stated yet'}
Preferred start: {r.get('start') or 'not stated yet'}
Special requirements: {r.get('special') or 'none stated'}
Best time to talk: {r.get('callTime') or 'not stated'}

Questions for the sales team:
{q}
• Prepare the commercial proposal (human only).

Suggested next action: {'Schedule the call they asked for.' if c.intent == 'Wants a meeting' else 'Call the brand to discuss the campaign and commercial terms.'}

Conversation summary:
{hist or 'No messages logged.'}"""


# --------------------------------------------------------------------------- admin

@admin_router.get("/overview")
def overview(db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    report = db.query(SalesReport).order_by(SalesReport.date.desc()).first()
    return {
        "leads": [lead_dict(l) for l in db.query(SalesLead).all()],
        "convos": [convo_dict(c) for c in db.query(SalesConversation).order_by(SalesConversation.updated_at.desc()).all()],
        "briefs": [brief_dict(b) for b in db.query(SalesBrief).order_by(SalesBrief.created_at.desc()).all()],
        "knowledge": knowledge(db),
        "report": dict(report.data, date=report.date) if report else None,
        "aiEnabled": bool(settings.ANTHROPIC_API_KEY),
        "today": today(),
    }


class LeadPatch(BaseModel):
    changes: Dict[str, Any]


@admin_router.patch("/leads/{lead_id}")
def update_lead(lead_id: str, data: LeadPatch, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    lead = db.get(SalesLead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    old_stage = lead.stage
    changed = _set_lead_fields(lead, data.changes, ADMIN_EDITABLE)
    db.commit()
    if "stage" in changed or "dealValue" in changed:
        log_admin_action(db=db, admin_user=admin, action="SALES_LEAD_UPDATED", target_type="SALES_LEAD", target_id=lead.id,
                         details=f"{lead.name}: " + ", ".join(
                             [f"stage {old_stage} → {lead.stage}"] * ("stage" in changed) + ["deal value set"] * ("dealValue" in changed)))
    return lead_dict(lead)


class LeadIn(BaseModel):
    name: str = Field(..., max_length=200)
    category: str = "Other"
    area: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None


@admin_router.post("/leads")
def add_lead(data: LeadIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    phone = re.sub(r"\D", "", data.phone or "")[-10:]
    if phone and not re.fullmatch(r"[6-9]\d{9}", phone):
        raise HTTPException(status_code=422, detail="Mobile should be 10 digits starting with 6–9.")
    if phone and db.query(SalesLead).filter(SalesLead.phone == phone).first():
        raise HTTPException(status_code=409, detail="A business with this number is already in the list.")
    channel = "whatsapp" if phone else "email" if data.email else "research"
    lead = SalesLead(id=_new_id("U"), name=data.name.strip(), category=data.category, area=data.area or "Gurugram", zone=data.area or "Gurugram",
                     phone=phone or None, email=(data.email or "").strip() or None, channel=channel,
                     stage="Research Completed" if channel == "research" else "Ready for Outreach",
                     score=60, tier="High", score_why="added by an admin", added_on=today(), added_by=admin.email)
    db.add(lead)
    db.commit()
    return lead_dict(lead)


class ImportIn(BaseModel):
    leads: List[Dict[str, Any]]


@admin_router.post("/import")
def import_leads(data: ImportIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """One-time move from the claude.ai command-centre page: creates leads that don't exist yet, by id. Existing leads are left alone."""
    created = 0
    for raw in data.leads[:5000]:
        lead_id = str(raw.get("id") or "").strip()[:40]
        if not lead_id or not raw.get("name") or db.get(SalesLead, lead_id):
            continue
        lead = SalesLead(id=lead_id, name=str(raw["name"])[:200])
        _set_lead_fields(lead, {k: v for k, v in raw.items() if k != "id"}, set(LEAD_FIELDS))
        lead.stage = lead.stage or "Ready for Outreach"
        lead.follow_ups = lead.follow_ups or 0
        lead.is_new = bool(lead.is_new)
        db.add(lead)
        created += 1
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="SALES_LEADS_IMPORTED", target_type="SALES_LEAD", target_id="import",
                     details=f"Imported {created} sales leads")
    return {"created": created}


class ConvoIn(BaseModel):
    leadId: Optional[str] = None
    name: Optional[str] = Field(None, max_length=200)
    phone: Optional[str] = None
    channel: str = "WhatsApp"
    text: str = Field(..., min_length=1, max_length=5000)
    sender: str = ""


@admin_router.post("/convos")
def start_conversation(data: ConvoIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    lead = db.get(SalesLead, data.leadId) if data.leadId else None
    if data.leadId and not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    if not lead and not (data.name or "").strip():
        raise HTTPException(status_code=422, detail="Pick a business or type its name.")
    now = datetime.utcnow()
    msg = {"from": "brand", "text": data.text.strip(), "at": _now_iso()}
    c = db.get(SalesConversation, lead.id) if lead else None
    if c:
        c.messages = [*(c.messages or []), msg]
        c.status = "Open" if c.status == "Resolved" else c.status
        c.updated_at = now
    else:
        c = SalesConversation(id=lead.id if lead else _new_id("C"), lead_id=lead.id if lead else None,
                              name=lead.name if lead else data.name.strip(), phone=(lead.phone if lead else re.sub(r"\D", "", data.phone or "")[-10:]) or None,
                              email=lead.email if lead else None, channel=data.channel, messages=[msg], requirements={},
                              created_at=now, updated_at=now)
        db.add(c)
    if lead and lead.stage in SalesStage.PRE + SalesStage.OUT:
        lead.stage, lead.next_follow_up, lead.updated_at = "Replied", None, now
    db.commit()
    error = _run_agent(db, c, data.sender)
    return {"convo": convo_dict(c), "aiError": error}


class MessageIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    sender: str = ""


@admin_router.post("/convos/{convo_id}/brand-message")
def add_brand_message(convo_id: str, data: MessageIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    c = db.get(SalesConversation, convo_id)
    if not c:
        raise HTTPException(status_code=404, detail="Conversation not found")
    c.messages = [*(c.messages or []), {"from": "brand", "text": data.text.strip(), "at": _now_iso()}]
    c.status = "Open" if c.status == "Resolved" else c.status
    c.updated_at = datetime.utcnow()
    db.commit()
    error = _run_agent(db, c, data.sender)
    return {"convo": convo_dict(c), "aiError": error}


@admin_router.post("/convos/{convo_id}/sent")
def log_reply_sent(convo_id: str, data: MessageIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """An admin sent this reply themselves (WhatsApp / Gmail); add it to the thread."""
    c = db.get(SalesConversation, convo_id)
    if not c:
        raise HTTPException(status_code=404, detail="Conversation not found")
    c.messages = [*(c.messages or []), {"from": "us", "text": data.text.strip(), "at": _now_iso(), "by": admin.email}]
    c.draft, c.updated_at = None, datetime.utcnow()
    if c.lead_id and (lead := db.get(SalesLead, c.lead_id)):
        lead.last_contact = today()
    db.commit()
    return {"convo": convo_dict(c)}


class DraftIn(BaseModel):
    sender: str = ""


@admin_router.post("/convos/{convo_id}/draft")
def redraft(convo_id: str, data: DraftIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    c = db.get(SalesConversation, convo_id)
    if not c:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if c.ai_paused:
        raise HTTPException(status_code=400, detail="AI is paused on this conversation. Resume it first.")
    error = _run_agent(db, c, data.sender)
    if error:
        raise HTTPException(status_code=503, detail=error)
    return {"convo": convo_dict(c)}


class ConvoPatch(BaseModel):
    status: Optional[str] = None
    aiPaused: Optional[bool] = None
    requirements: Optional[Dict[str, str]] = None
    escalateReason: Optional[str] = None


@admin_router.patch("/convos/{convo_id}")
def update_conversation(convo_id: str, data: ConvoPatch, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    c = db.get(SalesConversation, convo_id)
    if not c:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if data.status is not None:
        if data.status not in ("Open", "Needs human", "Resolved"):
            raise HTTPException(status_code=400, detail="Unknown status.")
        c.status = data.status
    if data.aiPaused is not None:
        c.ai_paused = data.aiPaused
        if data.aiPaused:
            c.status, c.escalation = "Needs human", {"reason": f"Taken over by {admin.email}", "summary": (c.escalation or {}).get("summary", ""), "at": _now_iso()}
    if data.escalateReason:
        c.status, c.escalation = "Needs human", {"reason": data.escalateReason[:120], "summary": (c.escalation or {}).get("summary", ""), "at": _now_iso()}
    if data.requirements is not None:
        allowed = {k for k, _ in REQ_LABELS}
        c.requirements = {**(c.requirements or {}), **{k: str(v)[:200] for k, v in data.requirements.items() if k in allowed}}
    c.updated_at = datetime.utcnow()
    db.commit()
    return {"convo": convo_dict(c)}


class BriefIn(BaseModel):
    convoId: str


@admin_router.post("/briefs")
def create_brief(data: BriefIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    c = db.get(SalesConversation, data.convoId)
    if not c:
        raise HTTPException(status_code=404, detail="Conversation not found")
    lead = db.get(SalesLead, c.lead_id) if c.lead_id else None
    b = SalesBrief(id=_new_id("B"), convo_id=c.id, lead_id=c.lead_id, name=c.name, text=_brief_text(c, lead))
    db.add(b)
    db.commit()
    return brief_dict(b)


class BriefPatch(BaseModel):
    status: Optional[str] = None
    text: Optional[str] = Field(None, max_length=20000)


@admin_router.patch("/briefs/{brief_id}")
def update_brief(brief_id: str, data: BriefPatch, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    b = db.get(SalesBrief, brief_id)
    if not b:
        raise HTTPException(status_code=404, detail="Brief not found")
    if data.status is not None:
        if data.status not in BRIEF_STATUSES:
            raise HTTPException(status_code=400, detail="Unknown status.")
        b.status = data.status
    if data.text is not None:
        b.text = data.text
    b.updated_at = datetime.utcnow()
    db.commit()
    return brief_dict(b)


class KnowledgeIn(BaseModel):
    intro: str = Field(..., max_length=4000)
    entries: List[Dict[str, str]]


@admin_router.put("/knowledge")
def save_knowledge(data: KnowledgeIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    entries = [{"q": str(e.get("q", "")).strip()[:300], "a": str(e.get("a", "")).strip()[:2000]} for e in data.entries[:100]]
    entries = [e for e in entries if e["q"] or e["a"]]
    if any(agent.contains_price(t) for t in [data.intro] + [e["q"] + " " + e["a"] for e in entries]):
        raise HTTPException(status_code=400, detail="Not saved: remove prices, rates or discounts. The AI must never quote prices.")
    current = db.query(SalesKnowledge).order_by(SalesKnowledge.version.desc()).first()
    k = SalesKnowledge(version=(current.version if current else 0) + 1, intro=data.intro.strip(), entries=entries, saved_by=admin.email)
    db.add(k)
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="SALES_KNOWLEDGE_SAVED", target_type="SALES_KNOWLEDGE", target_id=str(k.version),
                     details=f"Knowledge base version {k.version} ({len(entries)} answers)")
    return knowledge(db)


# --------------------------------------------------------------------------- scheduled jobs

def require_agent_token(x_sales_agent_token: str = Header(default="")) -> None:
    if not settings.SALES_AGENT_TOKEN or not hmac.compare_digest(x_sales_agent_token, settings.SALES_AGENT_TOKEN):
        raise HTTPException(status_code=401, detail="Not allowed")


@agent_router.get("/snapshot", dependencies=[Depends(require_agent_token)])
def agent_snapshot(db: Session = Depends(get_db)):
    """What the Scout and Founder Report jobs read. No deal values (pricing stays with humans)."""
    leads = []
    for l in db.query(SalesLead).all():
        d = lead_dict(l)
        d.pop("dealValue", None)
        d["won"] = l.stage == "Won"
        leads.append(d)
    convos = [{"id": c.id, "leadId": c.lead_id, "name": c.name, "status": c.status, "intent": c.intent,
               "escalation": c.escalation, "brandMessages": sum(1 for m in c.messages or [] if m.get("from") == "brand"),
               "updatedAt": c.updated_at.isoformat() + "Z"} for c in db.query(SalesConversation).all()]
    briefs = [{"id": b.id, "name": b.name, "status": b.status} for b in db.query(SalesBrief).all()]
    won_revenue = sum(l.deal_value or 0 for l in db.query(SalesLead).filter(SalesLead.stage == "Won").all())
    return {"today": today(), "leads": leads, "convos": convos, "briefs": briefs, "wonRevenue": won_revenue}


class NewLeadsIn(BaseModel):
    leads: List[Dict[str, Any]]


@agent_router.post("/leads", dependencies=[Depends(require_agent_token)])
def agent_add_leads(data: NewLeadsIn, db: Session = Depends(get_db)):
    """Scout adds new businesses. Duplicates (same id, phone or email) are skipped; existing leads are never changed."""
    allowed = set(LEAD_FIELDS) - {"stage", "sentOn", "lastContact", "nextFollowUp", "followUps", "note", "dealValue"}
    created, skipped = [], []
    for raw in data.leads[:50]:
        phone = re.sub(r"\D", "", str(raw.get("phone") or ""))[-10:]
        email = str(raw.get("email") or "").strip().lower()
        if not raw.get("name") or (phone and not re.fullmatch(r"[6-9]\d{9}", phone)) or (not phone and not email):
            skipped.append(raw.get("name") or "?")
            continue
        dup = (phone and db.query(SalesLead).filter(SalesLead.phone == phone).first()) or \
              (email and db.query(SalesLead).filter(SalesLead.email == email).first())
        if dup:
            skipped.append(raw["name"])
            continue
        lead_id = str(raw.get("id") or "").strip()[:40]
        if not lead_id or db.get(SalesLead, lead_id):
            lead_id = _new_id("BL")
        lead = SalesLead(id=lead_id, name=str(raw["name"])[:200])
        payload = {k: v for k, v in raw.items() if k != "id"}
        payload.update({"phone": phone, "email": email})
        # Links (source, website) are not message text: their numeric path parts ("/34386/") are not prices.
        if any(agent.contains_price(v) for k, v in payload.items() if isinstance(v, str) and k not in LINK_FIELDS):
            skipped.append(raw["name"])
            continue
        _set_lead_fields(lead, payload, allowed)
        lead.stage, lead.follow_ups, lead.is_new = "Ready for Outreach", 0, bool(lead.is_new)
        lead.added_on, lead.added_by = lead.added_on or today(), "scout"
        lead.channel = "whatsapp" if lead.phone else "email"
        db.add(lead)
        db.flush()
        created.append(lead.id)
    db.commit()
    return {"created": created, "skipped": skipped, "total": db.query(SalesLead).count()}


class ReportIn(BaseModel):
    metrics: Dict[str, Any]
    summary: str = Field("", max_length=1000)
    nextActions: List[str] = []


@agent_router.put("/reports/{date}", dependencies=[Depends(require_agent_token)])
def agent_save_report(date: str, data: ReportIn, db: Session = Depends(get_db)):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        raise HTTPException(status_code=422, detail="Date must be YYYY-MM-DD.")
    body = {"metrics": data.metrics, "summary": data.summary, "nextActions": [a[:300] for a in data.nextActions[:6]], "generatedAt": _now_iso()}
    r = db.get(SalesReport, date)
    if r:
        r.data = body
    else:
        db.add(SalesReport(date=date, data=body))
    db.commit()
    return {"ok": True}
