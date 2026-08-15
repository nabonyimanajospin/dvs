"use client";

import { FormEvent } from "react";

import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import type { InstitutionRecord } from "@/lib/services/admin";
import type { UserRole } from "@/lib/services/auth";

const INSTITUTION_ROLES = [
  { value: "institution_admin", label: "Institution Admin" },
  { value: "registrar", label: "Registrar" },
  { value: "auditor", label: "Auditor" },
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
  return (
    <div className="card">
      <PageHeader
        title="Create Institution User"
        subtitle="Provision an approved institution account with the right role."
      />
      <form className="mt-4 space-y-4 max-w-lg" onSubmit={onSubmit}>
        <div>
          <label className="mb-1 block text-sm font-medium">Institution</label>
          <select
            className="input"
            value={selectedInstitutionId}
            onChange={(e) => onInstitutionChange(e.target.value)}
            required
          >
            {approvedInstitutions.length === 0 ? (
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
        <TextField label="Official User Email" type="email" value={email} onChange={onEmailChange} required />
        <TextField label="Temporary Password" type="password" value={password} onChange={onPasswordChange} required />
        <p className="-mt-2 text-xs text-slate-400">Minimum 8 characters. Share this with the institution securely.</p>
        <div>
          <label className="mb-1 block text-sm font-medium">Role</label>
          <select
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
        </div>
        <SubmitButton
          label="Create Institution User"
          loadingLabel="Creating user..."
          isLoading={creating}
          className="w-full"
        />
      </form>
    </div>
  );
}

export { INSTITUTION_ROLES };
