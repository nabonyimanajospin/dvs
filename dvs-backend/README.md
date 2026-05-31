# DVS Backend (FastAPI)

## Quick Start

1. Create and activate a virtual environment.
2. Install dependencies:

   pip install -r requirements.txt

3. Copy .env.example to .env and update values.
4. Apply migrations:

   alembic upgrade head

5. Run API:

   uvicorn app.main:app --reload

6. Open docs:

   http://127.0.0.1:8000/docs

## Notes
- This is a lean production baseline for Phase 1.
- Replace local file storage with S3-compatible storage before internet-scale launch.
- Alembic is scaffolded in this repository. Use it before every schema change.

## Alembic Quick Commands
- Create migration: alembic revision --autogenerate -m "your message"
- Apply migration: alembic upgrade head
- Initial migration included: 20260422_0001_initial_schema.py

## Architecture Guidance
- API handlers keep transport concerns and delegate business orchestration to services.
- API responses follow a shared envelope shape: success, data, error, request_id.
- Request IDs are attached per request for traceability and future service integration.
