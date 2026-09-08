export function sanitizeCsvCell(value: string): string {
  if (!value) return "";
  let str = value;
  // Neutralize formula injection in Excel/Google Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return str.replace(/"/g, '""');
}

export function downloadFailedRowsCsv(
  failed: { row: number; error: string }[],
  filename: string,
): void {
  const header = "row,error";
  const body = failed.map((item) => {
    const err = sanitizeCsvCell(item.error);
    return `${item.row},"${err}"`;
  });
  const blob = new Blob([[header, ...body].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

