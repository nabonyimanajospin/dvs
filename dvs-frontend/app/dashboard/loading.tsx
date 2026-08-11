import { CardSkeleton } from "@/components/Skeleton";

export default function DashboardLoading() {
  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-2xl space-y-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}
