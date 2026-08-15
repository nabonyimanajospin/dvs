/** User-facing labels derived from institution.holder_label (e.g. Student → Students). */
export function normalizeHolderLabel(label: string | null | undefined): string {
  const trimmed = label?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "Student";
}

export function holderLabelPlural(label: string | null | undefined): string {
  const singular = normalizeHolderLabel(label);
  if (singular.endsWith("s") || singular.endsWith("S")) {
    return singular;
  }
  return `${singular}s`;
}

export function holderNavLabel(label: string | null | undefined): string {
  return holderLabelPlural(label);
}
