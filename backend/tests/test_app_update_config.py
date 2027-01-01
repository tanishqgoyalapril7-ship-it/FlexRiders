"""app-config tells the Android app which builds must update before use (Google Play in-app update)."""
from app.core.config import settings
from tests.test_selfie_and_registration_security import API


def test_no_version_forced_by_default(client):
    assert client.get(f"{API}/public/app-config").json()["android_min_version_code"] == 0


def test_minimum_version_reported(client, monkeypatch):
    monkeypatch.setattr(settings, "ANDROID_MIN_VERSION_CODE", 16)
    assert client.get(f"{API}/public/app-config").json()["android_min_version_code"] == 16


def test_negative_minimum_treated_as_none(client, monkeypatch):
    monkeypatch.setattr(settings, "ANDROID_MIN_VERSION_CODE", -5)
    assert client.get(f"{API}/public/app-config").json()["android_min_version_code"] == 0
