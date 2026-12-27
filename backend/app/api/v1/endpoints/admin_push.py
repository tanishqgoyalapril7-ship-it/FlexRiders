"""Admin dashboard: turn website-enquiry alerts on or off for this phone or laptop (Web Push)."""
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.core.config import settings
from app.core.database import get_db
from app.models.all_models import AdminPushSubscription, User
from app.services import admin_push

router = APIRouter()


class Keys(BaseModel):
    p256dh: str = Field(..., max_length=200)
    auth: str = Field(..., max_length=100)


class SubscriptionIn(BaseModel):
    endpoint: str = Field(..., max_length=1000)
    keys: Keys


class EndpointIn(BaseModel):
    endpoint: str = Field(..., max_length=1000)


@router.get("/config")
def push_config(admin: User = Depends(get_current_admin)):
    return {"available": admin_push.available(), "public_key": settings.VAPID_PUBLIC_KEY or None}


@router.get("/realtime")
def notification_realtime(admin: User = Depends(get_current_admin)):
    """Live channel the dashboard listens on, so new notifications show (and chime) within a second."""
    from app.services.realtime_service import admin_notification_config
    return admin_notification_config()


@router.post("/subscribe")
def subscribe(data: SubscriptionIn, request: Request, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    if not admin_push.available():
        raise HTTPException(status_code=503, detail="Alerts aren't set up on the server yet.")
    if not data.endpoint.startswith("https://"):
        raise HTTPException(status_code=422, detail="This browser gave an invalid alert address.")
    sub = db.query(AdminPushSubscription).filter(AdminPushSubscription.endpoint == data.endpoint).first()
    if not sub:
        sub = AdminPushSubscription(endpoint=data.endpoint)
        db.add(sub)
    sub.user_id, sub.p256dh, sub.auth = admin.id, data.keys.p256dh, data.keys.auth
    sub.user_agent = (request.headers.get("user-agent") or "")[:300]
    db.commit()
    return {"success": True}


@router.post("/unsubscribe")
def unsubscribe(data: EndpointIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    db.query(AdminPushSubscription).filter(AdminPushSubscription.endpoint == data.endpoint,
                                           AdminPushSubscription.user_id == admin.id).delete()
    db.commit()
    return {"success": True}


@router.post("/test")
def test_alert(db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    sent = admin_push.send_to_admins(db, "FlexRiders alerts are on",
                                     "You'll get an alert like this when a website enquiry or chat comes in.",
                                     tag="test", user_id=admin.id)
    if not sent:
        raise HTTPException(status_code=400, detail="No device of yours has alerts turned on.")
    return {"success": True, "sent": sent}
