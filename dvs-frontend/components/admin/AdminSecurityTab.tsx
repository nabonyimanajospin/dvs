export default function AdminSecurityTab() {
  return (
    <section className="space-y-6" aria-labelledby="security-heading">
      <div className="card space-y-3">
        <h2 id="security-heading" className="text-lg font-bold text-slate-900">Account security</h2>
        <p className="text-sm text-slate-600">Review the security features currently available for administrator accounts.</p>
      </div>
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 space-y-2">
        <h3 className="font-semibold text-amber-950">Multi-factor authentication is not available yet</h3>
        <p className="text-sm text-amber-900">
          Administrator sign-in currently uses a password. Authenticator enrollment and
          recovery codes are not supported, and there is no configurable inactivity timeout.
        </p>
        <p className="text-sm text-amber-900">Use a unique password stored in a password manager and sign out when you finish.</p>
      </div>
      <div className="card space-y-3">
        <h3 className="font-semibold text-slate-900">Sessions and document signing</h3>
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-600">
          <li>Session cookies are protected from direct JavaScript access.</li>
          <li>Password changes invalidate older staff sessions.</li>
          <li>Documents use digital signatures and registered file hashes to check integrity.</li>
        </ul>
        <p className="text-sm text-slate-500">These features do not replace multi-factor authentication or a review of your hosting security.</p>
      </div>
    </section>
  );
}
