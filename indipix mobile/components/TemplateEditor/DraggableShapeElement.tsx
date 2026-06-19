import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, View, StyleSheet, Pressable } from 'react-native';
import { ShapeElement } from './types';
import type { ContentBounds } from './utils';
import { normalizeShapeElementToBounds } from './utils';
import { COLORS } from '@/constants/colors';

interface DraggableShapeElementProps {
  shape: ShapeElement;
  isSelected: boolean;
  onSelect: () => void;
  onUpdate: (updates: Partial<ShapeElement>) => void;
  onDelete?: () => void;
  /** Visible bitmap area (contain); keeps shape on the template image. */
  contentBounds: ContentBounds;
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

// Prefer __getValue when available (it is in RN Animated), but keep safe fallback.
const readAnimated = (v: Animated.Value, fallback: number) => {
  // @ts-ignore
  if (typeof v.__getValue === 'function') return v.__getValue();
  return fallback;
};

const MIN_W = 36;
const MIN_H = 36;
const MAX_W = 600;
const MAX_H = 600;

const LINE_THICK = { min: 10, max: MIN_H };

type CornerDrag = 'nw' | 'ne' | 'sw' | 'se';

const HANDLE_HIT = 36;
const HANDLE_VIS = 18;
/** Offset so handle center sits on bbox corner / edge midpoint */
const HANDLE_OFF = HANDLE_HIT / 2;

const DRAG_SLOP_PX = 5;

interface ResizeStartRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function computeCornerResize(params: {
  corner: CornerDrag;
  dx: number;
  dy: number;
  start: ResizeStartRect;
  line: boolean;
  lockAspectRatio: boolean;
}): ResizeStartRect {
  const { corner, dx, dy, start, line, lockAspectRatio } = params;
  const sx = start.x;
  const sy = start.y;
  const sw = start.w;
  const sh = start.h;
  const ratio = sw / Math.max(sh, 0.001);

  if (line) {
    const hh = clamp(start.h, LINE_THICK.min, LINE_THICK.max);
    switch (corner) {
      case 'sw':
      case 'nw': {
        const nw = clamp(sw - dx, MIN_W, MAX_W);
        const nx = sx + dx;
        return { x: nx, y: sy, w: nw, h: hh };
      }
      case 'se':
      case 'ne': {
        const nw = clamp(sw + dx, MIN_W, MAX_W);
        return { x: sx, y: sy, w: nw, h: hh };
      }
      default:
        return start;
    }
  }

  if (!lockAspectRatio) {
    let nx = sx;
    let ny = sy;
    let nw = sw;
    let nh = sh;
    switch (corner) {
      case 'se':
        nw = clamp(sw + dx, MIN_W, MAX_W);
        nh = clamp(sh + dy, MIN_H, MAX_H);
        break;
      case 'sw':
        nw = clamp(sw - dx, MIN_W, MAX_W);
        nh = clamp(sh + dy, MIN_H, MAX_H);
        nx = sx + (sw - nw);
        break;
      case 'ne':
        nw = clamp(sw + dx, MIN_W, MAX_W);
        nh = clamp(sh - dy, MIN_H, MAX_H);
        ny = sy + (sh - nh);
        break;
      case 'nw':
        nw = clamp(sw - dx, MIN_W, MAX_W);
        nh = clamp(sh - dy, MIN_H, MAX_H);
        nx = sx + (sw - nw);
        ny = sy + (sh - nh);
        break;
      default:
        break;
    }
    return { x: nx, y: ny, w: nw, h: nh };
  }

  const minScale = Math.max(MIN_W / sw, MIN_H / sh);
  const maxScale = Math.min(MAX_W / sw, MAX_H / sh);
  let scale = 1;
  switch (corner) {
    case 'se':
      scale = Math.max((sw + dx) / sw, (sh + dy) / sh);
      break;
    case 'sw':
      scale = Math.max((sw - dx) / sw, (sh + dy) / sh);
      break;
    case 'ne':
      scale = Math.max((sw + dx) / sw, (sh - dy) / sh);
      break;
    case 'nw':
      scale = Math.max((sw - dx) / sw, (sh - dy) / sh);
      break;
    default:
      break;
  }
  scale = clamp(scale, minScale, maxScale);
  const rw = sw * scale;
  const rh = rw / ratio;
  let nx = sx;
  let ny = sy;
  switch (corner) {
    case 'se':
      break;
    case 'sw':
      nx = sx + sw - rw;
      break;
    case 'ne':
      ny = sy + sh - rh;
      break;
    case 'nw':
      nx = sx + sw - rw;
      ny = sy + sh - rh;
      break;
    default:
      break;
  }
  return { x: nx, y: ny, w: rw, h: rh };
}

export function DraggableShapeElement({
  shape,
  isSelected,
  onSelect,
  onUpdate,
  contentBounds,
}: DraggableShapeElementProps) {
  const boundsRef = useRef(contentBounds);
  boundsRef.current = contentBounds;
  const posX = useRef(new Animated.Value(shape.x)).current;
  const posY = useRef(new Animated.Value(shape.y)).current;
  const w = useRef(new Animated.Value(shape.width)).current;
  const h = useRef(new Animated.Value(shape.height)).current;

  const baseX = useRef(shape.x);
  const baseY = useRef(shape.y);
  const baseW = useRef(shape.width);
  const baseH = useRef(shape.height);

  const isDragging = useRef(false);
  const isResizing = useRef(false);
  /** Snapshot at resize start (parent/canvas coords) */
  const resizeStartRect = useRef<ResizeStartRect>({
    x: shape.x,
    y: shape.y,
    w: shape.width,
    h: shape.height,
  });

  const depsRef = useRef({
    beginResize(_corner: CornerDrag) {},
    moveResize(_corner: CornerDrag, _dx: number, _dy: number) {},
    endResize() {},
  });

  const clampLayoutLive = (x: number, y: number, ww: number, hh: number): { x: number; y: number; w: number; h: number } => {
    const normalized = normalizeShapeElementToBounds(
      {
        ...shape,
        x,
        y,
        width: ww,
        height: hh,
      },
      boundsRef.current
    );
    return { x: normalized.x, y: normalized.y, w: normalized.width, h: normalized.height };
  };

  const isCircle = shape.type === 'circle';
  const lockAspectRatio = !!shape.lockAspectRatio || isCircle;
  const rotationDeg = typeof shape.rotationDeg === 'number' ? shape.rotationDeg : 0;
  const isLine = shape.type === 'line';

  const commit = () => {
    const rawW = readAnimated(w, baseW.current);
    const rawH = readAnimated(h, baseH.current);
    const rawX = readAnimated(posX, baseX.current);
    const rawY = readAnimated(posY, baseY.current);
    const lay = clampLayoutLive(rawX, rawY, rawW, rawH);

    baseX.current = lay.x;
    baseY.current = lay.y;
    baseW.current = lay.w;
    baseH.current = lay.h;

    posX.setValue(lay.x);
    posY.setValue(lay.y);
    w.setValue(lay.w);
    h.setValue(lay.h);

    onUpdate({ x: lay.x, y: lay.y, width: lay.w, height: lay.h });
  };

  useEffect(() => {
    if (!isDragging.current && !isResizing.current) {
      baseX.current = shape.x;
      baseY.current = shape.y;
      posX.setValue(shape.x);
      posY.setValue(shape.y);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape.x, shape.y]);

  useEffect(() => {
    if (!isResizing.current) {
      baseW.current = shape.width;
      baseH.current = shape.height;
      w.setValue(shape.width);
      h.setValue(shape.height);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape.width, shape.height]);

  depsRef.current = {
    beginResize(corner: CornerDrag) {
      void corner;
      onSelect();
      isResizing.current = true;
      resizeStartRect.current = {
        x: baseX.current,
        y: baseY.current,
        w: clamp(readAnimated(w, baseW.current), MIN_W, MAX_W),
        h: clamp(readAnimated(h, baseH.current), MIN_H, MAX_H),
      };
    },
    moveResize(corner: CornerDrag, dx: number, dy: number) {
      const start = resizeStartRect.current;
      const next = computeCornerResize({
        corner,
        dx,
        dy,
        start,
        line: isLine,
        lockAspectRatio,
      });
      const { x, y, w: ww, h: hh } = next;
      const L = clampLayoutLive(x, y, ww, hh);
      posX.setValue(L.x);
      posY.setValue(L.y);
      w.setValue(L.w);
      h.setValue(L.h);
    },
    endResize() {
      isResizing.current = false;
      commit();
    },
  };

  const cornerResponders = useMemo(() => {
    const attach = (corner: CornerDrag) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onShouldBlockNativeResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => depsRef.current.beginResize(corner),
        onPanResponderMove: (_, gs) => depsRef.current.moveResize(corner, gs.dx, gs.dy),
        onPanResponderRelease: () => depsRef.current.endResize(),
        onPanResponderTerminate: () => depsRef.current.endResize(),
      });
    return {
      nw: attach('nw'),
      ne: attach('ne'),
      sw: attach('sw'),
      se: attach('se'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Do NOT claim the responder on touch-down — that prevents corner resize PanResponders from ever
   * receiving moves. Only start dragging after a small move (same idea as DraggableTextElement).
   */
  const dragResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, gs) => {
        if (isResizing.current) return false;
        return Math.abs(gs.dx) > DRAG_SLOP_PX || Math.abs(gs.dy) > DRAG_SLOP_PX;
      },
      onMoveShouldSetPanResponderCapture: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        onSelect();
        isDragging.current = true;
      },
      onPanResponderMove: (_, gs) => {
        if (!isDragging.current || isResizing.current) return;
        const ww = readAnimated(w, baseW.current);
        const hh = readAnimated(h, baseH.current);
        const L = clampLayoutLive(baseX.current + gs.dx, baseY.current + gs.dy, ww, hh);
        posX.setValue(L.x);
        posY.setValue(L.y);
      },
      onPanResponderRelease: () => {
        baseX.current = readAnimated(posX, baseX.current);
        baseY.current = readAnimated(posY, baseY.current);
        isDragging.current = false;
        commit();
      },
      onPanResponderTerminate: () => {
        isDragging.current = false;
        commit();
      },
    })
  ).current;

  const radiusPct = typeof shape.radiusPct === 'number' ? shape.radiusPct : 0;

  const showCorner = (c: CornerDrag) => {
    if (isLine) return c === 'sw' || c === 'se';
    return true;
  };

  const cornerStyle = (c: CornerDrag) => {
    const base = {
      position: 'absolute' as const,
      width: HANDLE_HIT,
      height: HANDLE_HIT,
      borderRadius: HANDLE_HIT / 2,
      backgroundColor: '#fbbf24',
      borderWidth: 2,
      borderColor: COLORS.white,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 4,
      elevation: 12,
      zIndex: 20,
      justifyContent: 'center' as const,
      alignItems: 'center' as const,
    };
    if (isLine && (c === 'sw' || c === 'se')) {
      const mid = HANDLE_HIT / 2;
      return {
        ...base,
        ...(c === 'sw' ? { left: -HANDLE_OFF } : { right: -HANDLE_OFF }),
        top: '50%' as const,
        marginTop: -mid,
      };
    }
    const pos = {
      nw: { top: -HANDLE_OFF, left: -HANDLE_OFF },
      ne: { top: -HANDLE_OFF, right: -HANDLE_OFF },
      sw: { bottom: -HANDLE_OFF, left: -HANDLE_OFF },
      se: { bottom: -HANDLE_OFF, right: -HANDLE_OFF },
    } as const;
    return { ...base, ...pos[c] };
  };

  return (
    <Animated.View
      style={{
        position: 'absolute',
        transform: [{ translateX: posX }, { translateY: posY }],
        width: w,
        height: h,
        zIndex: isSelected ? 5 : 1,
      }}
      {...dragResponder.panHandlers}
    >
      <Pressable
        onPress={() => onSelect()}
        style={StyleSheet.absoluteFill}
        android_ripple={undefined}
      >
        <Animated.View
          style={{
            width: w,
            height: h,
            backgroundColor: shape.fill,
            borderRadius: isCircle
              ? 9999
              : Math.max(
                  0,
                  Math.min(readAnimated(w as any, shape.width), readAnimated(h as any, shape.height)) * radiusPct
                ),
            borderWidth: isSelected ? 2 : 0,
            borderColor: isSelected ? '#fbbf24' : 'transparent',
            transform: rotationDeg ? [{ rotate: `${rotationDeg}deg` }] : undefined,
          }}
          pointerEvents="box-none"
        />
      </Pressable>

      {isSelected ? (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          {(Object.keys(cornerResponders) as CornerDrag[]).map((c) =>
            showCorner(c) ? (
              <View
                key={c}
                {...cornerResponders[c].panHandlers}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                collapsable={false}
                style={cornerStyle(c)}
                accessibilityRole="adjustable"
                accessibilityLabel={
                  isLine ? (c === 'sw' ? 'Resize line left' : 'Resize line right') : `Resize ${c}`
                }
              >
                <View style={styles.handleDot} />
              </View>
            ) : null
          )}
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  handleDot: {
    width: HANDLE_VIS,
    height: HANDLE_VIS,
    borderRadius: HANDLE_VIS / 2,
    backgroundColor: '#f59e0b',
  },
});
