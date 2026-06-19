import React, { useRef, useEffect, useState } from 'react';
import { Image, Animated, PanResponder } from 'react-native';
import { PinchGestureHandler, State as GHState } from 'react-native-gesture-handler';
import { COLORS } from '@/constants/colors';
import type { ContentBounds } from './utils';
import { clampSquareOnCanvasToContent } from './utils';

interface DraggableProfilePhotoProps {
  photoUri: string;
  position: { x: number; y: number };
  size: number;
  shape?: 'circle' | 'square' | 'rounded';
  isSelected: boolean;
  onSelect: () => void;
  onUpdatePosition: (x: number, y: number) => void;
  onUpdateSize: (size: number) => void;
  contentBounds: ContentBounds;
  onError: () => void;
}

const MIN_SIZE = 40;
const MAX_SIZE = 300;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

// Prefer __getValue when available (it is in RN Animated), but keep safe fallback.
const readAnimated = (v: Animated.Value, fallback: number) => {
  // @ts-ignore
  if (typeof v.__getValue === 'function') return v.__getValue();
  return fallback;
};

export function DraggableProfilePhoto({
  photoUri,
  position,
  size,
  shape = 'circle',
  isSelected,
  onSelect,
  onUpdatePosition,
  onUpdateSize,
  contentBounds,
  onError,
}: DraggableProfilePhotoProps) {
  const boundsRef = useRef(contentBounds);
  boundsRef.current = contentBounds;
  // Use transforms for smoother movement (vs left/top)
  const posX = useRef(new Animated.Value(position.x)).current;
  const posY = useRef(new Animated.Value(position.y)).current;
  const animatedSize = useRef(new Animated.Value(size)).current;

  // Base (committed) values — refs so we don't re-render during gestures
  const baseX = useRef(position.x);
  const baseY = useRef(position.y);
  const baseSize = useRef(size);

  // Gesture refs (avoid setState during gesture = smoother)
  const isDraggingRef = useRef(false);
  const isResizingRef = useRef(false);
  const isPinchingRef = useRef(false);
  const pinchStartSizeRef = useRef(size);

  // Resize-handle bookkeeping
  const resizeStartSizeRef = useRef(size);

  // (Optional) local state only for debugging/UI; not required for smoothness
  const [, setGestureTick] = useState(0);

  const clampPositionToBounds = (x: number, y: number, s: number) => {
    const r = clampSquareOnCanvasToContent(x, y, s, boundsRef.current, { min: MIN_SIZE, max: MAX_SIZE });
    return { x: r.x, y: r.y, size: r.size };
  };

  const commit = () => {
    const rawSize = clamp(readAnimated(animatedSize, baseSize.current), MIN_SIZE, MAX_SIZE);
    const rawX = readAnimated(posX, baseX.current);
    const rawY = readAnimated(posY, baseY.current);

    const r = clampSquareOnCanvasToContent(rawX, rawY, rawSize, boundsRef.current, {
      min: MIN_SIZE,
      max: MAX_SIZE,
    });

    baseSize.current = r.size;
    baseX.current = r.x;
    baseY.current = r.y;

    animatedSize.setValue(r.size);
    posX.setValue(r.x);
    posY.setValue(r.y);

    onUpdateSize(r.size);
    onUpdatePosition(r.x, r.y);
  };

  // Sync from props → animated values when NOT interacting
  useEffect(() => {
    if (!isDraggingRef.current && !isResizingRef.current && !isPinchingRef.current) {
      baseX.current = position.x;
      baseY.current = position.y;
      posX.setValue(position.x);
      posY.setValue(position.y);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position.x, position.y]);

  useEffect(() => {
    if (!isResizingRef.current && !isPinchingRef.current) {
      baseSize.current = size;
      animatedSize.setValue(size);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  const handlePinch = (scale: number) => {
    isPinchingRef.current = true;
    const s = clamp(scale || 1, 0.25, 8);
    const nextSize = clamp(pinchStartSizeRef.current * s, MIN_SIZE, MAX_SIZE);
    const r = clampSquareOnCanvasToContent(baseX.current, baseY.current, nextSize, boundsRef.current, {
      min: MIN_SIZE,
      max: MAX_SIZE,
    });
    animatedSize.setValue(r.size);
    posX.setValue(r.x);
    posY.setValue(r.y);
  };

  // Main drag responder (single finger only)
  const dragPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (evt, gs) => {
        const touches = evt.nativeEvent.touches;
        // Let pinch handler own 2-finger gestures.
        if (touches?.length && touches.length > 1) return false;
        return Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2;
      },
      onMoveShouldSetPanResponderCapture: (evt, gs) => {
        const touches = evt.nativeEvent.touches;
        if (touches?.length && touches.length > 1) return false;
        return Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2;
      },
      onShouldBlockNativeResponder: () => true,
      onPanResponderTerminationRequest: () => false,

      onPanResponderGrant: () => {
        onSelect();
        isDraggingRef.current = true;
      },

      onPanResponderMove: (evt, gs) => {
        const touches = evt.nativeEvent.touches;
        if (touches?.length && touches.length > 1) return;

        // Normal drag
        if (isDraggingRef.current) {
          const currentSize = clamp(readAnimated(animatedSize, baseSize.current), MIN_SIZE, MAX_SIZE);
          const { x, y } = clampPositionToBounds(baseX.current + gs.dx, baseY.current + gs.dy, currentSize);
          posX.setValue(x);
          posY.setValue(y);
        }

        // Optional: force a tiny render tick for debugging; can remove
        // setGestureTick(t => t + 1);
      },

      onPanResponderRelease: () => {
        // Update base position from animated values then commit once
        baseX.current = readAnimated(posX, baseX.current);
        baseY.current = readAnimated(posY, baseY.current);

        isDraggingRef.current = false;
        isPinchingRef.current = false;

        commit();
      },

      onPanResponderTerminate: () => {
        isDraggingRef.current = false;
        isPinchingRef.current = false;

        commit();
      },
    })
  ).current;

  // Resize handle responder (bottom-right)
  const resizePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onShouldBlockNativeResponder: () => true,
      onPanResponderTerminationRequest: () => false,

      onPanResponderGrant: () => {
        onSelect();
        isResizingRef.current = true;
        resizeStartSizeRef.current = clamp(readAnimated(animatedSize, baseSize.current), MIN_SIZE, MAX_SIZE);
      },

      onPanResponderMove: (_, gs) => {
        const delta = (gs.dx + gs.dy) / 2;
        const nextSize = clamp(resizeStartSizeRef.current + delta, MIN_SIZE, MAX_SIZE);
        const { x, y, size } = clampPositionToBounds(baseX.current, baseY.current, nextSize);
        posX.setValue(x);
        posY.setValue(y);
        animatedSize.setValue(size);
      },

      onPanResponderRelease: () => {
        isResizingRef.current = false;
        commit();
      },

      onPanResponderTerminate: () => {
        isResizingRef.current = false;
        commit();
      },
    })
  ).current;

  return (
    <PinchGestureHandler
      enabled
      onHandlerStateChange={(e) => {
        const st = e.nativeEvent.state;
        if (st === GHState.BEGAN) {
          onSelect();
          pinchStartSizeRef.current = clamp(readAnimated(animatedSize, baseSize.current), MIN_SIZE, MAX_SIZE);
        }
        if (st === GHState.END || st === GHState.CANCELLED || st === GHState.FAILED) {
          isPinchingRef.current = false;
          commit();
        }
      }}
      onGestureEvent={(e) => {
        handlePinch(e.nativeEvent.scale);
      }}
    >
      <Animated.View
        style={{
          position: 'absolute',
          transform: [{ translateX: posX }, { translateY: posY }],
          width: animatedSize,
          height: animatedSize,
        }}
        {...dragPanResponder.panHandlers}
      >
        <Animated.View
          style={{
            width: animatedSize,
            height: animatedSize,
            borderRadius:
              shape === 'circle'
                ? (Animated.divide(animatedSize, 2) as any)
                : shape === 'rounded'
                  ? (Animated.multiply(animatedSize, 0.18) as any)
                  : 0,
            overflow: 'hidden',
            borderWidth: isSelected ? 3 : 0,
            borderColor: isSelected ? '#fbbf24' : 'transparent',
            borderStyle: 'solid',
            backgroundColor: 'transparent',
          }}
        >
          <Image
            source={{ uri: photoUri }}
            style={{ width: '100%', height: '100%' }}
            resizeMode="cover"
            onError={onError}
          />
        </Animated.View>

        {isSelected && (
          <Animated.View
            style={{
              position: 'absolute',
              bottom: -12,
              right: -12,
              width: 24,
              height: 24,
              borderRadius: 12,
              backgroundColor: '#fbbf24',
              borderWidth: 2,
              borderColor: COLORS.white,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.3,
              shadowRadius: 4,
              elevation: 6,
            }}
            {...resizePanResponder.panHandlers}
          />
        )}
      </Animated.View>
    </PinchGestureHandler>
  );
}
