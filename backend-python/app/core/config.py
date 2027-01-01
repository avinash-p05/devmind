"""Application settings, read from environment variables (and backend-python/.env locally).

Credentials have no defaults in code: DATABASE_URL and LLM_API_KEY must be provided by the
environment (deploy/.env with Docker). Secrets are SecretStr, so they never show up in logs,
reprs or error messages; read them with .get_secret_value() where they are actually used.
"""

from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]  # backend-python/, or /app in the container
# data/corpus and data/evaluation are shared with backend-node, so they live at the repo root.
# The Docker image copies them next to the app instead (/app/data).
DATA_DIR = BASE_DIR / "data" if (BASE_DIR / "data").is_dir() else BASE_DIR.parent / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"

    # ---- Infrastructure ----
    # postgresql+asyncpg://<user>:<password>@<host>:5432/<db>
    database_url: SecretStr
    redis_url: str = "redis://localhost:6379/0"
    # Only needed when the UI runs on another origin; empty = same origin (production).
    api_cors_origins: str = ""
    # X-Admin-Token required to add documents or run the full agent benchmark.
    # Empty = open, for local development only; production must set it.
    admin_token: SecretStr = SecretStr("")
    # The built frontend, served at / when present.
    static_dir: Path = Path("static")

    # ---- Chat model: any OpenAI-compatible API ----
    # Local: Ollama, LLM_BASE_URL=http://localhost:11434/v1 (it accepts any key).
    # Production: e.g. LLM_BASE_URL=https://api.openai.com/v1 and a real key.
    llm_base_url: str = "http://localhost:11434/v1"
    llm_api_key: SecretStr
    llm_model: str = "llama3.2"
    max_completion_tokens: int = 600  # per-answer cap so one question cannot run up cost
    llm_timeout_seconds: float = 30.0
    # Global cap on LLM calls per clock hour, across all visitors (0 = no cap). Per-IP limits
    # are the edge proxy's job; this bounds the total bill.
    llm_calls_per_hour: int = 20

    # ---- Embeddings: "local" (fastembed, free, CPU) or "openai" (uses the LLM_* client) ----
    embedding_provider: str = "local"
    local_embedding_model: str = "BAAI/bge-small-en-v1.5"
    openai_embedding_model: str = "text-embedding-3-small"
    # The pgvector column is created with this size. Changing it requires re-indexing.
    # bge-small = 384; text-embedding-3-small is called with dimensions=384 to match.
    embedding_dimension: int = 384
    # Local model only: CPU threads and texts per forward pass. They bound CPU and memory use,
    # which matters on a small shared server (fastembed defaults: all cores, 256 texts).
    embedding_threads: int = 2
    embedding_batch_size: int = 16

    # ---- Chunking ----
    chunk_size: int = 1000  # characters per chunk
    chunk_overlap: int = 150  # characters shared between neighbouring chunks

    # ---- Retrieval ----
    top_k: int = 5
    # Below this best cosine similarity the agent refuses instead of calling the LLM.
    # Calibrated for bge-small on the eval set: off-topic questions top out at ~0.54, answerable
    # questions start at ~0.66. Re-tune whenever the embedding model changes.
    min_score: float = 0.60

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.api_cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
