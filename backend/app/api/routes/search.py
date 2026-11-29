"""Retrieval only (no LLM): what the agent would see for a query."""

from fastapi import APIRouter

from app.api.deps import SessionDep
from app.schemas.search import SearchRequest, SearchResponse, SearchResult
from app.services.retrieval.hybrid import search

router = APIRouter(tags=["retrieval"])


@router.post("/search", response_model=SearchResponse)
async def search_chunks(payload: SearchRequest, session: SessionDep) -> SearchResponse:
    retrieval = await search(session, payload.query, payload.top_k, payload.mode)
    return SearchResponse(
        query=payload.query,
        mode=payload.mode,
        top_similarity=retrieval.top_similarity,
        results=[
            SearchResult.from_hit(hit, rank) for rank, hit in enumerate(retrieval.hits, start=1)
        ],
    )
