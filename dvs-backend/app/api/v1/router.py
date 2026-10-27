from fastapi import APIRouter

from app.api.v1.endpoints import (
    admin,
    admin_operations,
    auth,
    batches,
    documents,
    institutions,
    metrics,
    payment_admin,
    report_schedules,
    search,
    student_portal,
    students,
    system_admin,
    system_ops,
    templates,
    verification,
    webhooks,
)

api_router = APIRouter()
api_router.include_router(admin_operations.router, tags=["admin-operations"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(webhooks.router, prefix="/webhooks", tags=["webhooks"])
api_router.include_router(institutions.router, prefix="/institutions", tags=["institutions"])
api_router.include_router(documents.router, prefix="/documents", tags=["documents"])
api_router.include_router(batches.router, prefix="/batches", tags=["batches"])
api_router.include_router(report_schedules.router, prefix="/report-schedules", tags=["report-schedules"])
api_router.include_router(templates.router, prefix="/templates", tags=["templates"])
api_router.include_router(students.router, prefix="/students", tags=["students"])
api_router.include_router(verification.router, prefix="/verification", tags=["verification"])
api_router.include_router(student_portal.router, prefix="/student-portal", tags=["student-portal"])
api_router.include_router(admin.router, prefix="/admin", tags=["admin"])
api_router.include_router(payment_admin.router, prefix="/admin/payments", tags=["admin-payments"])
api_router.include_router(search.router, prefix="/search", tags=["search"])
api_router.include_router(metrics.router, prefix="/metrics", tags=["metrics"])
api_router.include_router(system_ops.router, tags=["system"])
api_router.include_router(system_admin.router, prefix="/admin/system", tags=["admin-system"])
