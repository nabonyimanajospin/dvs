"""initial schema

Revision ID: 20260422_0001
Revises: None
Create Date: 2026-04-22 20:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "20260422_0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        CREATE TYPE institution_status AS ENUM ('pending', 'approved', 'suspended');
        CREATE TYPE user_role AS ENUM ('super_admin', 'institution_admin', 'registrar', 'auditor');
        CREATE TYPE document_status AS ENUM ('active', 'revoked', 'expired', 'disputed');

        CREATE TABLE institutions (
            id UUID PRIMARY KEY,
            name VARCHAR(200) NOT NULL UNIQUE,
            code VARCHAR(20) NOT NULL UNIQUE,
            official_email VARCHAR(200) NOT NULL UNIQUE,
            pending_password_hash VARCHAR(255),
            status institution_status NOT NULL,
            created_at TIMESTAMP NOT NULL,
            updated_at TIMESTAMP NOT NULL
        );

        CREATE TABLE users (
            id UUID PRIMARY KEY,
            institution_id UUID REFERENCES institutions(id),
            role user_role NOT NULL,
            email VARCHAR(200) NOT NULL UNIQUE,
            password_hash VARCHAR(255) NOT NULL,
            is_active BOOLEAN NOT NULL,
            created_at TIMESTAMP NOT NULL
        );

        CREATE TABLE documents (
            id UUID PRIMARY KEY,
            public_document_id VARCHAR(80) NOT NULL UNIQUE,
            institution_id UUID NOT NULL REFERENCES institutions(id),
            holder_name VARCHAR(200) NOT NULL,
            document_type VARCHAR(20) NOT NULL,
            department VARCHAR(120) NOT NULL,
            issue_year INTEGER NOT NULL,
            grade_class VARCHAR(80),
            status document_status NOT NULL,
            revoke_reason TEXT,
            expires_at TIMESTAMP,
            qr_code_path VARCHAR(255) NOT NULL,
            file_object_key VARCHAR(255),
            file_sha256 VARCHAR(64),
            stamped_pdf_key VARCHAR(255),
            signature TEXT,
            created_by UUID NOT NULL REFERENCES users(id),
            created_at TIMESTAMP NOT NULL,
            revoked_at TIMESTAMP
        );

        CREATE INDEX ix_documents_public_document_id ON documents(public_document_id);

        CREATE TABLE verification_logs (
            id SERIAL PRIMARY KEY,
            public_document_id VARCHAR(80) NOT NULL,
            outcome VARCHAR(20) NOT NULL,
            requester_ip VARCHAR(80),
            user_agent VARCHAR(255),
            checked_at TIMESTAMP NOT NULL
        );

        CREATE INDEX ix_verification_logs_public_document_id ON verification_logs(public_document_id);

        CREATE TABLE audit_logs (
            id SERIAL PRIMARY KEY,
            actor_user_id UUID,
            actor_role VARCHAR(50),
            action VARCHAR(120) NOT NULL,
            target_type VARCHAR(80) NOT NULL,
            target_id VARCHAR(120),
            metadata_json TEXT,
            created_at TIMESTAMP NOT NULL,
            chain_hash VARCHAR(64)
        );
    """)


def downgrade() -> None:
    op.execute("""
        DROP TABLE IF EXISTS audit_logs;
        DROP TABLE IF EXISTS verification_logs;
        DROP TABLE IF EXISTS documents;
        DROP TABLE IF EXISTS users;
        DROP TABLE IF EXISTS institutions;
        DROP TYPE IF EXISTS document_status;
        DROP TYPE IF EXISTS user_role;
        DROP TYPE IF EXISTS institution_status;
    """)
