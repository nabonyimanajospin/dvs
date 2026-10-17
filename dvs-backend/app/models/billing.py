import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, JSONB_Type
from app.models.enums import BillingRecordStatus, SubscriptionStatus


class SubscriptionPlan(Base):
    __tablename__ = "subscription_plans"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # Catalog list price (cents). Effective charge may still be 0 while early access / charges off.
    price_monthly_cents: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    price_annual_rwf: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    overage_per_doc_rwf: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="RWF", nullable=False)
    document_limit_monthly: Mapped[int | None] = mapped_column(Integer, nullable=True)

    user_limit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Structured marketing / entitlement bullets for pricing cards
    features: Mapped[list] = mapped_column(JSONB_Type, default=list, nullable=False)
    badge: Mapped[str | None] = mapped_column(String(60), nullable=True)
    cta_label: Mapped[str] = mapped_column(String(80), default="Select plan", nullable=False)
    billing_interval: Mapped[str] = mapped_column(String(20), default="month", nullable=False)
    period_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    trial_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_public: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_selectable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=lambda: datetime.now(timezone.utc), nullable=False
    )


class InstitutionSubscription(Base):
    __tablename__ = "institution_subscriptions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    institution_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("institutions.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    plan_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("subscription_plans.id"), nullable=False)
    status: Mapped[SubscriptionStatus] = mapped_column(
        Enum(SubscriptionStatus, name="subscription_status"),
        default=SubscriptionStatus.active,
        nullable=False,
    )
    is_comped: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    comp_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Optional expiry for comped grants. NULL = no expiry. When set and past, the
    # scheduler downgrades the institution to the free plan automatically.
    comp_end_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    started_at: Mapped[datetime] = mapped_column(
        DateTime, default=lambda: datetime.now(timezone.utc), nullable=False
    )
    current_period_start: Mapped[datetime] = mapped_column(
        DateTime, default=lambda: datetime.now(timezone.utc), nullable=False
    )
    # Null = no expiry (complimentary / early access). Set when paid billing periods apply.
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    payment_customer_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Documents left over from the previous period when the same plan was renewed before it ended. They add to
    # the plan's own monthly limit for the current period only, and are 0 after any other change of plan.
    carried_documents: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)

    plan: Mapped["SubscriptionPlan"] = relationship("SubscriptionPlan")


class BillingRecord(Base):
    __tablename__ = "billing_records"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    institution_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False
    )
    plan_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("subscription_plans.id"), nullable=True)
    amount_cents: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="USD", nullable=False)
    status: Mapped[BillingRecordStatus] = mapped_column(
        Enum(BillingRecordStatus, name="billing_record_status"),
        default=BillingRecordStatus.waived,
        nullable=False,
    )
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    period_start: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    period_end: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    payment_provider: Mapped[str | None] = mapped_column(String(20), nullable=True)
    provider_reference: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=lambda: datetime.now(timezone.utc), nullable=False
    )
