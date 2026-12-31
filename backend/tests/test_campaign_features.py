"""Campaign Features & Tracking Configuration: per-campaign switches, enforced by the server."""
import uuid
from datetime import datetime, timedelta

import pytest

from app.core.config import settings
from app.services.campaign_service import today_ist
from tests.test_crud import make_admin, rider_payload

API = "/api/v1"


@pytest.fixture(autouse=True)
def uploads_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))


def _campaign(client, admin, brand_id, name="Feature test"):
    start = today_ist()
    return client.post(
        f"{API}/campaigns",
        json={"name": name, "brand_id": brand_id, "start_date": start.isoformat(),
              "end_date": (start + timedelta(days=9)).isoformat(), "total_slots": 2, "daily_rate": 10, "visibility": "PUBLIC"},
        headers=admin,
    ).json()["id"]


def _rider(client, admin, cid):
    body = rider_payload(status="APPROVED", upi_id=f"r{uuid.uuid4().hex[:6]}@upi")
    rider = client.post(f"{API}/admin/riders", json=body, headers=admin).json()
    token = client.post(f"{API}/auth/login", json={"phone": body["mobile_number"], "password": "riderPass1"}).json()["access_token"]
    assert client.post(f"{API}/campaigns/{cid}/riders", json={"rider_id": rider["id"]}, headers=admin).status_code == 200
    return {"Authorization": f"Bearer {token}"}, rider


def _setup(client, db_session):
    admin, _ = make_admin(client, db_session)
    brand = client.post(f"{API}/brands", json={"name": f"Feature Brand {uuid.uuid4().hex[:5]}"}, headers=admin).json()
    cid = _campaign(client, admin, brand["id"])
    headers, rider = _rider(client, admin, cid)
    return admin, brand, cid, headers, rider


def _upload(client, headers, cid, slot, data=None):
    return client.post(
        f"{API}/riders/me/campaigns/{cid}/activity",
        files={"photo": ("p.jpg", b"\xff\xd8\xff" + uuid.uuid4().bytes, "image/jpeg")},
        data={"slot": slot, **(data or {})},
        headers=headers,
    )


def _save(client, admin, cid, features=None, slots=("MORNING", "EVENING", "NIGHT"), windows=None, interval=None):
    body = {"features": features or {}, "photo_slots": list(slots)}
    if windows is not None:
        body["photo_slot_windows"] = windows
    if interval is not None:
        body["tracking_interval_sec"] = interval
    return client.put(f"{API}/campaigns/{cid}/features", json=body, headers=admin)


def test_defaults_match_todays_behaviour(client, db_session):
    admin, _, cid, headers, _ = _setup(client, db_session)
    cfg = client.get(f"{API}/campaigns/{cid}/features", headers=admin).json()
    assert cfg["configured"] is False
    assert [s["slot"] for s in cfg["photo_slots"] if s["enabled"]] == ["MORNING", "EVENING", "NIGHT"]
    flags = {f["key"]: f["enabled"] for g in cfg["groups"] for f in g["features"]}
    assert flags["camera_only"] and flags["admin_approval"] and flags["route_tracking"] and flags["brand_rider_name"]
    assert not flags["photo_location"] and not flags["brand_vehicle_number"]
    progress = client.get(f"{API}/riders/me/campaigns/{cid}", headers=headers).json()["progress"]
    assert progress["features"]["photo_slots"] == ["MORNING", "EVENING", "NIGHT"]


def test_each_campaign_has_its_own_configuration(client, db_session):
    admin, brand, cid, headers, _ = _setup(client, db_session)
    other = _campaign(client, admin, brand["id"], "Other campaign")
    r = _save(client, admin, cid, {"route_tracking": False}, ("MORNING", "AFTERNOON"),
              {"MORNING": ["06:00", "11:00"], "AFTERNOON": ["11:00", "15:00"]})
    assert r.status_code == 200, r.text
    assert r.json()["configured"] is True and r.json()["summary"]["route_tracking"] == "Off"
    untouched = client.get(f"{API}/campaigns/{other}/features", headers=admin).json()
    assert untouched["configured"] is False
    assert {f["key"]: f["enabled"] for g in untouched["groups"] for f in g["features"]}["route_tracking"] is True


def test_chosen_slots_decide_the_day(client, db_session):
    admin, _, cid, headers, _ = _setup(client, db_session)
    assert _save(client, admin, cid, slots=("MORNING", "AFTERNOON"),
                 windows={"MORNING": ["06:00", "11:00"], "AFTERNOON": ["11:00", "15:00"]}).status_code == 200
    bad = _upload(client, headers, cid, "NIGHT")
    assert bad.status_code == 400 and "Morning or Afternoon" in bad.json()["detail"]
    assert _upload(client, headers, cid, "MORNING").status_code == 200
    r = _upload(client, headers, cid, "AFTERNOON")
    assert r.status_code == 200 and r.json()["photos_required"] == 2
    assert [s["slot"] for s in r.json()["slots"]] == ["MORNING", "AFTERNOON"]
    for p in client.get(f"{API}/campaigns/{cid}/photos?status=PENDING", headers=admin).json():
        assert client.post(f"{API}/campaigns/{cid}/photos/{p['id']}/approve", headers=admin).status_code == 200
    progress = client.get(f"{API}/riders/me/campaigns/{cid}", headers=headers).json()["progress"]
    assert progress["completed_days"] == 1 and progress["earned"] == 10


def test_no_admin_approval_approves_on_upload(client, db_session):
    admin, _, cid, headers, _ = _setup(client, db_session)
    assert _save(client, admin, cid, {"admin_approval": False}, ("MORNING",)).status_code == 200
    r = _upload(client, headers, cid, "MORNING")
    assert r.status_code == 200 and r.json()["status"] == "COMPLETED"
    assert client.get(f"{API}/campaigns/{cid}/photos?status=PENDING", headers=admin).json() == []
    assert client.get(f"{API}/riders/me/campaigns/{cid}", headers=headers).json()["progress"]["earned"] == 10


def test_photo_location_is_stored_only_when_on(client, db_session):
    from app.models.campaign_models import CampaignActivityPhoto

    admin, _, cid, headers, _ = _setup(client, db_session)
    where = {"latitude": "28.4595", "longitude": "77.0266", "accuracy": "12", "captured_at": "2026-12-31T05:00:00Z"}
    _upload(client, headers, cid, "MORNING", where)
    first = db_session.query(CampaignActivityPhoto).filter_by(campaign_id=cid).one()
    assert first.latitude is None  # Off by default: nothing stored
    assert _save(client, admin, cid, {"photo_location": True}).status_code == 200
    _upload(client, headers, cid, "EVENING", where)
    db_session.expire_all()
    second = db_session.query(CampaignActivityPhoto).filter_by(campaign_id=cid, slot="EVENING").one()
    assert (second.latitude, second.longitude) == (28.4595, 77.0266)
    assert second.captured_at == datetime(2026, 12, 31, 5, 0)


def test_route_tracking_off_refuses_points(client, db_session):
    admin, _, cid, headers, _ = _setup(client, db_session)
    point = {"latitude": 28.45, "longitude": 77.02, "accuracy": 10, "recorded_at": datetime.utcnow().isoformat() + "Z"}
    assert _save(client, admin, cid, {"route_tracking": False}).status_code == 200
    r = client.post(f"{API}/riders/me/campaigns/{cid}/route-points", json={"points": [point]}, headers=headers)
    assert r.status_code == 400 and "off for this campaign" in r.json()["detail"]


def test_validation(client, db_session):
    admin, _, cid, _, _ = _setup(client, db_session)
    assert _save(client, admin, cid, slots=()).status_code == 400
    assert _save(client, admin, cid, {"teleport": True}).status_code == 400
    assert _save(client, admin, cid, slots=("MORNING", "LUNCH")).status_code == 400
    assert _save(client, admin, cid, interval=7).status_code == 400
    overlap = _save(client, admin, cid, slots=("MORNING", "AFTERNOON"),
                    windows={"MORNING": ["06:00", "12:00"], "AFTERNOON": ["11:00", "15:00"]})
    assert overlap.status_code == 400 and "overlap" in overlap.json()["detail"]
    # Dependent switches: brand photo location needs photo location.
    r = _save(client, admin, cid, {"brand_photo_location": True})
    flags = {f["key"]: f["enabled"] for g in r.json()["groups"] for f in g["features"]}
    assert flags["brand_photo_location"] is False


def test_reset_and_audit(client, db_session):
    from app.models.all_models import AuditLog

    admin, _, cid, _, _ = _setup(client, db_session)
    _save(client, admin, cid, {"route_tracking": False})
    r = client.delete(f"{API}/campaigns/{cid}/features", headers=admin)
    assert r.status_code == 200 and r.json()["configured"] is False
    actions = [a.action for a in db_session.query(AuditLog).filter(AuditLog.target_id == str(cid)).all()]
    assert "CAMPAIGN_FEATURES_UPDATED" in actions and "CAMPAIGN_FEATURES_RESET" in actions


def test_brand_sees_only_what_the_campaign_shares(client, db_session):
    from tests.test_geo_targeting import brand_login

    admin, _ = make_admin(client, db_session)
    brand = brand_login(client, f"Shown Brand {uuid.uuid4().hex[:4]}")
    brand_id = client.get(f"{API}/customer/profile", headers=brand).json()["brand_id"]
    cid = _campaign(client, admin, brand_id)
    headers, rider = _rider(client, admin, cid)
    _upload(client, headers, cid, "MORNING", {"latitude": "28.1", "longitude": "77.1"})
    for p in client.get(f"{API}/campaigns/{cid}/photos?status=PENDING", headers=admin).json():
        client.post(f"{API}/campaigns/{cid}/photos/{p['id']}/approve", headers=admin)
    today = today_ist().isoformat()

    # Defaults: name and rider ID, approved photos with time; no vehicle details, never a mobile number.
    row = client.get(f"{API}/customer/campaigns/{cid}/riders", headers=brand).json()["riders"][0]
    assert row["name"] == rider["full_name"] and row["rider_id"] and row["vehicle_number"] is None
    assert "mobile_number" not in row and row["approved_photos"] == 1
    photo = client.get(f"{API}/customer/campaigns/{cid}/photos?date={today}", headers=brand).json()["photos"][0]
    assert photo["uploaded_at"] and photo["location"] is None

    # Hide names and activity, share vehicle numbers: only this campaign's brand view changes.
    assert _save(client, admin, cid, {"brand_rider_name": False, "brand_rider_id": False, "brand_rider_activity": False,
                                      "brand_vehicle_number": True, "brand_photo_time": False}).status_code == 200
    data = client.get(f"{API}/customer/campaigns/{cid}/riders", headers=brand).json()
    row = data["riders"][0]
    assert row["name"] == "Rider 1" and row["rider_id"] is None and "approved_photos" not in row
    assert row["vehicle_number"] == rider.get("vehicle_number") and data["brand_view"]["brand_rider_name"] is False
    photo = client.get(f"{API}/customer/campaigns/{cid}/photos?date={today}", headers=brand).json()["photos"][0]
    assert photo["rider_name"] == "Rider" and photo["uploaded_at"] is None

    # Photos and routes off: the brand gets none.
    assert _save(client, admin, cid, {"brand_photos": False, "brand_daily_report": False, "brand_routes": False}).status_code == 200
    assert client.get(f"{API}/customer/campaigns/{cid}/photos?date={today}", headers=brand).json()["photos"] == []
    assert client.get(f"{API}/customer/campaigns/{cid}/photos", headers=brand).json()["days"] == []
    assert client.get(f"{API}/customer/campaigns/{cid}/map", headers=brand).json()["route_dates"] == []


def test_riders_cannot_change_features(client, db_session):
    _, _, cid, headers, _ = _setup(client, db_session)
    assert client.put(f"{API}/campaigns/{cid}/features", json={"features": {}, "photo_slots": ["MORNING"]}, headers=headers).status_code in (401, 403)
    assert client.get(f"{API}/campaigns/{cid}/features", headers=headers).status_code in (401, 403)


def test_catalog_for_the_create_form(client, db_session):
    admin, _ = make_admin(client, db_session)
    cat = client.get(f"{API}/campaigns/feature-catalog", headers=admin)
    assert cat.status_code == 200, cat.text
    body = cat.json()
    assert body["campaign_id"] is None and body["configured"] is False
    assert [s["slot"] for s in body["photo_slots"] if s["enabled"]] == ["MORNING", "EVENING", "NIGHT"]


def test_packages_are_worked_out_from_the_switches(client, db_session):
    from app.services import feature_service as fsvc

    admin, _, cid, _, _ = _setup(client, db_session)
    cfg = client.get(f"{API}/campaigns/{cid}/features", headers=admin).json()
    assert cfg["package"] == "DEFAULT" and [p["key"] for p in cfg["packages"]] == ["BASIC", "STANDARD", "PREMIUM"]
    for pkg in fsvc.PACKAGES:
        flags = {k: (k in pkg["brand"]) for k in fsvc.CATALOG if k.startswith("brand_")}
        flags.update({k: True for k in pkg["needs"]})
        flags.update({k: False for k in pkg["off"]})
        r = _save(client, admin, cid, flags)
        assert r.status_code == 200 and r.json()["package"] == pkg["key"], (pkg["key"], r.json()["package"])
        assert r.json()["summary"]["package"] == pkg["label"]
        # Basic is photos only: no route tracking; Standard and Premium track again.
        assert r.json()["groups"] and _flag(r.json(), "route_tracking") is (pkg["key"] != "BASIC")
    r = _save(client, admin, cid, {"brand_vehicle_number": False})  # Premium minus one box
    assert r.json()["package"] == "CUSTOM"


def test_public_link_follows_brand_photos(client, db_session):
    admin, _, cid, headers, _ = _setup(client, db_session)
    _upload(client, headers, cid, "MORNING")
    for p in client.get(f"{API}/campaigns/{cid}/photos?status=PENDING", headers=admin).json():
        client.post(f"{API}/campaigns/{cid}/photos/{p['id']}/approve", headers=admin)
    slug = client.post(f"{API}/campaigns/{cid}/share", json={"enabled": True}, headers=admin).json()
    slug = slug.get("public_slug") or slug.get("slug")
    assert client.get(f"{API}/public/campaigns/{slug}").json()["approved_photos"]["total"] == 1
    _save(client, admin, cid, {"brand_photos": False})
    page = client.get(f"{API}/public/campaigns/{slug}").json()
    assert page["approved_photos"]["total"] == 0 and page["approved_photos"]["items"] == []
    assert client.get(f"{API}/public/campaigns/{slug}/photos").json()["items"] == []


def _flag(cfg, key):
    return next(f["enabled"] for g in cfg["groups"] for f in g["features"] if f["key"] == key)
