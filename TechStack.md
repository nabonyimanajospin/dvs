# DVS Production System - Tech Stack and Engineering Blueprint

> **Living blueprint.** For day-to-day setup and feature list, see [README.md](./README.md). Last aligned with codebase: **August 2026**.

## 1. Purpose of This Document
This file defines the production architecture for DVS so any developer can join and continue implementation without confusion.

It is designed for a system that is:
- Simple and fast for end users
- Strong against fraud in the background
- Scalable from pilot institutions to national usage
- Maintainable by a small team in early stages

## 2. Product Principle
User-facing experience must remain simple:
- One place to register issued documents
- One place to verify by QR or document ID
- Clear VALID, NOT VALID, or CHECK STATUS decision with controlled metadata

Security and fraud detection run behind the scenes:
- Strong identity and role controls
- Unpredictable IDs
- File integrity checks
- Audit trails and risk monitoring

## 3. Architecture Overview

### 3.1 Frontend (Web)
- Framework: Next.js 16.3 (TypeScript, App Router) + React 19
- UI: Tailwind CSS
- Validation: Zod (forms; expanding coverage)
- API calls: `fetch` via `lib/services/*` with httpOnly cookie auth (`csrf_token` is readable by JS)
- Planned: TanStack Query when client cache complexity warrants it

Why:
- Fast development with strong typing
- Excellent performance for public verify pages
- Good maintainability and onboarding for other developers

### 3.2 Backend (API)
- Framework: FastAPI (Python 3.12+)
- ORM: SQLAlchemy 2.x
- Migrations: Alembic
- Data Validation: Pydantic v2

Why:
- High performance and modern Python ecosystem
- Built-in OpenAPI docs for easier team collaboration
- Clear schema contracts between frontend and backend

### 3.3 Data and Storage
- Primary DB: PostgreSQL
- Object/File Storage: S3-compatible storage (AWS S3 or MinIO)

Why:
- PostgreSQL is reliable, transactional, and production-proven
- S3-compatible storage supports scalable PDF and QR asset handling

### 3.4 Deployment Baseline
- Containerization: Docker
- Reverse Proxy: Nginx
- TLS: HTTPS certificates
- Error Monitoring: Sentry

Why:
- Repeatable deployment in dev/staging/prod
- Secure internet exposure
- Fast troubleshooting in real production incidents

## 4. Security Model (Phase 1 Required)

### 4.1 Identity and Access
- JWT access + refresh token flow
- Role-based access control (RBAC)
- Minimum roles:
  - super_admin
  - institution_admin
  - registrar
  - auditor

### 4.2 Document Identity and Anti-enumeration
- Public document IDs must be unguessable
- Recommended format: ULID or UUIDv7-based identifier with issuer prefix
- Never expose sequential numeric IDs in verification endpoints

### 4.3 Document Integrity
- Registration requires core metadata and **original PDF upload** (stamped before issue)
- System stores SHA-256 of original and **stamped** PDF; public verify trusts stamped hash
- Verification checks:
  - record existence and status (active, revoked, expired, disputed, pending_approval)
  - metadata consistency
  - digital signature on stamped file
  - file hash integrity (upload verify uses stamped bytes)

### 4.4 Fraud Tracking Baseline
- Immutable audit logs for all sensitive actions
- Verification logs with timestamp, request origin, and outcome
- Rate limiting on public verify endpoint
- Suspicious behavior flags:
  - repeated invalid queries from same source
  - high-volume sequential probing patterns

### 4.5 Data Protection
- Data minimization on public verify response
- Avoid exposing unnecessary personal fields
- Retention policy for logs and documents
- Access policy for institution-owned records only

## 5. Functional Modules

### 5.1 Institution Onboarding Module
- Institution submits request
- Super admin reviews and approves/rejects
- Approved institution receives activation path

### 5.2 Document Registration Module
- **3-step UI wizard:** holder → document details → PDF upload & confirm
- Registrar enters metadata: holder, type, department, year, grade/class, evidence type
- **PDF required**; backend stamps QR and signs before activation (or pending approval)
- Maker–checker: registrar → `pending_approval` → institution_admin approves
- System generates a secure public document ID; the holder gets an email code, or a PIN (stored hashed) when they have no email

### 5.3 Public Verification Module
- Input: scan QR or enter document ID
- Output: VALID or INVALID with safe metadata
- Log every verification request

### 5.4 Admin and Risk Module
- Institution lifecycle control
- Revocation and suspension flows
- Risk dashboard for suspicious verification patterns

## 6. API Design Guidelines

### 6.1 Versioning
- Prefix all endpoints with /api/v1

### 6.2 Response Standard
- Consistent JSON envelope:
  - success
  - data
  - error
  - request_id

### 6.3 Security Requirements
- Auth-required for all management endpoints
- Public verify endpoint is open but rate-limited
- Strict input validation with Pydantic

### 6.4 Suggested Endpoint Groups
- /auth
- /institutions
- /documents
- /verification
- /admin
- /audit

## 7. Data Model Baseline (Production)

### 7.1 Institutions
- id (UUID)
- name
- code
- official_email
- status (pending, approved, suspended)
- created_at, updated_at

### 7.2 Users
- id (UUID)
- institution_id
- role
- email
- password_hash
- is_active
- created_at, updated_at

### 7.3 Documents
- id (UUID internal)
- public_document_id (unguessable)
- institution_id
- holder_name
- document_type
- department
- issue_year
- grade_class
- status (active, revoked, expired, disputed, pending_approval)
- qr_url
- file_object_key (optional)
- file_sha256 (optional)
- created_by
- created_at

### 7.4 Verification Logs
- id
- public_document_id
- outcome (valid, invalid)
- ip_hash_or_network_meta
- user_agent
- checked_at

### 7.5 Audit Logs
- id
- actor_user_id
- actor_role
- action
- target_type
- target_id
- metadata_json
- created_at

## 8. Frontend UX Rules
- Keep pages clean and task-focused
- **Institution portal:** role-based sidebar + mobile nav; onboarding checklist for admins
- **Super admin:** tabbed console at `/admin?tab=…`, login at `/dvs-admin`
- Use clear action labels and status chips
- Always show next step after each action (dashboard “recommended next step”, wizard steps)
- Verification page must be mobile-first; institution logo prominent on results

Core screens:
- Login / dvs-admin login
- Institution onboarding request
- Institution dashboard (sidebar)
- 3-step register document wizard
- Pending approvals (admin)
- Public verify page (+ PDF upload verify)
- Super-admin console (tabs)
- Institution settings (logo upload, capabilities)
- Student portal
- Audit logs & verification analytics

## 9. Engineering Standards

### 9.1 Backend Standards
- Use service layer pattern (avoid fat route handlers)
- Separate domain logic from transport layer
- Enforce mypy and linting in CI when introduced
- Write migration for every schema change

### 9.2 Frontend Standards
- Component folder by feature
- Shared form and table components
- Zod schemas mirror backend contract
- Keep data fetching in hooks/services, not UI components

### 9.3 Git and Branching
- main: stable production branch
- develop: integration branch
- feature/* for isolated work
- Use conventional commits for traceability

## 10. Phase Plan

## Phase 1 (Now) - Lean Production Launch
Implemented in current codebase:
- Next.js frontend + FastAPI backend + PostgreSQL
- RBAC (four roles) + httpOnly cookie auth + double-submit CSRF (`csrf_token` readable by JS)
- PDF stamping, QR, per-institution Ed25519 signing
- Maker–checker approval flow
- Student model, bulk import, academic records
- Institution settings, logo upload, evidence types
- Public + file upload verification
- Audit logs with hash chain; super-admin security panel
- Rate limiting (Redis optional, in-memory fallback)
- Docker Compose (dev + prod), Nginx same-origin `/api/` proxy, Sentry hooks
- GitHub Actions CI (migrations, pytest, lint, frontend build, Docker images)

Success criteria:
- One institution can run complete registration and verification flow
- Public verify is stable and safe
- Logs support basic fraud investigation

## Phase 2 - Scale and Hardening
Add when usage grows:
- Redis caching and advanced rate-limits (Redis optional today)
- Background jobs for heavy tasks
- 2FA for privileged accounts
- Advanced anomaly detection rules
- KMS/HSM for institution signing keys (H7)
- Server-side refresh sessions with reuse detection (H9)

## Phase 3 - National/Regulator Alignment
Add with formal partnerships:
- Sector integration APIs
- Expanded compliance controls
- External security audits
- Policy-based mandatory QR standards (if approved)

## 11. Recommended Initial Repository Layout

dvs-project/
- dvs-frontend/
  - src/
  - public/
  - package.json
  - next.config.ts
- dvs-backend/
  - app/
    - api/
    - core/
    - models/
    - schemas/
    - services/
    - repositories/
    - security/
  - alembic/
  - tests/
  - pyproject.toml or requirements files
- infra/
  - docker/
  - nginx/
  - compose files
- docs/
  - architecture
  - API contracts
  - runbooks

## 12. Immediate Build Order (Developer Handover)
1. Set up backend project skeleton and database connection
2. Implement auth + RBAC
3. Implement institution onboarding and approval flow
4. Implement document registration with secure IDs and grade/class
5. Implement verification endpoint and verification logs
6. Integrate QR generation and file storage
7. Build frontend pages for core flows
8. Add audit logs, rate limiting, and Sentry
9. Dockerize and deploy staging

## 13. Non-Negotiable Production Rules
- No plain-text secrets in source code
- No sequential public document identifiers
- No role bypass in API
- No schema change without migration
- No deployment without HTTPS
- No public endpoint without abuse protection

## 14. Final Guidance
Build simple on the surface, strong underneath.

For end users, DVS must feel easy and fast.
For institutions and regulators, DVS must be reliable, secure, and evidence-driven.

This document is the baseline contract for all engineering decisions in the production DVS project.