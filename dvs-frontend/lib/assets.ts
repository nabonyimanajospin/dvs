import { resolveBackendOrigin } from "@/lib/api";

/** Resolve institution logo or other backend-served asset URLs for use in img src. */
export function resolveAssetUrl(url?: string | null): string | undefined {
  if (!url?.trim()) return undefined;
  const trimmed = url.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  if (trimmed.startsWith("/")) return `${resolveBackendOrigin()}${trimmed}`;
  return trimmed;
}
