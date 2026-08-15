import { CardSkeleton } from "@/components/Skeleton";

export default function VerifyLoading() {
  return (
    <div className="container-page">
      <div className="card mx-auto max-w-xl space-y-4">
        <CardSkeleton />
      </div>
    </div>
  );
}
