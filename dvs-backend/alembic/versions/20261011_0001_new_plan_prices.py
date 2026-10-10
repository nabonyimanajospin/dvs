"""Set the launch prices and monthly limits of the three paid plans.

Starter 150 a month for 150,000 RWF a year, Growth 350 for 300,000, Institutional 700 for 600,000.
The monthly price is a tenth of the yearly one (two months free, about 17% off). The limit is a
hard cap, so no per-document overage is shown.

Revision ID: 20261011_0001
Revises: 20261009_0001
"""
import json

import sqlalchemy as sa
from alembic import op

revision = "20261011_0001"
down_revision = "20261009_0001"
branch_labels = None
depends_on = None

# slug: (yearly price, monthly documents, overage per document)
NEW = {"starter": (150000, 150, 0), "growth": (300000, 350, 0), "institutional": (600000, 700, 0)}
OLD = {"starter": (150000, 100, 80), "growth": (500000, 500, 65), "institutional": (2250000, 3000, 55)}


def _apply(values: dict) -> None:
    bind = op.get_bind()
    for slug, (annual, limit, overage) in values.items():
        rows = bind.execute(sa.text("SELECT id, features FROM subscription_plans WHERE slug = :s"), {"s": slug}).fetchall()
        for row_id, features in rows:
            items = features if isinstance(features, list) else json.loads(features or "[]")
            if items and isinstance(items[0], dict) and "documents / month" in str(items[0].get("label", "")):
                items[0]["label"] = f"Up to {limit:,} documents / month ({limit * 12:,} / year)"
            bind.execute(
                sa.text(
                    "UPDATE subscription_plans SET price_annual_rwf = :a, document_limit_monthly = :l, "
                    "overage_per_doc_rwf = :o, features = CAST(:f AS JSONB) WHERE id = :i"
                ),
                {"a": annual, "l": limit, "o": overage, "f": json.dumps(items), "i": row_id},
            )


def upgrade() -> None:
    _apply(NEW)


def downgrade() -> None:
    _apply(OLD)
