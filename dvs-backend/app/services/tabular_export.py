"""Excel, CSV and PDF files for reports and lists, built in memory.

Every text cell is written as text, never as a formula: a holder called "=HYPERLINK(...)" must not run anything when
somebody opens the file in Excel.
"""
from __future__ import annotations

import csv
import io
from collections.abc import Iterable, Sequence
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from app.services.bulk_document_service import sanitize_csv_cell

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
# The DDVS shield, rendered from the website's brand/ddvs-icon.svg (960 x 1040, transparent).
LOGO_PATH = Path(__file__).resolve().parents[1] / "static" / "brand" / "ddvs-icon.png"

OUTCOME_LABELS = {
    "VERIFIED": "Genuine",
    "NOT_FOUND": "Not found",
    "TAMPERED": "Altered file",
    "PRINT_COPY": "Print copy uploaded (not an issued file)",
    "REVOKED": "Withdrawn",
    "REPLACED": "Replaced by a corrected version",
    "EXPIRED": "Expired",
    "DISPUTED": "Under review",
    "KEY_REVOKED": "Signing key withdrawn",
    "ISSUER_SUSPENDED": "Issuer suspended",
    "ISSUER_ARCHIVED": "Issuer archived",
    "RATE_LIMITED": "Rate limited",
    "STORAGE_UNAVAILABLE": "Storage unavailable",
}

_HEADER_FILL = PatternFill("solid", fgColor="0B3D6B")
_HEADER_FONT = Font(bold=True, color="FFFFFF")


def _set(cell, value) -> None:
    cell.value = value
    if isinstance(value, str):
        cell.data_type = "s"  # text, even when it starts with "="


def _write_sheet(sheet, headers: Sequence[str], rows: Iterable[Sequence], first_row: int = 1) -> None:
    for column, header in enumerate(headers, start=1):
        cell = sheet.cell(row=first_row, column=column)
        _set(cell, header)
        cell.font, cell.fill = _HEADER_FONT, _HEADER_FILL
        cell.alignment = Alignment(vertical="center")
    widths = [len(str(header)) for header in headers]
    for row_number, row in enumerate(rows, start=first_row + 1):
        for column, value in enumerate(row, start=1):
            _set(sheet.cell(row=row_number, column=column), value)
            widths[column - 1] = min(60, max(widths[column - 1], len(str(value if value is not None else ""))))
    for column, width in enumerate(widths, start=1):
        sheet.column_dimensions[get_column_letter(column)].width = width + 2
    sheet.freeze_panes = f"A{first_row + 1}"


def _to_bytes(workbook: Workbook) -> bytes:
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def rows_to_xlsx(headers: Sequence[str], rows: Iterable[Sequence], sheet_title: str = "Records") -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = sheet_title[:31]
    _write_sheet(sheet, headers, rows)
    return _to_bytes(workbook)


DOCUMENT_TYPE_LABELS = {
    "DEG": "Bachelor degree",
    "DIP": "Diploma",
    "CRT": "Certificate",
    "CRS": "Course certificate",
    "TRN": "Training certificate",
    "LIC": "Licence",
}
STATUS_LABELS = {
    "active": "Active",
    "pending_approval": "Waiting for approval",
    "revoked": "Withdrawn",
    "expired": "Expired",
    "disputed": "Under review",
    "approved": "Approved",
    "suspended": "Suspended",
    "archived": "Archived",
    "pending": "Applied, not yet reviewed",
    "needs_info": "Asked for more information",
}


def _label(table: dict, key) -> str:
    text = str(key) if key is not None else "Not given"
    return table.get(text.upper(), table.get(text, text))


def _summary_tables(summary: dict) -> list[tuple[str, list[str], list[list]]]:
    issued, checks = summary["issued"], summary["verifications"]
    platform = summary.get("institutions")
    overview = []
    if platform:
        overview += [
            ["Institutions on the platform", platform["total"]],
            ["New applications in the period", platform["new_applications"]],
        ]
    overview += [
        ["Documents issued", issued["total"]],
        ["Waiting for approval", issued.get("waiting_approval", 0)],
        ["Checks of documents" if platform else "Checks of your documents", checks["total"]],
        ["Checks that found an altered file", checks["warnings"].get("TAMPERED", 0)],
        ["Checks of withdrawn documents", checks["warnings"].get("REVOKED", 0)],
    ]

    def by_count(counts: dict, labels: dict | None = None) -> list[list]:
        rows = sorted(counts.items(), key=lambda item: -item[1])
        return [[_label(labels, key) if labels is not None else (key or "Not given"), count] for key, count in rows]

    tables = [("Overview", ["Measure", "Count"], overview)]
    if platform:
        tables.append(("Institutions by status", ["Status", "Count"], by_count(platform["by_status"], STATUS_LABELS)))
        tables.append((
            "Institution activity",
            ["Institution", "Code", "Status", "Issued", "Checks", "Warnings"],
            [[row["name"], row["code"], _label(STATUS_LABELS, row["status"]), row["issued"], row["checks"], row["warnings"]]
             for row in platform["activity"]],
        ))
    tables += [
        ("Issued by type", ["Document type", "Count"], by_count(issued["by_type"], DOCUMENT_TYPE_LABELS)),
        ("Issued by department", ["Department", "Count"], by_count(issued["by_department"])),
        ("Issued by status", ["Status", "Count"], by_count(issued["by_status"], STATUS_LABELS)),
        ("Issued by day", ["Day", "Count"], [[d["day"], d["count"]] for d in issued["by_day"]]),
        ("Checks by result", ["Result", "Count"], by_count(checks["by_outcome"], OUTCOME_LABELS)),
        ("Checks by day", ["Day", "Count"], [[d["day"], d["count"]] for d in checks["by_day"]]),
    ]
    return tables


def _report_title(summary: dict) -> str:
    return "Platform report" if summary.get("institutions") else "Issuance and verification report"


def _scope_note(summary: dict) -> str:
    if summary.get("institutions"):
        return "Figures cover every institution on the platform."
    return "Figures cover only documents issued by this institution."


def _generated_line(generated_by: str | None) -> str:
    from datetime import datetime, timezone

    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    return f"{stamp} by {generated_by}" if generated_by else stamp


def summary_to_xlsx(summary: dict, institution_name: str, *, generated_by: str | None = None) -> bytes:
    workbook = Workbook()
    first = True
    for title, headers, rows in _summary_tables(summary):
        sheet = workbook.active if first else workbook.create_sheet()
        sheet.title = title[:31]
        if first:
            # A title block above the first table, so the file says what it is when printed or forwarded.
            block = [
                (_report_title(summary), True),
                (institution_name, True),
                (f"Period: {summary['period']['from']} to {summary['period']['to']}", False),
                (f"Generated: {_generated_line(generated_by)}", False),
                (_scope_note(summary), False),
            ]
            for row_number, (text, bold) in enumerate(block, start=1):
                cell = sheet.cell(row=row_number, column=1)
                _set(cell, text)
                cell.font = Font(bold=bold, size=14 if row_number == 1 else 11)
            _write_sheet(sheet, headers, rows, first_row=len(block) + 2)
        else:
            _write_sheet(sheet, headers, rows)
        first = False
    return _to_bytes(workbook)


def summary_to_csv(summary: dict, institution_name: str, *, generated_by: str | None = None) -> str:
    """One flat file: a section per table, so it opens sensibly in any spreadsheet program."""
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([_report_title(summary)])
    writer.writerow(["Scope" if summary.get("institutions") else "Institution", sanitize_csv_cell(institution_name)])
    writer.writerow(["Period", f"{summary['period']['from']} to {summary['period']['to']}"])
    writer.writerow(["Generated", sanitize_csv_cell(_generated_line(generated_by))])
    for title, headers, rows in _summary_tables(summary):
        writer.writerow([])
        writer.writerow([title])
        writer.writerow(headers)
        for row in rows:
            writer.writerow([sanitize_csv_cell(str(cell)) if isinstance(cell, str) else cell for cell in row])
    return output.getvalue()


def _latin(text: str) -> str:
    """The built-in PDF fonts cover Western European letters; anything else becomes '?' instead of an empty box."""
    return text.encode("latin-1", "replace").decode("latin-1")


def summary_to_pdf(summary: dict, institution_name: str, *, generated_by: str | None = None) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    styles = getSampleStyleSheet()
    heading = ParagraphStyle("h", parent=styles["Heading2"], textColor=colors.HexColor("#0B3D6B"), spaceBefore=10, spaceAfter=4)
    body = styles["BodyText"]
    small = ParagraphStyle("small", parent=body, fontSize=8, textColor=colors.HexColor("#5B6573"))
    buffer = io.BytesIO()
    title = _report_title(summary)
    period = f"{summary['period']['from']} to {summary['period']['to']}"
    doc = SimpleDocTemplate(buffer, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=18 * mm,
                            title=title, author="DDVS")
    width = A4[0] - 36 * mm

    def footer(canvas, document):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.HexColor("#5B6573"))
        canvas.drawString(18 * mm, 10 * mm, _latin(f"DDVS - {title} - {period}"))
        canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {document.page}")
        canvas.restoreState()

    # The DDVS shield top left, as on the website, so the report is recognisable as coming from DDVS.
    brand = ParagraphStyle("brand", parent=body, fontSize=8, textColor=colors.HexColor("#0B3D6B"), leading=10)
    heading_title = ParagraphStyle("report-title", parent=styles["Title"], alignment=0, fontSize=18, leading=22, spaceAfter=2)
    header_text = [
        Paragraph("<b>DDVS</b> · Digital Document Verification System", brand),
        Paragraph(title, heading_title),
        Paragraph(_latin(f"<b>{_escape(institution_name)}</b>"), body),
    ]
    if LOGO_PATH.exists():
        header = Table([[Image(str(LOGO_PATH), width=15 * mm, height=16.25 * mm), header_text]], colWidths=[20 * mm, width - 20 * mm])
        header.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ("LINEBELOW", (0, 0), (-1, 0), 0.75, colors.HexColor("#2F6FEA")),
        ]))
        story = [header]
    else:
        story = header_text
    story += [
        Spacer(1, 6),
        Paragraph(f"Period: {period}", body),
        Paragraph(_latin(f"Generated: {_escape(_generated_line(generated_by))}"), small),
        Spacer(1, 6),
    ]
    for table_title, headers, rows in _summary_tables(summary):
        if not rows:
            continue
        story.append(Paragraph(table_title, heading))
        data = [headers] + [[_latin(str(cell)) for cell in row] for row in rows[:40]]
        if len(headers) == 2:
            widths = [width - 30 * mm, 30 * mm]
            numeric_from = 1
        else:  # the institution activity table: the name gets the room, the numbers stay narrow
            widths = [width - 102 * mm, 18 * mm, 30 * mm, 18 * mm, 18 * mm, 18 * mm]
            numeric_from = 3
        table = Table(data, colWidths=widths, repeatRows=1)
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0B3D6B")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
            ("ALIGN", (numeric_from, 0), (-1, -1), "RIGHT"),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F3F6FA")]),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#D5DCE6")),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        story.append(table)
        if len(rows) > 40:
            story.append(Paragraph(f"Showing the first 40 of {len(rows)} rows. The Excel or CSV file has them all.", styles["Italic"]))
    story.append(Spacer(1, 10))
    story.append(Paragraph(f"Generated by DDVS. {_scope_note(summary)}", styles["Italic"]))
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()


def _escape(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
