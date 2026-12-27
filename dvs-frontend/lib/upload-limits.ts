/** The server refuses a request over 50 MB. A little is kept for what travels with the files, so nobody waits for an upload that must fail. */
export const MAX_UPLOAD_BYTES = 49.5 * 1024 * 1024;

export function tooLarge(files: { size: number }[]): string | null {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total <= MAX_UPLOAD_BYTES) return null;
  return `These files are ${Math.ceil(total / (1024 * 1024))} MB together, and one upload can be at most 50 MB. Split them into smaller batches.`;
}
