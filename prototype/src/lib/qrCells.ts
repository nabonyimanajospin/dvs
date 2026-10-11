/** The 11 x 11 pattern drawn for a document's QR code. The same cells are used on screen and inside the PDF. */
export const QR_GRID = 11;

export function qrCells(value: string): boolean[] {
  const text = value || 'preview';
  return Array.from({ length: QR_GRID * QR_GRID }, (_, index) => {
    const row = Math.floor(index / QR_GRID);
    const col = index % QR_GRID;
    const finder = (r: number, c: number) =>
      ((r < 3 && c < 3) || (r < 3 && c > 7) || (r > 7 && c < 3)) && (r % 2 === 0 || c % 2 === 0);
    const code = text.charCodeAt(index % text.length);
    return finder(row, col) || ((code + row * 7 + col * 13) % 5 < 2);
  });
}
