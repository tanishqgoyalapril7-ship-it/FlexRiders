"""One helper gives every rate limit the caller's address."""
from types import SimpleNamespace

from app.core.client_address import client_address


def _request(headers=None, host="10.0.0.5"):
    return SimpleNamespace(headers={k.lower(): v for k, v in (headers or {}).items()},
                           client=SimpleNamespace(host=host) if host else None)


def test_first_forwarded_entry_wins():
    assert client_address(_request({"X-Forwarded-For": "203.0.113.7, 198.51.100.2"})) == "203.0.113.7"


def test_socket_address_without_proxy_header():
    assert client_address(_request()) == "10.0.0.5"


def test_unknown_when_nothing_is_known():
    assert client_address(_request(host=None)) == "unknown"
    assert client_address(_request({"X-Forwarded-For": " "}, host=None)) == "unknown"


# Origin guard: with ORIGIN_SECRET set, only requests carrying it (added by the Cloudflare Worker) are served.
from app.core.config import settings  # noqa: E402


def test_origin_guard_off_by_default(client):
    assert client.get("/api/v1/public/app-config").status_code == 200


def test_origin_guard_refuses_direct_calls(client, monkeypatch):
    monkeypatch.setattr(settings, "ORIGIN_SECRET", "test-origin-secret")
    assert client.get("/api/v1/public/app-config").status_code == 403
    assert client.get("/api/v1/public/app-config", headers={"X-Origin-Secret": "wrong"}).status_code == 403
    assert client.post("/api/v1/auth/login", json={"phone": "9000000000", "password": "x"}).status_code == 403
    assert client.get("/api/v1/public/app-config", headers={"X-Origin-Secret": "test-origin-secret"}).status_code == 200
    assert client.get("/health").status_code == 200  # uptime checks stay open
