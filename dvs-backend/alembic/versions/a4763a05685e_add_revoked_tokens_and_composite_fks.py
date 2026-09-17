"""Add revoked_tokens and composite FKs

Revision ID: a4763a05685e
Revises: 9cd684272092
Create Date: 2026-09-15 19:00:17.244500
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a4763a05685e'
down_revision: Union[str, None] = '9cd684272092'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create revoked_tokens table and index
    op.create_table('revoked_tokens',
        sa.Column('jti', sa.String(length=120), nullable=False),
        sa.Column('revoked_at', sa.DateTime(), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('jti')
    )
    op.create_index(op.f('ix_revoked_tokens_expires_at'), 'revoked_tokens', ['expires_at'], unique=False)

    # 2. Create unique constraint on students(id, institution_id) BEFORE creating FKs referencing it
    op.create_unique_constraint('uq_students_id_institution', 'students', ['id', 'institution_id'])

    # 3. Drop old student FKs and add composite FKs (student_id, institution_id)
    op.drop_constraint('academic_records_student_id_fkey', 'academic_records', type_='foreignkey')
    op.create_foreign_key('fk_academic_records_student_institution', 'academic_records', 'students', ['student_id', 'institution_id'], ['id', 'institution_id'])
    op.drop_constraint('documents_student_id_fkey', 'documents', type_='foreignkey')
    op.create_foreign_key('fk_documents_student_institution', 'documents', 'students', ['student_id', 'institution_id'], ['id', 'institution_id'])

    # 4. Add institution columns with server default for backward compatibility
    is_pg = op.get_bind().dialect.name == "postgresql"
    server_def = sa.text("'[]'::jsonb") if is_pg else sa.text("'[]'")
    op.add_column('institutions', sa.Column('retired_public_keys', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False, server_default=server_def))
    op.add_column('institutions', sa.Column('trial_paused_at', sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column('institutions', 'trial_paused_at')
    op.drop_column('institutions', 'retired_public_keys')
    op.drop_constraint('fk_documents_student_institution', 'documents', type_='foreignkey')
    op.create_foreign_key('documents_student_id_fkey', 'documents', 'students', ['student_id'], ['id'])
    op.drop_constraint('fk_academic_records_student_institution', 'academic_records', type_='foreignkey')
    op.create_foreign_key('academic_records_student_id_fkey', 'academic_records', 'students', ['student_id'], ['id'])
    op.drop_constraint('uq_students_id_institution', 'students', type_='unique')
    op.drop_index(op.f('ix_revoked_tokens_expires_at'), table_name='revoked_tokens')
    op.drop_table('revoked_tokens')
