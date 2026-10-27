"""Shared by every endpoint that offers its rows as a file: the format check, and the CSV or Excel response."""
import csv
import io

from fastapi import HTTPException, Response
from fastapi.responses import StreamingResponse


def check_file_format(file_format: str, allowed: tuple[str, ...] = ("csv", "xlsx")) -> str:
    chosen = (file_format or "csv").lower()
    if chosen not in allowed:
        raise HTTPException(status_code=400, detail="Choose a format: " + ", ".join(allowed) + ".")
    return chosen


def table_download(file_format: str, header: list[str], data_rows: list[list], base_name: str, sheet: str, extra_headers: dict | None = None):
    """The same rows as a CSV file or an Excel workbook."""
    from app.services.tabular_export import XLSX_MEDIA_TYPE, rows_to_xlsx

    headers = dict(extra_headers or {})
    if file_format == "xlsx":
        headers["Content-Disposition"] = f'attachment; filename="{base_name}.xlsx"'
        return Response(content=rows_to_xlsx(header, data_rows, sheet), media_type=XLSX_MEDIA_TYPE, headers=headers)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(header)
    writer.writerows(data_rows)
    headers["Content-Disposition"] = f'attachment; filename="{base_name}.csv"'
    return StreamingResponse(iter([output.getvalue()]), media_type="text/csv", headers=headers)
