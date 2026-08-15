import { CardSkeleton } from "@/components/Skeleton";

export default function RegisterLoading() {
  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-xl space-y-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}
