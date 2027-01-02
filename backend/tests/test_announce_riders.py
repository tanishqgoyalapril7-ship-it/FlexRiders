"""Dashboard → Send to all riders: one in-app notification per rider, super admin only."""
from app.core.security import UserRole
from app.models.all_models import AuditLog, Notification, Rider
from tests.test_crud import login, make_admin, rider_payload

API = "/api/v1"
URL = f"{API}/admin/system/announce-riders"
LINK = "https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv"


def _rider(client, admin, status, name="Ravi Kumar"):
    payload = rider_payload(status=status, full_name=name)
    rider = client.post(f"{API}/admin/riders", json=payload, headers=admin).json()
    return rider, payload["mobile_number"]


def test_send_to_all_riders(client, db_session):
    admin, _ = make_admin(client, db_session)
    approved, phone = _rider(client, admin, "APPROVED", "Ravi Kumar")
    rejected, _ = _rider(client, admin, "PENDING", "Aman Verma")
    rej = client.patch(f"{API}/admin/riders/{rejected['id']}/reject", json={"status": "REJECTED", "reason": "test"}, headers=admin)
    assert rej.status_code == 200, rej.text
    archived, _ = _rider(client, admin, "APPROVED", "Sunil Yadav")
    client.post(f"{API}/admin/riders/{archived['id']}/archive", json={"reason": "test"}, headers=admin)

    # Preview counts without sending. Other tests share this database, so compare with the real recipients.
    preview = client.post(URL, json={"preview": True}, headers=admin).json()
    assert preview["sent"] == 0 and preview["recipients"] >= 1
    before = db_session.query(Notification).filter(Notification.category == "ANNOUNCEMENT").count()

    res = client.post(URL, json={"title": "Join our WhatsApp community", "message": "Namaste {name}! Join: " + LINK}, headers=admin)
    assert res.status_code == 200, res.text
    assert res.json()["sent"] == preview["recipients"]
    assert db_session.query(Notification).filter(Notification.category == "ANNOUNCEMENT").count() == before + preview["recipients"]

    db_session.expire_all()
    def mine(rider):
        user_id = db_session.get(Rider, rider["id"]).user_id
        return db_session.query(Notification).filter(Notification.user_id == user_id, Notification.category == "ANNOUNCEMENT").all()
    got = mine(approved)
    assert len(got) == 1 and got[0].message == "Namaste Ravi! Join: " + LINK
    assert mine(rejected) == [] and mine(archived) == []  # Rejected and archived riders are left out by default
    assert db_session.query(AuditLog).filter(AuditLog.action == "RIDER_ANNOUNCEMENT_SENT").count() >= 1

    # The rider sees it in their own notifications.
    token = login(client, phone).json()["access_token"]
    seen = client.get(f"{API}/notifications", headers={"Authorization": f"Bearer {token}"}).json()
    assert any(n["category"] == "ANNOUNCEMENT" and LINK in n["message"] for n in seen)

    # Only the chosen statuses.
    only_rejected = client.post(URL, json={"preview": True, "statuses": ["REJECTED"]}, headers=admin).json()
    assert only_rejected["recipients"] >= 1


def test_validation_and_roles(client, db_session):
    admin, _ = make_admin(client, db_session)
    plain, _ = make_admin(client, db_session, role=UserRole.ADMIN)
    assert client.post(URL, json={"title": "", "message": "x"}, headers=admin).status_code == 400
    assert client.post(URL, json={"title": "t", "message": "x" * 601}, headers=admin).status_code == 400
    assert client.post(URL, json={"preview": True, "statuses": ["NOPE"]}, headers=admin).status_code == 400
    assert client.post(URL, json={"title": "t", "message": "m"}, headers=plain).status_code == 403
    assert client.post(URL, json={"title": "t", "message": "m"}).status_code == 401
