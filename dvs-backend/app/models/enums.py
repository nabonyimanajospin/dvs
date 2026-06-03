from enum import Enum


class InstitutionStatus(str, Enum):
    pending = "pending"
    approved = "approved"
    suspended = "suspended"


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
