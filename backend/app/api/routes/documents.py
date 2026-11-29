"""Adding and listing documents: synchronous indexing or the Redis-backed queue."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select

from app.api.deps import RedisDep, SessionDep, require_admin
from app.db.models import Document
from app.schemas.documents import DocumentCreate, DocumentList, DocumentOut, IngestionJob
from app.services.ingestion import queue
from app.services.ingestion.parsers import parse_text
from app.services.ingestion.pipeline import index_source

router = APIRouter(tags=["ingestion"])


@router.post(
    "/documents",
    response_model=DocumentOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_admin)],
)
async def create_document(payload: DocumentCreate, session: SessionDep) -> DocumentOut:
    """Synchronous ingestion of a single document."""
    document = await index_source(
        session, parse_text(payload.name, payload.content, payload.source_type)
    )
    return DocumentOut.from_model(document)


@router.get("/documents", response_model=DocumentList)
async def list_documents(
    session: SessionDep, limit: int = Query(default=100, ge=1, le=5000)
) -> DocumentList:
    total = await session.scalar(select(func.count()).select_from(Document))
    documents = await session.scalars(
        select(Document).order_by(Document.created_at.desc()).limit(limit)
    )
    return DocumentList(items=[DocumentOut.from_model(d) for d in documents], total=total or 0)


@router.post(
    "/ingestions",
    response_model=IngestionJob,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(require_admin)],
)
async def enqueue_document(payload: DocumentCreate, redis: RedisDep) -> IngestionJob:
    """Async ingestion: queued in Redis and indexed by the worker."""
    return await queue.enqueue(redis, payload)


@router.get("/ingestions/{job_id}", response_model=IngestionJob)
async def ingestion_status(job_id: UUID, redis: RedisDep) -> IngestionJob:
    job = await queue.get_job(redis, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ingestion job not found")
    return job
