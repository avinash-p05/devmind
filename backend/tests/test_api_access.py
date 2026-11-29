"""Routing and access control of the HTTP API (no database or LLM needed)."""

import pytest
from fastapi import HTTPException

from app import main


def _paths() -> set[str]:
    return set(main.app.openapi()["paths"])


def test_api_lives_under_api_prefix():
    paths = _paths()
    assert {"/api/health", "/api/chat", "/api/search", "/api/stats"} <= paths
    assert "/chat" not in paths


def test_repository_indexing_is_not_exposed():
    # It read any directory on the server; indexing a folder is the CLI's job (scripts/ingest.py).
    assert not any("repositories" in path for path in _paths())


def test_admin_guard_is_open_without_a_configured_token(monkeypatch):
    monkeypatch.setattr(main.settings, "admin_token", "")
    main.require_admin(None)


def test_admin_guard_rejects_missing_or_wrong_token(monkeypatch):
    monkeypatch.setattr(main.settings, "admin_token", "s3cret")
    for given in (None, "", "wrong"):
        with pytest.raises(HTTPException) as error:
            main.require_admin(given)
        assert error.value.status_code == 403
    main.require_admin("s3cret")
