FROM python:3.12-slim

WORKDIR /app

# Install runtime system packages
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Copy and install python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application files
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini .
# The start-up script runs scripts/provision_audit_app_role.py, and an operator needs the break-glass tools
# (scripts/reset_super_admin_password.py) inside the running container.
COPY scripts ./scripts
COPY .env.example ./.env.example
COPY entrypoint.sh ./entrypoint.sh
RUN sed -i 's/\r$//' ./entrypoint.sh && chmod +x ./entrypoint.sh

# Create non-root user and set permissions
RUN groupadd -g 10001 appgroup && \
    useradd -u 10001 -g appgroup -m -s /bin/sh appuser && \
    mkdir -p /app/storage/logos /app/storage/qr /app/storage/stamped && \
    chown -R appuser:appgroup /app

EXPOSE 8000
USER appuser

# Start-up can take a while on the first run (database migrations), hence the long start period.
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD curl -fsS http://127.0.0.1:8000/health || exit 1

ENTRYPOINT ["./entrypoint.sh"]
