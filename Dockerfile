# The DevMind image: the Node.js + TypeScript backend serves the API at /api and the built UI at /.
# (Dockerfile.python: the same app with the Python backend.)
# The same image runs the ingestion worker (command: node dist/src/worker.js).

FROM node:22-alpine AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Compile TypeScript, then drop the development dependencies. Debian rather than Alpine:
# onnxruntime (the embedding model) has no musl build.
FROM node:22-slim AS build
WORKDIR /app
COPY backend-node/package*.json ./
# The install script would download GPU libraries; the CPU ones are already in the package.
ENV ONNXRUNTIME_NODE_INSTALL=skip
RUN npm ci
COPY backend-node/ ./
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY data ./data
# Download the local embedding model at build time, not on the first request.
RUN DATABASE_URL=unused LLM_API_KEY=unused node -e "import('./dist/src/services/embedding/local.js').then((m) => m.embedLocally(['warm up']))" \
    && test -d node_modules/@huggingface/transformers/.cache
COPY --from=ui /ui/dist ./static

# Everything above is root-owned: the app runs as "node" and cannot modify itself.
USER node
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
    CMD node -e "fetch('http://localhost:8000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "dist/src/main.js"]
