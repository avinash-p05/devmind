"""Dependencies shared by the route modules (injected by FastAPI per request)."""

from typing import Annotated

from fastapi import Depends, Header, Request
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import ensure_admin
from app.db.session import get_session

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def get_redis(request: Request) -> Redis:
    # Created once in the app lifespan (app/main.py) and shared by all requests.
    return request.app.state.redis


RedisDep = Annotated[Redis, Depends(get_redis)]

AdminTokenHeader = Annotated[str | None, Header(alias="X-Admin-Token")]


def require_admin(x_admin_token: AdminTokenHeader = None) -> None:
    ensure_admin(x_admin_token)
