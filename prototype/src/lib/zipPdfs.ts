import { unzipSync, zipSync } from 'fflate';

export function filesFromZip(bytes: Uint8Array) {
  const entries = unzipSync(bytes);
  const files: { name: string; bytes: Uint8Array }[] = [];
  for (const [path, data] of Object.entries(entries)) {
    const base = path.split('/').pop() ?? '';
    if (!base || base.startsWith('.') || path.includes('__MACOSX')) continue;
    if (!/\.(pdf|txt)$/i.test(base)) continue;
    files.push({ name: base, bytes: data });
  }
  return files.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }));
}

export function buildZip(files: Record<string, Uint8Array>) {
  return zipSync(files);
}
