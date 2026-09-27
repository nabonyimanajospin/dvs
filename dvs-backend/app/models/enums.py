from enum import Enum


class InstitutionStatus(str, Enum):
    pending = "pending"
    needs_info = "needs_info"
    approved = "approved"
    suspended = "suspended"
    archived = "archived"


class UserRole(str, Enum):
    super_admin = "super_admin"
    institution_admin = "institution_admin"
    registrar = "registrar"
    auditor = "auditor"


class DocumentStatus(str, Enum):
    pending_approval = "pending_approval"
    active = "active"
    revoked = "revoked"
    expired = "expired"
    disputed = "disputed"


class EvidenceType(str, Enum):
    full_transcript = "full_transcript"
    training_record = "training_record"
    completion = "completion"
    attendance = "attendance"
    membership = "membership"
    clearance = "clearance"
    none = "none"


class DocumentType(str, Enum):
    DEG = "DEG"
    TRN = "TRN"
    CRS = "CRS"
    LIC = "LIC"
    CRT = "CRT"
    DIP = "DIP"


class SubscriptionStatus(str, Enum):
    active = "active"
    cancelled = "cancelled"
    past_due = "past_due"


class BillingRecordStatus(str, Enum):
    pending = "pending"
    paid = "paid"
    waived = "waived"
    failed = "failed"
