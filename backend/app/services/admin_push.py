"""Web Push alerts for admins: a phone or laptop that turned on alerts in the admin dashboard gets a system
notification (even with the dashboard closed) when a website enquiry or chat message arrives.

Standard Web Push (RFC 8030/8291/8292), so it works with Chrome, Edge, Firefox, Safari and Android browsers
without any third-party push service. Needs VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (see make_vapid_keys);
without them push is off and the dashboard hides the button. Uses `cryptography` and `httpx`, which the
backend already depends on."""
import base64
import json
import logging
import os
import struct
import time
from typing import Optional
from urllib.parse import urlsplit

import httpx
from cryptography.hazmat.primitives import hashes, hmac, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF, HKDFExpand
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.all_models import AdminPushSubscription

log = logging.getLogger(__name__)

# Admin notification categories that also go out as push alerts.
PUSH_CATEGORIES = {"ENQUIRY"}


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _public_bytes(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def make_vapid_keys() -> tuple[str, str]:
    """A new (public, private) VAPID key pair, both base64url, for the VAPID_* settings."""
    private = ec.generate_private_key(ec.SECP256R1())
    return _b64(_public_bytes(private.public_key())), _b64(private.private_numbers().private_value.to_bytes(32, "big"))


def available() -> bool:
    return bool(settings.VAPID_PUBLIC_KEY and settings.VAPID_PRIVATE_KEY)


def _vapid_header(endpoint: str) -> str:
    private = ec.derive_private_key(int.from_bytes(_unb64(settings.VAPID_PRIVATE_KEY), "big"), ec.SECP256R1())
    parts = urlsplit(endpoint)
    claims = {"aud": f"{parts.scheme}://{parts.netloc}", "exp": int(time.time()) + 12 * 3600,
              "sub": settings.VAPID_SUBJECT}
    signing_input = _b64(json.dumps({"typ": "JWT", "alg": "ES256"}).encode()) + "." + _b64(json.dumps(claims).encode())
    r, s = decode_dss_signature(private.sign(signing_input.encode(), ec.ECDSA(hashes.SHA256())))
    token = signing_input + "." + _b64(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={token}, k={settings.VAPID_PUBLIC_KEY}"


def encrypt(payload: bytes, p256dh: str, auth: str) -> bytes:
    """RFC 8291 aes128gcm body for one subscription."""
    ua_public = _unb64(p256dh)
    ua_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public)
    as_private = ec.generate_private_key(ec.SECP256R1())
    as_public = _public_bytes(as_private.public_key())
    shared = as_private.exchange(ec.ECDH(), ua_key)
    ikm = HKDF(hashes.SHA256(), 32, _unb64(auth), b"WebPush: info\x00" + ua_public + as_public).derive(shared)
    salt = os.urandom(16)
    mac = hmac.HMAC(salt, hashes.SHA256())  # HKDF-Extract
    mac.update(ikm)
    prk = mac.finalize()
    cek = HKDFExpand(hashes.SHA256(), 16, b"Content-Encoding: aes128gcm\x00").derive(prk)
    nonce = HKDFExpand(hashes.SHA256(), 12, b"Content-Encoding: nonce\x00").derive(prk)
    body = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)
    return salt + struct.pack("!IB", 4096, len(as_public)) + as_public + body


def _send_one(sub: AdminPushSubscription, payload: bytes) -> Optional[int]:
    try:
        resp = httpx.post(sub.endpoint, content=encrypt(payload, sub.p256dh, sub.auth), timeout=4, headers={
            "Authorization": _vapid_header(sub.endpoint), "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream", "TTL": "86400", "Urgency": "high",
        })
        return resp.status_code
    except Exception as exc:  # One bad device must not break the request that raised the alert
        log.warning("Admin push failed: %s", exc)
        return None


def send_to_admins(db: Session, title: str, body: str, url: str = "", tag: Optional[str] = None,
                   user_id: Optional[int] = None) -> int:
    """Pushes to every admin device (or one admin's devices); returns how many accepted it. Devices
    that unsubscribed or expired (404/410) are removed."""
    if not available():
        return 0
    query = db.query(AdminPushSubscription)
    if user_id is not None:
        query = query.filter(AdminPushSubscription.user_id == user_id)
    payload = json.dumps({"title": title, "body": body, "url": url, "tag": tag}).encode()
    sent, gone = 0, []
    for sub in query.all():
        status = _send_one(sub, payload)
        if status in (404, 410):
            gone.append(sub)
        elif status is not None and status < 300:
            sent += 1
    for sub in gone:
        db.delete(sub)
    if gone:
        db.commit()
    return sent
