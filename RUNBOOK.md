# DVS Deployment Runbook

## Overview
This runbook covers the standard deployment procedures and operational checks for the Digital Verification System (DVS).

## Pre-deployment Checklist
1. Ensure all environment variables are correctly populated (see `.env.example`).
2. Verify Redis and PostgreSQL are up and running.
3. Validate API keys for Stripe, SendGrid, and Supabase.

## Deployment Steps
1. Navigate to the project root.
2. Build frontend and backend containers (if using Docker).
3. Apply database migrations: `cd dvs-backend && alembic upgrade head`.
4. Run the validation script to ensure services are responsive: `python verify_deployment.py`

## Rollback Procedures
- Revert the database via Alembic if the schema fails.
- Re-deploy the previous known working image tag.
