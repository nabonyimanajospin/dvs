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
    const parsed = studentCreateSchema.safeParse(form);
    if (!parsed.success) {
      showToast(parsed.error.errors[0]?.message ?? "Please check the form.", "error");
      return;
    }
    const data = parsed.data;

    setLoading(true);
    try {
      const student = await registerStudent({
        student_number: data.student_number,
        full_name: data.full_name,
        national_id: data.national_id || undefined,
        date_of_birth: data.date_of_birth || undefined,
        email: data.email || undefined,
        phone: data.phone || undefined,
        program: data.program || undefined,
        department: data.department || undefined,
        level: data.level || undefined,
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
          title="Register New Student"
          subtitle="Add a student record. You can link documents and add academic records after."
        />

        <div className="mt-4">
          <Link href="/dashboard/students" className="btn btn-outline">Back to Students</Link>
        </div>

        <form className="mt-6 grid gap-4" onSubmit={onSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Student Number *"
              value={form.student_number}
              onChange={(v) => set("student_number", v)}
              placeholder="e.g. 22001234"
              required
            />
            <TextField
              label="Full Name *"
              value={form.full_name}
              onChange={(v) => set("full_name", v)}
              placeholder="e.g. Jean Pierre Habimana"
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Program / Course"
              value={form.program}
              onChange={(v) => set("program", v)}
              placeholder="e.g. BSc Information Technology"
            />
            <TextField
              label="Department"
              value={form.department}
              onChange={(v) => set("department", v)}
              placeholder="e.g. School of Computing"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Level</label>
              <select
                className="input"
                value={form.level}
                onChange={(e) => set("level", e.target.value)}
              >
                <option value="">Select level (optional)</option>
                {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <TextField
              label="National ID"
              value={form.national_id}
              onChange={(v) => set("national_id", v)}
              placeholder="Optional"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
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

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Email"
              value={form.email}
              onChange={(v) => set("email", v)}
              type="email"
              placeholder="student@email.com (optional)"
            />
            <TextField
              label="Phone"
              value={form.phone}
              onChange={(v) => set("phone", v)}
              placeholder="+250 7XX XXX XXX (optional)"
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
            label="Register Student"
            loadingLabel="Registering..."
            isLoading={loading}
          />
        </form>
      </div>
    </div>
  );
}
