"""Uploading a class of certificates the way an office really does it (real PostgreSQL, real files).

Phone photos next to PDFs, one damaged scan, somebody who is not on the register yet, and somebody without an
email: none of these may stop the rest of the batch or leave a person stuck.
"""
import io
import json
import uuid
import zipfile

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from reportlab.pdfgen import canvas

from app.api import deps
from app.core.database import get_db
from app.main import app
from app.models.certificate_batch import BatchRecipient
from app.models.document import Document
from app.models.enums import UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.student import Student
from app.models.user import User
from app.services import document_service, upload_validation
from app.services.billing_service import seed_subscription_plans
from app.services.holder_access import hash_pin
from tests.test_signed_record_integrity import NOW, world  # noqa: F401  (fixture)

CHECK_PDF = upload_validation.validate_pdf_content  # the real check: the shared test setup replaces it with a dummy
DAMAGED = b"%PDF-1.4 this scan was cut off"


class Memory:
    def __init__(self):
        self.files = {}

    def save(self, key, content): self.files[key] = content
    def read(self, key): return self.files[key]
    def exists(self, key): return key in self.files
    def delete(self, key): self.files.pop(key, None)


@pytest.fixture
def client(world, monkeypatch):  # noqa: F811
    db, store = world["db"], Memory()
    monkeypatch.setattr(upload_validation, "validate_pdf_content", CHECK_PDF)
    monkeypatch.setattr(document_service, "validate_pdf_content", CHECK_PDF, raising=False)
    for place in ("app.services.document_service.storage", "app.services.batch_service.storage", "app.services.storage.storage"):
        monkeypatch.setattr(place, lambda: store)
    seed_subscription_plans(db)
    world["inst"].billing_status, world["inst"].paid_status = "active_paid", "paid"
    world["inst"].has_students = True
    world["student"].email = "aline@example.com"
    world["student"].department = "Technology"
    db.commit()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: world["admin"]
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def pdf(*lines):
    out = io.BytesIO()
    page = canvas.Canvas(out)
    for row, line in enumerate(lines):
        page.drawString(80, 700 - 30 * row, line)
    page.save()
    return out.getvalue()


def photo(kind="JPEG"):
    image = Image.new("RGB", (600, 400), "white")
    ImageDraw.Draw(image).text((40, 40), uuid.uuid4().hex, fill="black")
    out = io.BytesIO()
    image.save(out, kind)
    return out.getvalue()


def zipped(files):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return out.getvalue()


def upload(files, as_zip):
    if as_zip:
        return {"files": {"pdf_zip": ("class.zip", zipped(files), "application/zip")}}
    return {"files": [("pdf_files", (name, data, "application/octet-stream")) for name, data in files.items()]}


def match(client, files, as_zip=False):
    answer = client.post("/api/v1/documents/bulk/match", **upload(files, as_zip))
    assert answer.status_code == 200, answer.text
    data = answer.json()["data"]
    return {row["filename"]: row for row in data["proposals"]}, data["students"]


def register(client, files, choices, as_zip=False):
    return client.post("/api/v1/documents/bulk/register-matched",
                       data={"assignments": json.dumps(choices), "terms_agreed": "true"}, **upload(files, as_zip))


def person_without_email(world, name="Jean Habimana"):  # noqa: F811
    row = Student(institution_id=world["inst"].id, student_number=f"N-{uuid.uuid4().hex[:6]}", full_name=name,
                  department="Arts", created_by=world["admin"].id)
    world["db"].add(row)
    world["db"].commit()
    return row


# -- Files ------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("as_zip", [False, True])
def test_photos_are_accepted_next_to_pdfs_and_each_is_listed_once(client, world, as_zip):  # noqa: F811
    files = {"aline.pdf": pdf("This is to certify that", "Aline Mukamana"), "scan.jpg": photo(), "other.png": photo("PNG")}
    rows, _ = match(client, files, as_zip)
    assert sorted(rows) == ["aline.pdf", "other.png", "scan.jpg"]
    assert rows["aline.pdf"]["decision"] == "matched"
    assert rows["scan.jpg"]["decision"] not in {"unreadable", "empty-file", "duplicate-file"}

    done = register(client, files, [
        {"filename": "scan.jpg", "student_number": world["student"].student_number, "document_type": "CRT"},
    ], as_zip)
    assert done.json()["data"]["registered_count"] == 1, done.text
    # The same photo is recognised the next time, like a PDF is.
    rows, _ = match(client, files, as_zip)
    assert rows["scan.jpg"]["decision"] == "already-registered"


@pytest.mark.parametrize("as_zip", [False, True])
def test_a_damaged_file_never_stops_the_others(client, world, as_zip):  # noqa: F811
    files = {"aline.pdf": pdf("This is to certify that", "Aline Mukamana"), "damaged.pdf": DAMAGED, "broken.jpg": b"\xff\xd8\xff cut off"}
    rows, _ = match(client, files, as_zip)
    assert rows["damaged.pdf"]["decision"] == rows["broken.jpg"]["decision"] == "unreadable"
    assert rows["aline.pdf"]["decision"] == "matched"

    number = world["student"].student_number
    done = register(client, files, [{"filename": "aline.pdf", "student_number": number, "document_type": "CRT"}], as_zip)
    assert done.status_code == 200, done.text
    assert done.json()["data"]["registered_count"] == 1

    # And a damaged file itself is still refused, by name.
    refused = register(client, files, [{"filename": "damaged.pdf", "student_number": number, "document_type": "DEG"}], as_zip)
    assert refused.status_code == 200, refused.text
    assert refused.json()["data"]["registered_count"] == 0
    assert refused.json()["data"]["failed"][0]["filename"] == "damaged.pdf"


def test_ordinary_certificate_wording_names_the_holder(client, world):  # noqa: F811
    """Only "Name: ..." was understood, so nearly every real certificate had to be matched by hand."""
    db = world["db"]
    jean = person_without_email(world, "Jean Claude Habimana")
    rows, _ = match(client, {
        "one.pdf": pdf("CERTIFICATE OF COMPLETION", "This is to certify that", "Aline Mukamana", "has completed Welding"),
        "two.pdf": pdf("Degree awarded to MUKAMANA ALINE for excellent work"),
        "three.pdf": pdf("Transcript", "This certifies that Mr. Jean Claude Habimana, born in 1999, attended"),
        "new.pdf": pdf("This is to certify that Eric Niyonzima has completed Plumbing"),
        "short.pdf": pdf("Course certificate", "This is to certify that Jean Habimana has completed", "Course name: Plumbing"),
        # Only a signature: suggested, never chosen.
        "signed.pdf": pdf("Certificate of attendance", "Welding workshop", "Signed: Aline Mukamana, Director"),
        "nobody.pdf": pdf("Certificate of attendance", "Welding workshop 2026"),
    })
    number = world["student"].student_number
    assert {name: (row["decision"], row["student_number"]) for name, row in rows.items()} == {
        "one.pdf": ("matched", number), "two.pdf": ("matched", number),
        "three.pdf": ("matched", jean.student_number), "new.pdf": ("unmatched", None),
        "short.pdf": ("review", jean.student_number), "signed.pdf": ("review", None), "nobody.pdf": ("blank", None),
    }
    assert rows["new.pdf"]["extracted_name"] == "Eric Niyonzima"
    assert [a["student_number"] for a in rows["signed.pdf"]["alternatives"]] == [number]
    # Two people with the same name are never decided by the computer.
    person_without_email(world, "Aline Mukamana")
    db.commit()
    rows, _ = match(client, {"one.pdf": pdf("This is to certify that Aline Mukamana has completed")})
    assert rows["one.pdf"]["decision"] == "ambiguous" and len(rows["one.pdf"]["alternatives"]) == 2


# -- People -----------------------------------------------------------------------------------------------------

def test_someone_new_is_added_and_used_in_the_same_batch(client, world):  # noqa: F811
    files = {"eric.pdf": pdf("This is to certify that", "Eric Niyonzima")}
    rows, _ = match(client, files)
    assert rows["eric.pdf"]["decision"] != "matched"
    added = client.post("/api/v1/students", json={"full_name": "Eric Niyonzima", "email": "eric@example.com",
                                                  "program": "Welding", "level": "Certificate"}).json()["data"]
    done = register(client, files, [{"filename": "eric.pdf", "student_number": added["student_number"], "document_type": "CRT"}])
    assert done.json()["data"]["registered_count"] == 1, done.text
    assert done.json()["data"]["registered"][0]["holder_name"] == "Eric Niyonzima"


def test_a_missing_email_is_added_without_touching_anything_else(client, world):  # noqa: F811
    person = person_without_email(world)
    person.national_id, person.phone = "1199000000000000", "0780000000"
    world["db"].commit()
    _, students = match(client, {"a.pdf": pdf("Certificate")})
    listed = next(row for row in students if row["student_number"] == person.student_number)
    assert listed["id"] == str(person.id) and listed["email"] is None

    url = f"/api/v1/students/{person.id}/email"
    assert client.post(url, json={"email": "not an email"}).status_code == 422
    assert client.post(url, json={"email": "Jean@Example.com"}).json()["data"]["email"] == "jean@example.com"
    world["db"].refresh(person)
    assert (person.email, person.national_id, person.phone) == ("jean@example.com", "1199000000000000", "0780000000")
    assert world["db"].query(AuditLog).filter(AuditLog.action == "student.email_changed", AuditLog.target_id == str(person.id)).count() == 1
    # An address that exists is changed only on the person's own page, where the old one is warned.
    assert client.post(url, json={"email": "thief@example.com"}).status_code == 409
    world["db"].refresh(person)
    assert person.email == "jean@example.com"


def test_an_auditor_cannot_add_an_email(client, world):  # noqa: F811
    person = person_without_email(world)
    auditor = User(email=f"auditor-{uuid.uuid4().hex[:6]}@example.org", password_hash="x", role=UserRole.auditor,
                   institution_id=world["inst"].id, password_changed_at=NOW)
    world["db"].add(auditor)
    world["db"].commit()
    app.dependency_overrides[deps.get_current_user] = lambda: auditor
    assert client.post(f"/api/v1/students/{person.id}/email", json={"email": "a@example.com"}).status_code == 403


def test_a_person_without_an_email_can_get_a_pin_in_a_batch(client, world):  # noqa: F811
    person = person_without_email(world)
    files = {"jean.pdf": pdf("This is to certify that", "Jean Habimana"), "aline.pdf": pdf("This is to certify that", "Aline Mukamana")}
    choice = {"filename": "jean.pdf", "student_number": person.student_number, "document_type": "CRT"}

    # Without an email or a PIN nothing changes: it is refused, with the reason.
    refused = register(client, files, [choice]).json()["data"]
    assert refused["registered_count"] == 0 and "PIN" in refused["failed"][0]["error"]

    done = register(client, files, [
        {**choice, "create_pin": True},
        {"filename": "aline.pdf", "student_number": world["student"].student_number, "document_type": "CRT", "create_pin": True},
    ]).json()["data"]
    assert done["registered_count"] == 2, done
    by_name = {row["holder_name"]: row for row in done["registered"]}
    row = world["db"].query(Document).filter(Document.public_document_id == by_name["Jean Habimana"]["public_document_id"]).one()
    assert row.verification_pin_hash == hash_pin(by_name["Jean Habimana"]["verification_pin"])
    # Somebody who has an email gets codes, so no PIN is made even when one was asked for.
    assert by_name["Aline Mukamana"]["verification_pin"] is None


def test_each_person_sharing_one_file_gets_their_own_pin(client, world):  # noqa: F811
    first, second = person_without_email(world, "Jean Habimana"), person_without_email(world, "Diane Uwase")
    done = register(client, {"general.pdf": pdf("Certificate of attendance")}, [
        {"filename": "general.pdf", "student_number": p.student_number, "document_type": "CRT", "shared": True, "create_pin": True}
        for p in (first, second)
    ]).json()["data"]
    assert done["registered_count"] == 2, done
    rows = world["db"].query(Document).filter(Document.holder_name.in_(["Jean Habimana", "Diane Uwase"])).all()
    pins = {row["public_document_id"]: row["verification_pin"] for row in done["registered"]}
    assert all(row.verification_pin_hash == hash_pin(pins[row.public_document_id]) for row in rows)


# -- A saved batch ----------------------------------------------------------------------------------------------

def _read(world, batch_id):  # noqa: F811
    from app.services import batch_service

    batch = batch_service.require_batch(world["db"], uuid.UUID(batch_id), world["inst"].id)
    batch_service._run_analysis(world["db"], batch, world["admin"])


def _saved_batch(client, files):
    batch = client.post("/api/v1/batches", json={"name": "Class", "default_document_type": "CRT", "default_department": "Arts"}).json()["data"]
    sent = client.post(f"/api/v1/batches/{batch['id']}/files", files=[("files", (n, d, "application/pdf")) for n, d in files.items()])
    assert sent.status_code == 202, sent.text
    return batch["id"]


def test_a_saved_batch_can_use_anyone_on_the_register(client, world):  # noqa: F811
    """A file that was matched to nobody could only be left out."""
    batch_id = _saved_batch(client, {"scan.pdf": pdf("Certificate"), "second.pdf": pdf("Another certificate")})
    _read(world, batch_id)
    items = client.get(f"/api/v1/batches/{batch_id}/items").json()["data"]["items"]
    assert {item["match_status"] for item in items} == {"unresolved"}

    url = f"/api/v1/batches/{batch_id}/items/"
    chosen = client.patch(url + items[0]["id"], json={"student_id": str(world["student"].id)})
    assert chosen.status_code == 200, chosen.text
    item = chosen.json()["data"]["item"]
    assert (item["match_status"], item["recipient_name"], item["student_number"]) == ("confirmed", "Aline Mukamana", world["student"].student_number)
    # The same person twice for the same type is refused, and the person is listed once.
    assert client.patch(url + items[1]["id"], json={"student_id": str(world["student"].id)}).status_code == 400
    assert world["db"].query(BatchRecipient).filter(BatchRecipient.batch_id == uuid.UUID(batch_id)).count() == 1

    done = client.post(f"/api/v1/batches/{batch_id}/register", json={"terms_agreed": True}).json()["data"]
    assert done["registered_count"] == 1, done


def test_only_the_people_whose_document_goes_out_are_counted_for_email(client, world):  # noqa: F811
    """With the whole register on the list, the last step warned about people who had no document in the batch."""
    jean, bystander = person_without_email(world, "Jean Habimana"), person_without_email(world, "Diane Uwase")
    batch_id = _saved_batch(client, {"one.pdf": pdf("Certificate"), "two.pdf": pdf("Another certificate")})
    _read(world, batch_id)
    used = client.post(f"/api/v1/batches/{batch_id}/recipients", data={
        "student_ids": ",".join(str(p.id) for p in (jean, bystander, world["student"]))})
    assert used.status_code in (200, 202), used.text
    _read(world, batch_id)
    items = client.get(f"/api/v1/batches/{batch_id}/items").json()["data"]["items"]
    for item, person in zip(items, (jean, world["student"]), strict=True):
        answer = client.patch(f"/api/v1/batches/{batch_id}/items/{item['id']}", json={"student_id": str(person.id)})
        assert answer.status_code == 200, answer.text
    detail = client.get(f"/api/v1/batches/{batch_id}").json()["data"]
    assert detail["holders_without_email"] == 2
    assert (detail["match_counts"]["matched_with_email"], detail["match_counts"]["matched_without_email"]) == (1, 1)


def test_a_saved_batch_never_takes_a_person_from_another_institution(client, world):  # noqa: F811
    db, tag = world["db"], uuid.uuid4().hex[:6]
    other = Institution(name=f"Other {tag}", code=f"OT{tag[:4].upper()}", official_email=f"o-{tag}@example.org", status=world["inst"].status)
    db.add(other)
    db.flush()
    stranger = Student(institution_id=other.id, student_number="X-1", full_name="Somebody Else", created_by=world["admin"].id)
    db.add(stranger)
    db.commit()
    batch_id = _saved_batch(client, {"scan.pdf": pdf("Certificate")})
    _read(world, batch_id)
    item = client.get(f"/api/v1/batches/{batch_id}/items").json()["data"]["items"][0]
    assert client.patch(f"/api/v1/batches/{batch_id}/items/{item['id']}", json={"student_id": str(stranger.id)}).status_code == 404


def test_what_failed_in_a_saved_batch_can_be_put_right_and_registered_from_there(client, world):  # noqa: F811
    """The files of a failed document were deleted, so everything had to be started again."""
    person = person_without_email(world)
    batch_id = _saved_batch(client, {"aline.pdf": pdf("Certificate one"), "jean.pdf": pdf("Certificate two")})
    _read(world, batch_id)
    url = f"/api/v1/batches/{batch_id}"
    items = {i["filename"]: i for i in client.get(url + "/items").json()["data"]["items"]}
    client.patch(f"{url}/items/{items['aline.pdf']['id']}", json={"student_id": str(world["student"].id)})
    client.patch(f"{url}/items/{items['jean.pdf']['id']}", json={"student_id": str(person.id)})

    first = client.post(url + "/register", json={"terms_agreed": True}).json()["data"]
    assert (first["registered_count"], first["failed_count"]) == (1, 1), first
    batch = client.get(url).json()["data"]
    assert batch["status"] == "needs_attention"
    assert (batch["match_counts"]["registered"], batch["match_counts"]["need_confirming"], batch["match_counts"]["matched"]) == (1, 1, 0)
    jean = client.get(url + "/items?status=needs_attention").json()["data"]["items"]
    assert [i["filename"] for i in jean] == ["jean.pdf"] and "PIN" in jean[0]["reason"]
    # What is issued is not touched again, and new files belong in a new batch.
    assert client.patch(f"{url}/items/{items['aline.pdf']['id']}", json={"match_status": "excluded"}).status_code == 400
    assert client.post(url + "/files", files=[("files", ("x.pdf", pdf("x"), "application/pdf"))]).status_code == 400

    assert client.patch(f"{url}/items/{jean[0]['id']}", json={"match_status": "confirmed"}).status_code == 200
    second = client.post(url + "/register", json={"terms_agreed": True, "create_pins": True}).json()["data"]
    assert (second["registered_count"], second["failed_count"]) == (1, 0), second
    assert second["registered"][0]["holder_name"] == "Jean Habimana" and second["registered"][0]["verification_pin"]
    assert client.get(url).json()["data"]["status"] == "completed"


def test_two_files_with_the_same_name_in_a_saved_batch_go_to_the_right_people(client, world):  # noqa: F811
    from app.models.certificate_batch import BatchFile

    person = person_without_email(world)
    person.email = "jean@example.com"
    first, second = pdf("Certificate one"), pdf("Certificate two")
    batch_id = _saved_batch(client, {"one.pdf": first, "two.pdf": second})
    _read(world, batch_id)
    world["db"].query(BatchFile).filter(BatchFile.batch_id == uuid.UUID(batch_id)).update({"original_filename": "scan.pdf"})
    world["db"].commit()
    url, wanted = f"/api/v1/batches/{batch_id}", {}
    files = {str(f.id): f.sha256 for f in world["db"].query(BatchFile).filter(BatchFile.batch_id == uuid.UUID(batch_id))}
    for item, who in zip(client.get(url + "/items").json()["data"]["items"], (world["student"], person)):
        assert client.patch(f"{url}/items/{item['id']}", json={"student_id": str(who.id)}).status_code == 200
        wanted[who.full_name] = files[item["file_id"]]
    done = client.post(url + "/register", json={"terms_agreed": True}).json()["data"]
    assert done["registered_count"] == 2, done
    issued = world["db"].query(Document).filter(Document.holder_name.in_(list(wanted))).all()
    assert {row.holder_name: row.file_sha256 for row in issued} == wanted


def test_a_zip_made_on_a_mac_and_a_locked_zip(client, world):  # noqa: F811
    good = pdf("This is to certify that", "Aline Mukamana")
    rows, _ = match(client, {"class/aline.pdf": good, "__MACOSX/class/._aline.pdf": b"mac note"}, as_zip=True)
    assert list(rows) == ["aline.pdf"]
    locked = bytearray(zipped({"aline.pdf": good}))
    for mark, at in ((b"PK\x03\x04", 6), (b"PK\x01\x02", 8)):  # the "this entry has a password" flag
        locked[locked.index(mark) + at] |= 1
    answer = client.post("/api/v1/documents/bulk/match", files={"pdf_zip": ("a.zip", bytes(locked), "application/zip")})
    assert answer.status_code == 400 and "password" in answer.text
