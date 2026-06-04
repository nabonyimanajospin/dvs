#!/bin/sh
set -e

if [ -n "$DATABASE_URL" ]; then
  echo "Running database migrations..."
  alembic upgrade head
  echo "Migrations complete."
fi

exec uvicorn app.main:app --host 0.0.0.0 --port 8000
