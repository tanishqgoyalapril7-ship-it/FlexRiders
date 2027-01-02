"""Dashboard → "Send to all riders": one in-app notification per rider (e.g. the WhatsApp community invite)."""
from typing import Iterable, List, Optional

from sqlalchemy.orm import Session

from app.models.all_models import AuditLog, Notification, Rider, RiderStatus, User

MAX_TITLE = 120
MAX_MESSAGE = 600
# Who gets it unless the admin picks otherwise: everyone with an account who wasn't rejected.
DEFAULT_STATUSES = [s.value for s in RiderStatus if s != RiderStatus.REJECTED]
CATEGORY = "ANNOUNCEMENT"


class AnnouncementError(ValueError):
    pass


def _statuses(statuses: Optional[Iterable[str]]) -> List[str]:
    chosen = list(dict.fromkeys(statuses or DEFAULT_STATUSES))
    valid = {s.value for s in RiderStatus}
    unknown = [s for s in chosen if s not in valid]
    if unknown:
        raise AnnouncementError(f"Unknown rider status: {', '.join(unknown)}")
    if not chosen:
        raise AnnouncementError("Pick at least one rider status.")
    return chosen


def recipients(db: Session, statuses: Optional[Iterable[str]] = None):
    """Riders who can see in-app notifications (they have an account), not archived, in the chosen statuses."""
    return (
        db.query(Rider.id, Rider.user_id, Rider.full_name)
        .filter(Rider.user_id.isnot(None), Rider.archived_at.is_(None), Rider.status.in_(_statuses(statuses)))
        .all()
    )


def _first_name(full_name: Optional[str]) -> str:
    parts = (full_name or "").split()
    return parts[0] if parts else "there"


def send(db: Session, admin: User, title: str, message: str, statuses: Optional[Iterable[str]] = None) -> int:
    """Creates the notifications in one transaction and records who sent what. {name} → the rider's first name."""
    title, message = (title or "").strip(), (message or "").strip()
    if not title or not message:
        raise AnnouncementError("Title and message are required.")
    if len(title) > MAX_TITLE or len(message) > MAX_MESSAGE:
        raise AnnouncementError(f"Keep the title under {MAX_TITLE} and the message under {MAX_MESSAGE} characters.")
    rows = recipients(db, statuses)
    if not rows:
        raise AnnouncementError("No riders match.")
    db.add_all(
        Notification(
            user_id=r.user_id,
            is_admin_notification=False,
            title=title,
            message=message.replace("{name}", _first_name(r.full_name)),
            category=CATEGORY,
        )
        for r in rows
    )
    admin_email = admin.email or admin.phone
    db.add(
        AuditLog(
            admin_id=admin.id,
            admin_email=admin_email,
            action="RIDER_ANNOUNCEMENT_SENT",
            target_type="RIDER",
            details=f"'{title}' sent to {len(rows)} riders ({', '.join(_statuses(statuses))}) by {admin_email}",
            ip_address="127.0.0.1",
        )
    )
    db.commit()
    return len(rows)
