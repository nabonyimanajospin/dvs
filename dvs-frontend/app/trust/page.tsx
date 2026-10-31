import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Trust & Security — DDVS",
  description:
    "How DDVS protects credentials: approved issuers, QR-stamped PDFs, Ed25519 signatures, public verification, and audit controls.",
};

const CONTROLS = [
  {
    title: "Approved issuers only",
    body:
      "Institutions apply and are reviewed before they may issue documents. Public verification always shows the authorised issuing organisation.",
  },
  {
    title: "Official stamped PDF",
    body:
      "When a document is activated, DDVS embeds a verification QR code into the PDF. The stamped file is the official credential artefact that employers and agencies should check.",
  },
  {
    title: "Cryptographic signature",
    body:
      "Each active record is signed with Ed25519 over canonical document fields and the official stamped-file hash. A changed record or substituted file fails verification.",
  },
  {
    title: "Independent public checks",
    body:
      "Anyone can verify by Document ID or by uploading the stamped PDF. No issuer phone call is required for a status result.",
  },
];

const RESULTS = [
  {
    status: "VERIFIED",
    meaning: "The record is active, the signature checks, and the official file hash matches.",
  },
  {
    status: "REVOKED",
    meaning: "The issuer withdrew the credential. Do not treat it as valid.",
  },
  {
    status: "EXPIRED",
    meaning: "The credential was genuine but its validity window has ended. Public verify shows CHECK STATUS — do not treat it as currently valid.",
  },
  {
    status: "TAMPERED",
    meaning: "The file or record does not match what was registered. Do not trust the document.",
  },
  {
    status: "NOT FOUND",
    meaning: "No matching registered credential exists for the ID or file provided.",
  },
];

export default function TrustPage() {
  return (
    <div className="bg-[var(--ddvs-paper)]">
      <section className="border-b border-slate-200 bg-[var(--ddvs-ink)] text-white">
        <div className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-200">
            Platform assurance
          </p>
          <div className="mt-5 h-px w-24 bg-brand-400" />
          <h1 className="font-display mt-8 text-4xl font-semibold tracking-tight sm:text-5xl">
            Trust &amp; security
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-white/70 sm:text-lg">
            DDVS is built so institutions can issue credentials and third parties can
            confirm authenticity without relying on informal channels. This page
            describes what the system actually checks — and what a verification
            result does and does not mean.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
          Controls
        </p>
        <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
          How credentials are protected
        </h2>
        <div className="mt-12 grid grid-cols-1 gap-px bg-slate-200 sm:grid-cols-2">
          {CONTROLS.map((item) => (
            <div key={item.title} className="bg-[var(--ddvs-paper)] p-8">
              <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
                {item.title}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
            Verification flow
          </p>
          <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
            What happens when you verify
          </h2>
          <ol className="mt-10 max-w-3xl space-y-8">
            <li className="flex gap-5">
              <span className="font-display text-2xl font-semibold text-brand-700/30">01</span>
              <div>
                <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
                  Submit an ID or the stamped PDF
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Scan the QR code, enter the Document ID, or upload the official
                  stamped PDF issued through DDVS.
                </p>
              </div>
            </li>
            <li className="flex gap-5">
              <span className="font-display text-2xl font-semibold text-brand-700/30">02</span>
              <div>
                <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
                  Registry lookup and integrity checks
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  DDVS loads the registered record, checks status and expiry, verifies
                  the Ed25519 signature, and compares the official file hash where a
                  stamped PDF is on file.
                </p>
              </div>
            </li>
            <li className="flex gap-5">
              <span className="font-display text-2xl font-semibold text-brand-700/30">03</span>
              <div>
                <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
                  Clear outcome, with optional proof unlock
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  You receive a definitive status. Sensitive proof details and PDF
                  access may require a one-time email code when the issuer has
                  configured holder contact details.
                </p>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
          Outcomes
        </p>
        <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
          How to read a verification result
        </h2>
        <div className="mt-10 overflow-hidden border border-slate-200">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-white">
                <th className="px-5 py-3 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  Status
                </th>
                <th className="px-5 py-3 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  Meaning
                </th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map((row) => (
                <tr key={row.status} className="border-b border-slate-100 last:border-0">
                  <td className="px-5 py-4 align-top font-mono text-xs font-semibold text-[var(--ddvs-ink)]">
                    {row.status}
                  </td>
                  <td className="px-5 py-4 text-sm leading-relaxed text-slate-600">
                    {row.meaning}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid grid-cols-1 max-w-6xl gap-12 px-6 py-16 sm:px-8 lg:grid-cols-2 lg:px-10">
          <div>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              Scope
            </p>
            <h2 className="font-display mt-3 text-2xl font-semibold text-[var(--ddvs-ink)]">
              What verification confirms
            </h2>
            <ul className="mt-6 space-y-3 text-sm leading-relaxed text-slate-600">
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                The credential is registered to an approved institution on DDVS
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                The record has not been revoked, disputed, or expired (when those apply)
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                The official stamped PDF matches the registered cryptographic hash
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                The digital signature over the registered fields remains valid
              </li>
            </ul>
          </div>
          <div>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              Limits
            </p>
            <h2 className="font-display mt-3 text-2xl font-semibold text-[var(--ddvs-ink)]">
              What verification does not claim
            </h2>
            <ul className="mt-6 space-y-3 text-sm leading-relaxed text-slate-600">
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-slate-400" aria-hidden />
                It does not replace an institution&apos;s academic or professional judgement
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-slate-400" aria-hidden />
                It does not by itself prove identity of the person presenting the PDF
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-slate-400" aria-hidden />
                It is not a substitute for regulator endorsement unless a regulator
                has formally adopted the platform
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-slate-400" aria-hidden />
                Unstamped copies or edited exports are not treated as official credentials
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
          Operations
        </p>
        <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
          Additional safeguards
        </h2>
        <div className="mt-10 grid grid-cols-1 gap-8 sm:grid-cols-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--ddvs-ink)]">
              Maker–checker issuance
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Registrar submissions can require institution-admin approval before a
              credential becomes publicly verifiable.
            </p>
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--ddvs-ink)]">
              Audit logging
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Sensitive administrative actions and verification events are recorded
              to support institutional review.
            </p>
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--ddvs-ink)]">
              Access controls
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Session cookies, CSRF protection, role-based permissions, and rate
              limits reduce casual abuse of verification and management endpoints.
            </p>
          </div>
        </div>

        <div className="mt-14 border border-slate-200 bg-white p-8">
          <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
            Pilot deployments
          </h3>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-600">
            DDVS is operated as institutional credential infrastructure under active
            deployment. Production environments should use managed PostgreSQL and
            object storage, with no silent local fallbacks. Institutions joining
            during early access receive complimentary platform use until billing is
            enabled by operators.
          </p>
        </div>
      </section>

      <section className="bg-[var(--ddvs-ink)] text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-14 sm:flex-row sm:items-end sm:justify-between sm:px-8 lg:px-10">
          <div className="max-w-xl">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-200">
              Next step
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold">
              Verify a credential now
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-white/65">
              Public verification does not require an account. Use a Document ID or
              the official stamped PDF.
            </p>
          </div>
          <div className="grid w-full gap-3 sm:w-auto sm:shrink-0 sm:auto-cols-fr sm:grid-flow-col">
            <Link
              href="/verify"
              className="inline-flex items-center justify-center border border-white bg-white px-7 py-3 text-sm font-semibold tracking-wide text-[var(--ddvs-ink)] transition-colors hover:bg-brand-50"
            >
              Open verification
            </Link>
            <Link
              href="/institutions"
              className="inline-flex items-center justify-center border border-white/35 px-7 py-3 text-sm font-semibold tracking-wide text-white transition-colors hover:border-white hover:bg-white/5"
            >
              Approved institutions
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
