"""All HTTP endpoints, mounted under /api."""

from fastapi import APIRouter

from app.api.routes import agent, documents, evaluations, search, system

api_router = APIRouter(prefix="/api")
api_router.include_router(system.router)
api_router.include_router(documents.router)
api_router.include_router(search.router)
api_router.include_router(agent.router)
api_router.include_router(evaluations.router)
