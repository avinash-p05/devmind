"""The MCP server, called through a real MCP client connected in-process (no database needed)."""

import pytest
from conftest import make_hit
from mcp import Client

from app import mcp_server
from app.services.agent.tools import TOOLS
from app.services.retrieval.hybrid import Retrieval


@pytest.fixture
def calls(monkeypatch):
    """Replace the retrieval tools; records (tool, query, top_k)."""
    recorded = []

    def fake(name):
        async def tool(session, query, top_k):
            recorded.append((name, query, top_k))
            similarity = 0.3 if query == "off topic" else 0.8
            return Retrieval(hits=[make_hit("config/retries.yaml")], top_similarity=similarity)

        return tool

    monkeypatch.setattr(mcp_server, "TOOLS", {name: fake(name) for name in TOOLS})
    return recorded


async def test_every_agent_tool_is_exposed_as_read_only_and_described():
    async with Client(mcp_server.mcp) as client:
        tools = (await client.list_tools()).tools
    assert {tool.name for tool in tools} == set(TOOLS)
    for tool in tools:
        assert tool.annotations.read_only_hint
        assert tool.description
        assert tool.input_schema["required"] == ["query"]


@pytest.mark.parametrize("name", sorted(TOOLS))
async def test_each_tool_runs_its_own_search(calls, name):
    async with Client(mcp_server.mcp) as client:
        result = await client.call_tool(name, {"query": "retry backoff", "top_k": 3})
    assert not result.is_error
    assert calls == [(name, "retry backoff", 3)]
    assert result.structured_content["likely_relevant"] is True
    assert result.structured_content["sources"][0]["path"] == "config/retries.yaml"


async def test_weak_matches_are_flagged(calls):
    async with Client(mcp_server.mcp) as client:
        result = await client.call_tool("search_knowledge_base", {"query": "off topic"})
    assert result.structured_content["likely_relevant"] is False


@pytest.mark.parametrize("arguments", [{"query": ""}, {"query": "x", "top_k": 21}, {}])
async def test_invalid_arguments_are_rejected_before_searching(calls, arguments):
    async with Client(mcp_server.mcp) as client:
        result = await client.call_tool("search_code", arguments)
    assert result.is_error
    assert calls == []


async def test_database_failure_is_explained_without_leaking_details(monkeypatch):
    async def broken(session, query, top_k):
        raise ConnectionRefusedError("connect to secret-host:5432 failed")

    monkeypatch.setattr(mcp_server, "TOOLS", {"search_logs": broken})
    async with Client(mcp_server.mcp) as client:
        result = await client.call_tool("search_logs", {"query": "timeout"})
    assert result.is_error
    assert "Postgres" in result.content[0].text
    assert "secret-host" not in result.content[0].text
