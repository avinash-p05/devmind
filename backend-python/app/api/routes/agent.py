"""The LangGraph agent: grounded answers and incident analysis.

These call the LLM, so they count against the hourly cap (app/services/llm_quota.py).
"""

from fastapi import APIRouter

from app.api.deps import RedisDep, SessionDep
from app.schemas.agent import ChatRequest, ChatResponse, IncidentAnalysis, IncidentAnalyzeRequest
from app.services.agent.service import analyze_incident, ask

router = APIRouter(tags=["agent"])


@router.post("/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest, session: SessionDep, redis: RedisDep) -> ChatResponse:
    return await ask(session, payload.query, payload.top_k, redis=redis)


@router.post("/incidents/analyze", response_model=IncidentAnalysis)
async def incident(
    payload: IncidentAnalyzeRequest, session: SessionDep, redis: RedisDep
) -> IncidentAnalysis:
    return await analyze_incident(
        session, payload.query, payload.service, payload.severity, payload.top_k, redis=redis
    )
