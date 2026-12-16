# server/Dockerfile
FROM node:20-slim AS base

# Install Python and tools for the solver
RUN apt-get update && apt-get install -y \
    python3 \
    python3-pip \
    python3-venv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Setup Python environment for OR-Tools
COPY scheduler/requirements.txt ./scheduler/
RUN python3 -m venv /app/scheduler/venv
RUN /app/scheduler/venv/bin/pip install --no-cache-dir -r ./scheduler/requirements.txt

# Setup Node.js app
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --only=production

COPY server/ ./
COPY scheduler/ /app/scheduler/

ENV NODE_ENV=production
ENV PYTHON_EXECUTABLE=/app/scheduler/venv/bin/python

EXPOSE 5000

CMD ["npm", "start"]
