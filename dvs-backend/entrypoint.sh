#!/bin/sh
set -e

if [ -n "$DATABASE_URL" ]; then
  if [ "$SKIP_MIGRATIONS" = "true" ] || [ "$SKIP_MIGRATIONS" = "1" ]; then
    echo "SKIP_MIGRATIONS is set. Skipping automatic Alembic migrations on startup."
  else
    echo "Running database migrations..."
    alembic upgrade head
    echo "Migrations complete."
  fi
fi

exec uvicorn app.main:app --host 0.0.0.0 --port 8000
