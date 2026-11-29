"""Documents and the asynchronous ingestion queue."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.db.models import Document

SourceType = Literal["document", "code", "config", "log", "incident", "repository"]


class DocumentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255, description="File name or relative path")
    content: str = Field(min_length=1)
    source_type: SourceType | None = Field(default=None, description="Inferred from the path")


class DocumentOut(BaseModel):
    id: UUID
    name: str
    path: str
    source_type: str
    content_length: int
    metadata: dict
    created_at: datetime

    @classmethod
    def from_model(cls, document: Document) -> "DocumentOut":
        return cls(
            id=document.id,
            name=document.name,
            path=document.path,
            source_type=document.source_type,
            content_length=document.content_length,
            metadata=document.metadata_json,
            created_at=document.created_at,
        )


class DocumentList(BaseModel):
    items: list[DocumentOut]
    total: int


class IngestionJob(BaseModel):
    id: UUID
    status: str  # queued | processing | retrying | completed | failed
    attempts: int = 0
    document_id: UUID | None = None
    error: str | None = None
