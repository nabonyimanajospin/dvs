// The simulated heart of the prototype.
//
// Every screen reads from and writes to this one in-memory platform, so what a person does in one place
// (issue a batch, revoke a credential, rotate a key, switch on maintenance) shows up everywhere else:
// registers, QR codes, signatures, tracking, history, audit trail, dashboard and reports.
// Nothing here talks to a server; refreshing the page returns to the seeded demo state.

import { useSyncExternalStore } from 'react';
import { buildCombinedPdf, type PageSpec, type StampPosition, type StampSize } from '../lib/printPdf';
import { quickHash, sha256 } from '../lib/sha256';
import { DEMO_CREDENTIALS, DEMO_HOLDERS, DEMO_INSTITUTIONS, DEMO_PAYMENTS } from './mockData';

// ── Types ────────────────────────────────────────────────────────────────────────────────────

export type CredentialStatus = 'pending' | 'verified' | 'revoked' | 'expired' | 'superseded' | 'rejected';
export type VerificationResult = 'valid' | 'pending' | 'revoked' | 'expired' | 'tampered' | 'superseded' | 'not_found';
export type EventCategory = 'issuance' | 'verification' | 'security' | 'access' | 'admin' | 'system';

export type Stamp = { position: StampPosition; size: StampSize };
export const DEFAULT_STAMP: Stamp = { position: 'bottom_right', size: 'normal' };

export type Credential = {
  /** Where the QR code sits on the page, chosen once for the batch. */
  stamp: Stamp;
  id: string;
  holderId: string;
  holder: string;
  email: string;
  studentId: string;
  type: string;
  program: string;
  department: string;
  issueYear: number;
  issueDate: string | null;
  expiresOn: string | null;
  status: CredentialStatus;
  grade: string | null;
  submittedBy: string;
  approvedBy: string | null;
  revokedReason?: string;
  rejectedReason?: string;
  replacedBy?: string;
  replaces?: string;
  preTamperGrade?: string | null;
  /** SHA-256 fingerprint of the stamped file recorded at issuance. */
  hash: string;
  /** Stamped and signed file kept by the institution. */
  qr: { version: number; status: 'active' | 'retired' | 'revoked'; generatedAt: string | null };
  signature: { id: string; keyId: string; algorithm: string; signedAt: string | null; valid: boolean } | null;
  /** True when the stored record no longer matches its signature (simulated database tampering). */
  recordTampered: boolean;
};

export type PlatformEvent = {
  id: string;
  at: string;
  actor: string;
  role: string;
  action: string;
  target: string;
  institution: string;
  category: EventCategory;
  detail: string;
  prevHash: string;
  hash: string;
};

export type VerificationRecord = {
  id: string;
  at: string;
  method: 'id' | 'pdf' | 'qr';
  input: string;
  credentialId: string | null;
  result: VerificationResult;
  verifier: string;
};

export type SigningKey = {
  id: string;
  algorithm: string;
  state: 'active' | 'retired';
  createdAt: string;
  retiredAt: string | null;
  fingerprint: string;
};

export type CredentialType = {
  code: string;
  name: string;
  validityMonths: number | null;
  needsApproval: boolean;
  fields: string[];
  active: boolean;
};

export type TeamUser = {
  id: string;
  name: string;
  email: string;
  /** The institution's code (KLI, RPU...) or 'Platform' for the people who run DDVS. */
  institution: string;
  role: 'Administrator' | 'Registrar' | 'Auditor' | 'Platform administrator';
  active: boolean;
  mfa: boolean;
  lastLogin: string;
};

export type SessionRecord = {
  id: string;
  userId: string;
  device: string;
  place: string;
  startedAt: string;
  current: boolean;
};

export type Backup = { id: string; at: string; size: string; kind: string; verified: boolean };
export type ApiKey = { id: string; name: string; prefix: string; scope: string; createdAt: string; active: boolean };

export type Announcement = {
  id: string;
  title: string;
  message: string;
  status: 'published' | 'withdrawn';
  publishedAt: string;
  expiresAt: string | null;
  target: 'institutions' | 'public' | 'all';
  severity: 'info' | 'warning' | 'critical';
  /** How many institution administrators have opened or dismissed it (simulated). */
  seen: number;
};

export type InstitutionRecord = {
  id: string;
  name: string;
  code: string;
  status: 'pending' | 'approved' | 'suspended' | 'rejected' | 'needs_info' | 'archived';
  plan: string | null;
  documentsIssued: number;
  appliedDate: string;
  email: string;
  contact: string;
  type?: string;
  registrationNumber?: string;
  accreditationBody?: string;
  accreditationFile?: string;
  website?: string;
  phone?: string;
  decisionNote?: string;
};

export type PaymentClaim = {
  id: string;
  institution: string;
  plan: string;
  interval: string;
  amount: number;
  currency: string;
  reference: string;
  payer: string;
  submittedDate: string;
  status: 'pending' | 'confirmed' | 'rejected';
  rejectReason?: string;
};

export type Dispute = {
  id: string;
  document: string;
  reporter: string;
  reason: string;
  status: 'open' | 'resolved';
  opened: string;
  outcome?: 'dismissed' | 'revoked' | 'reissued';
  resolution?: string;
  resolvedAt?: string;
};

export type MessageThread = {
  id: string;
  from: string;
  institution: string;
  subject: string;
  read: boolean;
  date: string;
  thread: { from: 'institution' | 'platform'; text: string; at: string }[];
};

export type SecuritySettings = { mfaRequired: boolean; recoveryCodesIssuedAt: string | null; sessionMinutes: number };

export type PlatformState = {
  payments: PaymentClaim[];
  disputes: Dispute[];
  messages: MessageThread[];
  security: SecuritySettings;
  institutions: InstitutionRecord[];
  announcements: Announcement[];
  credentials: Credential[];
  events: PlatformEvent[];
  verifications: VerificationRecord[];
  keys: SigningKey[];
  credentialTypes: CredentialType[];
  users: TeamUser[];
  sessions: SessionRecord[];
  backups: Backup[];
  apiKeys: ApiKey[];
  maintenance: boolean;
  seq: number;
};

// ── Small helpers ────────────────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const iso = (offsetDays: number, hour = 10, minute = 0) => {
  const date = new Date(Date.now() - offsetDays * DAY);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
};
const dayOnly = (value: string) => value.slice(0, 10);

/** "Aline Mukamana" → "Aline M." so strangers verifying a document never see the full name. */
export function maskName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts.slice(1).map(part => `${part[0]}.`).join(' ')}`;
}

export const ID_PATTERN = /[A-Z]{2,10}-[A-Z]{3}-\d{4}-\d{6}/;

/** The deterministic stamped file for a credential: same record in, same bytes out, so its fingerprint is stable. */
type FileFields = Pick<Credential, 'id' | 'holder' | 'studentId' | 'type' | 'program' | 'grade' | 'issueDate'> & { stamp?: Stamp };

export function credentialLines(credential: FileFields, tamper = false): string[] {
  return [
    'Kigali Learning Institute',
    credential.type,
    `Awarded to ${credential.holder} (${credential.studentId})`,
    credential.program,
    `Result: ${tamper ? 'First Class Honours' : credential.grade || 'Pass'}`,
    `Issued ${credential.issueDate ? dayOnly(credential.issueDate) : 'pending'}`,
  ];
}

/** One page of the stamped document: its text, the small ID line at the foot, and the QR code in the chosen corner. */
export function credentialPage(credential: FileFields, tamper = false): PageSpec {
  const stamp = credential.stamp ?? DEFAULT_STAMP;
  return {
    lines: credentialLines(credential, tamper),
    footer: `Document ID ${credential.id}`,
    qr: { value: credential.id, position: stamp.position, size: stamp.size },
  };
}

/** The deterministic stamped file for a credential: same record in, same bytes out, so its fingerprint is stable. */
export function credentialFileBytes(credential: FileFields, tamper = false): Uint8Array {
  return buildCombinedPdf([credentialPage(credential, tamper)]);
}

export function credentialFileHash(credential: FileFields): string {
  return sha256(credentialFileBytes(credential));
}

// ── Seed ─────────────────────────────────────────────────────────────────────────────────────

const CREDENTIAL_TYPES: CredentialType[] = [
  { code: 'DEG', name: 'Degree Certificate', validityMonths: null, needsApproval: true, fields: ['Holder', 'Programme', 'Grade', 'Graduation date'], active: true },
  { code: 'TRN', name: 'Academic Transcript', validityMonths: null, needsApproval: true, fields: ['Holder', 'Programme', 'Courses and marks'], active: true },
  { code: 'CRT', name: 'Certificate of Completion', validityMonths: null, needsApproval: true, fields: ['Holder', 'Programme', 'Completion date'], active: true },
  { code: 'DIP', name: 'Diploma', validityMonths: null, needsApproval: true, fields: ['Holder', 'Programme', 'Grade'], active: true },
  { code: 'SHC', name: 'Short Course Certificate', validityMonths: 36, needsApproval: false, fields: ['Holder', 'Course', 'Hours'], active: true },
  { code: 'LIC', name: 'Professional Licence', validityMonths: 12, needsApproval: true, fields: ['Holder', 'Licence number', 'Valid until'], active: true },
];

const HOLDER_POOL = [
  ...DEMO_HOLDERS.slice(0, 4).map(holder => ({ id: holder.id, name: holder.name, studentId: holder.studentId, email: holder.email, program: holder.program, department: holder.department })),
  { id: 'hldr-007', name: 'Diane Uwimana', studentId: 'KLI-STU-2022-0061', email: 'diane.uwimana@example.test', program: 'Computer Science', department: 'Faculty of Technology' },
  { id: 'hldr-008', name: 'Samuel Nsengiyumva', studentId: 'KLI-STU-2021-0034', email: 'samuel.nsengiyumva@example.test', program: 'Business Administration', department: 'Faculty of Business' },
  { id: 'hldr-009', name: 'Chantal Mukeshimana', studentId: 'KLI-STU-2023-0027', email: 'chantal.mukeshimana@example.test', program: 'Accounting and Finance', department: 'Faculty of Business' },
  { id: 'hldr-010', name: 'Olivier Hakizimana', studentId: 'KLI-STU-2022-0072', email: 'olivier.hakizimana@example.test', program: 'Civil Engineering', department: 'Faculty of Technology' },
  { id: 'hldr-011', name: 'Beatrice Ingabire', studentId: 'KLI-STU-2020-0015', email: 'beatrice.ingabire@example.test', program: 'Public Health', department: 'Faculty of Health' },
  { id: 'hldr-012', name: 'Eric Munyaneza', studentId: 'KLI-STU-2021-0049', email: 'eric.munyaneza@example.test', program: 'Information Systems', department: 'Faculty of Technology' },
];

const TYPE_NAMES = ['Degree Certificate', 'Academic Transcript', 'Certificate of Completion', 'Diploma', 'Short Course Certificate'];
const GRADES = ['Distinction', 'Merit', 'First Class Honours', 'Second Class Upper', 'Pass'];

function makeSignature(sequence: number, keyId: string, signedAt: string | null): Credential['signature'] {
  if (!signedAt) return null;
  return { id: `SIG-${2400 + sequence}`, keyId, algorithm: 'Ed25519', signedAt, valid: true };
}

function buildCredential(partial: Omit<Credential, 'hash' | 'qr' | 'signature' | 'recordTampered' | 'expiresOn' | 'stamp'> & { expiresOn?: string | null; stamp?: Stamp }, sequence: number, keyId: string): Credential {
  const issued = partial.status === 'pending' || partial.status === 'rejected' ? null : partial.issueDate;
  const base = { ...partial, stamp: partial.stamp ?? DEFAULT_STAMP, expiresOn: partial.expiresOn ?? null, issueDate: partial.issueDate };
  return {
    ...base,
    hash: issued ? credentialFileHash({ ...base, issueDate: partial.issueDate }) : '',
    qr: issued
      ? { version: 1, status: partial.status === 'revoked' ? 'revoked' : 'active', generatedAt: issued }
      : { version: 0, status: 'retired', generatedAt: null },
    signature: makeSignature(sequence, keyId, issued),
    recordTampered: false,
  };
}

function holderDetails(id: string) {
  const found = DEMO_HOLDERS.find(holder => holder.id === id);
  return { email: found?.email ?? 'holder@example.test', studentId: found?.studentId ?? 'KLI-STU-0000-0000' };
}

function seedCredentials(): Credential[] {
  const list: Credential[] = [];
  let sequence = 0;
  DEMO_CREDENTIALS.forEach(source => {
    sequence += 1;
    const holder = holderDetails(source.holderId);
    list.push(buildCredential({
      id: source.id,
      holderId: source.holderId,
      holder: source.holder,
      email: holder.email,
      studentId: holder.studentId,
      type: source.type,
      program: source.program,
      department: source.department,
      issueYear: source.issueYear,
      issueDate: source.issueDate ? new Date(`${source.issueDate}T11:05:00`).toISOString() : null,
      status: source.status as CredentialStatus,
      grade: source.grade,
      submittedBy: source.submittedBy,
      approvedBy: source.approvedBy,
      revokedReason: (source as { revokedReason?: string }).revokedReason,
    }, sequence, 'KLI-KEY-1'));
  });
  // A realistic history: roughly twenty more credentials spread over the last eight months.
  const submitters = ['Eric Niyonzima', 'Grace Uwase'];
  for (let index = 0; index < 22; index += 1) {
    sequence += 1;
    const holder = HOLDER_POOL[index % HOLDER_POOL.length];
    const daysAgo = 8 + index * 10 + (index % 3) * 2;
    const type = TYPE_NAMES[index % TYPE_NAMES.length];
    const year = new Date(Date.now() - daysAgo * DAY).getFullYear();
    list.push(buildCredential({
      id: `KLI-CRT-${year}-${String(900 + index * 3).padStart(6, '0')}`,
      holderId: holder.id,
      holder: holder.name,
      email: holder.email,
      studentId: holder.studentId,
      type,
      program: holder.program,
      department: holder.department,
      issueYear: year,
      issueDate: iso(daysAgo, 9 + (index % 6), 10 + index),
      status: index === 5 ? 'revoked' : 'verified',
      grade: GRADES[index % GRADES.length],
      submittedBy: submitters[index % 2],
      approvedBy: 'Dr. Jean-Paul Habimana',
      revokedReason: index === 5 ? 'Name misspelled on the original; replaced by a corrected credential.' : undefined,
    }, sequence, 'KLI-KEY-1'));
  }
  // Two more waiting for approval, so the queue is never empty at the start of a demonstration.
  [['Diane Uwimana', 'Certificate of Completion'], ['Samuel Nsengiyumva', 'Academic Transcript']].forEach(([name, type], index) => {
    sequence += 1;
    const holder = HOLDER_POOL.find(person => person.name === name)!;
    list.push(buildCredential({
      id: `KLI-CRT-2026-0012${20 + index}`,
      holderId: holder.id,
      holder: holder.name,
      email: holder.email,
      studentId: holder.studentId,
      type,
      program: holder.program,
      department: holder.department,
      issueYear: 2026,
      issueDate: null,
      status: 'pending',
      grade: null,
      submittedBy: 'Eric Niyonzima',
      approvedBy: null,
    }, sequence, 'KLI-KEY-1'));
  });
  return list.sort((left, right) => (right.issueDate ?? '9999').localeCompare(left.issueDate ?? '9999'));
}

// ── State ────────────────────────────────────────────────────────────────────────────────────

const STORAGE_KEY = 'ddvs-prototype-state-v4';

function loadSaved(): PlatformState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlatformState;
    return Array.isArray(parsed.credentials) && Array.isArray(parsed.events) && Array.isArray(parsed.institutions) ? parsed : null;
  } catch {
    return null;
  }
}

// What you do survives an accidental page refresh during a demonstration (it lasts until the tab is closed).
let state: PlatformState = loadSaved() ?? createInitialState();
const listeners = new Set<() => void>();

function emit(next: PlatformState) {
  state = next;
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage full or blocked: the demo still works in memory */ }
  listeners.forEach(listener => listener());
}

function createInitialState(): PlatformState {
  const credentials = seedCredentials();
  const keys: SigningKey[] = [{
    id: 'KLI-KEY-1', algorithm: 'Ed25519', state: 'active', createdAt: iso(330, 9), retiredAt: null,
    fingerprint: fingerprintFor('KLI-KEY-1'),
  }];
  const verifications = seedVerifications(credentials);
  const events = seedEvents(credentials, verifications);
  return {
    credentials,
    events,
    verifications,
    keys,
    credentialTypes: CREDENTIAL_TYPES,
    users: [
      { id: 'usr-1', name: 'Dr. Jean-Paul Habimana', email: 'admin@kli.example.test', institution: 'KLI', role: 'Administrator', active: true, mfa: true, lastLogin: iso(0, 8, 41) },
      { id: 'usr-2', name: 'Eric Niyonzima', email: 'eric@kli.example.test', institution: 'KLI', role: 'Registrar', active: true, mfa: true, lastLogin: iso(0, 7, 55) },
      { id: 'usr-3', name: 'Grace Uwase', email: 'grace@kli.example.test', institution: 'KLI', role: 'Registrar', active: true, mfa: false, lastLogin: iso(2, 15, 12) },
      { id: 'usr-4', name: 'Claude Nshuti', email: 'claude@kli.example.test', institution: 'KLI', role: 'Auditor', active: true, mfa: true, lastLogin: iso(5, 11, 3) },
      { id: 'usr-5', name: 'Pauline Mutesi', email: 'pauline@kli.example.test', institution: 'KLI', role: 'Registrar', active: false, mfa: false, lastLogin: iso(61, 9, 30) },
      { id: 'usr-6', name: 'Francoise Nyirahabimana', email: 'admin@rpu.example.test', institution: 'RPU', role: 'Administrator', active: true, mfa: true, lastLogin: iso(1, 10, 12) },
      { id: 'usr-7', name: 'Theogene Bizimana', email: 'registrar@rpu.example.test', institution: 'RPU', role: 'Registrar', active: true, mfa: false, lastLogin: iso(3, 9, 40) },
      { id: 'usr-8', name: 'Joseph Mugisha', email: 'admin@kbs.example.test', institution: 'KBS', role: 'Administrator', active: false, mfa: false, lastLogin: iso(55, 8, 15) },
      { id: 'usr-9', name: 'System Admin', email: 'admin@ddvs.example.test', institution: 'Platform', role: 'Platform administrator', active: true, mfa: true, lastLogin: iso(0, 7, 5) },
      { id: 'usr-10', name: 'Support Officer', email: 'support@ddvs.example.test', institution: 'Platform', role: 'Platform administrator', active: true, mfa: true, lastLogin: iso(1, 13, 30) },
    ],
    sessions: [
      { id: 'ses-1', userId: 'usr-1', device: 'Chrome on Windows', place: 'Kigali, RW', startedAt: iso(0, 8, 41), current: true },
      { id: 'ses-2', userId: 'usr-2', device: 'Edge on Windows', place: 'Kigali, RW', startedAt: iso(0, 7, 55), current: false },
      { id: 'ses-3', userId: 'usr-4', device: 'Safari on iPhone', place: 'Musanze, RW', startedAt: iso(0, 6, 20), current: false },
      { id: 'ses-4', userId: 'usr-9', device: 'Chrome on Windows', place: 'Kigali, RW', startedAt: iso(0, 7, 5), current: true },
      { id: 'ses-5', userId: 'usr-10', device: 'Firefox on Linux', place: 'Kigali, RW', startedAt: iso(0, 9, 12), current: false },
    ],
    backups: [
      { id: 'bkp-3', at: iso(0, 2), size: '412 MB', kind: 'Nightly (database + files)', verified: true },
      { id: 'bkp-2', at: iso(1, 2), size: '409 MB', kind: 'Nightly (database + files)', verified: true },
      { id: 'bkp-1', at: iso(7, 3), size: '398 MB', kind: 'Weekly off-site copy', verified: true },
    ],
    apiKeys: [
      { id: 'key-1', name: 'Student information system', prefix: 'ddvs_live_7QF2', scope: 'Read people, write credentials', createdAt: iso(120), active: true },
      { id: 'key-2', name: 'Employer verification portal', prefix: 'ddvs_live_B91K', scope: 'Verify only', createdAt: iso(45), active: true },
    ],
    payments: DEMO_PAYMENTS.map(item => ({ ...item, status: item.status as PaymentClaim['status'] })),
    disputes: [
      { id: 'DSP-2026-014', document: 'KLI-CRT-2026-001204', reporter: 'Rwanda Skills Agency', reason: 'Holder name requires confirmation', status: 'open', opened: iso(13, 10) },
    ],
    messages: [
      { id: 'm1', from: 'Dr. Jean-Paul Habimana', institution: 'KLI', subject: 'Question about the bulk upload', read: false, date: iso(2, 14), thread: [{ from: 'institution', text: 'Good afternoon. When one certificate has no name and must go to the whole class, what is the best way to issue it?', at: iso(2, 14) }] },
      { id: 'm2', from: 'Francoise Nyirahabimana', institution: 'RPU', subject: 'Payment reference submission', read: true, date: iso(5, 9), thread: [{ from: 'institution', text: 'We have paid our monthly plan by bank transfer. Reference BNK-RPU-20260825. Please confirm when verified.', at: iso(5, 9) }, { from: 'platform', text: 'Thank you. We have received it and will confirm within the working day.', at: iso(5, 11) }] },
      { id: 'm3', from: 'Emmanuel Bizimungu', institution: 'GTTC', subject: 'Application status enquiry', read: true, date: iso(19, 16), thread: [{ from: 'institution', text: 'We applied on 18 September. Is anything else needed for the review?', at: iso(19, 16) }] },
    ],
    security: { mfaRequired: true, recoveryCodesIssuedAt: null, sessionMinutes: 15 },
    institutions: DEMO_INSTITUTIONS.map(item => ({
      ...item,
      status: item.status as InstitutionRecord['status'],
      type: 'TVET Institution',
      registrationNumber: `RTB-EDU-${2024 + (item.code.length % 2)}-00${item.code.length}${item.code.charCodeAt(0) % 10}`,
      accreditationBody: 'Rwanda TVET Board (RTB)',
      accreditationFile: item.status === 'pending' ? 'accreditation-certificate.pdf' : undefined,
    })),
    announcements: [
      { id: 'ann-001', title: 'Scheduled maintenance', message: `DDVS will be briefly unavailable between 02:00 and 04:00 (CAT) on ${new Date(Date.now() + 4 * DAY).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. Verification of existing documents resumes immediately afterwards.`, status: 'published', publishedAt: iso(1, 9), expiresAt: iso(-6, 18), target: 'all', severity: 'warning', seen: 3 },
      { id: 'ann-002', title: 'New: one print-ready PDF for a whole batch', message: 'After issuing a batch you can now download every certificate as a single PDF sorted by name, ready to print, or as separate files in a ZIP.', status: 'published', publishedAt: iso(12, 10), expiresAt: null, target: 'institutions', severity: 'info', seen: 4 },
      { id: 'ann-003', title: 'Updated Terms of Service', message: 'The terms were updated. Administrators accept them on next sign-in.', status: 'published', publishedAt: iso(80, 9), expiresAt: iso(50, 9), target: 'institutions', severity: 'info', seen: 5 },
    ],
    maintenance: false,
    seq: 1301,
  };
}

function fingerprintFor(seed: string) {
  const raw = sha256(new TextEncoder().encode(seed)).toUpperCase();
  return raw.slice(0, 32).match(/.{2}/g)!.join(':');
}

function seedVerifications(credentials: Credential[]): VerificationRecord[] {
  const verifiable = credentials.filter(credential => credential.status === 'verified' || credential.status === 'revoked');
  const verifiers = ['Employer (Kigali)', 'Employer (Musanze)', 'Recruitment agency', 'Another institution', 'Holder', 'Embassy visa desk'];
  const records: VerificationRecord[] = [];
  for (let index = 0; index < 70; index += 1) {
    const credential = verifiable[(index * 5) % verifiable.length];
    const roll = index % 17;
    const method: VerificationRecord['method'] = index % 3 === 0 ? 'qr' : index % 3 === 1 ? 'id' : 'pdf';
    let result: VerificationResult = credential.status === 'revoked' ? 'revoked' : 'valid';
    let credentialId: string | null = credential.id;
    let input = credential.id;
    if (roll === 6) { result = 'not_found'; credentialId = null; input = 'KLI-CRT-2026-999999'; }
    if (roll === 13) { result = 'tampered'; }
    records.push({
      id: `ver-${index + 1}`,
      at: iso(Math.floor(index * 0.85), 8 + (index % 9), (index * 7) % 60),
      method,
      input,
      credentialId,
      result,
      verifier: verifiers[index % verifiers.length],
    });
  }
  return records.sort((left, right) => right.at.localeCompare(left.at));
}

function seedEvents(credentials: Credential[], verifications: VerificationRecord[]): PlatformEvent[] {
  const raw: Omit<PlatformEvent, 'id' | 'prevHash' | 'hash'>[] = [];
  const base = (partial: Omit<PlatformEvent, 'id' | 'prevHash' | 'hash' | 'institution'>) => raw.push({ ...partial, institution: 'KLI' });
  credentials.forEach(credential => {
    const submittedAt = credential.issueDate ? new Date(new Date(credential.issueDate).getTime() - 3_600_000 * 20).toISOString() : iso(1, 15);
    base({ at: submittedAt, actor: credential.submittedBy, role: 'Registrar', action: 'Credential submitted', target: credential.id, category: 'issuance', detail: `${credential.type} for ${credential.holder}` });
    if (credential.issueDate) {
      base({ at: credential.issueDate, actor: credential.approvedBy ?? 'Dr. Jean-Paul Habimana', role: 'Administrator', action: 'Credential approved and signed', target: credential.id, category: 'issuance', detail: `Signed with ${credential.signature?.keyId ?? 'KLI-KEY-1'}` });
      base({ at: new Date(new Date(credential.issueDate).getTime() + 2000).toISOString(), actor: 'System', role: 'System', action: 'QR code generated', target: credential.id, category: 'issuance', detail: 'Unique verification reference linked' });
    }
    if (credential.status === 'revoked') {
      base({ at: iso(40, 9, 20), actor: 'Dr. Jean-Paul Habimana', role: 'Administrator', action: 'Credential revoked', target: credential.id, category: 'issuance', detail: credential.revokedReason ?? '' });
    }
  });
  verifications.forEach(record => {
    base({ at: record.at, actor: record.verifier, role: 'Public', action: record.result === 'valid' ? 'Document verified' : `Verification: ${record.result.replace('_', ' ')}`, target: record.credentialId ?? record.input, category: 'verification', detail: `By ${record.method.toUpperCase()}` });
  });
  const platformEvent = (partial: Omit<PlatformEvent, 'id' | 'prevHash' | 'hash' | 'institution'>) => raw.push({ ...partial, institution: 'Platform' });
  platformEvent({ at: iso(356, 10), actor: 'System Admin', role: 'Platform Admin', action: 'Institution approved', target: 'Kigali Learning Institute (KLI)', category: 'admin', detail: 'Signing key created, trial started' });
  platformEvent({ at: iso(430, 11), actor: 'System Admin', role: 'Platform Admin', action: 'Institution approved', target: 'Rwanda Polytechnic University (RPU)', category: 'admin', detail: 'Signing key created, trial started' });
  platformEvent({ at: iso(41, 9, 40), actor: 'System Admin', role: 'Platform Admin', action: 'Payment confirmed', target: 'Rwanda Polytechnic University', category: 'admin', detail: 'Institutional plan, 60,000 RWF, BNK-RPU-20260815' });
  platformEvent({ at: iso(40, 14, 5), actor: 'System Admin', role: 'Platform Admin', action: 'Institution suspended', target: 'Kigali Business School (KBS)', category: 'admin', detail: 'Issuing blocked. Reason: unpaid plan and unanswered notices' });
  platformEvent({ at: iso(14, 8, 50), actor: 'System Admin', role: 'Platform Admin', action: 'Announcement published', target: 'New: one print-ready PDF for a whole batch', category: 'admin', detail: 'info · institutions' });
  platformEvent({ at: iso(3, 3, 0), actor: 'System', role: 'System', action: 'Audit log anchored to the external store', target: 'Platform', category: 'system', detail: 'Chain head matches the stored anchor' });
  base({ at: iso(330, 9, 5), actor: 'System', role: 'System', action: 'Signing key created', target: 'KLI-KEY-1', category: 'security', detail: 'Ed25519 key pair generated' });
  base({ at: iso(120, 10, 0), actor: 'Dr. Jean-Paul Habimana', role: 'Administrator', action: 'API key created', target: 'Student information system', category: 'admin', detail: 'Scope: read people, write credentials' });
  base({ at: iso(0, 8, 41), actor: 'Dr. Jean-Paul Habimana', role: 'Administrator', action: 'Signed in', target: 'admin@kli.example.test', category: 'access', detail: 'Chrome on Windows, Kigali' });
  base({ at: iso(2, 15, 12), actor: 'Grace Uwase', role: 'Registrar', action: 'Signed in', target: 'grace@kli.example.test', category: 'access', detail: 'Edge on Windows, Kigali' });
  base({ at: iso(3, 9, 2), actor: 'Unknown', role: 'Public', action: 'Failed sign-in (3 attempts)', target: 'admin@kli.example.test', category: 'access', detail: 'Locked for 15 minutes' });
  raw.sort((left, right) => left.at.localeCompare(right.at));
  let previous = 'GENESIS';
  return raw.map((entry, index) => {
    const id = `evt-${String(index + 1).padStart(5, '0')}`;
    const hash = quickHash(`${previous}|${id}|${entry.at}|${entry.actor}|${entry.action}|${entry.target}|${entry.detail}`);
    const event: PlatformEvent = { ...entry, id, prevHash: previous, hash };
    previous = hash;
    return event;
  });
}

// ── Reading ──────────────────────────────────────────────────────────────────────────────────

export function getPlatform(): PlatformState {
  return state;
}

export function usePlatform(): PlatformState {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPlatform,
  );
}

// ── Writing ──────────────────────────────────────────────────────────────────────────────────

function appendEvent(events: PlatformEvent[], entry: Omit<PlatformEvent, 'id' | 'prevHash' | 'hash' | 'at' | 'institution'> & { institution?: string }): PlatformEvent[] {
  const last = events[events.length - 1];
  const at = new Date().toISOString();
  const id = `evt-${String(events.length + 1).padStart(5, '0')}`;
  const previous = last ? last.hash : 'GENESIS';
  const hash = quickHash(`${previous}|${id}|${at}|${entry.actor}|${entry.action}|${entry.target}|${entry.detail}`);
  return [...events, { ...entry, institution: entry.institution ?? 'KLI', id, at, prevHash: previous, hash }];
}

export function activeKey(current: PlatformState = state): SigningKey {
  return current.keys.find(key => key.state === 'active') ?? current.keys[0];
}

export type IssueDraft = {
  holderId: string;
  holder: string;
  email: string;
  studentId: string;
  type: string;
  program: string;
  department: string;
  grade?: string | null;
};

/** Issue many credentials at once (bulk) or one: IDs, signatures, QR references and audit entries are created together. */
export function issueCredentials(drafts: IssueDraft[], actor = 'Dr. Jean-Paul Habimana', options: { pending?: boolean; stamp?: Stamp } = {}): Credential[] {
  if (state.maintenance) throw new Error('The platform is in maintenance mode. Issuing is paused; verification still works.');
  const key = activeKey();
  const now = new Date().toISOString();
  const year = new Date().getFullYear();
  let seq = state.seq;
  let events = state.events;
  const created: Credential[] = drafts.map((draft, index) => {
    const id = `KLI-CRT-${year}-${String(seq).padStart(6, '0')}`;
    seq += 1;
    const base = {
      id,
      holderId: draft.holderId,
      holder: draft.holder,
      email: draft.email.toLowerCase(),
      studentId: draft.studentId,
      type: draft.type,
      program: draft.program,
      department: draft.department,
      issueYear: year,
      issueDate: options.pending ? null : now,
      status: (options.pending ? 'pending' : 'verified') as CredentialStatus,
      grade: draft.grade ?? null,
      submittedBy: actor,
      approvedBy: options.pending ? null : actor,
      stamp: options.stamp ?? DEFAULT_STAMP,
    };
    const credential = buildCredential(base, state.credentials.length + index + 1, key.id);
    return credential;
  });
  created.forEach(credential => {
    events = appendEvent(events, { actor, role: 'Administrator', action: 'Credential submitted', target: credential.id, category: 'issuance', detail: `${credential.type} for ${credential.holder}` });
    if (credential.status === 'verified') {
      events = appendEvent(events, { actor, role: 'Administrator', action: 'Credential approved and signed', target: credential.id, category: 'issuance', detail: `Signed with ${key.id}` });
      events = appendEvent(events, { actor: 'System', role: 'System', action: 'QR code generated', target: credential.id, category: 'issuance', detail: 'Unique verification reference linked' });
    }
  });
  emit({ ...state, credentials: [...created, ...state.credentials], events, seq });
  return created;
}

export function approveCredential(id: string, actor = 'Dr. Jean-Paul Habimana') {
  const key = activeKey();
  const now = new Date().toISOString();
  const credentials = state.credentials.map(credential => {
    if (credential.id !== id || credential.status !== 'pending') return credential;
    const approved = { ...credential, status: 'verified' as const, issueDate: now, approvedBy: actor };
    return { ...approved, hash: credentialFileHash(approved), qr: { version: 1, status: 'active' as const, generatedAt: now }, signature: { id: `SIG-${2500 + state.events.length}`, keyId: key.id, algorithm: key.algorithm, signedAt: now, valid: true } };
  });
  let events = appendEvent(state.events, { actor, role: 'Administrator', action: 'Credential approved and signed', target: id, category: 'issuance', detail: `Signed with ${key.id}` });
  events = appendEvent(events, { actor: 'System', role: 'System', action: 'QR code generated', target: id, category: 'issuance', detail: 'Unique verification reference linked' });
  emit({ ...state, credentials, events });
}

export function rejectCredential(id: string, reason: string, actor = 'Dr. Jean-Paul Habimana') {
  const credentials = state.credentials.map(credential => (credential.id === id ? { ...credential, status: 'rejected' as const, rejectedReason: reason } : credential));
  emit({ ...state, credentials, events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Credential rejected', target: id, category: 'issuance', detail: reason }) });
}

export function revokeCredential(id: string, reason: string, actor = 'Dr. Jean-Paul Habimana') {
  const credentials = state.credentials.map(credential => (credential.id === id ? { ...credential, status: 'revoked' as const, revokedReason: reason, qr: { ...credential.qr, status: 'revoked' as const } } : credential));
  emit({ ...state, credentials, events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Credential revoked', target: id, category: 'issuance', detail: reason }) });
}

/** Replace a credential by a corrected one: the old one is marked superseded and points to the new one. */
export function reissueCredential(id: string, actor = 'Dr. Jean-Paul Habimana'): Credential | null {
  const original = state.credentials.find(credential => credential.id === id);
  if (!original) return null;
  const [created] = issueCredentials([{ holderId: original.holderId, holder: original.holder, email: original.email, studentId: original.studentId, type: original.type, program: original.program, department: original.department, grade: original.grade }], actor);
  const credentials = state.credentials.map(credential => {
    if (credential.id === id) return { ...credential, status: 'superseded' as const, replacedBy: created.id, qr: { ...credential.qr, status: 'retired' as const } };
    if (credential.id === created.id) return { ...credential, replaces: id };
    return credential;
  });
  emit({ ...state, credentials, events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Credential reissued', target: id, category: 'issuance', detail: `Replaced by ${created.id}` }) });
  return created;
}

export function regenerateQr(id: string, actor = 'Dr. Jean-Paul Habimana') {
  const now = new Date().toISOString();
  const credentials = state.credentials.map(credential => (credential.id === id && credential.qr.status === 'active' ? { ...credential, qr: { version: credential.qr.version + 1, status: 'active' as const, generatedAt: now } } : credential));
  emit({ ...state, credentials, events: appendEvent(state.events, { actor, role: 'Administrator', action: 'QR code regenerated', target: id, category: 'issuance', detail: 'Previous QR reference retired' }) });
}

/** Generate QR codes for every issued credential that does not have an active one yet. */
export function generateMissingQrCodes(actor = 'Dr. Jean-Paul Habimana'): number {
  const now = new Date().toISOString();
  let count = 0;
  const credentials = state.credentials.map(credential => {
    if (credential.status === 'verified' && credential.qr.status !== 'active') {
      count += 1;
      return { ...credential, qr: { version: credential.qr.version + 1, status: 'active' as const, generatedAt: now } };
    }
    return credential;
  });
  emit({ ...state, credentials, events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Batch QR generation', target: `${count} credentials`, category: 'issuance', detail: 'Eligible credentials only' }) });
  return count;
}

export function rotateSigningKey(actor = 'Dr. Jean-Paul Habimana'): SigningKey {
  const now = new Date().toISOString();
  const number = state.keys.length + 1;
  const created: SigningKey = { id: `KLI-KEY-${number}`, algorithm: 'Ed25519', state: 'active', createdAt: now, retiredAt: null, fingerprint: fingerprintFor(`KLI-KEY-${number}`) };
  const keys = [...state.keys.map(key => (key.state === 'active' ? { ...key, state: 'retired' as const, retiredAt: now } : key)), created];
  emit({ ...state, keys, events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Signing key rotated', target: created.id, category: 'security', detail: 'Old key kept to verify existing credentials' }) });
  return created;
}

export type ValidationFinding = { credentialId: string; holder: string; problem: string };
export type ValidationReport = { checked: number; valid: number; revoked: number; pending: number; findings: ValidationFinding[]; at: string };

/** Re-checks every issued credential: the stored file fingerprint and the signature must still match the record. */
export function runValidation(actor = 'System'): ValidationReport {
  const findings: ValidationFinding[] = [];
  let valid = 0;
  let revoked = 0;
  let pending = 0;
  state.credentials.forEach(credential => {
    if (credential.status === 'pending' || credential.status === 'rejected') { pending += 1; return; }
    if (credential.status === 'revoked' || credential.status === 'superseded') { revoked += 1; return; }
    const fingerprintOk = credential.hash === credentialFileHash(credential);
    if (credential.recordTampered || !fingerprintOk) {
      findings.push({ credentialId: credential.id, holder: credential.holder, problem: credential.recordTampered ? 'The stored record changed after it was signed: signature no longer matches' : 'Stored file fingerprint does not match the record' });
    } else {
      valid += 1;
    }
  });
  const report: ValidationReport = { checked: state.credentials.length, valid, revoked, pending, findings, at: new Date().toISOString() };
  emit({ ...state, events: appendEvent(state.events, { actor, role: actor === 'System' ? 'System' : 'Administrator', action: findings.length ? 'Integrity validation found problems' : 'Integrity validation passed', target: `${report.checked} credentials`, category: 'security', detail: findings.length ? `${findings.length} suspicious` : 'No inconsistencies' }) });
  return report;
}

/** Demonstration helper: changes a stored record behind the system's back, as an attacker with database access might. */
export function simulateRecordTampering(id: string) {
  const credentials = state.credentials.map(credential => (credential.id === id ? { ...credential, preTamperGrade: credential.grade, grade: 'First Class Honours', recordTampered: true } : credential));
  emit({ ...state, credentials });
}

/** Restore a credential from the signed backup: clears the tamper flag. */
export function restoreFromBackup(id: string, actor = 'Dr. Jean-Paul Habimana') {
  const credentials = state.credentials.map(credential => (credential.id === id ? { ...credential, recordTampered: false, grade: credential.preTamperGrade ?? credential.grade, preTamperGrade: undefined } : credential));
  emit({ ...state, credentials, events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Record restored from signed backup', target: id, category: 'security', detail: 'Tamper flag cleared after review' }) });
}

export type LookupInput = { method: 'id'; value: string } | { method: 'qr'; value: string } | { method: 'pdf'; name: string; bytes: Uint8Array };
export type LookupOutcome = { result: VerificationResult; credential: Credential | null; reason: string };

/** What a public verifier gets back. Every lookup is recorded, exactly as the real system does. */
export function verifyLookup(input: LookupInput): LookupOutcome {
  let credential: Credential | null = null;
  let result: VerificationResult = 'not_found';
  let reason = 'No document with this ID or fingerprint exists in the registry.';
  let shown = '';
  if (input.method === 'pdf') {
    shown = input.name;
    const fingerprint = sha256(input.bytes);
    const byHash = state.credentials.find(item => item.hash && item.hash === fingerprint);
    if (byHash) {
      credential = byHash;
    } else {
      const text = new TextDecoder('latin1').decode(input.bytes);
      const found = text.match(ID_PATTERN)?.[0];
      const byId = found ? state.credentials.find(item => item.id === found) : undefined;
      if (byId) {
        credential = byId;
        result = 'tampered';
        reason = 'The file carries a registered ID, but its fingerprint does not match what the institution signed. The content was changed after issuing.';
      }
    }
    if (credential && result !== 'tampered') {
      ({ result, reason } = classify(credential));
    }
  } else {
    shown = input.value.trim().toUpperCase();
    const text = shown.match(ID_PATTERN)?.[0] ?? shown;
    credential = state.credentials.find(item => item.id === text) ?? null;
    if (credential) ({ result, reason } = classify(credential));
  }
  const record: VerificationRecord = {
    id: `ver-${state.verifications.length + 1}`,
    at: new Date().toISOString(),
    method: input.method,
    input: shown,
    credentialId: credential?.id ?? null,
    result,
    verifier: 'Public verifier',
  };
  emit({
    ...state,
    verifications: [record, ...state.verifications],
    events: appendEvent(state.events, { actor: 'Public verifier', role: 'Public', action: result === 'valid' ? 'Document verified' : `Verification: ${result.replace('_', ' ')}`, target: credential?.id ?? shown, category: 'verification', detail: `By ${input.method.toUpperCase()}` }),
  });
  return { result, credential, reason };
}

function classify(credential: Credential): { result: VerificationResult; reason: string } {
  if (credential.recordTampered) return { result: 'tampered', reason: 'The institution record no longer matches its signature. It may have been altered after signing.' };
  if (credential.status === 'revoked') return { result: 'revoked', reason: credential.revokedReason ?? 'Revoked by the issuing institution.' };
  if (credential.status === 'superseded') return { result: 'superseded', reason: `Replaced by ${credential.replacedBy}.` };
  if (credential.status === 'pending' || credential.status === 'rejected') return { result: 'pending', reason: 'Not yet approved by the institution.' };
  if (credential.expiresOn && credential.expiresOn < new Date().toISOString()) return { result: 'expired', reason: 'The validity period has ended.' };
  return { result: 'valid', reason: 'Signature valid, fingerprint matches, record active.' };
}

export function setMaintenance(on: boolean, actor = 'Platform administrator') {
  emit({ ...state, maintenance: on, events: appendEvent(state.events, { actor, role: 'Platform Admin', action: on ? 'Maintenance mode enabled' : 'Maintenance mode disabled', target: 'Platform', category: 'system', detail: on ? 'Issuing paused; verification stays online' : 'Issuing resumed', institution: 'Platform' }) });
}

export function createBackup(actor = 'Platform administrator') {
  const backup: Backup = { id: `bkp-${state.backups.length + 1}`, at: new Date().toISOString(), size: `${413 + state.backups.length} MB`, kind: 'Manual (database + files)', verified: true };
  emit({ ...state, backups: [backup, ...state.backups], events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Backup created', target: backup.id, category: 'system', detail: 'Encrypted and verified by read-back', institution: 'Platform' }) });
}

export function addApiKey(name: string, scope: string, actor = 'Platform administrator'): string {
  const secret = `ddvs_live_${Math.random().toString(36).slice(2, 6).toUpperCase()}${Math.random().toString(36).slice(2, 10)}`;
  const key: ApiKey = { id: `key-${state.apiKeys.length + 1}`, name, prefix: secret.slice(0, 15), scope, createdAt: new Date().toISOString(), active: true };
  emit({ ...state, apiKeys: [key, ...state.apiKeys], events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'API key created', target: name, category: 'admin', detail: scope, institution: 'Platform' }) });
  return secret;
}

export function revokeApiKey(id: string, actor = 'Platform administrator') {
  const key = state.apiKeys.find(item => item.id === id);
  emit({ ...state, apiKeys: state.apiKeys.map(item => (item.id === id ? { ...item, active: false } : item)), events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'API key revoked', target: key?.name ?? id, category: 'admin', detail: 'Calls with this key now fail', institution: 'Platform' }) });
}

export function addCredentialType(type: CredentialType, actor = 'Dr. Jean-Paul Habimana') {
  emit({ ...state, credentialTypes: [...state.credentialTypes, type], events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Credential type created', target: type.name, category: 'admin', detail: `Code ${type.code}` }) });
}

export function toggleCredentialType(code: string, actor = 'Dr. Jean-Paul Habimana') {
  const type = state.credentialTypes.find(item => item.code === code);
  emit({ ...state, credentialTypes: state.credentialTypes.map(item => (item.code === code ? { ...item, active: !item.active } : item)), events: appendEvent(state.events, { actor, role: 'Administrator', action: type?.active ? 'Credential type disabled' : 'Credential type enabled', target: type?.name ?? code, category: 'admin', detail: '' }) });
}

export function inviteUser(user: Pick<TeamUser, 'name' | 'email' | 'role'> & { institution?: string }, actor = 'Dr. Jean-Paul Habimana') {
  const institution = user.institution ?? 'KLI';
  const created: TeamUser = { ...user, institution, id: `usr-${state.users.length + 1}-${Date.now().toString(36)}`, active: true, mfa: false, lastLogin: '' };
  emit({ ...state, users: [...state.users, created], events: appendEvent(state.events, { actor, role: institution === 'Platform' ? 'Platform Admin' : 'Administrator', action: 'User invited', target: user.email, category: 'access', detail: `Role: ${user.role}`, institution }) });
}

export function setUserActive(id: string, active: boolean, actor = 'Dr. Jean-Paul Habimana') {
  const user = state.users.find(item => item.id === id);
  emit({
    ...state,
    users: state.users.map(item => (item.id === id ? { ...item, active } : item)),
    sessions: active ? state.sessions : state.sessions.filter(session => session.userId !== id),
    events: appendEvent(state.events, { actor, role: 'Administrator', action: active ? 'User reactivated' : 'User deactivated', target: user?.email ?? id, category: 'access', detail: active ? '' : 'Open sessions ended immediately' }),
  });
}

export function setUserRole(id: string, role: TeamUser['role'], actor = 'Dr. Jean-Paul Habimana') {
  const user = state.users.find(item => item.id === id);
  emit({ ...state, users: state.users.map(item => (item.id === id ? { ...item, role } : item)), events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Role changed', target: user?.email ?? id, category: 'access', detail: `Now ${role}` }) });
}

export function updateUser(id: string, changes: Pick<TeamUser, 'name' | 'email' | 'role'> & { institution?: string }, actor = 'Dr. Jean-Paul Habimana') {
  const before = state.users.find(item => item.id === id);
  if (!before) return;
  const what = [before.name !== changes.name && 'name', before.email !== changes.email && 'email', before.role !== changes.role && 'role'].filter(Boolean).join(', ') || 'nothing';
  emit({ ...state, users: state.users.map(item => (item.id === id ? { ...item, ...changes } : item)), events: appendEvent(state.events, { actor, role: 'Administrator', action: 'User updated', target: changes.email, category: 'access', detail: `Changed: ${what}`, institution: changes.institution ?? before.institution }) });
}

/** Removes a person from the team for good: their sessions end at once, but everything they did stays in the audit trail. */
export function removeUser(id: string, actor = 'Dr. Jean-Paul Habimana') {
  const user = state.users.find(item => item.id === id);
  if (!user) return;
  emit({ ...state, users: state.users.filter(item => item.id !== id), sessions: state.sessions.filter(session => session.userId !== id), events: appendEvent(state.events, { actor, role: 'Administrator', action: 'User removed', target: user.email, category: 'access', detail: 'Sessions ended; past actions stay in the audit trail', institution: user.institution }) });
}

export function endSession(id: string, actor = 'Dr. Jean-Paul Habimana') {
  const session = state.sessions.find(item => item.id === id);
  const user = state.users.find(item => item.id === session?.userId);
  emit({ ...state, sessions: state.sessions.filter(item => item.id !== id), events: appendEvent(state.events, { actor, role: 'Administrator', action: 'Session ended', target: user?.email ?? id, category: 'access', detail: session?.device ?? '' }) });
}

/** Recomputes the audit chain; returns the first broken record, or null when every link holds. */
export function verifyAuditChain(events: PlatformEvent[] = state.events): { ok: boolean; brokenAt: number | null } {
  let previous = 'GENESIS';
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const expected = quickHash(`${previous}|${event.id}|${event.at}|${event.actor}|${event.action}|${event.target}|${event.detail}`);
    if (event.prevHash !== previous || event.hash !== expected) return { ok: false, brokenAt: index };
    previous = event.hash;
  }
  return { ok: true, brokenAt: null };
}

/** Demonstration helper: edits one audit record without fixing the chain, to show that tampering is detected. */
export function simulateAuditTampering() {
  const index = Math.max(0, Math.floor(state.events.length / 2));
  const events = state.events.map((event, position) => (position === index ? { ...event, detail: `${event.detail} (edited later)` } : event));
  emit({ ...state, events });
}

export const INSTITUTION_COUNT = 3;

export function addInstitution(input: Omit<InstitutionRecord, 'id' | 'status' | 'plan' | 'documentsIssued' | 'appliedDate'>): InstitutionRecord {
  const created: InstitutionRecord = { ...input, id: `app-${state.institutions.length + 1}`, status: 'pending', plan: null, documentsIssued: 0, appliedDate: new Date().toISOString().slice(0, 10) };
  emit({ ...state, institutions: [created, ...state.institutions], events: appendEvent(state.events, { actor: input.contact || 'Applicant', role: 'Applicant', action: 'Institution application submitted', target: `${input.name} (${input.code})`, category: 'admin', detail: input.accreditationFile ? 'Accreditation document attached' : 'No accreditation document', institution: 'Platform' }) });
  return created;
}

export function updateInstitution(id: string, changes: { name: string; code: string; email: string; contact: string; type?: string; website?: string; phone?: string }, actor = 'Platform administrator') {
  const found = state.institutions.find(item => item.id === id);
  if (!found) return;
  emit({ ...state, institutions: state.institutions.map(item => (item.id === id ? { ...item, ...changes } : item)), events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Institution details updated', target: `${changes.name} (${changes.code})`, category: 'admin', detail: '', institution: 'Platform' }) });
}

export function archiveInstitution(id: string, archived: boolean, actor = 'Platform administrator') {
  const found = state.institutions.find(item => item.id === id);
  if (!found) return;
  emit({ ...state, institutions: state.institutions.map(item => (item.id === id ? { ...item, status: archived ? 'archived' : 'approved' } : item)), events: appendEvent(state.events, { actor, role: 'Platform Admin', action: archived ? 'Institution archived' : 'Institution restored', target: `${found.name} (${found.code})`, category: 'admin', detail: archived ? 'Closed to new issuing; documents keep verifying' : 'Back to normal', institution: 'Platform' }) });
}

/** The platform onboards an institution directly (no application): it is approved at once and starts its trial. */
export function createApprovedInstitution(input: { name: string; code: string; email: string; contact: string; type?: string }, actor = 'Platform administrator'): InstitutionRecord {
  const created: InstitutionRecord = { ...input, id: `inst-${state.institutions.length + 1}-${Date.now().toString(36)}`, status: 'approved', plan: 'Trial', documentsIssued: 0, appliedDate: new Date().toISOString().slice(0, 10) };
  emit({ ...state, institutions: [created, ...state.institutions], events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Institution created and approved', target: `${created.name} (${created.code})`, category: 'admin', detail: 'Signing key created, trial started', institution: 'Platform' }) });
  return created;
}

export function setInstitutionPlan(id: string, plan: string, free: boolean, reason: string, actor = 'Platform administrator') {
  const found = state.institutions.find(item => item.id === id);
  if (!found) return;
  emit({ ...state, institutions: state.institutions.map(item => (item.id === id ? { ...item, plan } : item)), events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Institution plan changed', target: `${found.name} (${found.code})`, category: 'admin', detail: free ? `${plan}, given free: ${reason}` : `${plan}, for 30 days as if paid`, institution: 'Platform' }) });
}

export function decideInstitution(id: string, decision: 'approved' | 'rejected' | 'suspended' | 'reactivated' | 'needs_info', note = '', actor = 'Platform administrator') {
  const found = state.institutions.find(item => item.id === id);
  if (!found) return;
  const nextStatus: InstitutionRecord['status'] = decision === 'reactivated' ? 'approved' : decision;
  const labels = { approved: 'Institution approved', rejected: 'Institution application rejected', suspended: 'Institution suspended', reactivated: 'Institution reactivated', needs_info: 'More information requested' } as const;
  const detail = decision === 'approved' ? 'Signing key created, 90-day or 150-document trial started' : decision === 'suspended' ? `Issuing blocked. Reason: ${note}` : note;
  emit({ ...state, institutions: state.institutions.map(item => (item.id === id ? { ...item, status: nextStatus, decisionNote: note, plan: decision === 'approved' ? 'Trial' : item.plan } : item)), events: appendEvent(state.events, { actor, role: 'Platform Admin', action: labels[decision], target: `${found.name} (${found.code})`, category: 'admin', detail, institution: 'Platform' }) });
}

export function isLive(announcement: Announcement, at = Date.now()): boolean {
  return announcement.status === 'published' && (!announcement.expiresAt || new Date(announcement.expiresAt).getTime() > at);
}

export function publishAnnouncement(input: Pick<Announcement, 'title' | 'message' | 'target' | 'severity'> & { expiresAt: string | null }, actor = 'Platform administrator') {
  const created: Announcement = { id: `ann-${String(state.announcements.length + 1).padStart(3, '0')}`, status: 'published', publishedAt: new Date().toISOString(), seen: 0, ...input };
  emit({ ...state, announcements: [created, ...state.announcements], events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Announcement published', target: created.title, category: 'admin', detail: `${created.severity} · ${created.target}`, institution: 'Platform' }) });
}

export function withdrawAnnouncement(id: string, actor = 'Platform administrator') {
  const found = state.announcements.find(item => item.id === id);
  emit({ ...state, announcements: state.announcements.map(item => (item.id === id ? { ...item, status: 'withdrawn' as const } : item)), events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Announcement withdrawn', target: found?.title ?? id, category: 'admin', detail: 'Removed from every dashboard at once', institution: 'Platform' }) });
}

export function markAnnouncementSeen(id: string) {
  emit({ ...state, announcements: state.announcements.map(item => (item.id === id ? { ...item, seen: Math.min(INSTITUTION_COUNT, item.seen + 1) } : item)) });
}

/** Confirm or reject a payment claim. Confirming starts the paid plan for the institution at that moment. */
export function decidePayment(id: string, decision: 'confirmed' | 'rejected', reason = '', actor = 'Platform administrator') {
  const claim = state.payments.find(item => item.id === id);
  if (!claim) return;
  const institutions = decision === 'confirmed' ? state.institutions.map(item => (item.name === claim.institution ? { ...item, plan: claim.plan } : item)) : state.institutions;
  emit({
    ...state,
    institutions,
    payments: state.payments.map(item => (item.id === id ? { ...item, status: decision, rejectReason: decision === 'rejected' ? reason : undefined } : item)),
    events: appendEvent(state.events, { actor, role: 'Platform Admin', action: decision === 'confirmed' ? 'Payment confirmed' : 'Payment claim rejected', target: claim.institution, category: 'admin', detail: decision === 'confirmed' ? `${claim.plan} plan, ${claim.amount.toLocaleString()} RWF, ${claim.reference}. The plan started now.` : `Reason: ${reason}`, institution: 'Platform' }),
  });
}

// ── Disputes ─────────────────────────────────────────────────────────────────────────────────

export function reportDispute(input: { document: string; reporter: string; reason: string }): Dispute {
  const created: Dispute = { id: `DSP-${new Date().getFullYear()}-${String(state.disputes.length + 15).padStart(3, '0')}`, status: 'open', opened: new Date().toISOString(), ...input };
  emit({ ...state, disputes: [created, ...state.disputes], events: appendEvent(state.events, { actor: input.reporter, role: 'Public', action: 'Dispute reported', target: input.document, category: 'verification', detail: input.reason }) });
  return created;
}

export function resolveDispute(id: string, outcome: NonNullable<Dispute['outcome']>, resolution: string, actor = 'Platform administrator') {
  const dispute = state.disputes.find(item => item.id === id);
  if (!dispute) return;
  if (outcome === 'revoked') revokeCredential(dispute.document, `Dispute ${id}: ${resolution}`, actor);
  if (outcome === 'reissued') reissueCredential(dispute.document, actor);
  emit({ ...state, disputes: state.disputes.map(item => (item.id === id ? { ...item, status: 'resolved' as const, outcome, resolution, resolvedAt: new Date().toISOString() } : item)), events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Dispute resolved', target: dispute.document, category: 'admin', detail: `${outcome}: ${resolution}`, institution: 'Platform' }) });
}

// ── Messages ─────────────────────────────────────────────────────────────────────────────────

export function markMessageRead(id: string) {
  emit({ ...state, messages: state.messages.map(item => (item.id === id ? { ...item, read: true } : item)) });
}

export function replyToMessage(id: string, text: string, actor = 'Platform administrator') {
  const found = state.messages.find(item => item.id === id);
  if (!found) return;
  emit({ ...state, messages: state.messages.map(item => (item.id === id ? { ...item, read: true, thread: [...item.thread, { from: 'platform' as const, text, at: new Date().toISOString() }] } : item)), events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Message answered', target: found.subject, category: 'admin', detail: `To ${found.from} (${found.institution})`, institution: 'Platform' }) });
}

/** An institution writes to the platform team. */
export function sendMessage(input: { from: string; institution: string; subject: string; text: string }) {
  const at = new Date().toISOString();
  const created: MessageThread = { id: `m${state.messages.length + 1}-${Date.now().toString(36)}`, from: input.from, institution: input.institution, subject: input.subject, read: false, date: at, thread: [{ from: 'institution', text: input.text, at }] };
  emit({ ...state, messages: [created, ...state.messages], events: appendEvent(state.events, { actor: input.from, role: 'Administrator', action: 'Support request sent', target: input.subject, category: 'admin', detail: input.institution, institution: input.institution }) });
}

export function institutionReply(id: string, text: string, actor: string) {
  emit({ ...state, messages: state.messages.map(item => (item.id === id ? { ...item, read: false, thread: [...item.thread, { from: 'institution' as const, text, at: new Date().toISOString() }] } : item)) });
}

// ── Platform security ────────────────────────────────────────────────────────────────────────

export function setSecurity(changes: Partial<SecuritySettings>, actor = 'Platform administrator') {
  emit({ ...state, security: { ...state.security, ...changes }, events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Security policy changed', target: 'Platform', category: 'security', detail: Object.entries(changes).map(([key, value]) => `${key}: ${String(value)}`).join(', '), institution: 'Platform' }) });
}

/** Ten one-time recovery codes. They are shown once; only the time they were issued is kept. */
export function issueRecoveryCodes(actor = 'Platform administrator'): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes = Array.from({ length: 10 }, () => Array.from({ length: 10 }, (_, index) => (index === 5 ? '-' : alphabet[Math.floor(Math.random() * alphabet.length)])).join(''));
  emit({ ...state, security: { ...state.security, recoveryCodesIssuedAt: new Date().toISOString() }, events: appendEvent(state.events, { actor, role: 'Platform Admin', action: 'Recovery codes issued', target: 'Platform administrators', category: 'security', detail: 'Ten one-time codes; earlier codes no longer work', institution: 'Platform' }) });
  return codes;
}

export function resetPrototype() {
  try { sessionStorage.clear(); } catch { /* ignore */ }
  emit(createInitialState());
}
