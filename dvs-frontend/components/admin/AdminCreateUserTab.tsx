"use client";

import PermissionMatrix from "@/components/dashboard/PermissionMatrix";
import { FormEvent, useMemo, useState } from "react";

import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import type { InstitutionRecord } from "@/lib/services/admin";
import type { UserRole } from "@/lib/services/auth";

const INSTITUTION_ROLES = [
  { value: "institution_admin", label: "Institution Admin", desc: "Full read/write access to institution settings and documents." },
  { value: "registrar", label: "Registrar", desc: "Can issue, approve, and revoke documents." },
  { value: "auditor", label: "Auditor", desc: "Read-only access to documents and audit logs." },
] as const;

type AdminCreateUserTabProps = {
  approvedInstitutions: InstitutionRecord[];
  selectedInstitutionId: string;
  onInstitutionChange: (id: string) => void;
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  role: Exclude<UserRole, "super_admin">;
  onRoleChange: (role: Exclude<UserRole, "super_admin">) => void;
  creating: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
};

// Password strength: 0–4
function passwordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  if (pw.length === 0) return 0;
  let score = 0;
  if (pw.length >= 10) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^a-zA-Z0-9]/.test(pw)) score++;
  return Math.min(4, score) as 0 | 1 | 2 | 3 | 4;
}

const STRENGTH_LABELS = ["Too short", "Weak", "Fair", "Good", "Strong"];
const STRENGTH_COLORS = [
  "bg-slate-200",
  "bg-red-500",
  "bg-amber-500",
  "bg-blue-500",
  "bg-emerald-500",
];
const STRENGTH_TEXT = [
  "text-slate-400",
  "text-red-600",
  "text-amber-600",
  "text-blue-600",
  "text-emerald-600",
];

export default function AdminCreateUserTab({
  approvedInstitutions,
  selectedInstitutionId,
  onInstitutionChange,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  role,
  onRoleChange,
  creating,
  onSubmit,
}: AdminCreateUserTabProps) {
  const [showPassword, setShowPassword] = useState(false);
  const strength = useMemo(() => passwordStrength(password), [password]);
  const noInstitutions = approvedInstitutions.length === 0;
  const selectedRole = INSTITUTION_ROLES.find((r) => r.value === role);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)]">
    <div className="card w-full">
      <PageHeader as="h2"
        title="Create Institution User"
        subtitle="Provision an approved institution account with the right role. Share the temporary password securely."
      />

      {noInstitutions && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">No approved institutions</p>
          <p className="mt-1 text-amber-800">
            At least one institution must be approved before you can create a user. Go to the{" "}
            <strong>Pending</strong> tab to approve an institution first.
          </p>
        </div>
      )}

      <form
        className={`mt-6 space-y-5 ${noInstitutions ? "pointer-events-none opacity-50" : ""}`}
        onSubmit={onSubmit}
      >
        {/* Institution */}
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="create-user-institution">
            Institution
          </label>
          <select
            id="create-user-institution"
            className="input"
            value={selectedInstitutionId}
            onChange={(e) => onInstitutionChange(e.target.value)}
            required
            disabled={noInstitutions}
          >
            {noInstitutions ? (
              <option value="">No approved institutions available</option>
            ) : (
              approvedInstitutions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.code})
                </option>
              ))
            )}
          </select>
        </div>

        {/* Email */}
        <TextField
          label="Official Email Address"
          type="email"
          value={email}
          onChange={onEmailChange}
          required
        />

        {/* Password with show/hide + strength */}
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="create-user-password">
            Temporary Password
          </label>
          <div className="relative">
            <input
              id="create-user-password"
              type={showPassword ? "text" : "password"}
              className="input pr-10"
              value={password}
              onChange={(e) => onPasswordChange(e.target.value)}
              required
              minLength={10}
              autoComplete="new-password"
            />
            <button
              type="button"
              className="absolute inset-y-0 right-3 flex items-center text-slate-400 hover:text-slate-600"
              onClick={() => setShowPassword((v) => !v)}
              tabIndex={-1}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? (
                <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                  <path fillRule="evenodd" d="M3.28 2.22a.75.75 0 0 0-1.06 1.06l14.5 14.5a.75.75 0 1 0 1.06-1.06l-1.745-1.745a10.029 10.029 0 0 0 3.3-4.38 1.651 1.651 0 0 0 0-1.185A10.004 10.004 0 0 0 9.999 3a9.956 9.956 0 0 0-4.744 1.194L3.28 2.22zM7.752 6.69l1.092 1.092a2.5 2.5 0 0 1 3.374 3.373l1.091 1.092a4 4 0 0 0-5.557-5.557z" clipRule="evenodd" />
                  <path d="M10.748 13.93l2.523 2.523a9.987 9.987 0 0 1-3.27.547c-4.258 0-7.894-2.66-9.337-6.41a1.651 1.651 0 0 1 0-1.186A10.007 10.007 0 0 1 2.839 6.02L6.07 9.252a4 4 0 0 0 4.678 4.678z" />
                </svg>
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                  <path d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />
                  <path fillRule="evenodd" d="M.664 10.59a1.651 1.651 0 0 1 0-1.186A10.004 10.004 0 0 1 10 3c4.257 0 7.893 2.66 9.336 6.41.147.381.146.804 0 1.186A10.004 10.004 0 0 1 10 17c-4.257 0-7.893-2.66-9.336-6.41zM14 10a4 4 0 1 1-8 0 4 4 0 0 1 8 0z" clipRule="evenodd" />
                </svg>
              )}
            </button>
          </div>

          {/* Strength bar */}
          {password.length > 0 && (
            <div className="mt-2">
              <div className="flex gap-1">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className={`h-1 flex-1 rounded-full transition-colors duration-200 ${
                      i <= strength ? STRENGTH_COLORS[strength] : "bg-slate-200"
                    }`}
                    aria-hidden
                  />
                ))}
              </div>
              <p className={`mt-1 text-xs font-medium ${STRENGTH_TEXT[strength]}`}>
                {STRENGTH_LABELS[strength]}
                {strength < 3 && " — use uppercase, numbers, and symbols to strengthen it."}
              </p>
            </div>
          )}
          {!password && (
            <p className="mt-1 text-xs text-slate-400">
              Minimum 10 characters. Share this with the institution securely — never by email.
            </p>
          )}
        </div>

        {/* Role */}
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="create-user-role">
            Role
          </label>
          <select
            id="create-user-role"
            className="input"
            value={role}
            onChange={(e) => onRoleChange(e.target.value as Exclude<UserRole, "super_admin">)}
          >
            {INSTITUTION_ROLES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          {selectedRole && (
            <p className="mt-1 text-xs text-slate-500">{selectedRole.desc}</p>
          )}
        </div>

        <SubmitButton
          label="Create Institution User"
          loadingLabel="Creating user…"
          isLoading={creating}
          className="w-full"
        />
      </form>
    </div>
    <PermissionMatrix defaultOpen className="min-w-0" />
    </div>
  );
}

export { INSTITUTION_ROLES };
