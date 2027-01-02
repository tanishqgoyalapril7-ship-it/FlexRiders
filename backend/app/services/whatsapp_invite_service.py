"""WhatsApp community invites. WhatsApp has no official way to add people to a normal group or community,
so the dashboard opens WhatsApp with the invite message ready and an admin presses Send. This service keeps
the invite link and message (set once in Settings) and records which riders were sent the invite."""
import re
from datetime import datetime
from typing import Optional

from sqlalchemy.orm import Session

from app.models.all_models import AppSetting, Rider, User
from app.services.audit_service import log_admin_action

LINK_KEY = "whatsapp_community_link"
MESSAGE_KEY = "whatsapp_invite_message"
DEFAULT_MESSAGE = (
    "Namaste {name}! 🙏 Flex Riders ki WhatsApp community join karein. "
    "Naye campaigns aur zaroori updates yahin milenge: {link}"
)
MAX_MESSAGE = 600
# Group and community invite links: https://chat.whatsapp.com/<code>
LINK_RE = re.compile(r"^https://chat\.whatsapp\.com/(invite/)?[A-Za-z0-9]{10,40}/?$")


class InviteError(ValueError):
    """Reported to the admin as a 400 response."""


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


def config(db: Session) -> dict:
    return {
        "invite_link": _get(db, LINK_KEY) or "",
        "message": _get(db, MESSAGE_KEY) or DEFAULT_MESSAGE,
        "default_message": DEFAULT_MESSAGE,
    }


def save_config(db: Session, admin: User, invite_link: str, message: Optional[str]) -> dict:
    link = (invite_link or "").strip()
    if link and not LINK_RE.match(link):
        raise InviteError("Paste the invite link from WhatsApp: it starts with https://chat.whatsapp.com/")
    text = (message or "").strip() or DEFAULT_MESSAGE
    if "{link}" not in text:
        raise InviteError("The message must contain {link}, where the invite link goes.")
    if len(text) > MAX_MESSAGE:
        raise InviteError(f"Keep the message under {MAX_MESSAGE} characters.")
    _set(db, LINK_KEY, link or None, admin)
    _set(db, MESSAGE_KEY, None if text == DEFAULT_MESSAGE else text, admin)
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="WHATSAPP_INVITE_SETTINGS_UPDATED", target_type="SETTINGS",
                     target_id=LINK_KEY, details="WhatsApp community invite link/message updated")
    return config(db)


def mark_invited(db: Session, rider: Rider, admin: User) -> Rider:
    if rider.archived_at:
        raise InviteError("This rider is archived.")
    if not _get(db, LINK_KEY):
        raise InviteError("Add the WhatsApp community invite link in Settings first.")
    rider.whatsapp_invited_at = datetime.utcnow()
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="WHATSAPP_INVITE_SENT", target_type="RIDER", target_id=str(rider.id),
                     details=f"WhatsApp community invite opened for {rider.full_name} ({rider.rider_id})")
    return rider
