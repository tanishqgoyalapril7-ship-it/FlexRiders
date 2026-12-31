"""Rider bonuses: added by an admin on the campaign's Payouts tab, straight into the rider's wallet."""
from tests.test_campaign_features import API, _setup

PAY = "/api/v1/payments"


def _assignment_id(client, admin, cid):
    return client.get(f"{API}/campaigns/{cid}/riders", headers=admin).json()[0]["assignment_id"]


def test_bonus_goes_to_the_wallet_and_can_be_paid(client, db_session):
    admin, _, cid, rider_headers, rider = _setup(client, db_session)
    aid = _assignment_id(client, admin, cid)
    before = client.get(f"{API}/riders/me/earnings", headers=rider_headers).json()

    r = client.post(f"{API}/campaigns/{cid}/bonuses", json={"assignment_id": aid, "amount": 30, "reason": "Best photos this week"}, headers=admin)
    assert r.status_code == 200, r.text
    bonus = r.json()
    assert (bonus["amount"], bonus["status"], bonus["reason"]) == (30, "PENDING", "Best photos this week")

    # Wallet: counted in total and pending at once, listed as a bonus.
    after = client.get(f"{API}/riders/me/earnings", headers=rider_headers).json()
    assert after["total_earnings"] == before["total_earnings"] + 30
    assert after["pending_earnings"] == before["pending_earnings"] + 30
    assert after["bonus_earnings"] == 30 and after["bonuses"][0]["reason"] == "Best photos this week"
    # Payment history (the app on Play shows brand_name as the row title) and a notification.
    history = client.get(f"{API}/riders/me/payments", headers=rider_headers).json()["payments"]
    assert history[0]["brand_name"].startswith("Bonus · ") and history[0]["category"] == "BONUS"
    notes = client.get(f"{API}/notifications", headers=rider_headers).json()
    assert any("Bonus ₹30" in n["title"] for n in notes)
    # Listed on the campaign; paid with the normal Mark paid.
    assert [b["id"] for b in client.get(f"{API}/campaigns/{cid}/bonuses", headers=admin).json()] == [bonus["id"]]
    assert client.post(f"{PAY}/{bonus['id']}/process", headers=admin).json()["status"] == "PAID"
    paid = client.get(f"{API}/riders/me/earnings", headers=rider_headers).json()
    assert paid["pending_earnings"] == before["pending_earnings"] and paid["paid_earnings"] == before["paid_earnings"] + 30
    # A paid bonus can't be cancelled.
    assert client.post(f"{API}/campaigns/{cid}/bonuses/{bonus['id']}/cancel", json={"reason": "oops"}, headers=admin).status_code == 400


def test_already_paid_bonus_is_recorded_and_pending_one_can_be_cancelled(client, db_session):
    admin, _, cid, rider_headers, _ = _setup(client, db_session)
    aid = _assignment_id(client, admin, cid)
    paid = client.post(f"{API}/campaigns/{cid}/bonuses", json={"assignment_id": aid, "amount": 30, "reason": "Extra day in rain",
                                                             "already_paid": True, "reference": "UPI-REF-123"}, headers=admin).json()
    assert paid["status"] == "PAID" and paid["reference"] == "UPI-REF-123"
    e = client.get(f"{API}/riders/me/earnings", headers=rider_headers).json()
    assert e["paid_earnings"] >= 30 and e["bonus_earnings"] == 30

    pending = client.post(f"{API}/campaigns/{cid}/bonuses", json={"assignment_id": aid, "amount": 50, "reason": "Typo amount"}, headers=admin).json()
    r = client.post(f"{API}/campaigns/{cid}/bonuses/{pending['id']}/cancel", json={"reason": "Added by mistake"}, headers=admin)
    assert r.status_code == 200 and r.json()["status"] == "CANCELLED" and r.json()["cancel_reason"] == "Added by mistake"
    e = client.get(f"{API}/riders/me/earnings", headers=rider_headers).json()
    assert e["bonus_earnings"] == 30  # The cancelled one isn't counted, but stays on the list
    assert len(client.get(f"{API}/campaigns/{cid}/bonuses", headers=admin).json()) == 2


def test_bonus_validation_and_access(client, db_session):
    admin, _, cid, rider_headers, _ = _setup(client, db_session)
    aid = _assignment_id(client, admin, cid)
    post = lambda body, h=admin: client.post(f"{API}/campaigns/{cid}/bonuses", json={"assignment_id": aid, "amount": 30, "reason": "Good work", **body}, headers=h)
    assert post({"amount": 0}).status_code == 400
    assert post({"amount": 100000}).status_code == 400
    assert post({"reason": " "}).status_code == 400
    assert post({"assignment_id": 999999}).status_code == 400
    assert post({}, rider_headers).status_code in (401, 403)
    # Another campaign's rider can't be given a bonus here.
    _, _, other_cid, _, _ = _setup(client, db_session)
    other_aid = _assignment_id(client, admin, other_cid)
    assert post({"assignment_id": other_aid}).status_code == 400
