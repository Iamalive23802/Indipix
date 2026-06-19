import * as React from 'react';
import { findNodeHandle, Platform, ScrollView, TextInput } from 'react-native';

type ScrollLike = ScrollView | null;

/** RN TextInput `onFocus` can be typed as `FocusEvent` or a native synthetic event; both expose `nativeEvent.target` when available. */
export type TextInputFocusEventLike = {
  nativeEvent?: { target?: number | null };
};

function getScrollResponder(scroll: ScrollLike) {
  if (!scroll) return null;
  return (scroll as ScrollView & { getScrollResponder?: () => Record<string, unknown> | undefined })
    .getScrollResponder?.();
}

/**
 * Scrolls a parent ScrollView so a focused TextInput stays visible above the keyboard
 * (pairs with TextInput onFocus). Uses RN's built-in measure + scroll-to-keyboard.
 */
export function scrollInputIntoViewFromFocusEvent(
  scrollRef: React.RefObject<ScrollView | null>,
  e: TextInputFocusEventLike,
  additionalOffset = 96
): void {
  const scroll = scrollRef.current;
  if (!scroll) return;
  const target = e.nativeEvent?.target;
  if (target == null) return;

  const go = () => {
    const responder = getScrollResponder(scroll) as
      | { scrollResponderScrollNativeHandleToKeyboard?: (n: number, o?: number, p?: boolean) => void }
      | undefined;
    responder?.scrollResponderScrollNativeHandleToKeyboard?.(target, additionalOffset, true);
  };

  if (Platform.OS === 'android') {
    requestAnimationFrame(() => setTimeout(go, 80));
  } else {
    requestAnimationFrame(go);
  }
}

/** Use when focus events do not expose a stable native target (some Fabric / bridge cases). */
export function scrollInputIntoViewFromRefs(
  scrollRef: React.RefObject<ScrollView | null>,
  inputRef: React.RefObject<TextInput | null>,
  additionalOffset = 96
): void {
  const scroll = scrollRef.current;
  const input = inputRef.current;
  if (!scroll || !input) return;
  const node = findNodeHandle(input);
  if (node == null) return;

  const go = () => {
    const responder = getScrollResponder(scroll) as
      | { scrollResponderScrollNativeHandleToKeyboard?: (n: number, o?: number, p?: boolean) => void }
      | undefined;
    responder?.scrollResponderScrollNativeHandleToKeyboard?.(node, additionalOffset, true);
  };

  if (Platform.OS === 'android') {
    requestAnimationFrame(() => setTimeout(go, 80));
  } else {
    requestAnimationFrame(go);
  }
}
