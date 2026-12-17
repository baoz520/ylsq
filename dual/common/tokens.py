"""Separate JWT domains for admin and twin systems."""
from __future__ import annotations

import os
import time
import uuid

import jwt

ISSUER = "ylsq-dual-system"
ALGORITHM = "HS256"
TTL_SECONDS = 3600


def secret_for(system: str) -> str:
    name = "ADMIN_JWT_SECRET" if system == "admin" else "TWIN_JWT_SECRET"
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f"missing {name}")
    return value


def issue(system: str, subject: str, role: str) -> str:
    now = int(time.time())
    payload = {
        "iss": ISSUER,
        "aud": system,
        "sub": subject,
        "system": system,
        "role": role,
        "iat": now,
        "exp": now + TTL_SECONDS,
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, secret_for(system), algorithm=ALGORITHM)


def verify(token: str, expected_system: str) -> dict | None:
    if not token:
        return None
    try:
        claims = jwt.decode(
            token,
            secret_for(expected_system),
            algorithms=[ALGORITHM],
            audience=expected_system,
            issuer=ISSUER,
        )
    except Exception:
        return None
    if claims.get("system") != expected_system or claims.get("aud") != expected_system:
        return None
    return claims
