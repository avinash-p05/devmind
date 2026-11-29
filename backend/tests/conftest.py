"""Test settings. Unit tests never connect anywhere; the values only satisfy required settings
(app modules build the engine and settings at import time, before any test runs)."""

import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost:5432/test")
os.environ.setdefault("LLM_API_KEY", "test-key")

from uuid import uuid4  # noqa: E402 (env vars above must be set before app imports)

import pytest  # noqa: E402

from app.services.agent import graph  # noqa: E402
from app.services.llm import ChatResult  # noqa: E402
from app.services.retrieval.hybrid import Hit, Retrieval  # noqa: E402


def make_hit(path: str, content: str = "pool_size: 20") -> Hit:
    return Hit(
        chunk_id=uuid4(),
        path=path,
        source_type="config",
        content=content,
        metadata={},
        score=1.0,
        similarity=0.8,
        method="hybrid",
    )


@pytest.fixture
def fake_tools(monkeypatch):
    """Every tool returns the same two hits with the given best similarity."""
    hits = [make_hit("config/payment-service.yaml"), make_hit("docs/database.md")]
    state = {"similarity": 0.8}

    async def tool(session, query, top_k):
        return Retrieval(hits=hits, top_similarity=state["similarity"])

    monkeypatch.setattr(graph, "TOOLS", {name: tool for name in graph.TOOLS})
    return state


@pytest.fixture
def fake_llm(monkeypatch):
    """Returns queued answers in order and records every call."""
    calls: list[list[dict]] = []
    answers: list[str] = []

    def chat(messages):
        calls.append(messages)
        return ChatResult(answers.pop(0), prompt_tokens=100, completion_tokens=20, model="fake")

    monkeypatch.setattr(graph, "chat", chat)
    return answers, calls
