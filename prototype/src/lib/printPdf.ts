import { QR_GRID, qrCells } from './qrCells';

export type StampPosition = 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';
export type StampSize = 'small' | 'normal' | 'large';

/** One page: its text, a small ID line at the foot, and (optionally) the QR code placed in a corner. */
export type PageSpec = {
  lines: string[];
  footer?: string;
  qr?: { value: string; position: StampPosition; size: StampSize };
};

// Page geometry in PDF points. The on-screen preview uses the very same numbers, so what you see is what is printed.
export const PAGE_W = 420;
export const PAGE_H = 320;
export const STAMP_MARGIN = 18;
export const STAMP_SIDE: Record<StampSize, number> = { small: 48, normal: 62, large: 76 };
export const TEXT_X = 48;
export const TEXT_FIRST_BASELINE = 216;
export const LINE_GAP = 17;
export const FONT_SIZE = 12;
export const FOOTER_BASELINE = 8;

export function stampBox(position: StampPosition, size: StampSize) {
  const side = STAMP_SIDE[size];
  return {
    side,
    x: position.endsWith('left') ? STAMP_MARGIN : PAGE_W - STAMP_MARGIN - side,
    y: position.startsWith('bottom') ? STAMP_MARGIN : PAGE_H - STAMP_MARGIN - side,
  };
}

function escapeText(line: string) {
  return line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\x7e]/g, '?');
}

function stampCommands(qr: NonNullable<PageSpec['qr']>): string[] {
  const { side, x, y } = stampBox(qr.position, qr.size);
  const pad = side * 0.08;
  const cell = (side - pad * 2) / QR_GRID;
  const commands = ['q', '1 1 1 rg', `${x} ${y} ${side} ${side} re f`, '0.03 0.18 0.30 rg'];
  qrCells(qr.value).forEach((on, index) => {
    if (!on) return;
    const row = Math.floor(index / QR_GRID);
    const col = index % QR_GRID;
    commands.push(`${(x + pad + col * cell).toFixed(2)} ${(y + side - pad - (row + 1) * cell).toFixed(2)} ${cell.toFixed(2)} ${cell.toFixed(2)} re f`);
  });
  commands.push('0.80 0.85 0.90 RG', '0.5 w', `${x} ${y} ${side} ${side} re S`, 'Q');
  return commands;
}

/** One PDF holding every certificate (a page each), so an institution can print the whole batch at once. */
export function buildCombinedPdf(pages: (PageSpec | string[])[]) {
  const encoder = new TextEncoder();
  const objects: string[] = [];
  const kids: string[] = [];
  objects.push('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n');
  objects.push(''); // pages object, filled in below
  objects.push('3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n');
  pages.forEach((entry, index) => {
    const page: PageSpec = Array.isArray(entry) ? { lines: entry } : entry;
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    const commands: string[] = [];
    if (page.qr) commands.push(...stampCommands(page.qr));
    commands.push('BT', `/F1 ${FONT_SIZE} Tf`, `${TEXT_X} ${TEXT_FIRST_BASELINE} Td`);
    page.lines.forEach((line, row) => {
      if (row > 0) commands.push(`0 -${LINE_GAP} Td`);
      commands.push(`(${escapeText(line)}) Tj`);
    });
    commands.push('ET');
    if (page.footer) commands.push('BT', '/F1 7 Tf', '0.45 0.5 0.55 rg', `${TEXT_X} ${FOOTER_BASELINE} Td`, `(${escapeText(page.footer)}) Tj`, 'ET');
    const stream = commands.join('\n');
    kids.push(`${pageId} 0 R`);
    objects.push(`${pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> >> >> endobj\n`);
    objects.push(`${contentId} 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream\nendobj\n`);
  });
  objects[1] = `2 0 obj << /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >> endobj\n`;
  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xrefAt = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) body += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return encoder.encode(body);
}
