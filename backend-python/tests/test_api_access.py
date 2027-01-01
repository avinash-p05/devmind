"""Routing and access control of the HTTP API (no database or LLM needed)."""

import pytest
from fastapi import HTTPException
from pydantic import SecretStr

from app.core import security
from app.core.config import get_settings
from app.main import app


def _paths() -> set[str]:
    return set(app.openapi()["paths"])


def test_api_lives_under_api_prefix():
    paths = _paths()
    assert {"/api/health", "/api/chat", "/api/search", "/api/stats"} <= paths
    assert "/chat" not in paths


def test_repository_indexing_is_not_exposed():
    # It read any directory on the server; indexing a folder is the CLI's job (scripts/ingest.py).
    assert not any("repositories" in path for path in _paths())


def test_admin_guard_is_open_without_a_configured_token(monkeypatch):
    monkeypatch.setattr(get_settings(), "admin_token", SecretStr(""))
    security.ensure_admin(None)


def test_admin_guard_rejects_missing_or_wrong_token(monkeypatch):
    monkeypatch.setattr(get_settings(), "admin_token", SecretStr("s3cret"))
    for given in (None, "", "wrong"):
        with pytest.raises(HTTPException) as error:
            security.ensure_admin(given)
        assert error.value.status_code == 403
    security.ensure_admin("s3cret")


def test_secrets_are_masked_in_settings():
    rendered = repr(get_settings())
    assert "test-key" not in rendered and "test:test@" not in rendered
