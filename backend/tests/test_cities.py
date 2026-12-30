"""Cities: the admin city switcher (X-City-Id) filters admin lists and the dashboard, new records take the selected
city (or the city their own text names), and cities can be added, renamed, marked Coming soon and removed when unused."""
import uuid
from datetime import timedelta

import pytest

from app.core.config import settings
from app.models.all_models import Brand, City, Rider
from app.services import city_service as cs
from app.services.campaign_service import today_ist
from tests.test_crud import make_admin, rider_payload

API = "/api/v1"
C = f"{API}/admin/cities"


@pytest.fixture(autouse=True)
def uploads_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))


@pytest.fixture
def admin(client, db_session):
    return make_admin(client, db_session)[0]


def _name(prefix):
    return f"{prefix}{uuid.uuid4().hex[:6]}"


def _city(client, admin, name, status="LIVE"):
    res = client.post(C, json={"name": name, "state": "Haryana", "status": status}, headers=admin)
    assert res.status_code == 200, res.text
    return res.json()


def _in(admin, city_id):
    return {**admin, "X-City-Id": str(city_id)}


def _campaign(client, headers, brand_id):
    start = today_ist() + timedelta(days=2)
    body = {"name": f"City Campaign {uuid.uuid4().hex[:5]}", "brand_id": brand_id, "start_date": start.isoformat(),
            "end_date": (start + timedelta(days=4)).isoformat(), "total_slots": 2, "daily_rate": 10}
    res = client.post(f"{API}/campaigns", json=body, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_city_switcher_filters_lists_and_dashboard(client, db_session, admin):
    a = _city(client, admin, _name("Alpha"))
    b = _city(client, admin, _name("Beta"), status="COMING_SOON")

    # Created while a city is selected → that city.
    rider_a = client.post(f"{API}/admin/riders", json=rider_payload(full_name="Rider A"), headers=_in(admin, a["id"])).json()
    rider_b = client.post(f"{API}/admin/riders", json=rider_payload(full_name="Rider B"), headers=_in(admin, b["id"])).json()
    assert rider_a["city_id"] == a["id"] and rider_b["city_id"] == b["id"]
    brand_a = client.post(f"{API}/brands", json={"name": _name("Brand A ")}, headers=_in(admin, a["id"])).json()
    assert brand_a["city_id"] == a["id"]
    # A campaign created with no city selected takes its brand's city.
    camp_a = _campaign(client, admin, brand_a["id"])
    assert camp_a["city_id"] == a["id"]

    ids = lambda rows: {r["id"] for r in rows}
    riders_in_a = client.get(f"{API}/admin/riders", headers=_in(admin, a["id"])).json()
    assert rider_a["id"] in ids(riders_in_a) and rider_b["id"] not in ids(riders_in_a)
    all_riders = client.get(f"{API}/admin/riders", headers=admin).json()
    assert {rider_a["id"], rider_b["id"]} <= ids(all_riders)
    assert brand_a["id"] not in ids(client.get(f"{API}/brands", headers=_in(admin, b["id"])).json())
    assert camp_a["id"] in ids(client.get(f"{API}/campaigns", headers=_in(admin, a["id"])).json())
    assert camp_a["id"] not in ids(client.get(f"{API}/campaigns", headers=_in(admin, b["id"])).json())

    # Dashboard figures follow the city.
    ops_b = client.get(f"{API}/reports/operations", headers=_in(admin, b["id"])).json()
    assert ops_b["kpis"]["total_riders"] == 1 and camp_a["id"] not in {c["id"] for c in ops_b["campaigns"]}
    ops_a = client.get(f"{API}/reports/operations", headers=_in(admin, a["id"])).json()
    assert ops_a["kpis"]["total_riders"] == 1
    assert client.get(f"{API}/reports/dashboard", headers=_in(admin, a["id"])).json()["stats"]["total_riders"] == 1

    # "No city" shows only records without one; unknown header values mean all cities.
    none_ids = ids(client.get(f"{API}/admin/riders", headers={**admin, "X-City-Id": "none"}).json())
    assert rider_a["id"] not in none_ids
    assert rider_a["id"] in ids(client.get(f"{API}/admin/riders", headers={**admin, "X-City-Id": "drop table"}).json())

    # Counts per city.
    listing = client.get(C, headers=admin).json()
    row = next(c for c in listing["cities"] if c["id"] == a["id"])
    assert (row["riders"], row["brands"], row["campaigns"]) == (1, 1, 1)


def test_move_rename_coming_soon_and_remove(client, db_session, admin):
    a = _city(client, admin, _name("Gamma"))
    b = _city(client, admin, _name("Delta"))
    rider = client.post(f"{API}/admin/riders", json=rider_payload(), headers=_in(admin, a["id"])).json()

    moved = client.put(f"{C}/assign", json={"kind": "rider", "id": rider["id"], "city_id": b["id"]}, headers=admin)
    assert moved.status_code == 200 and moved.json()["city"] == b["name"]
    assert db_session.get(Rider, rider["id"]).city_id == b["id"]
    assert client.put(f"{C}/assign", json={"kind": "rider", "id": rider["id"], "city_id": 999999}, headers=admin).status_code == 400

    # A city in use can't be removed; an empty one can.
    blocked = client.delete(f"{C}/{b['id']}", headers=admin)
    assert blocked.status_code == 400 and "1 riders" in blocked.json()["detail"]
    assert client.delete(f"{C}/{a['id']}", headers=admin).status_code == 200

    new_name = _name("Epsilon")
    upd = client.put(f"{C}/{b['id']}", json={"name": new_name, "status": "COMING_SOON"}, headers=admin).json()
    assert upd["name"] == new_name and upd["status"] == "COMING_SOON"
    assert client.post(C, json={"name": new_name.upper()}, headers=admin).status_code == 400  # Same name, any case


def test_new_records_take_the_city_named_in_their_text(client, db_session, admin):
    name = _name("Zeta")
    city = _city(client, admin, name)
    # A rider registering from the app (no admin city) with that city typed, in another case and with punctuation.
    rider = client.post(f"{API}/admin/riders", json=rider_payload(primary_city=f"  {name.upper()}, Haryana"), headers=admin).json()
    assert rider["city_id"] == city["id"]
    brand = Brand(name=_name("Addr Brand "), code=_name("ab_"), address=f"Plot 4, Sector 9, {name}", is_active=True)
    db_session.add(brand)
    db_session.commit()
    assert brand.city_id == city["id"]
    other = client.post(f"{API}/admin/riders", json=rider_payload(primary_city="Nowhere Town"), headers=admin).json()
    assert other["city_id"] is None


def test_aliases_match_common_spellings(db_session):
    gurugram = db_session.query(City).filter(City.name == "Gurugram").first()
    if gurugram is None:
        gurugram = City(name="Gurugram", status="LIVE")
        db_session.add(gurugram)
        db_session.commit()
    for text in ("Sector 54, Gurgaon", "gurgoan", "GURUGRAM, HR"):
        assert cs.match_city(db_session, text) == gurugram.id
    assert cs.match_city(db_session, "", None, "Sector 54") is None


def test_riders_cannot_manage_cities(client, db_session, admin):
    phone = rider_payload()["mobile_number"]
    body = rider_payload(mobile_number=phone, accept_terms=True)
    token = client.post(f"{API}/auth/register", json=body).json()["access_token"]
    rider = {"Authorization": f"Bearer {token}"}
    assert client.get(C, headers=rider).status_code == 403
    assert client.post(C, json={"name": "Hack"}, headers=rider).status_code == 403
