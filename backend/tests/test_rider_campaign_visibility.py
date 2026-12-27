"""Admin → database → rider app: which campaigns riders see, and the join → approve flow."""
import logging
import uuid
from datetime import timedelta

from app.core.config import settings
from app.services.campaign_service import today_ist
from tests.test_crud import make_admin, rider_payload

API = "/api/v1"


def _rider(client, admin, status="APPROVED"):
    body = rider_payload(status=status)
    rider = client.post(f"{API}/admin/riders", json=body, headers=admin).json()
    token = client.post(f"{API}/auth/login", json={"phone": body["mobile_number"], "password": "riderPass1"}).json()["access_token"]
    return rider, {"Authorization": f"Bearer {token}"}


def _campaign(client, admin, brand_id, start_offset=0, days=10, visibility="DRAFT", slots=2):
    start = today_ist() + timedelta(days=start_offset)
    return client.post(
        f"{API}/campaigns",
        json={"name": f"Visible {uuid.uuid4().hex[:5]}", "brand_id": brand_id, "start_date": start.isoformat(),
              "end_date": (start + timedelta(days=days - 1)).isoformat(), "total_slots": slots, "daily_rate": 10, "visibility": visibility},
        headers=admin,
    ).json()


def available_ids(client, headers):
    return {c["id"]: c for c in client.get(f"{API}/riders/me/campaigns", headers=headers).json()["available"]}


def test_draft_hidden_until_published_then_join_approve_flow(client, db_session, caplog, monkeypatch):
    admin, _ = make_admin(client, db_session)
    brand = client.post(f"{API}/brands", json={"name": f"Vis Brand {uuid.uuid4().hex[:5]}"}, headers=admin).json()
    draft = _campaign(client, admin, brand["id"], start_offset=1)  # Saved as draft, like the reported campaign
    rider, headers = _rider(client, admin)

    assert draft["id"] not in available_ids(client, headers)
    check = client.get(f"{API}/campaigns/{draft['id']}/rider-visibility", headers=admin).json()
    assert check["visible_to_riders"] is False and check["hidden_reason"].startswith("Draft")

    # Logging explains the decision when switched on.
    monkeypatch.setattr(settings, "CAMPAIGN_VISIBILITY_LOG", True)
    records = []
    handler = logging.Handler()
    handler.emit = records.append
    logging.getLogger("app.campaigns.visibility").addHandler(handler)
    available_ids(client, headers)
    logging.getLogger("app.campaigns.visibility").removeHandler(handler)
    # Drafts never leave the database for riders; the log lists what was returned and hidden per rider.
    assert any(rider["rider_id"] in r.getMessage() and str(draft["id"]) not in r.getMessage().split("returned=")[1].split("hidden=")[0] for r in records)

    # Publish → visible and joinable, whatever the rider's brand/assignment situation.
    client.post(f"{API}/campaigns/{draft['id']}/publish", headers=admin)
    listed = available_ids(client, headers)
    assert draft["id"] in listed and listed[draft["id"]]["can_join"] is True
    check = client.get(f"{API}/campaigns/{draft['id']}/rider-visibility", headers=admin).json()
    assert check["visible_to_riders"] and any(r["rider"]["id"] == rider["id"] and r["can_join"] for r in check["riders"])

    detail = client.get(f"{API}/riders/me/campaigns/{draft['id']}", headers=headers).json()
    assert detail["name"] == draft["name"] and detail["can_join"] is True
    assert client.post(f"{API}/riders/me/campaigns/{draft['id']}/join", headers=headers).status_code == 200
    mine = client.get(f"{API}/riders/me/campaigns", headers=headers).json()
    assert mine["pending_request"]["id"] == draft["id"]

    application = client.get(f"{API}/campaigns/{draft['id']}/applications", headers=admin).json()[0]
    assert client.post(f"{API}/campaigns/{draft['id']}/applications/{application['id']}/approve", headers=admin).status_code == 200
    mine = client.get(f"{API}/riders/me/campaigns", headers=headers).json()
    assert mine["active"]["id"] == draft["id"] and mine["active"]["my_status"] == "ASSIGNED"  # Starts tomorrow

    # A second upcoming campaign is still visible to the assigned rider, but they can't join it.
    other = _campaign(client, admin, brand["id"], start_offset=3, visibility="PUBLIC")
    listed = available_ids(client, headers)
    assert other["id"] in listed and listed[other["id"]]["can_join"] is False
    assert "already assigned" in listed[other["id"]]["join_blocked_reason"]
    assert client.post(f"{API}/riders/me/campaigns/{other['id']}/join", headers=headers).status_code == 400


def test_visibility_rules_for_dates_status_and_rider_state(client, db_session):
    admin, _ = make_admin(client, db_session)
    brand = client.post(f"{API}/brands", json={"name": f"Vis Brand {uuid.uuid4().hex[:5]}"}, headers=admin).json()
    upcoming = _campaign(client, admin, brand["id"], start_offset=5, visibility="PUBLIC")
    started = _campaign(client, admin, brand["id"], visibility="PUBLIC")  # Starts today: live
    ended = _campaign(client, admin, brand["id"], start_offset=2, days=3, visibility="PUBLIC")
    from app.models.campaign_models import Campaign  # Move it into the past (an ended campaign can't be published)

    row = db_session.get(Campaign, ended["id"])
    row.start_date, row.end_date = today_ist() - timedelta(days=10), today_ist() - timedelta(days=8)
    db_session.commit()
    paused = _campaign(client, admin, brand["id"], start_offset=4, visibility="PUBLIC")
    client.post(f"{API}/campaigns/{paused['id']}/pause", headers=admin)
    cancelled = _campaign(client, admin, brand["id"], visibility="PUBLIC")
    client.post(f"{API}/campaigns/{cancelled['id']}/cancel", headers=admin)

    # A rider still awaiting approval sees no campaigns at all (the list explains why), and can't open one.
    pending_rider, pending_headers = _rider(client, admin, status="PENDING")
    data = client.get(f"{API}/riders/me/campaigns", headers=pending_headers).json()
    assert data["available"] == [] and "under review" in data["approval_message"]
    res = client.get(f"{API}/riders/me/campaigns/{upcoming['id']}", headers=pending_headers)
    assert res.status_code == 404 and "under review" in res.json()["detail"]

    _, headers = _rider(client, admin)
    listed = available_ids(client, headers)
    # Only upcoming campaigns are listed: never ones that have started, ended, been paused or cancelled.
    assert set(listed) & {upcoming["id"], started["id"], ended["id"], paused["id"], cancelled["id"]} == {upcoming["id"]}
    assert listed[upcoming["id"]]["can_join"] is True  # Joining before the start date is allowed
    assert started["id"] not in listed and paused["id"] not in listed and ended["id"] not in listed
    # Nor can they be opened directly (e.g. an old link or notification).
    res = client.get(f"{API}/riders/me/campaigns/{started['id']}", headers=headers)
    assert res.status_code == 404 and "already started" in res.json()["detail"]
    assert client.get(f"{API}/riders/me/campaigns/{ended['id']}", headers=headers).status_code == 404
    assert client.post(f"{API}/riders/me/campaigns/{started['id']}/join", json={}, headers=headers).status_code == 400
    # The admin's "who can see this" check gives the same reason.
    check = client.get(f"{API}/campaigns/{started['id']}/rider-visibility", headers=admin).json()
    assert check["visible_to_riders"] is False and check["hidden_reason"].startswith("Started")


def test_guest_list_shows_upcoming_then_running_campaigns(client, db_session, monkeypatch):
    """Guests see real activity: upcoming campaigns (joinable after sign-up) first, then ones running now.
    Drafts never show, and neither do pay rates."""
    from app.api.v1.endpoints import campaigns as ep
    monkeypatch.setattr(ep, "GUEST_UPCOMING_MAX", 1000)  # Other tests leave many campaigns in the shared database
    monkeypatch.setattr(ep, "GUEST_RUNNING_MAX", 1000)
    admin, _ = make_admin(client, db_session)
    brand = client.post(f"{API}/brands", json={"name": f"Guest Brand {uuid.uuid4().hex[:5]}"}, headers=admin).json()
    upcoming = _campaign(client, admin, brand["id"], start_offset=3, visibility="PUBLIC")
    running = _campaign(client, admin, brand["id"], start_offset=-2, visibility="PUBLIC")
    draft = _campaign(client, admin, brand["id"], start_offset=3)
    listed = client.get(f"{API}/public/campaigns").json()["campaigns"]
    by_id = {c["id"]: c for c in listed}
    assert by_id[upcoming["id"]]["running"] is False
    assert by_id[running["id"]]["running"] is True
    assert draft["id"] not in by_id
    order = [c["id"] for c in listed]
    assert order.index(upcoming["id"]) < order.index(running["id"])
    assert all("daily_rate" not in c for c in listed)
