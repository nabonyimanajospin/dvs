import { useSyncExternalStore } from 'react';

export type Plan = { name: string; monthlyRWF: number; docsPerMonth: number; users: number; selectable: boolean };

// Same launch plans as the main system. Billing is monthly only, and the monthly number of documents is a hard cap.
export const FREE_TRIAL = { days: 90, documents: 150 };

const KEY = 'ddvs-prototype-plans-v1';
const DEFAULT_PLANS: Plan[] = [
  { name: 'Starter', monthlyRWF: 15000, docsPerMonth: 150, users: 10, selectable: true },
  { name: 'Growth', monthlyRWF: 30000, docsPerMonth: 350, users: 25, selectable: true },
  { name: 'Institutional', monthlyRWF: 60000, docsPerMonth: 700, users: 100, selectable: true },
];
function restore(): Plan[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(parsed) && parsed.length === DEFAULT_PLANS.length) return parsed;
  } catch { /* use the defaults */ }
  return DEFAULT_PLANS;
}
let plans: Plan[] = restore();
const listeners = new Set<() => void>();

export function getPlans() {
  return plans;
}

/** Change a plan. A higher plan may never cost less or allow fewer documents than the one below it. */
export function updatePlan(name: string, patch: Partial<Plan>): string | null {
  const next = plans.map(plan => (plan.name === name ? { ...plan, ...patch } : plan));
  const ladder = [{ name: 'Free', monthlyRWF: 0, docsPerMonth: FREE_TRIAL.documents }, ...next];
  for (let index = 1; index < ladder.length; index += 1) {
    const lower = ladder[index - 1];
    const higher = ladder[index];
    if (higher.docsPerMonth < lower.docsPerMonth) return `${higher.name} cannot allow fewer documents than ${lower.name}.`;
    if (higher.monthlyRWF < lower.monthlyRWF) return `${higher.name} cannot cost less than ${lower.name}.`;
  }
  plans = next;
  try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  listeners.forEach(listener => listener());
  return null;
}

export function usePlans() {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPlans,
  );
}
