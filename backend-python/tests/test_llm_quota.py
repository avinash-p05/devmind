"""The global hourly LLM call cap (no real Redis: a minimal in-memory stand-in)."""

import pytest

from app.core.config import get_settings
from app.services import llm_quota
from app.services.agent import graph


class FakeRedis:
    def __init__(self):
        self.values: dict[str, int] = {}
        self.ttls: dict[str, int] = {}

    async def incr(self, key):
        self.values[key] = self.values.get(key, 0) + 1
        return self.values[key]

    async def expire(self, key, seconds, nx=False):
        if not (nx and key in self.ttls):
            self.ttls[key] = seconds

    async def get(self, key):
        return self.values.get(key)


@pytest.fixture
def limit(monkeypatch):
    def set_limit(value: int):
        monkeypatch.setattr(get_settings(), "llm_calls_per_hour", value)

    set_limit(3)
    return set_limit


async def test_allows_calls_up_to_the_limit_then_refuses(limit):
    redis = FakeRedis()
    for _ in range(3):
        await llm_quota.acquire(redis)
    with pytest.raises(llm_quota.LLMQuotaExceeded) as error:
        await llm_quota.acquire(redis)
    assert 0 < error.value.retry_after <= 3600
    assert list(redis.ttls.values()) == [3600]  # the counter expires with its hour

    usage = await llm_quota.usage(redis)
    assert usage["used"] == 3 and usage["limit"] == 3


async def test_zero_means_no_cap(limit):
    limit(0)
    redis = FakeRedis()
    for _ in range(50):
        await llm_quota.acquire(redis)
    assert redis.values == {}


async def test_exhausted_quota_stops_the_answer_before_the_llm_is_called(
    limit, fake_tools, fake_llm
):
    limit(0 + 1)
    redis = FakeRedis()
    await llm_quota.acquire(redis)  # someone else used this hour's only call
    answers, calls = fake_llm
    with pytest.raises(llm_quota.LLMQuotaExceeded):
        await graph.run_agent(None, "how is the pool sized?", redis=redis)
    assert calls == []


async def test_correction_retry_without_budget_keeps_the_first_answer(limit, fake_tools, fake_llm):
    limit(1)
    answers, calls = fake_llm
    answers.append("The pool size is 20 [7].")  # invalid citation -> would trigger a retry

    state = await graph.run_agent(None, "how is the pool sized?", redis=FakeRedis())

    assert len(calls) == 1
    assert state["answer"] == "The pool size is 20 [7]."
    assert state["citations_valid"] is False


async def test_runs_without_redis_are_not_capped(limit, fake_tools, fake_llm):
    # The admin benchmark and CLI scripts call the agent without Redis.
    limit(1)
    answers, calls = fake_llm
    answers.extend(["The pool size is 20 [1].", "The pool size is 20 [1]."])
    await graph.run_agent(None, "how is the pool sized?")
    await graph.run_agent(None, "how is the pool sized?")
    assert len(calls) == 2
