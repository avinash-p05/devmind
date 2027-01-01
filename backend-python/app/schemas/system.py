"""Health and workspace statistics."""

from datetime import datetime

from pydantic import BaseModel


class HealthResponse(BaseModel):
    status: str
    environment: str
    providers: dict[str, str]


class ServiceCount(BaseModel):
    name: str
    documents: int


class StatsResponse(BaseModel):
    documents: int
    chunks: int
    characters: int
    last_indexed_at: datetime | None
    by_source_type: dict[str, int]
    services: list[ServiceCount]
    ingestion: dict
    providers: dict[str, str]
    min_score: float
    llm_quota: dict | None  # {limit, used, resets_in_seconds} for the current hour
    benchmark: dict | None
