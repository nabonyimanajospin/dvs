/**
 * Free placement of the QR stamp. A place is written "custom:X,Y", where X and Y run from 0 to 1
 * across the space the stamp can move in (0,0 is the top-left corner, 1,1 the bottom-right).
 * The backend uses the same numbers, so the same place lands in the same relative spot on a page
 * of any size, and the stamp always stays inside the print margin.
 *
 * Sizes are those of the real stamp (3.5 x 4.15 cm, 0.5 cm margin) measured on an A4 sheet,
 * used only to draw the pad; the backend does the real placement.
 */
export type CornerName = "top_left" | "top_right" | "bottom_left" | "bottom_right";
export type Place = { x: number; y: number };

const PAGE_W_CM = 21;
const PAGE_H_CM = 29.7;
const BOX_W_CM = 3.5;
const BOX_H_CM = 4.15;
const MARGIN_CM = 0.5;

export const PAD_RATIO = PAGE_H_CM / PAGE_W_CM;
/** Size of the stamp and its margin as a share of the page, for drawing the pad. */
export const STAMP_SHARE = {
  width: BOX_W_CM / PAGE_W_CM,
  height: BOX_H_CM / PAGE_H_CM,
  marginX: MARGIN_CM / PAGE_W_CM,
  marginY: MARGIN_CM / PAGE_H_CM,
};

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function parseCustomPosition(value: string | null | undefined): Place | null {
  const match = /^custom:(\d(?:\.\d{1,4})?),(\d(?:\.\d{1,4})?)$/.exec((value ?? "").trim().toLowerCase());
  if (!match) return null;
  const x = Number(match[1]);
  const y = Number(match[2]);
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

export function formatCustomPosition(place: Place): string {
  return `custom:${clamp(place.x).toFixed(4)},${clamp(place.y).toFixed(4)}`;
}

export function placeOfCorner(corner: string): Place {
  switch (corner) {
    case "top_left":
      return { x: 0, y: 0 };
    case "top_right":
      return { x: 1, y: 0 };
    case "bottom_left":
      return { x: 0, y: 1 };
    default:
      return { x: 1, y: 1 };
  }
}

/** Where the stamp's top-left corner sits on the pad, as a share (0 to 1) of the pad's width and height. */
export function padOffset(place: Place): { left: number; top: number } {
  const spanX = 1 - STAMP_SHARE.width - 2 * STAMP_SHARE.marginX;
  const spanY = 1 - STAMP_SHARE.height - 2 * STAMP_SHARE.marginY;
  return {
    left: STAMP_SHARE.marginX + clamp(place.x) * spanX,
    top: STAMP_SHARE.marginY + clamp(place.y) * spanY,
  };
}

/** The place for a pointer at (fx, fy) on the pad (shares of its width and height), centring the stamp on it. */
export function placeFromPad(fx: number, fy: number): Place {
  const spanX = 1 - STAMP_SHARE.width - 2 * STAMP_SHARE.marginX;
  const spanY = 1 - STAMP_SHARE.height - 2 * STAMP_SHARE.marginY;
  return {
    x: clamp((fx - STAMP_SHARE.width / 2 - STAMP_SHARE.marginX) / spanX),
    y: clamp((fy - STAMP_SHARE.height / 2 - STAMP_SHARE.marginY) / spanY),
  };
}

export function describePosition(value: string): string {
  const labels: Record<string, string> = {
    top_left: "Top left",
    top_right: "Top right",
    bottom_left: "Bottom left",
    bottom_right: "Bottom right",
  };
  if (labels[value]) return labels[value];
  const place = parseCustomPosition(value);
  if (!place) return value;
  return `Placed by hand (${Math.round(place.x * 100)}% across, ${Math.round(place.y * 100)}% down)`;
}
