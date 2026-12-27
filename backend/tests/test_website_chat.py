"""Website chat: a visitor starts a chat on the website, the team answers from the admin dashboard, the reply
shows in the visitor's chat (and goes by email when they left one and email is set up). Rider sign-up keeps
working without an email even when email sending is set up."""
import uuid

import pytest

from app.core.config import settings
from app.models.all_models import BrandEnquiry, EnquiryMessage, Notification
from app.services import email_service
from tests.test_crud import make_admin

API = "/api/v1"
START = f"{API}/public/chat/start"
CHAT = f"{API}/public/chat"
ADM = f"{API}/admin/enquiries"


@pytest.fixture
def admin(client, db_session):
    return make_admin(client, db_session)[0]


def _phone():
    return "9" + str(uuid.uuid4().int)[:9]


def _start(client, ip="198.51.100.7", **extra):
    body = {"kind": "business", "name": "Priya Nair", "company_name": "Chai Co", "phone": _phone(),
            "email": "priya@example.com", "message": "Hi, we want autos in Gurugram.", **extra}
    return client.post(START, json=body, headers={"x-forwarded-for": ip})


def test_visitor_and_admin_chat_round_trip(client, db_session, admin, monkeypatch):
    sent = []
    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test")
    monkeypatch.setattr(email_service, "send", lambda to, subject, text, html: sent.append((to, subject, text)) or True)

    res = _start(client)
    assert res.status_code == 200, res.text
    token = res.json()["token"]
    assert [m["from"] for m in res.json()["messages"]] == ["VISITOR"]
    hdr = {"X-Chat-Token": token}

    # Stored as a website enquiry; the token itself is never stored.
    db_session.expire_all()
    e = db_session.query(BrandEnquiry).filter(BrandEnquiry.chat_token_hash.isnot(None)).order_by(BrandEnquiry.id.desc()).first()
    assert e.intent == "chat" and e.chat_token_hash != token and len(e.chat_token_hash) == 64
    assert db_session.query(Notification).filter(Notification.dedupe_key.like(f"CHAT:{e.id}:%")).count() == 1

    # Two follow-ups before any answer: one more message each, but no extra admin notification.
    assert client.post(f"{CHAT}/messages", json={"body": "Also bikes?"}, headers=hdr).status_code == 200
    assert client.post(f"{CHAT}/messages", json={"body": "For 4 weeks."}, headers=hdr).status_code == 200
    db_session.expire_all()
    assert db_session.query(Notification).filter(Notification.dedupe_key.like(f"CHAT:{e.id}:%")).count() == 1

    # Admin list shows the chat with 3 unread visitor messages; opening it marks them read.
    row = next(x for x in client.get(ADM, headers=admin).json()["enquiries"] if x["id"] == e.id)
    assert row["chat"] is True and row["unread"] == 3
    thread = client.get(f"{ADM}/{e.id}/messages", headers=admin).json()
    assert len(thread["messages"]) == 3 and thread["can_email"] is True
    row = next(x for x in client.get(ADM, headers=admin).json()["enquiries"] if x["id"] == e.id)
    assert row["unread"] == 0

    # Admin reply: shows in the visitor's chat, is emailed, and the lead moves to Contacted.
    reply = client.post(f"{ADM}/{e.id}/messages", json={"body": "Yes! Let's talk tomorrow."}, headers=admin)
    assert reply.status_code == 200 and reply.json()["emailed"] is True
    assert sent and sent[-1][0] == "priya@example.com" and "Let's talk tomorrow" in sent[-1][2]
    visitor_view = client.get(CHAT, headers=hdr).json()
    assert [m["from"] for m in visitor_view["messages"]] == ["VISITOR", "VISITOR", "VISITOR", "ADMIN"]
    after = visitor_view["messages"][2]["id"]
    assert [m["body"] for m in client.get(f"{CHAT}?after={after}", headers=hdr).json()["messages"]] == ["Yes! Let's talk tomorrow."]
    db_session.expire_all()
    assert db_session.get(BrandEnquiry, e.id).status == "CONTACTED"

    # The visitor answering after the team's reply alerts admins again.
    client.post(f"{CHAT}/messages", json={"body": "Great, thanks"}, headers=hdr)
    db_session.expire_all()
    assert db_session.query(Notification).filter(Notification.dedupe_key.like(f"CHAT:{e.id}:%")).count() == 2


def test_chat_access_and_validation(client, db_session, admin):
    # Only the right token reads or writes a chat; no token, no chat.
    token = _start(client, ip="198.51.100.8").json()["token"]
    assert client.get(CHAT).status_code == 404
    assert client.get(CHAT, headers={"X-Chat-Token": "wrong"}).status_code == 404
    assert client.post(f"{CHAT}/messages", json={"body": "hi"}, headers={"X-Chat-Token": "wrong"}).status_code == 404
    assert client.post(f"{CHAT}/messages", json={"body": "   "}, headers={"X-Chat-Token": token}).status_code == 422
    # Validation and the honeypot.
    assert _start(client, ip="198.51.100.9", phone="123").status_code == 422
    assert _start(client, ip="198.51.100.9", name="").status_code == 422
    assert _start(client, ip="198.51.100.9", email="nope").status_code == 422
    assert _start(client, ip="198.51.100.9", message=" ").status_code == 422
    assert _start(client, ip="198.51.100.9", website="spam.example").status_code == 400
    # Admin endpoints need an admin login; without email set up, replies still post (not emailed).
    e = db_session.query(BrandEnquiry).filter(BrandEnquiry.chat_token_hash.isnot(None)).order_by(BrandEnquiry.id.desc()).first()
    assert client.get(f"{ADM}/{e.id}/messages").status_code == 401
    res = client.post(f"{ADM}/{e.id}/messages", json={"body": "Hello"}, headers=admin)
    assert res.status_code == 200 and res.json()["emailed"] is False
    db_session.expire_all()
    assert db_session.query(EnquiryMessage).filter(EnquiryMessage.enquiry_id == e.id).count() == 2


def test_rider_signup_needs_no_email_when_email_sending_is_on(client, monkeypatch):
    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test")
    assert client.get(f"{API}/public/app-config").json()["email_required"] is False
    from tests.test_crud import rider_payload

    res = client.post(f"{API}/auth/register", json=rider_payload(accept_terms=True))
    assert res.status_code in (200, 201), res.text
    # Switched on deliberately, sign-up asks for the email again.
    monkeypatch.setattr(settings, "EMAIL_REQUIRED_AT_SIGNUP", True)
    assert client.get(f"{API}/public/app-config").json()["email_required"] is True
    assert client.post(f"{API}/auth/register", json=rider_payload(accept_terms=True)).status_code == 422
