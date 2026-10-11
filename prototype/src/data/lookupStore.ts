import type { LookupOutcome } from './platformStore';

export type LastLookup = { outcome: LookupOutcome; input: string; method: 'id' | 'pdf' | 'qr'; at: string };

const KEY = 'ddvs-prototype-lookup-v1';
let last: LastLookup | null = (() => {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as LastLookup | null; } catch { return null; }
})();

export function setLastLookup(value: LastLookup) {
  last = value;
  try { sessionStorage.setItem(KEY, JSON.stringify(value)); } catch { /* ignore */ }
}

export function getLastLookup(): LastLookup | null {
  return last;
}
