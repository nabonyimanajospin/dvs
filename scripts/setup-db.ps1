# DDVS - apply database migrations on Windows (local PostgreSQL)
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "dvs-backend"

Write-Host "DDVS database setup" -ForegroundColor Cyan
Write-Host "Using DATABASE_URL from dvs-backend\.env" -ForegroundColor Gray

Push-Location $Backend

Write-Host "`nChecking Alembic heads..." -ForegroundColor Yellow
alembic heads

Write-Host "`nApplying migrations (alembic upgrade head)..." -ForegroundColor Yellow
alembic upgrade head

Write-Host "`nTesting connection..." -ForegroundColor Yellow
python -c @"
from sqlalchemy import create_engine, text
from app.core.config import settings
engine = create_engine(settings.DATABASE_URL)
with engine.connect() as conn:
    version = conn.execute(text('SELECT version()')).scalar()
    tables = conn.execute(text("""
        SELECT count(*) FROM information_schema.tables
        WHERE table_schema = 'public'
    """)).scalar()
print('Connected OK')
print('PostgreSQL:', version[:60])
print('Public tables:', tables)
"@

Pop-Location

Write-Host "`nDone. Start the API with:" -ForegroundColor Green
Write-Host "  cd dvs-backend; uvicorn app.main:app --reload --port 8000"
