"""3D Brand Studio: model files are private and admin-only (no token, riders and brands are refused)."""
import struct

import pytest

from app.core.config import settings
from tests.test_crud import login, make_admin, rider_payload
from tests.test_redeem_offer import _brand_login

API = "/api/v1/admin/studio"


@pytest.fixture(autouse=True)
def uploads_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))


def glb(extra=b"") -> bytes:
    """Smallest valid-looking binary glTF: header + an empty JSON chunk."""
    body = b'{"asset":{"version":"2.0"}}  ' + extra
    chunk = struct.pack("<II", len(body), 0x4E4F534A) + body
    return b"glTF" + struct.pack("<II", 2, 12 + len(chunk)) + chunk


def test_studio_is_admin_only_and_models_round_trip(client, db_session):
    admin, _ = make_admin(client, db_session)
    body = rider_payload(status="APPROVED")
    client.post("/api/v1/admin/riders", json=body, headers=admin)
    rider = {"Authorization": f"Bearer {login(client, body['mobile_number']).json()['access_token']}"}
    brand = _brand_login(client, db_session, client.post("/api/v1/brands", json={"name": "Studio Test Brand"}, headers=admin).json()["id"])

    # Nobody but an admin gets anything, even knowing the exact URLs.
    for headers, code in ((None, 401), (rider, 403), (brand, 403)):
        assert client.get(API, headers=headers).status_code == code
        assert client.get(f"{API}/rider/file", headers=headers).status_code == code
        assert client.post(f"{API}/rider/file", files={"model": ("r.glb", glb(), "model/gltf-binary")}, headers=headers).status_code == code

    first = client.get(API, headers=admin).json()
    assert first["rider"] is None and first["vehicle"] is None and first["bike"] is None and first["scenes"] == [] and first["spins"] == {"rider": [], "vehicle": []}
    # Only real .glb files.
    assert client.post(f"{API}/rider/file", files={"model": ("r.fbx", glb(), "application/octet-stream")}, headers=admin).status_code == 400
    assert client.post(f"{API}/rider/file", files={"model": ("r.glb", b"not a model", "model/gltf-binary")}, headers=admin).status_code == 400
    assert client.post(f"{API}/car/file", files={"model": ("r.glb", glb(), "model/gltf-binary")}, headers=admin).status_code == 404

    up = client.post(f"{API}/rider/file", files={"model": ("Casual Walker.glb", glb(), "model/gltf-binary")}, headers=admin)
    assert up.status_code == 200, up.text
    view = client.get(API, headers=admin).json()["rider"]
    assert view["filename"] == "Casual Walker.glb" and view["needs_auth"] and view["url"].endswith("/admin/studio/rider/file")
    got = client.get(f"{API}/rider/file", headers=admin)
    assert got.status_code == 200 and got.content[:4] == b"glTF" and got.headers["cache-control"] == "private, no-store"
    # The file itself is in a private folder: never served by the public /uploads route.
    assert client.get("/uploads/studio-models/studio.json").status_code in (403, 404)

    # Placement is saved; replacing the model resets it and removes the old file.
    saved = client.put(f"{API}/rider/placement", json={"facing": "back", "back_height": 0.7, "back_size": 0.3}, headers=admin).json()
    assert saved["placement"] == {"facing": "back", "back_height": 0.7, "back_size": 0.3}
    assert client.put(f"{API}/rider/placement", json={"back_size": 5}, headers=admin).status_code == 422
    client.post(f"{API}/rider/file", files={"model": ("v2.glb", glb(b" "), "model/gltf-binary")}, headers=admin)
    assert client.get(API, headers=admin).json()["rider"]["placement"] == {}

    assert client.put(f"{API}/vehicle/placement", json={"flex_width": 0.8}, headers=admin).status_code == 404  # No model yet
    assert client.post(f"{API}/bike/file", files={"model": ("bike.glb", glb(), "model/gltf-binary")}, headers=admin).status_code == 200
    pose = {"facing": "back", "seat_forward": -0.2, "grip_height": 1.05, "chest_left": True, "chest_right": False, "lean": 20}
    assert client.put(f"{API}/bike/placement", json=pose, headers=admin).json()["placement"] == pose
    assert client.delete(f"{API}/rider", headers=admin).status_code == 200
    assert client.get(API, headers=admin).json()["rider"] is None
    assert client.get(f"{API}/rider/file", headers=admin).status_code == 404


def jpeg() -> bytes:
    import io

    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", (640, 480), (90, 90, 90)).save(out, "JPEG")
    return out.getvalue()


def test_mockup_scenes_and_spins_are_private(client, db_session):
    admin, _ = make_admin(client, db_session)
    brand = _brand_login(client, db_session, client.post("/api/v1/brands", json={"name": "Spin Test Brand"}, headers=admin).json()["id"])
    up = lambda: client.post(f"{API}/photos/file", files={"photo": ("p.jpg", jpeg(), "image/jpeg")}, headers=admin).json()["path"]
    assert client.post(f"{API}/photos/file", files={"photo": ("p.jpg", jpeg(), "image/jpeg")}, headers=brand).status_code == 403
    assert client.post(f"{API}/photos/file", files={"photo": ("p.png", b"\x89PNG....", "image/png")}, headers=admin).status_code == 400

    photo = up()
    scene = {"id": "scene01", "title": "Rider back, Sector 49", "kind": "rider", "photo": photo, "width": 640, "height": 480,
             "areas": [{"type": "back", "quad": [[0.3, 0.3], [0.7, 0.3], [0.7, 0.6], [0.3, 0.6]]}]}
    assert client.put(f"{API}/scenes", json={"scenes": [scene]}, headers=brand).status_code == 403
    assert client.put(f"{API}/scenes", json={"scenes": [{**scene, "photo": "/uploads/selfies/x.jpg"}]}, headers=admin).status_code == 400
    assert client.put(f"{API}/scenes", json={"scenes": [{**scene, "areas": [{"type": "back", "quad": [[9, 9]] * 4}]}]}, headers=admin).status_code == 422
    assert client.put(f"{API}/scenes", json={"scenes": [scene]}, headers=admin).status_code == 200
    data = client.get(API, headers=admin).json()
    assert data["scenes"][0]["title"] == "Rider back, Sector 49" and data["photos_need_auth"]
    url = data["scenes"][0]["photo_url"]
    assert client.get(url, headers=admin).content[:3] == b"\xff\xd8\xff"
    assert client.get(url, headers=brand).status_code == 403 and client.get(url).status_code == 401
    assert client.get(photo).status_code in (403, 404)  # Never on the public /uploads route

    frames = [up() for _ in range(3)]
    assert client.put(f"{API}/spins/vehicle", json={"frames": frames}, headers=admin).status_code == 200
    assert len(client.get(API, headers=admin).json()["spins"]["vehicle"]) == 3
    # Replacing a spin deletes the photos it no longer uses; removing the scene deletes its photo.
    client.put(f"{API}/spins/vehicle", json={"frames": frames[:1]}, headers=admin)
    assert client.get(f"{API}/photo?path={frames[2]}", headers=admin).status_code == 404
    client.put(f"{API}/scenes", json={"scenes": []}, headers=admin)
    assert client.get(url, headers=admin).status_code == 404
