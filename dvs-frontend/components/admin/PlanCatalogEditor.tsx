"use client";

import { useCallback, useEffect, useState } from "react";
import { adminUpdatePlan, getAdminBillingOverview, type BillingPlan } from "@/lib/services/billing";
import { showToast } from "@/lib/toast";

type Draft = { price: string; limit: string; users: string; selectable: boolean };

function draftOf(plan: BillingPlan): Draft {
  return {
    price: String(plan.price_monthly_rwf ?? 0),
    limit: String(plan.document_limit_monthly ?? ""),
    users: String(plan.user_limit ?? ""),
    selectable: plan.is_selectable,
  };
}

/** The super admin's price list: change a plan and it applies to everyone straight away. */
export default function PlanCatalogEditor() {
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const overview = await getAdminBillingOverview();
      const paid = overview.plans.filter((plan) => plan.slug !== "free");
      setPlans(paid);
      setDrafts(Object.fromEntries(paid.map((plan) => [plan.slug, draftOf(plan)])));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the plans.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(plan: BillingPlan) {
    const draft = drafts[plan.slug];
    setSaving(plan.slug);
    try {
      await adminUpdatePlan(plan.slug, {
        monthly_price_rwf: Number(draft.price),
        document_limit_monthly: Number(draft.limit),
        user_limit: Number(draft.users),
        is_selectable: draft.selectable,
      });
      showToast(`${plan.name} saved. The new values are live now.`, "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save the plan.", "error");
    } finally {
      setSaving(null);
    }
  }

  function change(slug: string, patch: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [slug]: { ...current[slug], ...patch } }));
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-base font-bold text-slate-900">Plans and prices</h3>
      <p className="mt-1 text-xs text-slate-500">
        Changes apply to everyone straight away. A higher plan can never cost less or allow fewer documents than the one below it.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
        {plans.map((plan) => {
          const draft = drafts[plan.slug];
          if (!draft) return null;
          return (
            <div key={plan.slug} className="space-y-2 rounded-lg border border-slate-200 p-3">
              <p className="font-semibold text-slate-900">{plan.name}</p>
              <label className="block text-xs font-medium text-slate-600">
                Price per month (RWF)
                <input type="number" min={1} className="input mt-1 w-full text-sm" value={draft.price} onChange={(e) => change(plan.slug, { price: e.target.value })} />
              </label>
              <label className="block text-xs font-medium text-slate-600">
                Documents per month
                <input type="number" min={1} className="input mt-1 w-full text-sm" value={draft.limit} onChange={(e) => change(plan.slug, { limit: e.target.value })} />
              </label>
              <label className="block text-xs font-medium text-slate-600">
                Team users
                <input type="number" min={1} className="input mt-1 w-full text-sm" value={draft.users} onChange={(e) => change(plan.slug, { users: e.target.value })} />
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={draft.selectable} onChange={(e) => change(plan.slug, { selectable: e.target.checked })} />
                Institutions can choose this plan
              </label>
              <button type="button" className="btn btn-primary w-full text-xs" disabled={saving !== null} onClick={() => void save(plan)}>
                {saving === plan.slug ? "Saving…" : `Save ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
