"""Admin alerts: an admin turns on alerts for a device, and a website enquiry (form or chat) pushes an alert
to it, plus an email to CHAT_ALERT_EMAIL when set. Devices that expired are removed."""
import uuid

import pytest

from app.core.config import settings
from app.models.all_models import AdminPushSubscription
from app.services import admin_push, email_service
from tests.test_crud import make_admin
from tests.test_enquiries import PUB, _brand_lead

API = "/api/v1"
PUSH = f"{API}/admin/push"


@pytest.fixture
def admin(client, db_session):
    return make_admin(client, db_session)[0]


@pytest.fixture
def vapid(monkeypatch):
    pub, priv = admin_push.make_vapid_keys()
    monkeypatch.setattr(settings, "VAPID_PUBLIC_KEY", pub)
    monkeypatch.setattr(settings, "VAPID_PRIVATE_KEY", priv)
    return pub


def _device():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    import os
    key = ec.generate_private_key(ec.SECP256R1()).public_key()
    raw = key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return {"endpoint": f"https://push.example.com/{uuid.uuid4().hex}",
            "keys": {"p256dh": admin_push._b64(raw), "auth": admin_push._b64(os.urandom(16))}}


def test_config_needs_admin_and_reports_off_without_keys(client, admin):
    assert client.get(f"{PUSH}/config").status_code == 401
    assert client.get(f"{PUSH}/config", headers=admin).json() == {"available": False, "public_key": None}
    assert client.post(f"{PUSH}/subscribe", json=_device(), headers=admin).status_code == 503


def test_enquiry_pushes_to_subscribed_devices_and_emails(client, db_session, admin, vapid, monkeypatch):
    assert client.get(f"{PUSH}/config", headers=admin).json() == {"available": True, "public_key": vapid}
    good, gone = _device(), _device()
    for d in (good, gone):
        assert client.post(f"{PUSH}/subscribe", json=d, headers=admin).status_code == 200
    # Subscribing the same device again updates it instead of adding a second row.
    assert client.post(f"{PUSH}/subscribe", json=good, headers=admin).status_code == 200
    db_session.expire_all()
    assert db_session.query(AdminPushSubscription).filter(
        AdminPushSubscription.endpoint.in_([good["endpoint"], gone["endpoint"]])).count() == 2

    pushed = []
    monkeypatch.setattr(admin_push, "_send_one", lambda sub, payload: pushed.append((sub.endpoint, payload))
                        or (410 if sub.endpoint == gone["endpoint"] else 201))
    mails = []
    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test")
    monkeypatch.setattr(settings, "CHAT_ALERT_EMAIL", "team@example.com")
    monkeypatch.setattr(email_service, "send", lambda to, subject, text, html: mails.append((to, subject, text)) or True)

    res = client.post(PUB, json=_brand_lead(), headers={"x-forwarded-for": "203.0.113.90"})
    assert res.status_code == 200, res.text
    endpoints = {e for e, _ in pushed}
    assert {good["endpoint"], gone["endpoint"]} <= endpoints
    assert b"New brand enquiry" in next(p for e, p in pushed if e == good["endpoint"])
    assert mails and mails[0][0] == "team@example.com" and "Autos in Gurugram" in mails[0][2]
    # The expired device is removed; the good one stays.
    db_session.expire_all()
    left = {s.endpoint for s in db_session.query(AdminPushSubscription).all()}
    assert good["endpoint"] in left and gone["endpoint"] not in left

    # Test alert goes only to this admin's devices.
    pushed.clear()
    assert client.post(f"{PUSH}/test", headers=admin).json()["sent"] >= 1
    assert all(b"alerts are on" in p for _, p in pushed)

    assert client.post(f"{PUSH}/unsubscribe", json={"endpoint": good["endpoint"]}, headers=admin).status_code == 200
    db_session.expire_all()
    assert not db_session.query(AdminPushSubscription).filter(AdminPushSubscription.endpoint == good["endpoint"]).count()
