/** Big valid / not-valid banner for public verification (mobile-friendly). */

const VALID = new Set(["VERIFIED"]);
const NOT_VALID = new Set(["NOT_FOUND", "TAMPERED", "REVOKED", "ISSUER_SUSPENDED"]);
const CAUTION = new Set(["EXPIRED", "DISPUTED", "RATE_LIMITED", "STORAGE_UNAVAILABLE"]);

type VerifyVerdictBannerProps = {
  status: string;
};

export default function VerifyVerdictBanner({ status }: VerifyVerdictBannerProps) {
  if (VALID.has(status)) {
    return (
      <div className="rounded-2xl bg-green-600 px-5 py-5 text-center text-white shadow-sm">
        <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-green-100">Verification result</p>
        <p className="mt-2 text-3xl font-black tracking-tight">VALID</p>
        <p className="mt-2 text-sm text-green-50">This credential is registered and authentic on DDVS.</p>
      </div>
    );
  }

  if (NOT_VALID.has(status)) {
    return (
      <div className="rounded-2xl bg-red-600 px-5 py-5 text-center text-white shadow-sm">
        <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-red-100">Verification result</p>
        <p className="mt-2 text-3xl font-black tracking-tight">NOT VALID</p>
        <p className="mt-2 text-sm text-red-50">Do not treat this document as an official DDVS credential.</p>
      </div>
    );
  }

  if (CAUTION.has(status)) {
    return (
      <div className="rounded-2xl bg-amber-500 px-5 py-5 text-center text-white shadow-sm">
        <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-amber-100">Verification result</p>
        <p className="mt-2 text-2xl font-black tracking-tight">CHECK STATUS</p>
        <p className="mt-2 text-sm text-amber-50">Review the details below before accepting this credential.</p>
      </div>
    );
  }

  return null;
}
