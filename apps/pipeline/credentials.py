"""Short-lived encrypted storage for user-provided API credentials."""

from __future__ import annotations

import json
import os
import uuid

import redis
from cryptography.fernet import Fernet, InvalidToken
from dotenv import load_dotenv
load_dotenv()


REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
CRED_PREFIX = "byok:cred:"
DEFAULT_TTL_SECONDS = 1800

_redis = redis.from_url(REDIS_URL, decode_responses=True, protocol=2)


def _fernet() -> Fernet:
    key = os.getenv("EPHEMERAL_CRED_KEY")
    if not key:
        raise RuntimeError("EPHEMERAL_CRED_KEY is not set")
    return Fernet(key.encode())


def store_credentials(
    together_api_key: str,
    jev_api_key: str,
    ttl: int = DEFAULT_TTL_SECONDS,
) -> str:
    cred_id = uuid.uuid4().hex
    payload = json.dumps({
        "together_api_key": together_api_key.strip(),
        "jev_api_key": jev_api_key.strip(),
    }).encode()
    token = _fernet().encrypt(payload).decode()
    _redis.setex(f"{CRED_PREFIX}{cred_id}", ttl, token)
    return cred_id


def get_credentials(cred_id: str | None) -> dict[str, str] | None:
    if not cred_id:
        return None

    token = _redis.get(f"{CRED_PREFIX}{cred_id}")
    if not token:
        return None

    try:
        credentials = json.loads(_fernet().decrypt(token.encode()).decode())
    except (InvalidToken, UnicodeDecodeError, json.JSONDecodeError):
        return None

    if not isinstance(credentials, dict):
        return None
    together_key = credentials.get("together_api_key")
    jev_key = credentials.get("jev_api_key")
    if not isinstance(together_key, str) or not isinstance(jev_key, str):
        return None
    if not together_key.strip() or not jev_key.strip():
        return None
    return {
        "together_api_key": together_key,
        "jev_api_key": jev_key,
    }


def delete_credentials(cred_id: str | None) -> None:
    if cred_id:
        _redis.delete(f"{CRED_PREFIX}{cred_id}")
