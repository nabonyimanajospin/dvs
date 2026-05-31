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
    active = "active"
    revoked = "revoked"
    expired = "expired"
    disputed = "disputed"
