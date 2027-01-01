"""Retrieval without the agent: ranked chunks for a query."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.services.retrieval.hybrid import Hit


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    top_k: int = Field(default=5, ge=1, le=20)
    mode: Literal["hybrid", "vector", "keyword", "semantic"] = "hybrid"

    @field_validator("mode")
    @classmethod
    def _semantic_is_vector(cls, mode: str) -> str:
        return "vector" if mode == "semantic" else mode


class SearchResult(BaseModel):
    chunk_id: UUID
    document_name: str
    path: str
    content: str
    score: float
    similarity: float | None
    rank: int
    retrieval_method: str
    metadata: dict

    @classmethod
    def from_hit(cls, hit: Hit, rank: int) -> "SearchResult":
        return cls(
            chunk_id=hit.chunk_id,
            document_name=hit.path.rsplit("/", 1)[-1],
            path=hit.path,
            content=hit.content,
            score=hit.score,
            similarity=hit.similarity,
            rank=rank,
            retrieval_method=hit.method,
            metadata=hit.metadata,
        )


class SearchResponse(BaseModel):
    query: str
    mode: str
    top_similarity: float
    results: list[SearchResult]
