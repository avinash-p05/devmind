"""Global hourly cap on LLM calls, shared by all visitors: one Redis counter per clock hour.

The edge proxy limits each IP; this bounds the total number of paid calls even when many IPs
are involved. Only real model calls count: questions the guardrail refuses never reach it.
"""

import time

from redis.asyncio import Redis

from app.core.config import get_settings

KEY_PREFIX = "devmind:llm_calls:"
WINDOW_SECONDS = 3600


class LLMQuotaExceeded(Exception):
    def __init__(self, limit: int, retry_after: int):
        super().__init__(f"hourly LLM call limit of {limit} reached")
        self.limit = limit
        self.retry_after = retry_after


def _window(now: float | None = None) -> tuple[str, int]:
    """Redis key of the current clock hour and the seconds until it ends."""
    now = time.time() if now is None else now
    return f"{KEY_PREFIX}{int(now // WINDOW_SECONDS)}", WINDOW_SECONDS - int(now % WINDOW_SECONDS)


async def acquire(redis: Redis) -> None:
    """Count one LLM call, or raise LLMQuotaExceeded if this hour's budget is used up."""
    limit = get_settings().llm_calls_per_hour
    if limit <= 0:
        return
    key, resets_in = _window()
    used = await redis.incr(key)  # atomic, so concurrent requests can't overspend
    await redis.expire(key, WINDOW_SECONDS, nx=True)
    if used > limit:
        raise LLMQuotaExceeded(limit, resets_in)


async def usage(redis: Redis) -> dict:
    limit = get_settings().llm_calls_per_hour
    key, resets_in = _window()
    used = int(await redis.get(key) or 0)
    return {
        "limit": limit,
        "used": min(used, limit) if limit > 0 else used,
        "resets_in_seconds": resets_in,
    }
