"""Every query on Document must exclude soft-deleted rows, or be listed here on purpose.

A new unfiltered query fails this test. Either add `Document.deleted_at.is_(None)`, or add
the statement to ALLOWED with the reason it must still see deleted rows.
"""
import ast
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"

# (file, start of the normalised statement) -> reason it intentionally includes deleted rows
ALLOWED = {
    ("api/v1/endpoints/admin.py", "inst_doc_ids = select(Document.public_document_id).where("): "audit-log scope keeps history of deleted documents",
    ("api/v1/endpoints/documents.py", "institution_doc_ids = select(Document.public_document_id).where("): "verification history keeps deleted documents",
    ("api/v1/endpoints/documents.py", "doc_ids = select(Document.public_document_id).where("): "verification export keeps deleted documents",
    ("api/v1/endpoints/student_portal.py", "student_doc_ids_subq = ( select(Document.public_document_id)"): "holder's verification history keeps deleted documents",
    ("services/admin_service.py", "docs = db.query(Document).filter(Document.institution_id == institution_id).all()"): "institution removal must clean files of every row",
    ("services/admin_service.py", "has_documents = db.query(Document).filter(Document.institution_id == institution_id).first()"): "foreign keys: an institution with any row, deleted or not, cannot be removed",
    ("services/admin_service.py", "rows = ( db.query(Document.public_document_id) .filter(Document.institution_id == institution_id) .all() )"): "cache invalidation covers every row",
    ("services/document_service.py", "if db.query(Document).filter(Document.public_document_id == public_id).first():"): "document ids are globally unique in the database, deleted or not",
    ("api/v1/endpoints/documents.py", "for public_id, original, stamped in db.query("): "bulk matching warns about a file already registered; registration refuses it even when the record was deleted, so matching follows the same rule",
    ("services/document_service.py", "existing = db.query(Document).filter( Document.institution_id == actor.institution_id, Document.student_id"): "duplicate check; whether a deleted document frees the slot is a product decision for when deletion ships",
    ("services/document_service.py", "existing = db.query(Document).filter( Document.institution_id == actor.institution_id, Document.holder_email"): "duplicate check; same decision as above",
    ("services/document_service.py", "existing = db.query(Document).filter( Document.institution_id == actor.institution_id, func.lower"): "duplicate check; same decision as above",
    ("services/document_service.py", "existing_pdf = db.query(Document).filter( Document.institution_id == actor.institution_id, Document.file_sha256 == file_hash, )"): "duplicate-file check at upload; same decision as above",
    ("services/document_service.py", "existing_pdf = db.query(Document).filter( Document.institution_id == actor.institution_id, Document.file_sha256 == file_hash, Document.public_document_id.notin_"): "duplicate-file re-check that only skips siblings issued from the same file in this batch; same decision as above",
    ("services/document_service.py", "existing_pdf = db.query(Document).filter( Document.institution_id == actor.institution_id, Document.file_sha256 == file_hash, Document.id != row.id"): "duplicate-file check at approval; same decision as above",
    ("services/document_service.py", "row = db.query(Document).filter(*filters).with_for_update().first()"): "`filters` list already contains the deleted_at condition",
    ("services/document_service.py", "row = ( db.query(Document) .filter(Document.public_document_id == item[\"public_document_id\"])"): "cache invalidation after approval",
    ("services/seed_service.py", "doc = db.query(Document).filter(Document.public_document_id == \"RTB-DIP-2026-000001\")"): "demo seed lookup",
    ("services/verification_service.py", "rows = ( db.query(Document) .filter( Document.stamped_pdf_key != None"): "startup backfill of stamped-file hashes",
}


def _document_queries():
    for path in sorted(APP.rglob("*.py")):
        source = path.read_text(encoding="utf-8-sig")
        tree = ast.parse(source)
        parents = {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            name = ast.unparse(node.func)
            if not (name.endswith(".query") or name == "select"):
                continue
            if not any(ast.unparse(a) == "Document" or ast.unparse(a).startswith("Document.") for a in node.args):
                continue
            statement = node
            while statement in parents and not isinstance(statement, ast.stmt):
                statement = parents[statement]
            text = " ".join((ast.get_source_segment(source, statement) or "").split())
            yield path.relative_to(APP).as_posix(), node.lineno, text


def _allowed(file: str, text: str) -> bool:
    return any(file == f and text.startswith(prefix) for (f, prefix) in ALLOWED)


def test_every_document_query_excludes_soft_deleted_rows():
    offenders = [
        f"{file}:{line}  {text[:110]}"
        for file, line, text in _document_queries()
        if "deleted_at" not in text and not _allowed(file, text)
    ]
    assert not offenders, "Document queries without a deleted_at filter:\n" + "\n".join(offenders)


def test_allow_list_has_no_stale_entries():
    seen = [(file, text) for file, _, text in _document_queries() if "deleted_at" not in text]
    stale = [
        (f, p[:60]) for (f, p) in ALLOWED
        if not any(file == f and text.startswith(p) for file, text in seen)
    ]
    assert not stale, f"Allow-list entries that match no query (remove them): {stale}"
