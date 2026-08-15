import { CardSkeleton } from "@/components/Skeleton";

export default function AdminLoginLoading() {
  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md">
        <CardSkeleton />
      </div>
    </div>
  );
}
