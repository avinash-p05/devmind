"""Agent answers: grounded chat and incident analysis."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    top_k: int = Field(default=5, ge=1, le=10)


class Citation(BaseModel):
    number: int
    chunk_id: UUID
    document_name: str
    path: str
    score: float
    metadata: dict


class ChatResponse(BaseModel):
    query: str
    answer: str
    route: str
    tools_used: list[str]
    refused: bool
    confidence: Literal["high", "low"]
    evidence_sufficient: bool
    citations: list[Citation]
    citation_validation_passed: bool
    top_similarity: float
    llm_model: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    latency_ms: float


class IncidentAnalyzeRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    service: str = Field(min_length=1, max_length=120)
    severity: str = Field(default="unknown", max_length=32)
    top_k: int = Field(default=5, ge=1, le=10)


class IncidentAnalysis(BaseModel):
    service: str
    severity: str
    root_cause_hypothesis: str
    affected_component: str
    recommended_next_steps: list[str]
    unresolved_questions: list[str]
    evidence: list[Citation]  # sources the analysis cited
    retrieved: list[Citation]  # everything the agent retrieved and showed the model
    confidence: Literal["high", "low"]
    route: str
    total_tokens: int
