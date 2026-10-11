import { useEffect, useState } from 'react';

export type IssuedDocument = {
  id: string;
  holderId: string;
  holder: string;
  email: string;
  studentId: string;
  type: string;
  program: string;
  department: string;
  issueYear: number;
  issueDate: string;
  status: 'verified';
  grade: string | null;
  hash: string;
};

const KEY = 'ddvs-prototype-issued-v1';
function restore(): { issued: IssuedDocument[]; holderEmail: string } {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (parsed && Array.isArray(parsed.issued)) return parsed;
  } catch { /* start empty */ }
  return { issued: [], holderEmail: '' };
}
const saved = restore();
let issued: IssuedDocument[] = saved.issued;
let holderEmail = saved.holderEmail;
function persist() {
  try { sessionStorage.setItem(KEY, JSON.stringify({ issued, holderEmail })); } catch { /* ignore */ }
}
const listeners = new Set<() => void>();

function emit() {
  persist();
  listeners.forEach(listener => listener());
}

export function setHolderEmail(email: string) {
  holderEmail = email.trim().toLowerCase();
  persist();
}

export function getHolderEmail() {
  return holderEmail;
}

export function publishIssued(documents: IssuedDocument[]) {
  issued = [...documents, ...issued];
  emit();
}

export function issuedForEmail(email: string) {
  const folded = email.trim().toLowerCase();
  return issued.filter(document => document.email === folded);
}

export function useIssuedDocuments() {
  const [documents, setDocuments] = useState(issued);
  useEffect(() => {
    const refresh = () => setDocuments([...issued]);
    listeners.add(refresh);
    return () => {
      listeners.delete(refresh);
    };
  }, []);
  return documents;
}
