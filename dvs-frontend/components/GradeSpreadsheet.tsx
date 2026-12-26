"use client";

import { useState, useEffect } from "react";

export type AcademicRecordCreate = {
  course_code?: string;
  course_name: string;
  credits?: number;
  grade?: string;
  score?: number;
  semester?: string;
  academic_year?: string;
};

type GradeSpreadsheetProps = {
  initialRecords: AcademicRecordCreate[];
  onSave: (records: AcademicRecordCreate[]) => Promise<void>;
  saving: boolean;
  readOnly?: boolean;
};

export default function GradeSpreadsheet({
  initialRecords,
  onSave,
  saving,
  readOnly = false,
}: GradeSpreadsheetProps) {
  const [records, setRecords] = useState<AcademicRecordCreate[]>([]);
  const [pasteText, setPasteText] = useState("");
  const [showPasteBox, setShowPasteBox] = useState(false);

  useEffect(() => {
    if (initialRecords && initialRecords.length > 0) {
      setRecords(initialRecords);
    } else {
      setRecords([{ course_code: "", course_name: "", credits: undefined, grade: "", score: undefined, semester: "", academic_year: "" }]);
    }
  }, [initialRecords]);

  // Parse Excel (tab-separated) or CSV (comma-separated)
  function handlePasteParse() {
    if (!pasteText.trim()) return;
    const lines = pasteText.split(/\r?\n/);
    const parsed: AcademicRecordCreate[] = [];

    for (const line of lines) {
      if (!line.trim()) continue;
      // Excel uses tab separation when copying cells, fallback to comma
      const cols = line.includes("\t") ? line.split("\t") : line.split(",");
      
      const course_name = (cols[1] || cols[0] || "").trim();
      if (!course_name) continue;

      const creditsVal = parseInt((cols[2] || "").trim());
      const scoreVal = parseFloat((cols[4] || "").trim());

      parsed.push({
        course_code: cols[0] ? cols[0].trim() : undefined,
        course_name: course_name,
        credits: !isNaN(creditsVal) ? creditsVal : undefined,
        grade: cols[3] ? cols[3].trim().toUpperCase() : undefined,
        score: !isNaN(scoreVal) ? scoreVal : undefined,
        semester: cols[5] ? cols[5].trim() : undefined,
        academic_year: cols[6] ? cols[6].trim() : undefined,
      });
    }

    if (parsed.length > 0) {
      setRecords(parsed);
      setPasteText("");
      setShowPasteBox(false);
    }
  }

  function updateCell(index: number, field: keyof AcademicRecordCreate, value: any) {
    setRecords((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  }

  function addRow() {
    setRecords((prev) => [
      ...prev,
      { course_code: "", course_name: "", credits: undefined, grade: "", score: undefined, semester: "", academic_year: "" },
    ]);
  }

  function removeRow(index: number) {
    setRecords((prev) => {
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) {
        return [{ course_code: "", course_name: "", credits: undefined, grade: "", score: undefined, semester: "", academic_year: "" }];
      }
      return next;
    });
  }

  function clearAll() {
    setRecords([{ course_code: "", course_name: "", credits: undefined, grade: "", score: undefined, semester: "", academic_year: "" }]);
  }

  function handleSaveClick() {
    const valid = records.filter((r) => r.course_name.trim().length > 0);
    void onSave(valid);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-800">Transcript Editor</h3>
        {!readOnly && (
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-outline py-1 px-3 text-xs"
              onClick={() => setShowPasteBox((v) => !v)}
            >
              {showPasteBox ? "Hide Paste Tool" : "Paste from Excel / CSV"}
            </button>
            <button
              type="button"
              className="btn btn-outline btn-danger py-1 px-3 text-xs"
              onClick={clearAll}
            >
              Clear Grid
            </button>
          </div>
        )}
      </div>

      {showPasteBox && (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 space-y-3">
          <label className="block text-xs font-semibold text-slate-600">
            Paste rows copied directly from your Excel spreadsheet.
            Format order: Course Code [Tab] Course Name [Tab] Credits [Tab] Grade [Tab] Score [Tab] Semester [Tab] Year
          </label>
          <textarea
            className="input font-mono text-xs h-28"
            placeholder="e.g. CS301&#9;Database Systems&#9;3&#9;A&#9;85&#9;Semester 1&#9;2025-2026"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="btn btn-primary text-xs"
              onClick={handlePasteParse}
              disabled={!pasteText.trim()}
            >
              Parse and Load into Grid
            </button>
          </div>
        </div>
      )}

      {/* Grid Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2 text-left">Code</th>
              <th className="px-3 py-2 text-left min-w-[200px]">Course Name *</th>
              <th className="px-3 py-2 text-left">Credits</th>
              <th className="px-3 py-2 text-left w-16">Grade</th>
              <th className="px-3 py-2 text-left w-20">Score</th>
              <th className="px-3 py-2 text-left">Semester</th>
              <th className="px-3 py-2 text-left">Year</th>
              {!readOnly && <th className="px-3 py-2 w-12"></th>}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-100">
            {records.map((row, index) => (
              <tr key={index} className="hover:bg-slate-50/50">
                <td className="p-1">
                  <input
                    type="text"
                    className="w-full rounded border border-slate-200 bg-transparent px-2 py-1 text-xs focus:bg-white focus:ring-1 focus:ring-brand-500 font-mono"
                    placeholder="CS301"
                    value={row.course_code || ""}
                    aria-label={`Course code, row ${index + 1}`}
                    onChange={(e) => updateCell(index, "course_code", e.target.value)}
                    disabled={readOnly}
                  />
                </td>
                <td className="p-1">
                  <input
                    type="text"
                    className="w-full rounded border border-slate-200 bg-transparent px-2 py-1 text-xs focus:bg-white focus:ring-1 focus:ring-brand-500 font-medium"
                    placeholder="e.g. Database Systems"
                    value={row.course_name}
                    aria-label={`Course name, row ${index + 1}`}
                    onChange={(e) => updateCell(index, "course_name", e.target.value)}
                    required
                    disabled={readOnly}
                  />
                </td>
                <td className="p-1">
                  <input
                    type="number"
                    className="w-full rounded border border-slate-200 bg-transparent px-2 py-1 text-xs focus:bg-white focus:ring-1 focus:ring-brand-500"
                    placeholder="3"
                    value={row.credits !== undefined ? row.credits : ""}
                    aria-label={`Credits, row ${index + 1}`}
                    onChange={(e) => updateCell(index, "credits", e.target.value ? parseInt(e.target.value) : undefined)}
                    disabled={readOnly}
                  />
                </td>
                <td className="p-1">
                  <input
                    type="text"
                    className="w-full rounded border border-slate-200 bg-transparent px-2 py-1 text-xs focus:bg-white focus:ring-1 focus:ring-brand-500 text-center font-bold"
                    placeholder="A"
                    value={row.grade || ""}
                    aria-label={`Grade, row ${index + 1}`}
                    onChange={(e) => updateCell(index, "grade", e.target.value)}
                    disabled={readOnly}
                  />
                </td>
                <td className="p-1">
                  <input
                    type="number"
                    step="0.1"
                    className="w-full rounded border border-slate-200 bg-transparent px-2 py-1 text-xs focus:bg-white focus:ring-1 focus:ring-brand-500"
                    placeholder="85"
                    value={row.score !== undefined ? row.score : ""}
                    aria-label={`Score, row ${index + 1}`}
                    onChange={(e) => updateCell(index, "score", e.target.value ? parseFloat(e.target.value) : undefined)}
                    disabled={readOnly}
                  />
                </td>
                <td className="p-1">
                  <input
                    type="text"
                    className="w-full rounded border border-slate-200 bg-transparent px-2 py-1 text-xs focus:bg-white focus:ring-1 focus:ring-brand-500"
                    placeholder="Semester 1"
                    value={row.semester || ""}
                    aria-label={`Semester, row ${index + 1}`}
                    onChange={(e) => updateCell(index, "semester", e.target.value)}
                    disabled={readOnly}
                  />
                </td>
                <td className="p-1">
                  <input
                    type="text"
                    className="w-full rounded border border-slate-200 bg-transparent px-2 py-1 text-xs focus:bg-white focus:ring-1 focus:ring-brand-500"
                    placeholder="2025-2026"
                    value={row.academic_year || ""}
                    aria-label={`Academic year, row ${index + 1}`}
                    onChange={(e) => updateCell(index, "academic_year", e.target.value)}
                    disabled={readOnly}
                  />
                </td>
                {!readOnly && (
                  <td className="p-1 text-center">
                    <button
                      type="button"
                      className="text-slate-400 hover:text-red-600 text-sm font-semibold p-1"
                      onClick={() => removeRow(index)}
                      title="Remove row"
                      aria-label={`Remove row ${index + 1}`}
                    >
                      ×
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            className="btn btn-outline py-1 px-3 text-xs"
            onClick={addRow}
          >
            + Add Row
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSaveClick}
            disabled={saving || records.filter(r => r.course_name.trim().length > 0).length === 0}
          >
            {saving ? "Saving Changes..." : "Save Grid Transcript"}
          </button>
        </div>
      )}
    </div>
  );
}
