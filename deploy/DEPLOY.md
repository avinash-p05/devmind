# Deploying DevMind

DevMind runs on the shared server as one app module:

```
internet -> edge-caddy (~/edge, TLS, rate limits, CrowdSec)
              -> devmind:8000            app container: UI at /, API at /api
                   worker container      same image, drains the Redis ingestion queue
              both on network app-devmind, with
                   platform-postgres     database "devmind" (pgvector)
                   platform-redis        keys "devmind:*"
```

GitHub Actions builds `ghcr.io/avinash-p05/devmind:{latest,<sha>}` on every push to `master`.
The server only pulls it.

## One-time setup

```sh
# 1. Private network, joined live by the shared services (also listed in ~/edge and ~/platform compose)
docker network create app-devmind
docker network connect app-devmind edge-caddy
docker network connect app-devmind platform-postgres
docker network connect app-devmind platform-redis

# 2. Database (platform-postgres must be the pgvector build: ~/platform/postgres/Dockerfile)
APP_DB_PASSWORD=<DB_PASSWORD> ~/platform/create-app-db.sh devmind
docker exec platform-postgres psql -U postgres -d devmind -c 'CREATE EXTENSION IF NOT EXISTS vector'

# 3. App folder: compose.yaml, deploy.sh and .env only
mkdir ~/devmind && cd ~/devmind
curl -fsSLO https://raw.githubusercontent.com/avinash-p05/devmind/master/deploy/deploy.sh && chmod +x deploy.sh
cat > .env   # DB_PASSWORD, ADMIN_TOKEN, LLM_API_KEY (+ LLM_BASE_URL, LLM_MODEL), then chmod 600 .env
./deploy.sh

# 4. Site on the edge proxy (DNS: dev-mind.duckdns.org -> the server)
cp devmind.caddy ~/edge/sites/ && ~/edge/reload.sh

# 5. Index the bundled corpus once
docker compose exec app python scripts/ingest.py data/corpus
```

## Updating and rolling back

```sh
cd ~/devmind && ./deploy.sh                    # latest image
echo IMAGE_TAG=<sha> >> .env && ./deploy.sh    # a specific commit
```

## Notes

- Adding documents and the full-agent benchmark need `ADMIN_TOKEN` (the UI has a field for it).
  Search, chat, incident analysis and the retrieval benchmark are public; chat and incident
  analysis are limited to 10 requests per minute per IP at the edge.
- The database is in the nightly `~/platform/backup.sh` dump with every other app.
- The LLM is any OpenAI-compatible API. Embeddings run locally in the container (bge-small, CPU).
