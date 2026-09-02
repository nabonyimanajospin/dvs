import pytest
from app.models.enums import DocumentStatus
from app.models.student import Student
from app.models.document import Document


def test_link_and_unlink_document_to_student(client, inst_admin_headers, test_inst, db_session):
    # 1. Create a student
    student = Student(
        institution_id=test_inst.id,
        student_number="STU-LINK-001",
        full_name="Jane Doe Link",
        program="BSc Computer Science",
    )
    db_session.add(student)
    db_session.commit()
    db_session.refresh(student)

    # 2. Create an unlinked document
    doc = Document(
        public_document_id="DOC-UNLINKED-999",
        institution_id=test_inst.id,
        holder_name="Unlinked Holder",
        document_type="DEG",
        department="Computer Science",
        issue_year="2025",
        status=DocumentStatus.active,
    )
    db_session.add(doc)
    db_session.commit()
    db_session.refresh(doc)

    # 3. Link document to student
    resp = client.patch(
        f"/api/v1/documents/{doc.public_document_id}/student",
        json={"student_id": str(student.id)},
        headers=inst_admin_headers,
    )
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["student_id"] == str(student.id)
    assert data["holder_name"] == "Jane Doe Link"

    # Verify DB
    db_session.refresh(doc)
    assert str(doc.student_id) == str(student.id)

    # 4. Unlink document
    resp_unlink = client.patch(
        f"/api/v1/documents/{doc.public_document_id}/student",
        json={"student_id": None},
        headers=inst_admin_headers,
    )
    assert resp_unlink.status_code == 200
    data_unlink = resp_unlink.json()["data"]
    assert data_unlink["student_id"] is None

    # Verify DB
    db_session.refresh(doc)
    assert doc.student_id is None


def test_admin_list_all_documents(client, super_admin_headers, test_inst, db_session):
    # Ensure at least one document exists
    doc = Document(
        public_document_id="DOC-GLOBAL-ADMIN-001",
        institution_id=test_inst.id,
        holder_name="Global Test Holder",
        document_type="TRN",
        department="IT",
        issue_year="2026",
        status=DocumentStatus.active,
    )
    db_session.add(doc)
    db_session.commit()

    resp = client.get("/api/v1/admin/documents?limit=10", headers=super_admin_headers)
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert "items" in data
    assert data["total"] >= 1
    found = any(item["public_document_id"] == "DOC-GLOBAL-ADMIN-001" for item in data["items"])
    assert found
