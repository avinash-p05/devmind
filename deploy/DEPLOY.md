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

# 3. App folder = this repo's deploy/ folder: compose.yaml, deploy.sh, devmind.caddy (+ .env)
mkdir ~/devmind && cd ~/devmind
curl -fsSLO https://raw.githubusercontent.com/avinash-p05/devmind/master/deploy/deploy.sh && chmod +x deploy.sh
cat > .env   # see .env.example in the repo root: DB_PASSWORD, ADMIN_TOKEN, LLM_* (hosted API); chmod 600 .env
./deploy.sh                 # downloads compose.yaml and devmind.caddy, pulls the image, starts it

# 4. Site on the edge proxy (DNS: dev-mind.duckdns.org -> the server)
cp devmind.caddy ~/edge/sites/ && ~/edge/reload.sh

# 5. Index the bundled corpus once
docker compose run --rm worker node dist/scripts/ingest.js data/corpus   # one-off container
```

## Updating and rolling back

```sh
cd ~/devmind && ./deploy.sh                    # latest image
echo IMAGE_TAG=<sha> >> .env && ./deploy.sh    # a specific commit
```

Images up to commit `e13c3b9` contain the Python backend, whose worker starts differently. To go
back to one, set both lines in `.env`; the database needs no change:

```sh
IMAGE_TAG=e13c3b9c20c289b2d3fa6c03cdac88bf80b5c98c
WORKER_COMMAND=python -m app.worker
```

## MCP server

The image also contains the MCP server. It speaks stdio, so nothing is exposed to the internet: the
client starts it over SSH, and SSH is the login. Each session gets its own short-lived container, so
it cannot use up the memory of the live app.

```sh
claude mcp add devmind -- ssh <server> "cd devmind && docker compose run --rm -T worker node dist/src/mcp-server.js"
```

## Notes

- Adding documents and the full-agent benchmark need `ADMIN_TOKEN` (the UI has a field for it).
  Search, chat, incident analysis and the retrieval benchmark are public; chat and incident
  analysis are limited to 10 requests per minute per IP at the edge, and to `LLM_CALLS_PER_HOUR`
  (default 20) LLM calls per hour for all visitors together. Over that, the API answers 429.
- The database is in the nightly platform backup (`~/platform/backup/backup.sh`) with every other app.
- The LLM is any OpenAI-compatible API. Embeddings run locally in the container (bge-small, CPU).
