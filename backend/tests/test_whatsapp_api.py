"""Dashboard → Send on WhatsApp: official WhatsApp Business API template sends (Meta is faked here)."""
from datetime import datetime, timedelta

import pytest

from app.core.config import settings
from app.core.security import UserRole
from app.models.all_models import AuditLog, WhatsAppMessage
from app.services import whatsapp_api_service as wapi
from tests.test_crud import make_admin, rider_payload

API = "/api/v1"
BASE = f"{API}/admin/system/whatsapp-api"


@pytest.fixture
def meta(monkeypatch):
    """Connects the API with fake credentials and records what would go to Meta. Set `reply` per phone."""
    monkeypatch.setattr(settings, "WHATSAPP_API_TOKEN", "test-token")
    monkeypatch.setattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "12345")
    sent, replies = [], {}

    def fake_post(payload):
        sent.append(payload)
        return replies.get(payload["to"][2:], (True, f"wamid.{len(sent)}", None))

    monkeypatch.setattr(wapi, "_post", fake_post)
    wapi.resume()
    yield sent, replies
    wapi.resume()


def _rider(client, admin, status="APPROVED", name="Ravi Kumar"):
    payload = rider_payload(status=status, full_name=name)
    res = client.post(f"{API}/admin/riders", json=payload, headers=admin)
    assert res.status_code in (200, 201), res.text
    return res.json(), payload["mobile_number"]


def _clear_queue(db):
    db.query(WhatsAppMessage).filter(WhatsAppMessage.status.in_(["QUEUED", "SENDING"])).update(
        {WhatsAppMessage.status: "CANCELLED"}, synchronize_session=False)
    db.commit()


def test_not_connected_shows_setup(client, db_session, monkeypatch):
    monkeypatch.setattr(settings, "WHATSAPP_API_TOKEN", "")
    admin, _ = make_admin(client, db_session)
    st = client.get(BASE, headers=admin).json()
    assert st["configured"] is False
    res = client.post(f"{BASE}/broadcast", json={"preview": True}, headers=admin)
    assert res.status_code == 400 and "isn't connected" in res.json()["detail"]
    assert wapi.process(db_session) == 0


def test_settings_validation_and_roles(client, db_session, meta):
    admin, _ = make_admin(client, db_session)
    plain, _ = make_admin(client, db_session, role=UserRole.ADMIN)
    assert client.get(BASE, headers=plain).status_code == 403
    assert client.get(BASE).status_code == 401
    bad = [{"template_name": "Has Spaces"}, {"template_name": "ok", "language": "english"},
           {"template_name": "ok", "daily_limit": 0}]
    for body in bad:
        assert client.put(BASE, json=body, headers=admin).status_code == 400
    # No template yet → can't send.
    client.put(BASE, json={"template_name": ""}, headers=admin)
    assert client.post(f"{BASE}/broadcast", json={}, headers=admin).status_code == 400


def test_broadcast_sends_once_per_rider(client, db_session, meta):
    sent, replies = meta
    _clear_queue(db_session)
    admin, _ = make_admin(client, db_session)
    ok = client.put(BASE, json={"template_name": "community_invite_t1", "language": "en", "name_param": True,
                                "daily_limit": 100000}, headers=admin)
    assert ok.status_code == 200, ok.text
    ravi, ravi_phone = _rider(client, admin, name="Ravi Kumar")
    bad, bad_phone = _rider(client, admin, name="Aman Verma")
    replies[bad_phone] = (False, "(131026) Message undeliverable", 131026)

    preview = client.post(f"{BASE}/broadcast", json={"preview": True}, headers=admin).json()
    assert preview["queued"] == 0 and preview["recipients"] >= 2
    res = client.post(f"{BASE}/broadcast", json={}, headers=admin).json()
    assert res["queued"] == preview["recipients"]
    assert db_session.query(AuditLog).filter(AuditLog.action == "WHATSAPP_API_BROADCAST_QUEUED").count() >= 1
    # Nothing is queued twice.
    assert client.post(f"{BASE}/broadcast", json={"preview": True}, headers=admin).json()["recipients"] == 0

    while wapi.process(db_session, limit=50):
        pass
    wapi.process(db_session, limit=50)  # the last batch may be only failures
    db_session.expire_all()
    mine = [p for p in sent if p["to"] == "91" + ravi_phone]
    assert len(mine) == 1
    tpl = mine[0]["template"]
    assert mine[0]["messaging_product"] == "whatsapp" and tpl["name"] == "community_invite_t1"
    assert tpl["language"] == {"code": "en"}
    assert tpl["components"][0]["parameters"][0]["text"] == "Ravi"
    rows = {m.rider_id: m for m in db_session.query(WhatsAppMessage).filter(
        WhatsAppMessage.template_name == "community_invite_t1")}
    assert rows[ravi["id"]].status == "SENT" and rows[ravi["id"]].wa_message_id
    assert rows[bad["id"]].status == "FAILED" and "131026" in rows[bad["id"]].error
    st = client.get(BASE, headers=admin).json()
    assert st["queued"] == 0 and st["sent"] >= 1 and st["failed"] >= 1
    assert any("131026" in f["reason"] for f in st["failure_reasons"])

    # A new send skips riders already sent it, and includes riders who joined since and those whose message
    # failed (e.g. Meta's per-person marketing limit clears; undelivered messages aren't charged).
    new, new_phone = _rider(client, admin, name="Sunil Yadav")
    again = client.post(f"{BASE}/broadcast", json={"preview": True}, headers=admin).json()
    assert again["recipients"] == 2


def test_rate_limit_pauses_and_keeps_queue(client, db_session, meta):
    sent, replies = meta
    _clear_queue(db_session)
    admin, _ = make_admin(client, db_session)
    client.put(BASE, json={"template_name": "pause_test_t2", "name_param": False, "daily_limit": 100000},
               headers=admin)
    a, a_phone = _rider(client, admin, name="Deepak Singh")
    _rider(client, admin, name="Mohit Sharma")
    n = client.post(f"{BASE}/broadcast", json={}, headers=admin).json()["queued"]
    assert n >= 2
    first = db_session.query(WhatsAppMessage).filter(WhatsAppMessage.template_name == "pause_test_t2") \
        .order_by(WhatsAppMessage.id).first()
    replies[first.phone] = (False, "(130429) Rate limit hit", 130429)

    assert wapi.process(db_session, limit=50) == 0
    db_session.expire_all()
    st = client.get(BASE, headers=admin).json()
    assert st["paused_until"] and "130429" in st["last_error"]
    assert st["queued"] == n  # nothing lost
    assert "components" not in sent[-1]["template"]  # template without {{1}}
    calls = len(sent)
    assert wapi.process(db_session) == 0 and len(sent) == calls  # paused: no calls

    # Admin resumes after fixing it; Meta accepts now.
    replies.pop(first.phone)
    assert client.post(f"{BASE}/resume", headers=admin).status_code == 200
    while wapi.process(db_session, limit=50):
        pass
    db_session.expire_all()
    assert client.get(BASE, headers=admin).json()["queued"] == 0


def test_daily_limit_and_cancel(client, db_session, meta):
    sent, _ = meta
    _clear_queue(db_session)
    admin, _ = make_admin(client, db_session)
    for name in ("Rahul Jain", "Vikas Gupta", "Arjun Mehta"):
        _rider(client, admin, name=name)
    used = wapi._sent_last_day(db_session)
    client.put(BASE, json={"template_name": "limit_test_t3", "name_param": False, "daily_limit": used + 2},
               headers=admin)
    n = client.post(f"{BASE}/broadcast", json={}, headers=admin).json()["queued"]
    assert n >= 3
    assert wapi.process(db_session, limit=50) == 2
    assert wapi.process(db_session, limit=50) == 0  # today's limit reached
    cancelled = client.post(f"{BASE}/cancel", headers=admin).json()["cancelled"]
    assert cancelled == n - 2
    db_session.expire_all()
    assert client.get(BASE, headers=admin).json()["queued"] == 0


def test_interrupted_send_is_retried_later(client, db_session, meta):
    _clear_queue(db_session)
    admin, _ = make_admin(client, db_session)
    client.put(BASE, json={"template_name": "stale_test_t4", "name_param": False, "daily_limit": 100000},
               headers=admin)
    rider, phone = _rider(client, admin, name="Karan Das")
    fresh = WhatsAppMessage(rider_id=rider["id"], phone=phone, template_name="stale_test_t4", status="SENDING",
                            claimed_at=datetime.utcnow())
    old = WhatsAppMessage(rider_id=rider["id"], phone=phone, template_name="stale_test_t4", status="SENDING",
                          claimed_at=datetime.utcnow() - timedelta(minutes=10))
    db_session.add_all([fresh, old])
    db_session.commit()
    wapi.process(db_session, limit=50)
    db_session.expire_all()
    assert db_session.get(WhatsAppMessage, fresh.id).status == "SENDING"  # maybe still being sent elsewhere
    assert db_session.get(WhatsAppMessage, old.id).status == "SENT"


def test_test_send(client, db_session, meta):
    sent, replies = meta
    admin, _ = make_admin(client, db_session)
    client.put(BASE, json={"template_name": "community_invite_t1", "name_param": True}, headers=admin)
    assert client.post(f"{BASE}/test", json={"phone": "12345"}, headers=admin).status_code == 400
    ok = client.post(f"{BASE}/test", json={"phone": "+91 98765 43210"}, headers=admin)
    assert ok.status_code == 200 and sent[-1]["to"] == "919876543210"
    replies["9876543210"] = (False, "(132001) Template name does not exist in the translation", 132001)
    res = client.post(f"{BASE}/test", json={"phone": "9876543210"}, headers=admin)
    assert res.status_code == 400 and "132001" in res.json()["detail"]


def test_normalize_phone():
    assert wapi.normalize_phone("+91 98765-43210") == "9876543210"
    assert wapi.normalize_phone("09876543210") == "9876543210"
    assert wapi.normalize_phone("5876543210") is None
    assert wapi.normalize_phone(None) is None


def test_meta_replies_are_read(monkeypatch):
    import httpx

    monkeypatch.setattr(settings, "WHATSAPP_API_TOKEN", "tok")
    monkeypatch.setattr(settings, "WHATSAPP_PHONE_NUMBER_ID", "555")
    calls = []

    def reply(status, body):
        def post(url, json=None, timeout=None, headers=None):
            calls.append((url, headers))
            return httpx.Response(status, json=body)
        return post

    monkeypatch.setattr(wapi.httpx, "post", reply(200, {"messages": [{"id": "wamid.ABC"}]}))
    assert wapi._post({"x": 1}) == (True, "wamid.ABC", None)
    assert calls[-1][0] == f"https://graph.facebook.com/{settings.WHATSAPP_API_VERSION}/555/messages"
    assert calls[-1][1]["Authorization"] == "Bearer tok"
    monkeypatch.setattr(wapi.httpx, "post", reply(400, {"error": {
        "message": "(#131026) Message Undeliverable", "code": 131026,
        "error_data": {"details": "Message Undeliverable."}}}))
    assert wapi._post({}) == (False, "(131026) Message Undeliverable.", 131026)

    def down(*a, **k):
        raise httpx.ConnectTimeout("t")
    monkeypatch.setattr(wapi.httpx, "post", down)
    ok, info, code = wapi._post({})
    assert not ok and code is None and "ConnectTimeout" in info
