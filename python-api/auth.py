"""Verifies signed tokens (JWT, HS256), so a caller cannot choose who they are.

Written with the standard library to show what a token check involves.
In production, use a maintained library such as PyJWT.
"""

import base64
import hashlib
import hmac
import json
import os
import re
import time
from typing import Annotated

from fastapi import Depends, Header, HTTPException

CUSTOMER_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")


def _encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _decode(text: str) -> dict:
    return json.loads(base64.urlsafe_b64decode(text + "=" * (-len(text) % 4)))


def _signature(signed: str, secret: str) -> str:
    return _encode(hmac.new(secret.encode(), signed.encode(), hashlib.sha256).digest())


def verify_token(token: str, secret: str) -> str:
    """Return the customer id, or raise ValueError."""
    header, payload, signature = token.split(".")
    # Check the signature before reading anything. compare_digest takes the
    # same time however much matches, so timing reveals nothing.
    expected = _signature(f"{header}.{payload}", secret)
    if not hmac.compare_digest(signature.encode(), expected.encode()):
        raise ValueError("bad signature")
    if _decode(header).get("alg") != "HS256":
        raise ValueError("unexpected algorithm")

    claims = _decode(payload)
    if not isinstance(claims.get("exp"), int) or claims["exp"] <= time.time():
        raise ValueError("expired")
    subject = claims.get("sub")
    if not isinstance(subject, str) or not CUSTOMER_ID.fullmatch(subject):
        raise ValueError("bad subject")
    return subject


def current_customer(authorization: Annotated[str | None, Header()] = None) -> str:
    secret = os.getenv("AUTH_SECRET") or ""
    if len(secret) < 32:  # refuse everyone rather than accept anyone
        raise HTTPException(503, "Sign-in is not configured")

    scheme, _, token = (authorization or "").partition(" ")
    try:
        if scheme.lower() != "bearer":
            raise ValueError("no token")
        return verify_token(token, secret)
    except (ValueError, AttributeError):
        raise HTTPException(
            401, "Not signed in", headers={"WWW-Authenticate": "Bearer"}
        ) from None


CurrentCustomer = Annotated[str, Depends(current_customer)]
