/** Big valid / not-valid / check-status banner for public verification. */

import { getVerificationVerdict } from "@/lib/verification-verdict";

type VerifyVerdictBannerProps = {
  status: string;
};

export default function VerifyVerdictBanner({ status }: VerifyVerdictBannerProps) {
  const verdict = getVerificationVerdict(status);

  if (verdict.tone === "valid") {
    return (
      <div className="rounded-2xl bg-green-600 px-5 py-5 text-center text-white shadow-sm">
        <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-green-100">Verification result</p>
        <p className="mt-2 text-3xl font-black tracking-tight">{verdict.banner}</p>
        <p className="mt-2 text-sm text-green-50">{verdict.headline}</p>
      </div>
    );
  }

  if (verdict.tone === "invalid") {
    return (
      <div className="rounded-2xl bg-red-600 px-5 py-5 text-center text-white shadow-sm">
        <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-red-100">Verification result</p>
        <p className="mt-2 text-3xl font-black tracking-tight">{verdict.banner}</p>
        <p className="mt-2 text-sm text-red-50">{verdict.headline}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-amber-500 px-5 py-5 text-center text-white shadow-sm">
      <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-amber-100">Verification result</p>
      <p className="mt-2 text-2xl font-black tracking-tight">{verdict.banner}</p>
      <p className="mt-2 text-sm text-amber-50">{verdict.headline}</p>
    </div>
  );
}
