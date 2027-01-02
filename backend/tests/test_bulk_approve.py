"""Pending Approval → Approve all: approves the listed PENDING riders in one request, like approving each one."""
from app.models.all_models import AuditLog, Notification, Rider
from tests.test_crud import make_admin, rider_payload

API = "/api/v1"


def _rider(client, admin, status):
    return client.post(f"{API}/admin/riders", json=rider_payload(status=status), headers=admin).json()


def test_approve_all_pending(client, db_session):
    admin, _ = make_admin(client, db_session)
    pending = [_rider(client, admin, "PENDING") for _ in range(3)]
    already = _rider(client, admin, "APPROVED")
    archived = _rider(client, admin, "PENDING")
    assert client.post(f"{API}/admin/riders/{archived['id']}/archive", json={"reason": "test"}, headers=admin).status_code == 200

    ids = [r["id"] for r in pending] + [already["id"], archived["id"], 999999]
    res = client.post(f"{API}/admin/riders/bulk-approve", json={"ids": ids}, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["approved"] == 3 and body["skipped"] == 3 and sorted(body["ids"]) == sorted(r["id"] for r in pending)

    db_session.expire_all()
    for r in pending:
        row = db_session.get(Rider, r["id"])
        assert row.status == "APPROVED"
        assert db_session.query(AuditLog).filter(AuditLog.action == "RIDER_APPROVED", AuditLog.target_id == row.rider_id).count() == 1
        if row.user_id:
            assert db_session.query(Notification).filter(Notification.user_id == row.user_id, Notification.title == "Registration Approved").count() == 1
    assert db_session.get(Rider, archived["id"]).status == "PENDING"  # Archived riders are left alone

    # Running it again approves nothing new.
    again = client.post(f"{API}/admin/riders/bulk-approve", json={"ids": ids}, headers=admin).json()
    assert again["approved"] == 0


def test_approve_all_limits_and_auth(client, db_session):
    admin, _ = make_admin(client, db_session)
    assert client.post(f"{API}/admin/riders/bulk-approve", json={"ids": []}, headers=admin).status_code == 400
    assert client.post(f"{API}/admin/riders/bulk-approve", json={"ids": list(range(1, 502))}, headers=admin).status_code == 400
    assert client.post(f"{API}/admin/riders/bulk-approve", json={"ids": [1]}).status_code == 401
