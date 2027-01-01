"""Service health and workspace statistics."""

from fastapi import APIRouter

from app.api.deps import RedisDep, SessionDep
from app.core.config import get_settings
from app.schemas.system import HealthResponse, StatsResponse
from app.services.llm import provider_info
from app.services.stats import workspace_stats

router = APIRouter(tags=["system"])


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok", environment=get_settings().app_env, providers=provider_info()
    )


@router.get("/stats", response_model=StatsResponse)
async def stats(session: SessionDep, redis: RedisDep) -> StatsResponse:
    """What is indexed, ingestion queue state, configured models, and the latest benchmark."""
    return StatsResponse(**await workspace_stats(session, redis))
