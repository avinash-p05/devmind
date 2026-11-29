# One image for DevMind: the FastAPI app serves the API at /api and the built UI at /.
# The same image runs the ingestion worker (command: python -m app.worker).

FROM node:22-alpine AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    FASTEMBED_CACHE_PATH=/app/.fastembed
RUN useradd --system --uid 10001 devmind

# Dependencies first, at the exact versions in uv.lock (what CI tested). This layer and the
# model download are reused until uv.lock changes, so a code change rebuilds in seconds.
COPY --from=ghcr.io/astral-sh/uv:0.8.12 /uv /usr/local/bin/uv
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv export --frozen --no-dev --no-emit-project --no-hashes -o /tmp/requirements.txt \
    && uv pip install --system --no-cache -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt
# Download the local embedding model at build time, not on the first request.
RUN python -c "from fastembed import TextEmbedding; TextEmbedding('BAAI/bge-small-en-v1.5')" \
    && chown -R devmind /app/.fastembed

# Application code stays root-owned: the app runs as devmind and cannot modify itself.
COPY backend/app ./app
COPY backend/data ./data
COPY backend/scripts ./scripts
COPY --from=ui /ui/dist ./static

USER devmind
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
