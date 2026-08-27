# Stage 1: Build stage
FROM python:3.12-slim AS builder

WORKDIR /build

COPY requirements.txt .
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt

# Stage 2: Runtime stage
FROM python:3.12-slim AS runner

WORKDIR /app

# Install runtime system packages (like curl for healthcheck)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Create non-root system user and group
RUN groupadd -g 10001 appgroup && \
    useradd -u 10001 -g appgroup -m -s /bin/sh appuser

# Copy installed packages from builder
COPY --from=builder /install /usr/local

# Copy application files
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .
COPY .env.example ./.env.example
COPY entrypoint.sh ./entrypoint.sh
RUN sed -i 's/\r$//' ./entrypoint.sh && chmod +x ./entrypoint.sh

# Change ownership of /app
RUN chown -R appuser:appgroup /app

# Expose port and switch user
EXPOSE 8000
USER appuser

ENTRYPOINT ["./entrypoint.sh"]
