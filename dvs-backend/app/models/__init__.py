from app.models.academic_record import AcademicRecord
from app.models.document import Document
from app.models.institution import Institution
from app.models.logs import AuditLog, VerificationLog
from app.models.student import Student
from app.models.user import User

__all__ = ["AcademicRecord", "Document", "Institution", "Student", "User", "VerificationLog", "AuditLog"]
