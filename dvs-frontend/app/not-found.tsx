import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card mx-auto max-w-md text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">Not found</p>
        <h1 className="mt-4 text-3xl font-bold text-brand-900">Page Not Found</h1>
        <p className="mt-3 text-slate-500">
          The page you are looking for does not exist or has been moved.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/verify" className="btn btn-primary">
            Verify a Document
          </Link>
          <Link href="/" className="btn btn-outline">
            Go Home
          </Link>
        </div>
      </div>
    </div>
  );
}
