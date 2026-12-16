# server/Dockerfile
FROM node:20-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Build Python virtual environment for OR-Tools
COPY scheduler/requirements.txt ./scheduler/requirements.txt
RUN python3 -m venv /app/scheduler/venv \
    && /app/scheduler/venv/bin/pip install --no-cache-dir -r ./scheduler/requirements.txt

# Install Node production dependencies
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev

# Production runtime image
FROM node:20-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    poppler-utils \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -r appuser \
    && useradd -r -g appuser -d /app appuser

WORKDIR /app

COPY --from=builder /app/scheduler/venv /app/scheduler/venv
COPY --from=builder /app/server/node_modules /app/server/node_modules

COPY server/ /app/server/
COPY scheduler/ /app/scheduler/

RUN mkdir -p /app/server/logs \
    && chown -R appuser:appuser /app

WORKDIR /app/server

ENV NODE_ENV=production
ENV PYTHON_EXECUTABLE=/app/scheduler/venv/bin/python

USER appuser

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:5000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "index.js"]
