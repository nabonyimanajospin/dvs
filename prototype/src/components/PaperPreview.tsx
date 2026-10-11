import React from 'react';
import { QR_GRID, qrCells } from '../lib/qrCells';
import {
  FONT_SIZE, FOOTER_BASELINE, LINE_GAP, PAGE_H, PAGE_W, STAMP_MARGIN, STAMP_SIDE, TEXT_FIRST_BASELINE, TEXT_X,
  type StampPosition, type StampSize,
} from '../lib/printPdf';

const pctW = (points: number) => `${(points / PAGE_W) * 100}%`;
const pctH = (points: number) => `${(points / PAGE_H) * 100}%`;
const cqw = (points: number) => `${(points / PAGE_W) * 100}cqw`;

/**
 * The page exactly as it will be printed: same size, same margins, same position as the PDF.
 * Only the QR code is drawn on the paper; the document ID is a tiny line at the foot.
 */
export default function PaperPreview({ lines, footer, qr, className = '' }: {
  lines: string[];
  footer?: string;
  qr?: { value: string; position: StampPosition; size: StampSize };
  className?: string;
}) {
  const side = qr ? STAMP_SIDE[qr.size] : 0;
  const cells = qr ? qrCells(qr.value) : [];
  return (
    <div
      className={`relative w-full overflow-hidden rounded-sm border border-[#D7DEE7] bg-white shadow-md ${className}`}
      style={{ aspectRatio: `${PAGE_W} / ${PAGE_H}`, containerType: 'inline-size' }}
    >
      <div className="absolute text-[#0C1B2A]" style={{ left: pctW(TEXT_X), top: pctH(PAGE_H - TEXT_FIRST_BASELINE - FONT_SIZE * 0.85), fontSize: cqw(FONT_SIZE), lineHeight: cqw(LINE_GAP), fontFamily: 'Helvetica, Arial, sans-serif', whiteSpace: 'pre' }}>
        {lines.map((line, index) => <div key={index}>{line || '\u00a0'}</div>)}
      </div>
      {footer && (
        <div className="absolute text-[#73808c]" style={{ left: pctW(TEXT_X), bottom: pctH(FOOTER_BASELINE - 1.5), fontSize: cqw(7), fontFamily: 'Helvetica, Arial, sans-serif' }}>{footer}</div>
      )}
      {qr && (
        <svg
          role="img"
          aria-label="QR code position"
          viewBox={`0 0 ${QR_GRID + 2} ${QR_GRID + 2}`}
          className="absolute bg-white"
          style={{
            width: pctW(side),
            aspectRatio: '1 / 1',
            [qr.position.endsWith('left') ? 'left' : 'right']: pctW(STAMP_MARGIN),
            [qr.position.startsWith('top') ? 'top' : 'bottom']: pctH(STAMP_MARGIN),
            outline: '0.5px solid #CCD7E0',
          }}
        >
          {cells.map((on, index) => on && <rect key={index} x={1 + (index % QR_GRID)} y={1 + Math.floor(index / QR_GRID)} width="1" height="1" fill="#082F4D" />)}
        </svg>
      )}
    </div>
  );
}
