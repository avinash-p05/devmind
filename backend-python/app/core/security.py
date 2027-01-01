"""Admin token check for actions that write data or spend LLM calls."""

import secrets

from fastapi import HTTPException, status

from app.core.config import get_settings


def is_admin(token: str | None) -> bool:
    """True when the token matches ADMIN_TOKEN, or when no ADMIN_TOKEN is set (local dev)."""
    expected = get_settings().admin_token.get_secret_value()
    if not expected:
        return True
    # Constant-time comparison, so response timing doesn't leak how much of the token matched.
    return secrets.compare_digest((token or "").encode(), expected.encode())


def ensure_admin(token: str | None) -> None:
    if not is_admin(token):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="This action needs the admin token"
        )
