"""Query counts must not grow with the number of riders in a campaign.

Every query is a round trip from the server to the database (tens of milliseconds between the hosting and
database regions), so a list that runs a few queries per rider gets slow as campaigns grow. These screens
load their rows in batches; this test fails if one of them goes back to loading row by row."""
import uuid
from datetime import timedelta

import pytest
from sqlalchemy import event

from app.core.config import settings
from app.services.campaign_service import today_ist
from tests.test_crud import make_admin, rider_payload

API = "/api/v1"


@pytest.fixture(autouse=True)
def uploads_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))


def _add_rider(client, admin, cid):
    body = rider_payload(status="APPROVED", upi_id=f"{uuid.uuid4().hex[:6]}@upi")
    rider = client.post(f"{API}/admin/riders", json=body, headers=admin).json()
    token = client.post(f"{API}/auth/login", json={"phone": body["mobile_number"], "password": "riderPass1"}).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    assert client.post(f"{API}/campaigns/{cid}/riders", json={"rider_id": rider["id"]}, headers=admin).status_code == 200
    for slot in ("MORNING", "EVENING"):
        client.post(f"{API}/riders/me/campaigns/{cid}/activity", data={"slot": slot},
                    files={"photo": ("p.jpg", b"\xff\xd8\xff" + uuid.uuid4().bytes, "image/jpeg")}, headers=headers)


def _queries(client, db_session, path, headers):
    engine = db_session.get_bind()
    count = {"n": 0}

    def on_exec(*_a, **_k):
        count["n"] += 1

    event.listen(engine, "before_cursor_execute", on_exec)
    try:
        assert client.get(f"{API}{path}", headers=headers).status_code == 200
    finally:
        event.remove(engine, "before_cursor_execute", on_exec)
    return count["n"]


def test_campaign_screens_do_not_query_per_rider(client, db_session):
    admin, _ = make_admin(client, db_session)
    brand = client.post(f"{API}/brands", json={"name": f"Budget Brand {uuid.uuid4().hex[:5]}"}, headers=admin).json()
    start = today_ist()
    cid = client.post(f"{API}/campaigns", headers=admin, json={
        "name": "Budget Campaign", "brand_id": brand["id"], "start_date": start.isoformat(),
        "end_date": (start + timedelta(days=9)).isoformat(), "total_slots": 10, "daily_rate": 100, "visibility": "PUBLIC"}).json()["id"]
    paths = [f"/campaigns/{cid}/riders", f"/campaigns/{cid}/photos?status=ALL", f"/campaigns/{cid}/payouts"]

    for _ in range(2):
        _add_rider(client, admin, cid)
    few = {p: _queries(client, db_session, p, admin) for p in paths}
    for _ in range(4):
        _add_rider(client, admin, cid)
    many = {p: _queries(client, db_session, p, admin) for p in paths}

    assert many == few, f"queries grew with riders: {few} -> {many}"
