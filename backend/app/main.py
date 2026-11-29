"""FastAPI application: wiring only. Endpoints live in app/api/routes, logic in app/services."""

import logging
from contextlib import asynccontextmanager

import openai
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.core.config import get_settings
from app.db.session import init_db
from app.services.ingestion.queue import redis_client
from app.services.llm_quota import LLMQuotaExceeded

log = logging.getLogger("devmind.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    app.state.redis = redis_client()
    yield
    await app.state.redis.aclose()


async def llm_unavailable(request: Request, error: openai.APIError) -> JSONResponse:
    # The SDK has already retried (max_retries=2). Tell the caller it's the model, not us.
    log.error("LLM provider error: %s", error)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"detail": "LLM provider unavailable"},
    )


async def llm_quota_exceeded(request: Request, error: LLMQuotaExceeded) -> JSONResponse:
    minutes = max(1, round(error.retry_after / 60))
    return JSONResponse(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        headers={"Retry-After": str(error.retry_after)},
        content={
            "detail": f"This demo's limit of {error.limit} AI answers per hour is used up. "
            f"Try again in about {minutes} min. Search still works."
        },
    )


def create_app() -> FastAPI:
    settings = get_settings()
    logging.basicConfig(level=logging.INFO)

    app = FastAPI(
        title="DevMind API",
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    if settings.cors_origins:  # only when the UI is served from another origin
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_methods=["*"],
            allow_headers=["*"],
        )
    app.add_exception_handler(openai.APIError, llm_unavailable)
    app.add_exception_handler(LLMQuotaExceeded, llm_quota_exceeded)
    app.include_router(api_router)

    # The built frontend (the Dockerfile copies it to ./static). Mounted last so /api/* wins.
    if settings.static_dir.is_dir():
        app.mount("/", StaticFiles(directory=settings.static_dir, html=True), name="ui")
    return app


app = create_app()
