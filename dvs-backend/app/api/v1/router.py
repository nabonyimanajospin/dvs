from fastapi import APIRouter

from app.api.v1.endpoints import admin, auth, documents, institutions, students, verification

api_router = APIRouter()
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(institutions.router, prefix="/institutions", tags=["institutions"])
api_router.include_router(documents.router, prefix="/documents", tags=["documents"])
api_router.include_router(students.router, prefix="/students", tags=["students"])
api_router.include_router(verification.router, prefix="/verification", tags=["verification"])
api_router.include_router(admin.router, prefix="/admin", tags=["admin"])
