import Link from "next/link";
import { FileQuestion } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="mx-auto max-w-md text-center animate-fade-in">
        {/* Large 404 */}
        <p className="font-display text-[7rem] font-black leading-none text-slate-100 select-none sm:text-[9rem]">
          404
        </p>

        {/* Icon */}
        <div className="mx-auto -mt-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm">
          <FileQuestion className="h-8 w-8 text-brand-600" aria-hidden="true" />
        </div>

        <h1 className="mt-5 text-2xl font-bold text-slate-900">Page not found</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-500">
          The page you are looking for does not exist or has been moved.
          If you followed a link, it may be outdated.
        </p>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/verify" className="btn btn-primary">
            Verify a document
          </Link>
          <Link href="/" className="btn btn-outline">
            Go home
          </Link>
        </div>

        <p className="mt-8 text-xs text-slate-400">
          Looking for an institution?{" "}
          <Link href="/institutions" className="text-brand-700 underline hover:text-brand-900">
            Browse the registry
          </Link>
        </p>
      </div>
    </div>
  );
}
