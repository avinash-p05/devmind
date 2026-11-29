"""Benchmark runs over the evaluation dataset."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.db.models import EvaluationRun


class EvaluationRunRequest(BaseModel):
    dataset_version: str = "v1"
    mode: Literal["hybrid", "vector", "keyword"] = "hybrid"
    top_k: int = Field(default=5, ge=1, le=20)
    retrieval_only: bool = Field(default=False, description="Skip the LLM; measure retrieval")


class EvaluationRunResponse(BaseModel):
    id: UUID
    dataset_version: str
    mode: str
    summary: dict
    results: list[dict]
    created_at: datetime

    @classmethod
    def from_model(cls, run: EvaluationRun) -> "EvaluationRunResponse":
        return cls(
            id=run.id,
            dataset_version=run.dataset,
            mode=run.mode,
            summary=run.summary,
            results=run.results,
            created_at=run.created_at,
        )
