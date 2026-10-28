"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { registerStudent } from "@/lib/services/students";
import { studentCreateSchema } from "@/lib/schemas/student";
import { showToast } from "@/lib/toast";

const LEVELS = ["Undergraduate", "Postgraduate", "Doctoral", "Diploma", "Certificate", "Short Course"];

export default function RegisterStudentPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const [form, setForm] = useState({
    student_number: "",
    full_name: "",
    national_id: "",
    date_of_birth: "",
    email: "",
    phone: "",
    program: "",
    department: "",
    level: "",
    enrollment_year: "",
    graduation_year: "",
  });

  function set(field: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const missing = [
      !form.full_name.trim() && "the full name",
      !form.program.trim() && "the program or course",
      !form.level && "the level (certificate, diploma, degree...)",
      !form.email.trim() && "the email, which the student needs to see their documents",
    ].filter(Boolean);
    if (missing.length > 0) {
      showToast(`Please fill in ${missing.join(", ")}.`, "error");
      return;
    }
    // The number is optional: a blank one is replaced by the next automatic number on the server.
    const parsed = studentCreateSchema.safeParse({ ...form, student_number: form.student_number.trim() || "automatic" });
    if (!parsed.success) {
      showToast(parsed.error.issues[0]?.message ?? "Please check the form.", "error");
      return;
    }
    const data = parsed.data;

    setLoading(true);
    try {
      const student = await registerStudent({
        student_number: form.student_number.trim() || undefined,
        full_name: data.full_name,
        national_id: data.national_id || undefined,
        date_of_birth: data.date_of_birth || undefined,
        email: data.email,
        phone: data.phone || undefined,
        program: data.program,
        department: data.department || undefined,
        level: data.level,
        enrollment_year: data.enrollment_year,
        graduation_year: data.graduation_year,
      });
      showToast(`Student "${student.full_name}" registered successfully.`, "success");
      router.push(`/dashboard/students/${student.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to register student.", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-2xl">
        <PageHeader
          title="Register Holder Workspace"
          subtitle="Create the workspace first, then issue documents from it."
        />

        <div className="mt-4">
          <Link href="/dashboard/students" className="btn btn-outline">Back to Registry</Link>
        </div>

        <form className="mt-6 grid gap-4" onSubmit={onSubmit}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label="Full Name *"
              value={form.full_name}
              onChange={(v) => set("full_name", v)}
              placeholder="e.g. Jean Pierre Habimana"
              required
            />
            <TextField
              label="Program / Course *"
              value={form.program}
              onChange={(v) => set("program", v)}
              placeholder="e.g. BSc Information Technology"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Level *</label>
              <select
                className="input"
                value={form.level}
                onChange={(e) => set("level", e.target.value)}
                required
              >
                <option value="">Select level</option>
                {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <TextField
              label="Email *"
              value={form.email}
              onChange={(v) => set("email", v)}
              type="email"
              placeholder="student@email.com"
              required
            />
          </div>

          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Everything below is optional. If you leave the student number empty, the system gives the next one itself (for example the second student gets number 00002).
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label="Student Number"
              value={form.student_number}
              onChange={(v) => set("student_number", v)}
              placeholder="Leave empty for an automatic number"
            />
            <TextField
              label="Department"
              value={form.department}
              onChange={(v) => set("department", v)}
              placeholder="e.g. School of Computing"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label="National ID"
              value={form.national_id}
              onChange={(v) => set("national_id", v)}
              placeholder="Optional"
            />
            <TextField
              label="Phone"
              value={form.phone}
              onChange={(v) => set("phone", v)}
              placeholder="+250 7XX XXX XXX (optional)"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label="Enrollment Year"
              value={form.enrollment_year}
              onChange={(v) => set("enrollment_year", v)}
              type="number"
              min={1900}
              max={new Date().getFullYear() + 1}
              placeholder={`e.g. ${new Date().getFullYear()} (up to 1 year ahead)`}
            />
            <TextField
              label="Graduation Year"
              value={form.graduation_year}
              onChange={(v) => set("graduation_year", v)}
              type="number"
              min={1900}
              max={new Date().getFullYear() + 10}
              placeholder="e.g. 2026"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium">Date of Birth</label>
            <input
              type="date"
              className="input"
              max={new Date().toISOString().split("T")[0]}
              value={form.date_of_birth}
              onChange={(e) => set("date_of_birth", e.target.value)}
            />
          </div>

          <SubmitButton
            label="Create Workspace"
            loadingLabel="Registering..."
            isLoading={loading}
          />
        </form>
      </div>
    </div>
  );
}
