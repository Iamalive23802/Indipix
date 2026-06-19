import React, { useState, useRef, useEffect, useCallback } from 'react';
import { View, Text, TextInput, TouchableOpacity, Animated, PanResponder, Platform } from 'react-native';
import { X } from 'lucide-react-native';
import { TextElement } from './types';
import type { ContentBounds } from './utils';
import {
  clampTextFrameToContent,
  maxOuterTextHeightForAnchor,
  maxOuterTextWidthForAnchor,
} from './utils';
import { styles } from './styles';

interface DraggableTextElementProps {
  element: TextElement;
  /** Box is selected (properties apply); distinct from editing / keyboard. */
  isSelected: boolean;
  isEditing: boolean;
  onSelect: () => void;
  onStartEdit: () => void;
  onEndEdit: () => void;
  onDelete: () => void;
  onUpdate: (updates: Partial<TextElement>) => void;
  /** Visible template image area — text stays on the bitmap, not in letterboxing. */
  contentBounds: ContentBounds;
}

function getEditableText(el: TextElement): string {
  const target = el.targetLang || 'en';
  if (target !== 'en') return el.sourceText ?? '';
  return el.text ?? '';
}

const MIN_BOX_W = 80;
/** Horizontal chrome: TextInput paddings + amber border fudge */
const EXTRA_INPUT_H_PAD = Math.ceil(14 + (Platform.OS === 'android' ? 4 : 2));
const EXTRA_INPUT_V_PAD = Math.ceil((Platform.OS === 'ios' ? 12 : 10) + 4);

export function DraggableTextElement({
  element,
  isSelected,
  isEditing,
  onSelect,
  onStartEdit,
  onEndEdit,
  onDelete,
  onUpdate,
  contentBounds,
}: DraggableTextElementProps) {
  const boundsRef = useRef(contentBounds);
  boundsRef.current = contentBounds;
  const pan = useRef(new Animated.ValueXY({ x: element.x, y: element.y })).current;

  const [localText, setLocalText] = useState(getEditableText(element));
  const textInputRef = useRef<TextInput>(null);

  const elementRef = useRef(element);
  const localTextRef = useRef(localText);
  const isEditingRef = useRef(isEditing);
  const lastAppliedSize = useRef({ w: 0, h: 0 });

  /** Scroll / drag guard so we don’t resize while dragging layout. */
  const isDraggingRef = useRef(false);
  const boxActiveRef = useRef(false);
  boxActiveRef.current = isSelected || isEditing;

  const resizeThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    elementRef.current = element;
  }, [element]);

  useEffect(() => {
    localTextRef.current = localText;
  }, [localText]);

  useEffect(() => {
    isEditingRef.current = isEditing;
  }, [isEditing]);

  /** Put cursor in the canvas field when entering edit mode (avoids fighting a second input). */
  useEffect(() => {
    if (!isEditing) return;
    const t = setTimeout(() => textInputRef.current?.focus(), 100);
    return () => clearTimeout(t);
  }, [isEditing]);

  const prevIsEditing = useRef(isEditing);
  useEffect(() => {
    const wasEditing = prevIsEditing.current;
    prevIsEditing.current = isEditing;
    if (wasEditing && !isEditing) {
      const toSave = localTextRef.current ?? getEditableText(elementRef.current) ?? '';
      onUpdate({ text: toSave, sourceText: toSave });
    }
  }, [isEditing]);

  useEffect(() => {
    if (!isDraggingRef.current && !isEditing) {
      pan.setValue({ x: element.x, y: element.y });
    }
  }, [element.x, element.y, element.width, element.height, isEditing]);

  /** Keep local buffer in sync when not typing (e.g. transliteration / prop changes). */
  useEffect(() => {
    if (!isEditing) {
      setLocalText(getEditableText(element));
    }
  }, [element.text, element.sourceText, element.targetLang, isEditing]);

  const boxActive = isSelected || isEditing;
  const frameInset = boxActive ? 8 : 0;
  const borderApprox = boxActive ? 4 : 0;
  /** Full horizontal chrome outside measured text block (inset + border + fudge). */
  const outerChromeExtraW = frameInset * 2 + borderApprox + 8;
  const outerChromeExtraH = frameInset * 2 + borderApprox + 8;

  const applyOuterSizeFromInner = useCallback((innerW: number, innerH: number) => {
    if (
      isDraggingRef.current ||
      !Number.isFinite(innerW) ||
      !Number.isFinite(innerH) ||
      innerH < 4 ||
      innerW < 4
    )
      return;

    const active = boxActiveRef.current;
    const inset = active ? 8 : 0;
    const border = active ? 4 : 0;
    const chromeW = inset * 2 + border + 8;
    const chromeH = inset * 2 + border + 8;

    const el = elementRef.current;
    const b = boundsRef.current;
    const maxOW = maxOuterTextWidthForAnchor(el.x, b);
    const maxOH = maxOuterTextHeightForAnchor(el.y, b);

    let ow = Math.ceil(innerW + chromeW);
    let oh = Math.ceil(innerH + chromeH);
    ow = Math.min(Math.max(MIN_BOX_W, ow), maxOW);
    oh = Math.min(Math.max(Math.ceil(el.fontSize * 1.2), oh), maxOH);

    const last = lastAppliedSize.current;
    if (Math.abs(last.w - ow) < 2 && Math.abs(last.h - oh) < 2) return;

    const frame = clampTextFrameToContent(el.x, el.y, ow, oh, b);
    lastAppliedSize.current = { w: frame.width, h: frame.height };
    onUpdate({
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
    });
  }, [onUpdate]);

  /** Debounce resize storms (transliteration, fast typing). */
  const scheduleFitInnerSize = useCallback(
    (innerW: number, innerH: number) => {
      if (resizeThrottleRef.current != null) {
        clearTimeout(resizeThrottleRef.current);
      }
      resizeThrottleRef.current = setTimeout(() => {
        resizeThrottleRef.current = null;
        applyOuterSizeFromInner(innerW, innerH);
      }, 48);
    },
    [applyOuterSizeFromInner]
  );

  useEffect(
    () => () => {
      if (resizeThrottleRef.current != null) clearTimeout(resizeThrottleRef.current);
    },
    []
  );

  /** Keep skip-threshold in sync so external updates (undo, props) still re-measure. */
  useEffect(() => {
    lastAppliedSize.current = { w: element.width, h: element.height };
  }, [element.id, element.width, element.height]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (evt, gestureState) => {
        if (isEditingRef.current) return false;
        return Math.abs(gestureState.dx) > 5 || Math.abs(gestureState.dy) > 5;
      },
      onPanResponderGrant: () => {
        if (isEditingRef.current && textInputRef.current) {
          const cur = elementRef.current;
          const toSave = localTextRef.current || getEditableText(cur) || '';
          onUpdate({ text: toSave, sourceText: toSave });
          setLocalText(toSave);
          textInputRef.current.blur();
        }
        isDraggingRef.current = true;
        onSelect();
        pan.setOffset({
          x: (pan.x as any)._value,
          y: (pan.y as any)._value,
        });
        pan.setValue({ x: 0, y: 0 });
      },
      onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], {
        useNativeDriver: false,
      }),
      onPanResponderRelease: () => {
        isDraggingRef.current = false;
        pan.flattenOffset();
        const x = (pan.x as any)._value;
        const y = (pan.y as any)._value;
        const currentElement = elementRef.current;
        const currentLocal = localTextRef.current;
        const scriptMode = (currentElement.targetLang || 'en') !== 'en';
        /** Prefer English source while dragging so we never feed Devanagari back as “English” for transliteration. */
        const textToPreserve = scriptMode
          ? currentLocal || currentElement.sourceText || ''
          : currentElement.text || currentLocal || '';
        const frame = clampTextFrameToContent(
          x,
          y,
          currentElement.width,
          currentElement.height,
          boundsRef.current
        );
        const updates: Partial<TextElement> = {
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
        };
        const trimmed = (textToPreserve || '').trim();
        if (trimmed.length > 0) {
          updates.text = trimmed;
          if (scriptMode) {
            updates.sourceText = trimmed;
          }
        }
        lastAppliedSize.current = { w: frame.width, h: frame.height };
        onUpdate(updates);
      },
    })
  ).current;

  const textAlign = element.textAlign || 'center';
  const editFontSize = element.fontSize;

  const innerMaxWrap = Math.max(
    44,
    maxOuterTextWidthForAnchor(element.x, contentBounds, 12) - outerChromeExtraW
  );

  /** Transparent field while typing plus light halo so text stays legible over photo + gold motifs. */
  const inputShadowStyle =
    !element.textShadow
      ? {
          textShadowColor: 'rgba(0, 0, 0, 0.48)',
          textShadowOffset: { width: 0, height: 1 },
          textShadowRadius: 3,
        }
      : {
          textShadowColor: 'rgba(0, 0, 0, 0.5)',
          textShadowOffset:
            element.textShadow === 'small'
              ? { width: 0, height: 1 }
              : element.textShadow === 'medium'
                ? { width: 0, height: 2 }
                : { width: 0, height: 3 },
          textShadowRadius:
            element.textShadow === 'small' ? 2 : element.textShadow === 'medium' ? 4 : 6,
        };

  const inputStyle = [
    styles.textElementInput,
    {
      flex: 1,
      minHeight: 0,
      width: '100%',
      fontSize: editFontSize,
      color: element.color,
      fontFamily: element.fontFamily === 'System' ? undefined : element.fontFamily,
      fontWeight: '700' as const,
      textAlign: textAlign as 'center' | 'left' | 'right',
      backgroundColor: 'transparent',
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingTop: Platform.OS === 'ios' ? 6 : 4,
      paddingBottom: 6,
      ...inputShadowStyle,
      ...(Platform.OS === 'android'
        ? {
            textAlignVertical: 'top' as const,
            includeFontPadding: false,
          }
        : {}),
    },
  ];

  const displayTextStyle = [
    styles.textElementText,
    {
      fontSize: element.fontSize,
      color: element.color,
      fontFamily: element.fontFamily === 'System' ? undefined : element.fontFamily,
      fontWeight: '700' as const,
      textAlign: textAlign as 'center' | 'left' | 'right',
      flexShrink: 1,
      textShadowColor: element.textShadow ? 'rgba(0, 0, 0, 0.5)' : 'transparent',
      textShadowOffset:
        element.textShadow === 'small'
          ? { width: 0, height: 1 }
          : element.textShadow === 'medium'
            ? { width: 0, height: 2 }
            : element.textShadow === 'large'
              ? { width: 0, height: 3 }
              : { width: 0, height: 0 },
      textShadowRadius:
        element.textShadow === 'small' ? 2 : element.textShadow === 'medium' ? 4 : element.textShadow === 'large' ? 6 : 0,
    },
  ];

  return (
    <Animated.View
      style={[
        styles.textElement,
        {
          left: pan.x,
          top: pan.y,
          width: element.width,
          height: element.height,
          zIndex: boxActive ? 8 : 1,
          justifyContent: boxActive ? 'flex-start' : 'center',
          alignItems: boxActive ? 'stretch' : 'center',
          backgroundColor: isEditing
            ? 'rgba(255, 255, 255, 0.04)'
            : isSelected
              ? 'rgba(255, 255, 255, 0.06)'
              : 'transparent',
          borderWidth: boxActive ? 2 : 0,
          borderColor: '#fbbf24',
          borderRadius: 4,
          padding: frameInset,
        },
      ]}
      {...(!isEditing ? panResponder.panHandlers : {})}
    >
      {isEditing && (
        <>
          <TouchableOpacity style={styles.deleteButton} onPress={onDelete}>
            <X size={12} color="#EF4444" />
          </TouchableOpacity>
          <View style={styles.resizeHandle} />
        </>
      )}
      {isEditing ? (
        <TextInput
          ref={textInputRef}
          style={inputStyle}
          value={localText}
          scrollEnabled={false}
          selectionColor="#fbbf24"
          // @ts-ignore — cursorColor Android
          cursorColor="#fbbf24"
          underlineColorAndroid="transparent"
          onChangeText={(text) => {
            setLocalText(text);
            onUpdate({ text, sourceText: text });
          }}
          onContentSizeChange={(e) => {
            if (isDraggingRef.current) return;
            let { width: cw, height: ch } = e.nativeEvent.contentSize;
            /** Grow width for short single-line captions; wrapping lines follow max inner width via parent. */
            const singleLogicalLine =
              !(localTextRef.current ?? '').includes('\n') && (localTextRef.current ?? '').length < 200;
            if (singleLogicalLine && cw > 0) {
              const targetInnerW =
                cw + EXTRA_INPUT_H_PAD <= innerMaxWrap
                  ? Math.min(innerMaxWrap, cw + EXTRA_INPUT_H_PAD + 14)
                  : innerMaxWrap;
              ch = Math.max(ch + EXTRA_INPUT_V_PAD, editFontSize * 1.2);
              scheduleFitInnerSize(Math.max(targetInnerW, 48), Math.max(ch, editFontSize * 1.2));
            } else {
              scheduleFitInnerSize(
                innerMaxWrap,
                Math.max(ch + EXTRA_INPUT_V_PAD, editFontSize * 1.2)
              );
            }
          }}
          onBlur={() => {
            const toSave = localTextRef.current ?? getEditableText(element) ?? '';
            onUpdate({ text: toSave, sourceText: toSave });
            setLocalText(toSave);
            onEndEdit();
          }}
          blurOnSubmit={false}
          placeholder="Type here"
          placeholderTextColor="rgba(148,163,184,0.98)"
          multiline
        />
      ) : (
        <TouchableOpacity
          style={[styles.textElementTouchable, isSelected ? styles.textElementTouchableAlignTop : null]}
          onPress={() => {
            if (isSelected) onStartEdit();
            else onSelect();
          }}
          activeOpacity={0.8}
        >
          <View
            style={{
              alignSelf: 'flex-start',
              maxWidth: innerMaxWrap,
            }}
            collapsable={false}
            onLayout={(e) => {
              if (isDraggingRef.current) return;
              const { width: iw, height: ih } = e.nativeEvent.layout;
              const innerWMeasured = iw > 2 ? iw : Math.min(180, innerMaxWrap);
              scheduleFitInnerSize(innerWMeasured, Math.max(ih, element.fontSize * 1.1));
            }}
          >
            <Text style={displayTextStyle}>
              {element.text?.trim()
                ? element.text
                : isSelected
                  ? 'Tap to type'
                  : 'Tap to select box'}
            </Text>
          </View>
        </TouchableOpacity>
      )}
    </Animated.View>
  );
}
