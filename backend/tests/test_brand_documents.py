"""Brand campaign documents: only document/image types, type set by the server, at most 20 per campaign."""
import uuid
from datetime import date, timedelta

import pytest

from app.api.v1.endpoints import customer as customer_endpoints
from app.models.campaign_models import VehicleCategory
from tests.test_crud import _phone

API = "/api/v1"


@pytest.fixture
def brand_campaign(client):
    signup = client.post(
        f"{API}/customer/auth/signup",
        headers={"X-Forwarded-For": f"203.0.113.{uuid.uuid4().int % 250 + 1}"},
        json={"full_name": "Doc Brand", "company_name": f"Doc Co {uuid.uuid4().hex[:6]}", "mobile_number": _phone(),
              "password": "Password123", "accept_terms": True},
    )
    assert signup.status_code == 200, signup.text
    headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}
    today = date.today()
    draft = client.post(f"{API}/customer/campaigns", headers=headers, json={
        "name": "Brief Upload Check", "campaign_type": "Product Promotion", "campaign_objective": "Awareness",
        "locations": [{"city": "Gurugram", "area": "Cyber City", "address": "DLF Phase 2", "riders_count": 2}],
        "start_date": (today + timedelta(days=5)).isoformat(), "end_date": (today + timedelta(days=10)).isoformat(),
        "daily_start_time": "10:00 AM", "daily_end_time": "06:00 PM", "total_riders": 2,
        "rider_requirements": {"vehicle_type": VehicleCategory.TWO_WHEELER, "driving_license_required": False, "experience": "1_YEAR", "languages": ["Hindi"]},
        "budget_type": "PER_DAY", "expected_rider_rate": 500, "estimated_budget": 10000, "instructions": "", "submit": False,
    })
    assert draft.status_code == 200, draft.text
    return headers, draft.json()["id"]


def _upload(client, headers, cid, name, body=b"%PDF-1.4 brief", declared="application/pdf"):
    return client.post(f"{API}/customer/campaigns/{cid}/documents", headers=headers, files={"file": (name, body, declared)})


def test_pdf_brief_is_accepted_with_server_chosen_type(client, brand_campaign):
    headers, cid = brand_campaign
    res = _upload(client, headers, cid, "brief.pdf", declared="text/html")  # the client's claim is ignored
    assert res.status_code == 200, res.text
    assert res.json()["mime_type"] == "application/pdf"


@pytest.mark.parametrize("name", ["page.html", "logo.svg", "run.js", "noextension", "archive.zip"])
def test_web_pages_scripts_and_unknown_types_are_refused(client, brand_campaign, name):
    headers, cid = brand_campaign
    assert _upload(client, headers, cid, name, b"<script>alert(1)</script>", "text/html").status_code == 400


def test_document_count_is_capped(client, brand_campaign, monkeypatch):
    monkeypatch.setattr(customer_endpoints, "MAX_CAMPAIGN_DOCUMENTS", 2)
    headers, cid = brand_campaign
    assert _upload(client, headers, cid, "a.pdf").status_code == 200
    assert _upload(client, headers, cid, "b.pdf").status_code == 200
    assert _upload(client, headers, cid, "c.pdf").status_code == 400
