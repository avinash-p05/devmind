"""Benchmark runs. Retrieval-only runs are public; full agent runs need the admin token."""

from uuid import UUID

from fastapi import APIRouter, HTTPException, status

from app.api.deps import AdminTokenHeader, SessionDep
from app.core.security import ensure_admin
from app.db.models import EvaluationRun
from app.schemas.evaluation import EvaluationRunRequest, EvaluationRunResponse
from app.services.evaluation.runner import evaluate, load_dataset

router = APIRouter(prefix="/evaluations", tags=["evaluation"])


@router.post("/run", response_model=EvaluationRunResponse)
async def run_evaluation(
    payload: EvaluationRunRequest, session: SessionDep, x_admin_token: AdminTokenHeader = None
) -> EvaluationRunResponse:
    if not payload.retrieval_only:
        ensure_admin(x_admin_token)  # the full agent run makes ~60 LLM calls
    try:
        cases = load_dataset(payload.dataset_version)
    except FileNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    summary, results = await evaluate(
        session,
        cases,
        mode=payload.mode,
        top_k=payload.top_k,
        retrieval_only=payload.retrieval_only,
    )
    run = EvaluationRun(
        dataset=payload.dataset_version,
        mode="retrieval:" + payload.mode if payload.retrieval_only else "agent",
        summary=summary,
        results=results,
    )
    session.add(run)
    await session.commit()
    return EvaluationRunResponse.from_model(run)


@router.get("/{run_id}", response_model=EvaluationRunResponse)
async def get_evaluation(run_id: UUID, session: SessionDep) -> EvaluationRunResponse:
    run = await session.get(EvaluationRun, run_id)
    if run is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="evaluation run not found"
        )
    return EvaluationRunResponse.from_model(run)
