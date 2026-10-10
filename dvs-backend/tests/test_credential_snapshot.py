"""
Tests for T03 — Immutable credential snapshot.

Covers:
  1. freeze_credential_snapshot produces deterministic JSON.
  2. The snapshot version field is always present and correct.
  3. snapshot_diverged_fields returns [] for a document with no snapshot (legacy).
  4. snapshot_diverged_fields returns [] when no field changed.
  5. snapshot_diverged_fields detects a changed holder_name.
  6. snapshot_diverged_fields detects a changed document_type.
  7. snapshot_diverged_fields detects a changed department.
  8. Editing student records does NOT affect diverged_fields (student data is
     not part of the certified snapshot — it is contextual, not issuer-certified).
  9. A corrupt/invalid snapshot returns [] instead of raising.
 10. snapshot_diverged_fields reports evidence metadata that no longer matches the signed metadata_hash.
 11. freeze_credential_snapshot round-trips through snapshot_diverged_fields cleanly
     when attached to a synthetic document row.
 12. approve_document_record (mocked) writes credential_snapshot and snapshot_version.

All tests are self-contained and use no live DB, no filesystem, no HTTP.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from types import SimpleNamespace

from app.services.evidence_metadata import metadata_canonical_hash
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest

from app.services.signing import (
    SNAPSHOT_VERSION,
    freeze_credential_snapshot,
    snapshot_diverged_fields,
    verify_signature_for_institution,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_institution(code: str = "AUCA") -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid4(),
        code=code,
        name="Test University",
        signing_private_key_pem=None,
        signing_public_key_pem=None,
    )


def _make_snap_kwargs(**overrides) -> dict:
    base = dict(
        public_document_id="AUCA-DEG-2026-001",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class="First Class",
        evidence_type="full_transcript",
        expires_at=None,
        stamped_file_sha256="abc123",
        file_sha256="original456",
        metadata_hash=metadata_canonical_hash({}),  # matches a row with no metadata
        institution_code="AUCA",
    )
    base.update(overrides)
    return base


def _make_document_row(snapshot_json: str | None = None, **overrides) -> SimpleNamespace:
    """Return a synthetic Document row for testing snapshot_diverged_fields."""
    inst = _make_institution("AUCA")
    base = dict(
        public_document_id="AUCA-DEG-2026-001",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class="First Class",
        evidence_type="full_transcript",
        expires_at=None,
        stamped_file_sha256="abc123",
        file_sha256="original456",
        institution=inst,
        credential_snapshot=snapshot_json,
        snapshot_version=SNAPSHOT_VERSION if snapshot_json else None,
    )
    base.update(overrides)
    return SimpleNamespace(**base)


# ---------------------------------------------------------------------------
# 1. Deterministic output
# ---------------------------------------------------------------------------

class TestFreezeCredentialSnapshot:

    def test_returns_valid_json(self):
        raw = freeze_credential_snapshot(**_make_snap_kwargs())
        parsed = json.loads(raw)
        assert isinstance(parsed, dict)

    def test_version_field_is_correct(self):
        parsed = json.loads(freeze_credential_snapshot(**_make_snap_kwargs()))
        assert parsed["v"] == SNAPSHOT_VERSION

    def test_output_is_deterministic(self):
        """Same inputs must always produce the same bytes — sort_keys guarantees this."""
        a = freeze_credential_snapshot(**_make_snap_kwargs())
        b = freeze_credential_snapshot(**_make_snap_kwargs())
        assert a == b

    def test_holder_name_is_stripped(self):
        raw = freeze_credential_snapshot(**_make_snap_kwargs(holder_name="  Alice  "))
        assert json.loads(raw)["holder_name"] == "Alice"

    def test_document_type_is_uppercased(self):
        raw = freeze_credential_snapshot(**_make_snap_kwargs(document_type="deg"))
        assert json.loads(raw)["document_type"] == "DEG"

    def test_institution_code_is_uppercased(self):
        raw = freeze_credential_snapshot(**_make_snap_kwargs(institution_code="auca"))
        assert json.loads(raw)["institution_code"] == "AUCA"

    def test_none_expires_at_is_stored_as_null(self):
        raw = freeze_credential_snapshot(**_make_snap_kwargs(expires_at=None))
        assert json.loads(raw)["expires_at"] is None

    def test_expires_at_stored_as_iso_string(self):
        dt = datetime(2027, 12, 31, 0, 0, 0, tzinfo=timezone.utc)
        raw = freeze_credential_snapshot(**_make_snap_kwargs(expires_at=dt))
        parsed = json.loads(raw)
        assert "2027-12-31" in parsed["expires_at"]

    def test_null_grade_class_stored_as_null(self):
        raw = freeze_credential_snapshot(**_make_snap_kwargs(grade_class=None))
        assert json.loads(raw)["grade_class"] is None


# ---------------------------------------------------------------------------
# 2. snapshot_diverged_fields — no snapshot (legacy documents)
# ---------------------------------------------------------------------------

class TestSnapshotDivergedFieldsLegacy:

    def test_no_snapshot_returns_empty_list(self):
        row = _make_document_row(snapshot_json=None)
        assert snapshot_diverged_fields(row) == []

    def test_empty_string_snapshot_returns_empty_list(self):
        row = _make_document_row(snapshot_json="")
        assert snapshot_diverged_fields(row) == []

    def test_corrupt_json_returns_empty_list_not_raise(self):
        row = _make_document_row(snapshot_json="{not valid json")
        assert snapshot_diverged_fields(row) == []

    def test_future_schema_version_returns_empty_list(self):
        snap = json.dumps({"v": 999, "public_document_id": "X"})
        row = _make_document_row(snapshot_json=snap)
        assert snapshot_diverged_fields(row) == []


# ---------------------------------------------------------------------------
# 3. snapshot_diverged_fields — unchanged document
# ---------------------------------------------------------------------------

class TestSnapshotDivergedFieldsUnchanged:

    def _approved_doc(self) -> SimpleNamespace:
        """Simulate a document that was just approved — snapshot matches live data."""
        snap = freeze_credential_snapshot(**_make_snap_kwargs())
        return _make_document_row(snapshot_json=snap)

    def test_no_divergence_on_fresh_approval(self):
        row = self._approved_doc()
        assert snapshot_diverged_fields(row) == []


# ---------------------------------------------------------------------------
# 4. snapshot_diverged_fields — individual field edits
# ---------------------------------------------------------------------------

class TestSnapshotDivergedFieldsChanged:

    def _snap(self) -> str:
        return freeze_credential_snapshot(**_make_snap_kwargs())

    def test_holder_name_change_detected(self):
        snap = self._snap()
        row = _make_document_row(snapshot_json=snap, holder_name="Different Name")
        assert "holder_name" in snapshot_diverged_fields(row)

    def test_document_type_change_detected(self):
        snap = self._snap()
        row = _make_document_row(snapshot_json=snap, document_type="TRN")
        assert "document_type" in snapshot_diverged_fields(row)

    def test_department_change_detected(self):
        snap = self._snap()
        row = _make_document_row(snapshot_json=snap, department="Law")
        assert "department" in snapshot_diverged_fields(row)

    def test_issue_year_change_detected(self):
        snap = self._snap()
        row = _make_document_row(snapshot_json=snap, issue_year=2020)
        assert "issue_year" in snapshot_diverged_fields(row)

    def test_grade_class_change_detected(self):
        snap = self._snap()
        row = _make_document_row(snapshot_json=snap, grade_class="Second Class")
        assert "grade_class" in snapshot_diverged_fields(row)

    def test_evidence_type_change_detected(self):
        snap = self._snap()
        row = _make_document_row(snapshot_json=snap, evidence_type="clearance")
        assert "evidence_type" in snapshot_diverged_fields(row)

    def test_stamped_hash_change_detected(self):
        snap = self._snap()
        row = _make_document_row(snapshot_json=snap, stamped_file_sha256="tampered_hash")
        assert "stamped_file_sha256" in snapshot_diverged_fields(row)

    def test_result_is_sorted(self):
        """Return value must be lexicographically sorted."""
        snap = self._snap()
        row = _make_document_row(
            snapshot_json=snap,
            holder_name="Zara",
            department="Law",
        )
        diverged = snapshot_diverged_fields(row)
        assert diverged == sorted(diverged)


# ---------------------------------------------------------------------------
# 5. Student record edits do NOT affect the snapshot
# ---------------------------------------------------------------------------

class TestStudentDataNotCertified:

    def test_student_object_not_in_diverged_fields(self):
        """Academic records are contextual; editing them must not appear in diverged_fields."""
        snap = freeze_credential_snapshot(**_make_snap_kwargs())
        # Attach a student with changed data — the snapshot has no student fields
        row = _make_document_row(
            snapshot_json=snap,
            student=SimpleNamespace(
                id=uuid4(),
                email="changed@example.com",
                student_number="S2099",
                program="Law",
                department="Law",
                level="Year 4",
                enrollment_year=2025,
                graduation_year=2029,
                academic_records=[],
            ),
        )
        # Nothing in snapshot_diverged_fields relates to student — must be empty
        assert snapshot_diverged_fields(row) == []


# ---------------------------------------------------------------------------
# 6. approve_document_record writes snapshot (integration-style mock test)
# ---------------------------------------------------------------------------

class TestApproveDocumentWritesSnapshot:

    def test_snapshot_and_version_set_on_approval(self):
        """approve_document_record must write credential_snapshot and snapshot_version=1."""
        from app.services.document_service import approve_document_record
        from app.models.enums import DocumentStatus, UserRole, InstitutionStatus

        # --- Build a minimal institution ---
        inst = SimpleNamespace(
            id=uuid4(),
            code="AUCA",
            name="Test University",
            status=InstitutionStatus.approved,
            terms_agreed_at=datetime.now(timezone.utc),
            signing_private_key_pem=None,
            signing_public_key_pem=None,
            signing_key_created_at=None,
            allow_public_pdf=True,
            holder_label="Student",
            logo_url=None,
            website=None,
            official_email="admin@auca.ac.rw",
        )

        actor_id = uuid4()
        creator_id = uuid4()  # different from actor so maker-checker passes

        actor = SimpleNamespace(
            id=actor_id,
            role=UserRole.institution_admin,
            institution_id=inst.id,
            institution=inst,
            must_change_password=False,
            password_changed_at=datetime.now(timezone.utc),
        )

        pdf_bytes = b"%PDF-1.4\ntest content\n%%EOF\n"
        fake_stamped = b"%PDF-1.4\nstamped\n%%EOF\n"

        doc = SimpleNamespace(
            id=uuid4(),
            public_document_id="AUCA-DEG-2026-SNAP01",
            institution_id=inst.id,
            institution=inst,
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            grade_class="First Class",
            evidence_type="full_transcript",
            expires_at=None,
            status=DocumentStatus.pending_approval,
            created_by=creator_id,
            file_object_key="some/file.pdf",
            file_sha256=hashlib.sha256(pdf_bytes).hexdigest(),
            stamped_pdf_key=None,
            stamped_file_sha256=None,
            qr_code_path=None,
            signature=None,
            credential_snapshot=None,
            snapshot_version=None,
            verification_pin_hash=None,
            document_metadata={},
            revoke_reason=None,
            student=None,
            holder_email=None,
            last_modified_at=None,
            last_modified_by=None,
            code="AUCA",
            docs_issued_count=0,
        )

        db = MagicMock()
        q = MagicMock()
        q.filter.return_value = q
        q.with_for_update.return_value = q
        q.first.return_value = doc
        db.query.return_value = q
        db.begin_nested.return_value.__enter__ = MagicMock(return_value=None)
        db.begin_nested.return_value.__exit__ = MagicMock(return_value=False)

        with (
            patch("app.services.billing_service.assert_can_issue_document"),
            patch("app.services.document_service.storage") as mock_storage,
            patch("app.services.document_service.generate_qr_bytes", return_value=b"QR"),
            patch("app.services.document_service.embed_qr_in_pdf", return_value=fake_stamped),
            patch("app.services.document_service.sign_document_for_institution", return_value="fakesig"),
            patch("app.services.document_service.metadata_canonical_hash", return_value="metahash"),
            patch("app.services.document_service.write_audit_log"),
            patch("app.services.trial_service.atomic_increment_document_count"),
            patch("app.services.document_service._notify_holder_document_approved"),
            patch("app.services.document_service.invalidate_verify_cache"),
            patch("app.services.document_service.invalidate_institution_stats"),
        ):
            mock_storage.return_value.read.return_value = pdf_bytes
            mock_storage.return_value.save.return_value = None

            result = approve_document_record(db, actor, doc.public_document_id)

        # The snapshot must have been written and be valid JSON
        assert result.credential_snapshot is not None, "credential_snapshot must be set after approval"
        assert result.snapshot_version == 2, "snapshot_version must be 2"

        snap = json.loads(result.credential_snapshot)
        assert snap["v"] == SNAPSHOT_VERSION
        assert snap["holder_name"] == "Jean Pierre"
        assert snap["document_type"] == "DEG"
        assert snap["institution_code"] == "AUCA"


class TestR10V2SignatureVerification:
    """R10: Regression tests for v2 credential snapshot signature verification and tamper defense."""

    def test_v2_signature_validates_cleanly_via_verify_signature_for_institution(self):
        from cryptography.hazmat.primitives.asymmetric import ed25519
        from cryptography.hazmat.primitives import serialization
        import base64

        private_key = ed25519.Ed25519PrivateKey.generate()
        public_pem = private_key.public_key().public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        ).decode()

        inst = _make_institution("AUCA")
        inst.signing_public_key_pem = public_pem

        snapshot_json = freeze_credential_snapshot(**_make_snap_kwargs())
        # Sign the v2 snapshot directly
        sig_bytes = private_key.sign(snapshot_json.encode())
        sig_b64 = base64.b64encode(sig_bytes).decode()

        # 1. Valid snapshot and signature
        valid = verify_signature_for_institution(
            institution=inst,
            public_document_id="AUCA-DEG-2026-001",
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            signature_b64=sig_b64,
            credential_snapshot=snapshot_json,
            snapshot_version=2,
        )
        assert valid is True

        # 2. Mutated snapshot must fail verification (tamper detection)
        tampered_snapshot = freeze_credential_snapshot(**_make_snap_kwargs(holder_name="Impostor"))
        tampered_valid = verify_signature_for_institution(
            institution=inst,
            public_document_id="AUCA-DEG-2026-001",
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            signature_b64=sig_b64,
            credential_snapshot=tampered_snapshot,
            snapshot_version=2,
        )
        assert tampered_valid is False


# ---------------------------------------------------------------------------
# Evidence metadata is covered through the signed metadata_hash
# ---------------------------------------------------------------------------

class TestMetadataDivergence:

    def _row(self, signed_meta: dict, live_meta: dict) -> SimpleNamespace:
        snap = freeze_credential_snapshot(**_make_snap_kwargs(metadata_hash=metadata_canonical_hash(signed_meta)))
        return _make_document_row(snapshot_json=snap, document_metadata=live_meta)

    def test_unchanged_metadata_is_not_reported(self):
        meta = {"valid_until": "2027-01-01"}
        assert snapshot_diverged_fields(self._row(meta, dict(meta))) == []

    def test_changed_metadata_is_reported(self):
        row = self._row({"valid_until": "2027-01-01"}, {"valid_until": "2099-01-01"})
        assert snapshot_diverged_fields(row) == ["metadata_hash"]
