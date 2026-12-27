/** Display model for GET /admin/audit-logs/verify-chain (Module 8 shape). */

export type AuditChainPayload = {
  integrity_ok?: boolean;
  protected_ok?: boolean;
  ok?: boolean;
  entries_checked?: number;
  checked?: number;
  era_coverage?: {
    pipe_integrity_only?: number;
    unkeyed_nul_integrity_only?: number;
    legacy_hmac_integrity_only?: number;
    current_protected?: number;
  };
  first_violation_id?: number | null;
  violation_kind?: string | null;
  message?: string;
  /** Pre-Module-8 field. Absent on current responses. */
  status?: string;
};

export type ChainTone = "protected" | "legacy" | "broken";

export type ChainDisplay = {
  tone: ChainTone;
  title: string;
  detail: string;
  badge: string;
  countLine: string;
  tailNote: string;
};

const TAIL_NOTE =
  "This button checks that no entry was changed, reordered or taken out of the middle. It cannot tell on its own whether the newest entries were deleted: a separate daily check does that, by comparing the log with a copy of its last position kept outside the database, and emails the administrator if anything is missing.";

function entryCount(chain: AuditChainPayload): number {
  if (typeof chain.entries_checked === "number") return chain.entries_checked;
  if (typeof chain.checked === "number") return chain.checked;
  return 0;
}

function legacyCount(chain: AuditChainPayload): number {
  const era = chain.era_coverage;
  if (!era) return Math.max(0, entryCount(chain) - 0);
  return (
    (era.pipe_integrity_only ?? 0) +
    (era.unkeyed_nul_integrity_only ?? 0) +
    (era.legacy_hmac_integrity_only ?? 0)
  );
}

export function describeAuditChain(chain: AuditChainPayload): ChainDisplay {
  const n = entryCount(chain);
  const countLine = `${n.toLocaleString()} entries examined`;

  const broken =
    chain.integrity_ok === false ||
    (chain.integrity_ok === undefined && chain.status !== undefined && String(chain.status).toLowerCase() !== "ok");

  if (broken) {
    const kind = chain.violation_kind || "hash_mismatch";
    const row =
      chain.first_violation_id != null ? `audit log id ${chain.first_violation_id}` : "an unknown row";
    return {
      tone: "broken",
      title: "Chain integrity failure",
      detail: `${kind} at ${row}.`,
      badge: kind.replace(/_/g, " "),
      countLine,
      tailNote: TAIL_NOTE,
    };
  }

  const protectedOk = chain.protected_ok === true || chain.ok === true || String(chain.status).toLowerCase() === "ok";
  if (protectedOk && chain.integrity_ok !== false && chain.protected_ok !== false) {
    return {
      tone: "protected",
      title: "Current key",
      detail: `All ${n.toLocaleString()} entries verified with the current key.`,
      badge: "current key",
      countLine,
      tailNote: TAIL_NOTE,
    };
  }

  const legacy = legacyCount(chain);
  const era = chain.era_coverage;
  const parts = [
    era?.pipe_integrity_only ? `${era.pipe_integrity_only} pipe` : null,
    era?.unkeyed_nul_integrity_only ? `${era.unkeyed_nul_integrity_only} unkeyed` : null,
    era?.legacy_hmac_integrity_only ? `${era.legacy_hmac_integrity_only} retired key` : null,
    era?.current_protected ? `${era.current_protected} current key` : null,
  ].filter(Boolean);
  return {
    tone: "legacy",
    title: "Integrity only",
    detail: `Hashes match known writers, but ${legacy.toLocaleString()} of ${n.toLocaleString()} entries are not the current key${parts.length ? ` (${parts.join(", ")})` : ""}.`,
    badge: "integrity only",
    countLine,
    tailNote: TAIL_NOTE,
  };
}
