import type { ShapeElement } from './types';

/**
 * Get the full file URL, handling both absolute URLs and relative paths
 */
export const getFileUrl = (fileUrl: string): string => {
  if (fileUrl.startsWith('http')) {
    return fileUrl;
  }
  // Extract base URL without /api suffix for static files (uploads)
  const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000/api';
  const baseUrl = API_BASE_URL.replace(/\/api$/, ''); // Remove /api suffix if present
  return `${baseUrl}${fileUrl}`;
};

/**
 * Parse aspect ratio from template (e.g., "4:5", "9:16", "1:1", "16:9")
 */
export const parseAspectRatio = (ratio: string): number => {
  const parts = ratio.split(':');
  if (parts.length === 2) {
    const w = parseFloat(parts[0]);
    const h = parseFloat(parts[1]);
    if (w > 0 && h > 0) {
      return h / w; // Return height/width ratio
    }
  }
  return 5 / 4; // Default to 4:5 if parsing fails
};

/**
 * Party / brand logo on the template editor is only for Politician and Brand profiles
 * (matches `user.category` from the API: e.g. "politicians", "brand").
 */
export function profileCategoryShowsPartyLogo(category: string | null | undefined): boolean {
  const c = (category || '').toLowerCase().trim().replace(/\s+/g, '-');
  return c === 'politicians' || c === 'politician' || c === 'brand';
}

/** Area where `resizeMode="contain"` image actually paints (same coords as overlays on canvas). */
export type ContentBounds = { x: number; y: number; width: number; height: number };

/**
 * Visible bitmap rect inside a fixed container when using `contain` — letterboxing excluded.
 */
export function getContainedImageRect(
  containerW: number,
  containerH: number,
  intrinsicW: number,
  intrinsicH: number
): ContentBounds {
  if (containerW <= 0 || containerH <= 0 || intrinsicW <= 0 || intrinsicH <= 0) {
    return { x: 0, y: 0, width: Math.max(0, containerW), height: Math.max(0, containerH) };
  }
  const scale = Math.min(containerW / intrinsicW, containerH / intrinsicH);
  const width = intrinsicW * scale;
  const height = intrinsicH * scale;
  return {
    x: (containerW - width) / 2,
    y: (containerH - height) / 2,
    width,
    height,
  };
}

function clampNum(n: number, min: number, max: number) {
  return Math.max(min, Math.min(n, max));
}

/**
 * Keeps shape x,y,width,height inside the template image bounds (handles oversize shrink).
 */
export function clampShapeRectToContent(
  x: number,
  y: number,
  w: number,
  h: number,
  bounds: ContentBounds,
  opts: { minW: number; minH: number; maxW: number; maxH: number }
): { x: number; y: number; w: number; h: number } {
  const { minW, minH, maxW, maxH } = opts;
  if (bounds.width <= 0 || bounds.height <= 0) {
    return { x: bounds.x, y: bounds.y, w: minW, h: minH };
  }
  const capW = Math.min(maxW, bounds.width);
  const capH = Math.min(maxH, bounds.height);
  let wn = clampNum(w, minW, capW);
  let hn = clampNum(h, minH, capH);
  wn = Math.min(wn, bounds.width);
  hn = Math.min(hn, bounds.height);
  const maxX = bounds.x + bounds.width - wn;
  const maxY = bounds.y + bounds.height - hn;
  return {
    x: clampNum(x, bounds.x, maxX),
    y: clampNum(y, bounds.y, maxY),
    w: wn,
    h: hn,
  };
}

export function clampCircleOrSquareRectToContent(
  x: number,
  y: number,
  side: number,
  bounds: ContentBounds,
  opts: { minSide: number; maxSide: number }
): { x: number; y: number; w: number; h: number } {
  const { minSide, maxSide } = opts;
  const maxPossible = Math.min(bounds.width, bounds.height, maxSide);
  let s = clampNum(side, minSide, maxPossible);
  s = Math.min(s, bounds.width, bounds.height);
  const maxX = bounds.x + bounds.width - s;
  const maxY = bounds.y + bounds.height - s;
  return {
    x: clampNum(x, bounds.x, maxX),
    y: clampNum(y, bounds.y, maxY),
    w: s,
    h: s,
  };
}

export function clampLineRectToContent(
  x: number,
  y: number,
  lineLength: number,
  lineThickness: number,
  bounds: ContentBounds,
  opts: { minLen: number; maxLen: number; minThick: number; maxThick: number }
): { x: number; y: number; w: number; h: number } {
  const { minLen, maxLen, minThick, maxThick } = opts;
  const capLen = Math.min(maxLen, bounds.width);
  let wn = clampNum(lineLength, minLen, capLen);
  wn = Math.min(wn, bounds.width);
  const capThick = Math.min(maxThick, bounds.height);
  let hn = clampNum(lineThickness, minThick, capThick);
  hn = Math.min(hn, bounds.height);
  const maxX = bounds.x + bounds.width - wn;
  const maxY = bounds.y + bounds.height - hn;
  return {
    x: clampNum(x, bounds.x, maxX),
    y: clampNum(y, bounds.y, maxY),
    w: wn,
    h: hn,
  };
}

/** Snap a persisted shape into the visible template region (contain letterbox excluded). */
export function normalizeShapeElementToBounds(shape: ShapeElement, b: ContentBounds): ShapeElement {
  const MIN_W = 36;
  const MIN_H = 36;
  const MAX_W = 600;
  const MAX_H = 600;

  if (shape.type === 'line') {
    const r = clampLineRectToContent(shape.x, shape.y, shape.width, shape.height, b, {
      minLen: MIN_W,
      maxLen: MAX_W,
      minThick: 10,
      maxThick: MIN_H,
    });
    return { ...shape, x: r.x, y: r.y, width: r.w, height: r.h };
  }
  if (shape.type === 'circle' || shape.lockAspectRatio) {
    const side = Math.min(shape.width, shape.height);
    const r = clampCircleOrSquareRectToContent(shape.x, shape.y, side, b, {
      minSide: MIN_W,
      maxSide: Math.min(MAX_W, MAX_H),
    });
    return { ...shape, x: r.x, y: r.y, width: r.w, height: r.h };
  }
  const r = clampShapeRectToContent(shape.x, shape.y, shape.width, shape.height, b, {
    minW: MIN_W,
    minH: MIN_H,
    maxW: MAX_W,
    maxH: MAX_H,
  });
  return { ...shape, x: r.x, y: r.y, width: r.w, height: r.h };
}

/** Dynamic text boxes shrink-wrap up to remaining width from left edge inside the bitmap. */
export function maxOuterTextWidthForAnchor(x: number, b: ContentBounds, gutter = 6): number {
  return Math.max(80, Math.floor(b.x + b.width - x - gutter));
}

export function maxOuterTextHeightForAnchor(y: number, b: ContentBounds, gutter = 6): number {
  return Math.max(28, Math.floor(b.y + b.height - y - gutter));
}

export function clampTextFrameToContent(
  x: number,
  y: number,
  width: number,
  height: number,
  b: ContentBounds
): { x: number; y: number; width: number; height: number } {
  const w = Math.min(Math.max(80, width), b.width);
  const h = Math.min(Math.max(24, height), b.height);
  const ww = Math.min(w, b.width);
  const hh = Math.min(h, b.height);
  const maxX = b.x + b.width - ww;
  const maxY = b.y + b.height - hh;
  return {
    x: clampNum(x, b.x, maxX),
    y: clampNum(y, b.y, maxY),
    width: ww,
    height: hh,
  };
}

/** Profile photo is square in layout — keep it inside visible image rect. */
export function clampSquareOnCanvasToContent(
  x: number,
  y: number,
  size: number,
  b: ContentBounds,
  opts: { min: number; max: number }
): { x: number; y: number; size: number } {
  const cap = Math.min(opts.max, b.width, b.height);
  const s = clampNum(size, opts.min, cap);
  const maxX = b.x + b.width - s;
  const maxY = b.y + b.height - s;
  return { x: clampNum(x, b.x, maxX), y: clampNum(y, b.y, maxY), size: s };
}

/**
 * Get user's full name from user object
 */
export const getUserFullName = (user: any): string => {
  if (!user) return '';
  
  const parts: string[] = [];
  if (user.title) parts.push(user.title);
  if (user.first_name) parts.push(user.first_name);
  if (user.middle_name) parts.push(user.middle_name);
  if (user.last_name) parts.push(user.last_name);
  
  return parts.join(' ').trim() || 'User';
};
