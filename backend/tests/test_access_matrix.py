"""Role matrix over every API route (regression guard for broken access control).

Walks the app's routes and, from each route's dependencies, works out who may call it. Then checks:
- no login: refused wherever a login, cron secret or agent token is required;
- rider and brand logins: refused on admin endpoints;
- a plain admin: refused on super-admin endpoints;
- a brand login on rider endpoints and a rider login on brand endpoints: refused.
New endpoints are covered automatically.
"""
import re
import uuid

import pytest
from fastapi.routing import APIRoute

from app.core.security import UserRole
from app.main import app
from tests.test_crud import _phone, make_admin, rider_payload

API = "/api/v1"
REFUSED = (401, 403)

ADMIN = {"get_current_admin"}
SUPER = {"require_super_admin"}
RIDER = {"get_current_rider"}
BRAND = {"get_current_customer"}
LOGIN = {"get_current_user"} | ADMIN | SUPER | RIDER | BRAND
MACHINE = {"require_cron_secret", "require_agent_token"}


def _dependency_names(dependant, out=None):
    out = set() if out is None else out
    for sub in dependant.dependencies:
        out.add(getattr(sub.call, "__name__", ""))
        _dependency_names(sub, out)
    return out


def _concrete(path):
    samples = {"path": "x/y.jpg", "date": "2027-01-01", "slug": "no-such-campaign"}
    return re.sub(r"\{(\w+)(?::\w+)?\}", lambda m: samples.get(m.group(1), "1"), path)


def _api_routes():
    """(path, methods, dependant) for every API route. FastAPI up to 0.11x lists included routes as APIRoute
    objects in app.routes; newer versions wrap each included router and expose effective_route_contexts."""
    for route in app.routes:
        if isinstance(route, APIRoute):
            yield route.path, route.methods, route.dependant
        contexts = getattr(route, "effective_route_contexts", None)
        if contexts is not None:
            for ctx in (contexts() if callable(contexts) else contexts):
                yield ctx.path, set(ctx.methods or ()), ctx.dependant


def _routes(required):
    found = []
    for path, methods, dependant in _api_routes():
        if _dependency_names(dependant) & required:
            for method in sorted(set(methods) - {"HEAD", "OPTIONS"}):
                found.append((method, _concrete(path)))
    return found


def _call(client, method, path, headers=None):
    return client.request(method, path, headers=headers or {}, json={})


@pytest.fixture
def logins(client, db_session):
    super_admin, _ = make_admin(client, db_session)
    admin, _ = make_admin(client, db_session, role=UserRole.ADMIN)
    body = rider_payload(status="APPROVED")
    assert client.post(f"{API}/admin/riders", json=body, headers=super_admin).status_code in (200, 201)
    rider_token = client.post(f"{API}/auth/login", json={"phone": body["mobile_number"], "password": "riderPass1"}).json()["access_token"]
    brand = client.post(
        f"{API}/customer/auth/signup",
        # Each test signs up from its own address, so the per-address sign-up limit doesn't carry over.
        headers={"X-Forwarded-For": f"198.51.100.{uuid.uuid4().int % 250 + 1}"},
        json={"full_name": "Matrix Brand", "company_name": f"Matrix Co {uuid.uuid4().hex[:6]}", "mobile_number": _phone(), "password": "Password123", "accept_terms": True},
    )
    assert brand.status_code == 200, brand.text
    brand = brand.json()
    return {
        "admin": admin,
        "rider": {"Authorization": f"Bearer {rider_token}"},
        "brand": {"Authorization": f"Bearer {brand['access_token']}"},
    }


def test_routes_are_discovered():
    # Guards the guard: if dependency names change, the matrix below must not silently test nothing.
    assert len(_routes(ADMIN | SUPER)) > 100
    assert len(_routes(RIDER)) > 10 and len(_routes(BRAND)) > 10 and len(_routes(MACHINE)) >= 3


def test_anonymous_refused_everywhere_a_login_or_secret_is_needed(client):
    failures = [(m, p, r.status_code) for m, p in _routes(LOGIN | MACHINE) if (r := _call(client, m, p)).status_code not in REFUSED]
    assert failures == []


def test_riders_and_brands_cannot_use_admin_endpoints(client, logins):
    failures = []
    for who in ("rider", "brand"):
        for m, p in _routes(ADMIN | SUPER):
            status = _call(client, m, p, logins[who]).status_code
            if status not in REFUSED:
                failures.append((who, m, p, status))
    assert failures == []


def test_plain_admin_cannot_use_super_admin_endpoints(client, logins):
    failures = [(m, p, r.status_code) for m, p in _routes(SUPER) if (r := _call(client, m, p, logins["admin"])).status_code not in REFUSED]
    assert failures == []


def test_brands_and_riders_cannot_use_each_others_endpoints(client, logins):
    def refused_as_non_rider(r):  # get_current_rider answers 404 "Rider profile not found" to other roles
        return r.status_code in REFUSED or (r.status_code == 404 and r.json().get("detail") == "Rider profile not found for this account")

    failures = [("brand", m, p, r.status_code) for m, p in _routes(RIDER) if not refused_as_non_rider(r := _call(client, m, p, logins["brand"]))]
    failures += [("rider", m, p, r.status_code) for m, p in _routes(BRAND) if (r := _call(client, m, p, logins["rider"])).status_code not in REFUSED]
    assert failures == []
