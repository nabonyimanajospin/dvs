"""DDVS serves the stamped PDF as the official copy, so a PDF that carries scripts or files must never get in."""
import io

import pypdf
import pytest
from pypdf.generic import (
    ArrayObject,
    DictionaryObject,
    NameObject,
    NumberObject,
    TextStringObject,
)
from reportlab.pdfgen import canvas

from app.services import upload_validation
from app.services.batch_text import _read_one_pdf
from app.services.upload_validation import find_active_content


def _plain_pdf() -> bytes:
    buffer = io.BytesIO()
    page = canvas.Canvas(buffer)
    page.drawString(72, 720, "Certificate of completion")
    page.save()
    return buffer.getvalue()


def _writer() -> pypdf.PdfWriter:
    writer = pypdf.PdfWriter(clone_from=io.BytesIO(_plain_pdf()))
    return writer


def _bytes(writer: pypdf.PdfWriter) -> bytes:
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _action(kind: str, **extra) -> DictionaryObject:
    action = DictionaryObject({NameObject("/Type"): NameObject("/Action"), NameObject("/S"): NameObject(kind)})
    for key, value in extra.items():
        action[NameObject(f"/{key}")] = value
    return action


def _with_link_annotation(action: DictionaryObject) -> bytes:
    writer = _writer()
    annotation = DictionaryObject({
        NameObject("/Type"): NameObject("/Annot"),
        NameObject("/Subtype"): NameObject("/Link"),
        NameObject("/Rect"): ArrayObject([NumberObject(0), NumberObject(0), NumberObject(50), NumberObject(20)]),
        NameObject("/A"): writer._add_object(action),
    })
    writer.pages[0][NameObject("/Annots")] = ArrayObject([writer._add_object(annotation)])
    return _bytes(writer)


def _open(pdf: bytes) -> pypdf.PdfReader:
    return pypdf.PdfReader(io.BytesIO(pdf), strict=False)


# -- Ordinary files are untouched ---------------------------------------------------------------------------

def test_a_plain_pdf_is_fine():
    assert find_active_content(_open(_plain_pdf())) is None


def test_a_web_link_is_fine():
    pdf = _with_link_annotation(_action("/URI", URI=TextStringObject("https://example.com")))
    assert find_active_content(_open(pdf)) is None


def _add_document_script(writer):
    """The document-level script (/Names /JavaScript) that a reader runs when the file opens."""
    script = writer._add_object(_action("/JavaScript", JS=TextStringObject("app.alert(1)")))
    tree = DictionaryObject({NameObject("/Names"): ArrayObject([TextStringObject("s"), script])})
    writer._root_object[NameObject("/Names")] = DictionaryObject({NameObject("/JavaScript"): tree})


def test_a_jump_to_a_page_on_open_is_fine():
    writer = _writer()
    writer._root_object[NameObject("/OpenAction")] = _action("/GoTo", D=ArrayObject([writer.pages[0].indirect_reference, NameObject("/Fit")]))
    assert find_active_content(_open(_bytes(writer))) is None


# -- Each hazard is found --------------------------------------------------------------------------------------

def test_document_javascript_is_found():
    writer = _writer()
    _add_document_script(writer)
    assert find_active_content(_open(_bytes(writer))) is not None


def test_an_open_action_that_runs_a_script_is_found():
    writer = _writer()
    writer._root_object[NameObject("/OpenAction")] = _action("/JavaScript", JS=TextStringObject("app.alert(1)"))
    assert "script" in find_active_content(_open(_bytes(writer))).lower()


def test_a_launch_action_on_a_link_is_found():
    pdf = _with_link_annotation(_action("/Launch", F=TextStringObject("cmd.exe")))
    assert find_active_content(_open(pdf)) is not None


def test_a_script_hidden_behind_a_chained_next_action_is_found():
    inner = _action("/JavaScript", JS=TextStringObject("x"))
    pdf = _with_link_annotation(_action("/URI", URI=TextStringObject("https://example.com"), Next=inner))
    assert find_active_content(_open(pdf)) is not None


def test_a_form_submit_action_is_found():
    pdf = _with_link_annotation(_action("/SubmitForm", F=TextStringObject("https://evil.example")))
    assert find_active_content(_open(pdf)) is not None


def test_an_embedded_file_is_found():
    writer = _writer()
    writer.add_attachment("payload.exe", b"MZ not really")
    assert "file" in find_active_content(_open(_bytes(writer))).lower()


def test_a_file_attachment_annotation_is_found():
    writer = _writer()
    annotation = DictionaryObject({
        NameObject("/Type"): NameObject("/Annot"),
        NameObject("/Subtype"): NameObject("/FileAttachment"),
        NameObject("/Rect"): ArrayObject([NumberObject(0), NumberObject(0), NumberObject(10), NumberObject(10)]),
    })
    writer.pages[0][NameObject("/Annots")] = ArrayObject([writer._add_object(annotation)])
    assert find_active_content(_open(_bytes(writer))) is not None


def test_a_page_open_script_is_found():
    writer = _writer()
    writer.pages[0][NameObject("/AA")] = DictionaryObject({NameObject("/O"): _action("/JavaScript", JS=TextStringObject("x"))})
    assert find_active_content(_open(_bytes(writer))) is not None


# -- Where it is enforced ----------------------------------------------------------------------------------------

def test_the_sandbox_parse_rejects_it_with_a_plain_message():
    writer = _writer()
    _add_document_script(writer)
    result = upload_validation._pdf_parse_task(_bytes(writer))
    assert result["ok"] is False and "scripts" in result["error"].lower()
    assert upload_validation._pdf_parse_task(_plain_pdf())["ok"] is True


def test_the_inline_fallback_rejects_it_too():
    from fastapi import HTTPException

    writer = _writer()
    _add_document_script(writer)
    with pytest.raises(HTTPException) as refused:
        upload_validation._validate_inline(_bytes(writer))
    assert refused.value.status_code == 422
    upload_validation._validate_inline(_plain_pdf())  # a normal file still passes


def test_a_batch_file_with_a_script_is_flagged_while_it_is_read():
    writer = _writer()
    _add_document_script(writer)
    reading = _read_one_pdf(_bytes(writer))
    assert reading["ok"] is False and reading["text_status"] == "unreadable" and "scripts" in reading["reason"].lower()
    assert _read_one_pdf(_plain_pdf())["text_status"] == "readable"
