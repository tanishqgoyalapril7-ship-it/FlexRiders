"""The Google Play review logins can't be deleted, deactivated, suspended or reset from the admin panel."""
import uuid

import pytest

from app.models.all_models import User
from tests.test_crud import make_admin, rider_payload

API = "/api/v1"


@pytest.fixture(autouse=True)
def _clear_review_flags(db_session):
    yield
    db_session.query(User).filter(User.is_review_account.is_(True)).update({User.is_review_account: False})
    db_session.commit()


def test_review_brand_login_is_protected(client, db_session):
    admin, _ = make_admin(client, db_session)
    email = f"review{uuid.uuid4().hex[:6]}@example.com"
    signup = client.post(f"{API}/customer/auth/signup", json={
        "full_name": "Review Brand", "company_name": f"Review Brand {uuid.uuid4().hex[:4]}", "mobile_number": "9410000901",
        "email": email, "password": "reviewPass1", "accept_terms": True})
    assert signup.status_code == 200, signup.text
    user = db_session.query(User).filter(User.email == email).first()
    user.is_review_account = True
    db_session.commit()
    bid = user.brand_id

    r = client.delete(f"{API}/brands/{bid}", headers=admin)
    assert r.status_code == 409 and "Google Play review login" in r.json()["detail"]
    r = client.put(f"{API}/brands/{bid}", json={"is_active": False}, headers=admin)
    assert r.status_code == 409
    assert client.post(f"{API}/admin/system/reset", json={"scope": "brands", "confirmation": "RESET"}, headers=admin).status_code in (400, 404, 409)
    # Still there, and still signs in.
    assert client.post(f"{API}/auth/login", json={"phone": email, "password": "reviewPass1"}).status_code == 200


def test_review_rider_login_is_protected(client, db_session):
    admin, _ = make_admin(client, db_session)
    body = rider_payload(status="APPROVED")
    rider = client.post(f"{API}/admin/riders", json=body, headers=admin).json()
    user = db_session.query(User).filter(User.id == rider["user_id"]).first() if rider.get("user_id") else \
        db_session.query(User).filter(User.phone.like(f"%{body['mobile_number'][-10:]}")).first()
    user.is_review_account = True
    db_session.commit()
    rid = rider["id"]
    assert client.delete(f"{API}/admin/riders/{rid}", headers=admin).status_code == 409
    assert client.post(f"{API}/admin/riders/{rid}/archive", json={"reason": "cleanup test"}, headers=admin).status_code == 400
    assert client.patch(f"{API}/admin/riders/{rid}/suspend", json={"status": "SUSPENDED", "reason": "x"}, headers=admin).status_code == 409
    assert client.post(f"{API}/admin/riders/{rid}/reset-password", headers=admin).status_code == 409
    assert client.post(f"{API}/auth/login", json={"phone": body["mobile_number"], "password": "riderPass1"}).status_code == 200
    # An ordinary rider is not affected.
    other = client.post(f"{API}/admin/riders", json=rider_payload(status="APPROVED"), headers=admin).json()
    assert client.delete(f"{API}/admin/riders/{other['id']}", headers=admin).status_code == 200
