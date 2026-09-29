"use client";

export default function SessionRecovery({ message }: { message: string }) {
  return <div className="container-page py-10"><div className="card mx-auto max-w-lg space-y-4">
    <h1 className="text-lg font-bold">We could not check your session</h1>
    <p role="alert" className="text-sm text-slate-600">{message}</p>
    <p className="text-sm text-slate-600">Your session has not been cleared. Check your connection and try again.</p>
    <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Try again</button>
  </div></div>;
}
