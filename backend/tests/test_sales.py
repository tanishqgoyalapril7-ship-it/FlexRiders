"""AI sales command centre: admin-only access, lead import, the Brand Support Agent's pricing guard and
escalation, knowledge-base price blocking, briefs without prices, and the scheduled-job endpoints."""
import json
from types import SimpleNamespace

import pytest

from app.core.config import settings
from app.services import sales_agent_service as agent
from tests.test_crud import make_admin

API = "/api/v1"
ADM = f"{API}/admin/sales"
JOB = f"{API}/internal/sales"


class FakeClient:
    """Stands in for anthropic.Anthropic: returns a fixed structured-output reply and records the request."""

    def __init__(self, reply: dict, stop_reason="end_turn"):
        self.reply, self.stop_reason, self.calls = reply, stop_reason, []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(stop_reason=self.stop_reason, content=[SimpleNamespace(type="text", text=json.dumps(self.reply))])


def model_says(monkeypatch, **reply):
    base = {"intent": "General enquiry", "confidence": 0.9, "reply": "Hi!", "escalate": False, "escalateReason": "", "summary": "", "requirements": {}}
    fake = FakeClient({**base, **reply})
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(agent, "_client", lambda: fake)
    return fake


@pytest.fixture
def admin(client, db_session):
    return make_admin(client, db_session)[0]


def seed(client, admin, **extra):
    lead = {"id": f"BL-T{abs(hash(json.dumps(extra, sort_keys=True))) % 10**6}", "name": "Test Gym", "category": "Gym", "area": "Sector 56",
            "phone": "9876500001", "stage": "WhatsApp Sent", "score": 74, "tier": "High", **extra}
    r = client.post(f"{ADM}/import", json={"leads": [lead]}, headers=admin)
    assert r.status_code == 200
    return lead["id"]


def test_admin_login_required(client):
    assert client.get(f"{ADM}/overview").status_code == 401
    assert client.post(f"{ADM}/import", json={"leads": []}).status_code == 401


def test_import_is_idempotent_and_overview_lists_leads(client, admin):
    lead_id = seed(client, admin, phone="9876500002")
    again = client.post(f"{ADM}/import", json={"leads": [{"id": lead_id, "name": "Changed"}]}, headers=admin).json()
    assert again["created"] == 0
    data = client.get(f"{ADM}/overview", headers=admin).json()
    lead = next(l for l in data["leads"] if l["id"] == lead_id)
    assert lead["name"] == "Test Gym" and lead["stage"] == "WhatsApp Sent"
    assert "knowledge" in data and data["knowledge"]["entries"]


@pytest.mark.parametrize("bad_reply", [
    "Sure! 10 riders for 1 month is Rs 12,000.",
    "Our package is 1200 per rider.",
    "We can give you a discount of 10% this week.",
    "₹15,000 for 10 autos.",
])
def test_pricing_guard_replaces_any_price_and_escalates(client, admin, monkeypatch, bad_reply):
    lead_id = seed(client, admin, phone="9876500003", name=f"Guard {len(bad_reply)}")
    model_says(monkeypatch, intent="General enquiry", reply=bad_reply)
    r = client.post(f"{ADM}/convos", json={"leadId": lead_id, "channel": "WhatsApp", "text": "What is the price for 10 bikes?"}, headers=admin).json()
    convo = r["convo"]
    assert r["aiError"] is None
    assert convo["draft"]["blocked"] is True
    assert not agent.contains_price(convo["draft"]["text"])
    assert "team personally handles all pricing" in convo["draft"]["text"]
    assert convo["status"] == "Needs human" and "Pricing" in convo["escalation"]["reason"]


def test_hinglish_pricing_question_gets_hinglish_handover(client, admin, monkeypatch):
    lead_id = seed(client, admin, phone="9876500004", name="Hinglish Cafe")
    model_says(monkeypatch, reply="10 riders ka 12,000 per month hai")
    convo = client.post(f"{ADM}/convos", json={"leadId": lead_id, "text": "Bhai kitna lagega 10 bikes ka?"}, headers=admin).json()["convo"]
    assert convo["draft"]["text"].startswith("Interest dikhane ke liye shukriya")


def test_safe_faq_reply_is_kept_and_not_escalated(client, admin, monkeypatch):
    lead_id = seed(client, admin, phone="9876500005", name="FAQ Salon", stage="Ready for Outreach")
    fake = model_says(monkeypatch, intent="Wants information", reply="Riders send morning, evening and night photos every day.",
                      requirements={"areas": "Sector 56"})
    convo = client.post(f"{ADM}/convos", json={"leadId": lead_id, "text": "How do you prove it works?"}, headers=admin).json()["convo"]
    assert convo["draft"]["blocked"] is False and convo["status"] == "Open"
    assert convo["requirements"]["areas"] == "Sector 56"
    # The prompt the model saw has no price anywhere
    call = fake.calls[0]
    assert not agent.contains_price(call["system"]) and not agent.contains_price(call["messages"][0]["content"])
    assert call["fallbacks"] == "default" and call["output_config"]["effort"] == "low"
    lead = next(l for l in client.get(f"{ADM}/overview", headers=admin).json()["leads"] if l["id"] == lead_id)
    assert lead["stage"] == "Replied"


def test_interested_intent_escalates_and_moves_lead(client, admin, monkeypatch):
    lead_id = seed(client, admin, phone="9876500006", name="Keen Realty")
    model_says(monkeypatch, intent="Wants a meeting", reply="Happy to set up a call! What time suits you?")
    convo = client.post(f"{ADM}/convos", json={"leadId": lead_id, "text": "Can we meet tomorrow?"}, headers=admin).json()["convo"]
    assert convo["status"] == "Needs human"
    lead = next(l for l in client.get(f"{ADM}/overview", headers=admin).json()["leads"] if l["id"] == lead_id)
    assert lead["stage"] == "Interested"


def test_without_api_key_the_message_is_saved_and_admin_is_told(client, admin, monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    lead_id = seed(client, admin, phone="9876500007", name="No Key Bakery")
    r = client.post(f"{ADM}/convos", json={"leadId": lead_id, "text": "Hello"}, headers=admin).json()
    assert "ANTHROPIC_API_KEY" in r["aiError"]
    assert r["convo"]["messages"][0]["text"] == "Hello" and r["convo"]["draft"] is None


def test_paused_conversation_is_never_drafted(client, admin, monkeypatch):
    lead_id = seed(client, admin, phone="9876500008", name="Paused Co")
    fake = model_says(monkeypatch, reply="Hi")
    convo = client.post(f"{ADM}/convos", json={"leadId": lead_id, "text": "Hi"}, headers=admin).json()["convo"]
    client.patch(f"{ADM}/convos/{convo['id']}", json={"aiPaused": True}, headers=admin)
    before = len(fake.calls)
    client.post(f"{ADM}/convos/{convo['id']}/brand-message", json={"text": "Price?"}, headers=admin)
    assert len(fake.calls) == before
    assert client.post(f"{ADM}/convos/{convo['id']}/draft", json={}, headers=admin).status_code == 400


def test_knowledge_base_refuses_prices_and_versions_saves(client, admin):
    bad = client.put(f"{ADM}/knowledge", json={"intro": "Hi", "entries": [{"q": "Price?", "a": "Rs 1200 per rider"}]}, headers=admin)
    assert bad.status_code == 400
    ok = client.put(f"{ADM}/knowledge", json={"intro": "FlexRiders intro", "entries": [{"q": "Where?", "a": "Gurugram"}]}, headers=admin).json()
    ok2 = client.put(f"{ADM}/knowledge", json={"intro": "FlexRiders intro 2", "entries": [{"q": "Where?", "a": "Gurugram"}]}, headers=admin).json()
    assert ok2["version"] == ok["version"] + 1


def test_brief_is_internal_and_has_no_price(client, admin, monkeypatch):
    lead_id = seed(client, admin, phone="9876500009", name="Brief Motors")
    model_says(monkeypatch, intent="Wants a proposal", reply="Our team will share the details.", requirements={"format": "bike", "vehicles": "20"})
    convo = client.post(f"{ADM}/convos", json={"leadId": lead_id, "text": "Send a proposal for 20 bikes"}, headers=admin).json()["convo"]
    brief = client.post(f"{ADM}/briefs", json={"convoId": convo["id"]}, headers=admin).json()
    assert brief["text"].startswith("INTERNAL DRAFT — HUMAN COMMERCIAL DISCUSSION REQUIRED")
    assert "Format: bike" in brief["text"] and "₹" not in brief["text"]


def test_lead_update_validates_stage_and_deal_value(client, admin):
    lead_id = seed(client, admin, phone="9876500010", name="Deal Shop")
    assert client.patch(f"{ADM}/leads/{lead_id}", json={"changes": {"stage": "Teleported"}}, headers=admin).status_code == 400
    won = client.patch(f"{ADM}/leads/{lead_id}", json={"changes": {"stage": "Won", "dealValue": "₹12,000"}}, headers=admin).json()
    assert won["stage"] == "Won" and won["dealValue"] == 12000


def test_scheduled_jobs_need_the_token_and_cannot_see_deal_values(client, admin, monkeypatch):
    monkeypatch.setattr(settings, "SALES_AGENT_TOKEN", "job-secret")
    assert client.get(f"{JOB}/snapshot").status_code == 401
    assert client.get(f"{JOB}/snapshot", headers={"X-Sales-Agent-Token": "wrong"}).status_code == 401
    lead_id = seed(client, admin, phone="9876500011", name="Snapshot Co")
    client.patch(f"{ADM}/leads/{lead_id}", json={"changes": {"stage": "Won", "dealValue": 9000}}, headers=admin)
    snap = client.get(f"{JOB}/snapshot", headers={"X-Sales-Agent-Token": "job-secret"}).json()
    row = next(l for l in snap["leads"] if l["id"] == lead_id)
    assert "dealValue" not in row and row["won"] is True


def test_scout_adds_new_leads_and_skips_duplicates(client, admin, monkeypatch):
    monkeypatch.setattr(settings, "SALES_AGENT_TOKEN", "job-secret")
    h = {"X-Sales-Agent-Token": "job-secret"}
    seed(client, admin, phone="9876500012", name="Existing")
    r = client.post(f"{JOB}/leads", headers=h, json={"leads": [
        {"name": "Existing again", "phone": "+91 98765 00012"},
        {"name": "Landline Only", "phone": "0124-4033899"},
        {"name": "New Cafe", "phone": "9876500013", "category": "Cafe", "area": "Sector 29", "score": 70, "tier": "High", "stage": "Won"},
        {"name": "Price Spam", "phone": "9876500014", "note": "x", "scoreWhy": "offers Rs 500 per day"},
    ]}).json()
    assert len(r["created"]) == 1 and set(r["skipped"]) == {"Existing again", "Landline Only", "Price Spam"}
    new = next(l for l in client.get(f"{ADM}/overview", headers=admin).json()["leads"] if l["id"] == r["created"][0])
    assert new["stage"] == "Ready for Outreach" and new["addedBy"] == "scout"


def test_scout_price_check_ignores_numbers_in_links(client, admin, monkeypatch):
    monkeypatch.setattr(settings, "SALES_AGENT_TOKEN", "job-secret")
    h = {"X-Sales-Agent-Token": "job-secret"}
    r = client.post(f"{JOB}/leads", headers=h, json={"leads": [
        {"name": "Facebook Dealer", "phone": "9876500021", "source": "https://www.facebook.com/people/Some-Page/100069971858213/"},
        {"name": "Salon Branch", "email": "info@salon.example", "website": "https://salons.example/sector-56-gurugram-34386/our-brands"},
        {"name": "Priced Link Note", "phone": "9876500022", "source": "https://example.com/1/", "verify": "rate 1500 per day"},
    ]}).json()
    assert len(r["created"]) == 2 and r["skipped"] == ["Priced Link Note"]

def test_report_is_saved_and_shown(client, admin, monkeypatch):
    monkeypatch.setattr(settings, "SALES_AGENT_TOKEN", "job-secret")
    r = client.put(f"{JOB}/reports/2026-12-13", headers={"X-Sales-Agent-Token": "job-secret"},
                   json={"metrics": {"messagesSent": 0}, "summary": "Nothing sent yet.", "nextActions": ["Send 15 messages"]})
    assert r.status_code == 200
    report = client.get(f"{ADM}/overview", headers=admin).json()["report"]
    assert report["date"] >= "2026-12-13" and report["summary"]
