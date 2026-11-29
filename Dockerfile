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
    FASTEMBED_CACHE_PATH=/app/.fastembed

COPY backend/pyproject.toml ./
COPY backend/app ./app
RUN python -m pip install --no-cache-dir --upgrade pip \
    && python -m pip install --no-cache-dir .
# Download the local embedding model at build time, not on the first request.
RUN python -c "from fastembed import TextEmbedding; TextEmbedding('BAAI/bge-small-en-v1.5')"

COPY backend/data ./data
COPY backend/scripts ./scripts
COPY --from=ui /ui/dist ./static

RUN useradd --system --uid 10001 devmind && chown -R devmind /app
USER devmind

EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
