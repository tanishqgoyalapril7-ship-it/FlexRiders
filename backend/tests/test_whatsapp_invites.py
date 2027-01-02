"""WhatsApp community invites: the link and message in Settings, and marking riders as invited."""
from app.services import whatsapp_invite_service as wa
from tests.test_crud import make_admin, rider_payload
from app.core.security import UserRole

API = "/api/v1"
LINK = "https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv"


def _rider(client, admin):
    return client.post(f"{API}/admin/riders", json=rider_payload(status="APPROVED"), headers=admin).json()


def test_settings_defaults_validation_and_roles(client, db_session):
    super_admin, _ = make_admin(client, db_session)
    plain_admin, _ = make_admin(client, db_session, role=UserRole.ADMIN)

    cfg = client.get(f"{API}/admin/system/whatsapp-community", headers=plain_admin).json()
    assert cfg["message"] == wa.DEFAULT_MESSAGE and "{link}" in cfg["message"]

    bad = client.put(f"{API}/admin/system/whatsapp-community", json={"invite_link": "https://example.com/x"}, headers=super_admin)
    assert bad.status_code == 400 and "chat.whatsapp.com" in bad.json()["detail"]
    no_placeholder = client.put(f"{API}/admin/system/whatsapp-community", json={"invite_link": LINK, "message": "Join us"}, headers=super_admin)
    assert no_placeholder.status_code == 400 and "{link}" in no_placeholder.json()["detail"]
    # Only a super admin changes the link.
    assert client.put(f"{API}/admin/system/whatsapp-community", json={"invite_link": LINK}, headers=plain_admin).status_code == 403

    saved = client.put(f"{API}/admin/system/whatsapp-community",
                       json={"invite_link": f"  {LINK}  ", "message": "Hi {name}, join: {link}"}, headers=super_admin)
    assert saved.status_code == 200, saved.text
    assert saved.json()["invite_link"] == LINK and saved.json()["message"] == "Hi {name}, join: {link}"
    assert client.get(f"{API}/admin/system/whatsapp-community", headers=plain_admin).json()["invite_link"] == LINK

    # An empty message goes back to the default.
    reset = client.put(f"{API}/admin/system/whatsapp-community", json={"invite_link": LINK, "message": ""}, headers=super_admin).json()
    assert reset["message"] == wa.DEFAULT_MESSAGE


def test_marking_a_rider_invited(client, db_session):
    admin, _ = make_admin(client, db_session)
    rider = _rider(client, admin)
    assert rider["whatsapp_invited_at"] is None

    # No link: nothing to invite to. (The test database is shared, so clear any link an earlier test saved.)
    client.put(f"{API}/admin/system/whatsapp-community", json={"invite_link": ""}, headers=admin)
    first = client.post(f"{API}/admin/riders/{rider['id']}/whatsapp-invite", headers=admin)
    assert first.status_code == 400 and "Settings" in first.json()["detail"]

    client.put(f"{API}/admin/system/whatsapp-community", json={"invite_link": LINK}, headers=admin)
    done = client.post(f"{API}/admin/riders/{rider['id']}/whatsapp-invite", headers=admin)
    assert done.status_code == 200 and done.json()["whatsapp_invited_at"]

    listed = next(r for r in client.get(f"{API}/admin/riders", headers=admin).json() if r["id"] == rider["id"])
    assert listed["whatsapp_invited_at"]
    assert client.post(f"{API}/admin/riders/999999/whatsapp-invite", headers=admin).status_code == 404
