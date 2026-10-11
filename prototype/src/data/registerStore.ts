import { useEffect, useState } from 'react';
import { DEMO_HOLDERS } from './mockData';

export type RegisterStudent = {
  id: string;
  name: string;
  studentId: string;
  email: string;
  program: string;
  department: string;
  credentials: number;
  lastActivity: string;
};

const KEY = 'ddvs-prototype-register-v1';

function restore(): RegisterStudent[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(parsed)) return parsed;
  } catch { /* start from the demo register */ }
  return DEMO_HOLDERS.map(holder => ({ ...holder }));
}

let students: RegisterStudent[] = restore();
const listeners = new Set<() => void>();

function emit() {
  try { sessionStorage.setItem(KEY, JSON.stringify(students)); } catch { /* ignore */ }
  listeners.forEach(listener => listener());
}

export function getStudents(): RegisterStudent[] {
  return students.map(student => ({ ...student }));
}

export function subscribeRegister(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRegister(): RegisterStudent[] {
  const [rows, setRows] = useState(getStudents);
  useEffect(() => subscribeRegister(() => setRows(getStudents())), []);
  return rows;
}

export function findStudentByEmail(email: string) {
  const folded = email.trim().toLowerCase();
  return getStudents().find(student => student.email.toLowerCase() === folded) ?? null;
}

export function upsertStudent(input: {
  name: string;
  studentId: string;
  email?: string;
  program?: string;
  department?: string;
}) {
  const studentId = input.studentId.trim();
  const name = input.name.trim();
  if (!studentId || !name) return 'skipped' as const;
  const existing = students.find(student => student.studentId.toLowerCase() === studentId.toLowerCase());
  if (existing) {
    existing.name = name;
    if (input.email?.trim()) existing.email = input.email.trim().toLowerCase();
    existing.program = input.program?.trim() || existing.program;
    existing.department = input.department?.trim() || existing.department;
    existing.lastActivity = 'Updated just now';
    emit();
    return 'updated' as const;
  }
  students = [
    ...students,
    {
      id: `std-${Date.now().toString(36)}-${students.length + 1}`, // never reuses an id that a seeded person already has
      name,
      studentId,
      email: input.email?.trim().toLowerCase() || '',
      program: input.program?.trim() || 'Not specified',
      department: input.department?.trim() || 'Not specified',
      credentials: 0,
      lastActivity: 'Added just now',
    },
  ];
  emit();
  return 'added' as const;
}

export function importRegisterCsv(text: string) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length === 0) return { added: 0, updated: 0, skipped: 0 };
  const header = lines[0].toLowerCase();
  const start = header.includes('name') || header.includes('student') ? 1 : 0;
  let added = 0;
  let updated = 0;
  let skipped = 0;
  for (const line of lines.slice(start)) {
    const cells = line.split(',').map(cell => cell.trim().replace(/^"|"$/g, ''));
    const [studentId, name, program, department, email] = cells;
    const result = upsertStudent({ studentId, name, program, department, email });
    if (result === 'added') added += 1;
    else if (result === 'updated') updated += 1;
    else skipped += 1;
  }
  return { added, updated, skipped };
}

export const STUDENT_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ./-]{0,38}$/;
export const PERSON_NAME_PATTERN = /^[\p{L}][\p{L} .'-]{1,80}$/u;

/** Change one person on the register. The student number must stay unique. */
export function updateStudent(id: string, changes: { name: string; studentId: string; email: string; program: string; department: string }) {
  const studentId = changes.studentId.trim();
  if (students.some(student => student.id !== id && student.studentId.toLowerCase() === studentId.toLowerCase())) return 'number-taken' as const;
  students = students.map(student => (student.id === id
    ? { ...student, name: changes.name.trim(), studentId, email: changes.email.trim().toLowerCase(), program: changes.program.trim() || student.program, department: changes.department.trim() || student.department, lastActivity: 'Updated just now' }
    : student));
  emit();
  return 'ok' as const;
}

export function removeStudent(id: string) {
  students = students.filter(student => student.id !== id);
  emit();
}
