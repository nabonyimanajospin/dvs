import { CardSkeleton } from "@/components/Skeleton";

export default function PublicPageLoading() {
  return (
    <div className="container-page">
      <div className="card mx-auto max-w-3xl space-y-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}
