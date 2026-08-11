import { CardSkeleton } from "@/components/Skeleton";

export default function AdminLoading() {
  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-6xl space-y-4">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}
