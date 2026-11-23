import { Platform, useWindowDimensions } from "react-native";

/**
 * Existing wide-layout width threshold used across screens.
 * Keep this number stable — screens and the web chrome already depend on it.
 */
export const WIDE_LAYOUT_MIN_WIDTH = 760;

/**
 * Short viewports (iPhone landscape, squat browser windows) must keep the
 * compact mobile layout even when width crosses 760.
 */
export const WIDE_LAYOUT_MIN_HEIGHT = 560;

/**
 * Web / Electron only: bounds a stack screen's card to the window height.
 *
 * Why this exists: the exported web page sets `body { overflow: hidden }` (so React Native
 * ScrollViews own all scrolling), but @react-navigation/stack's web `CardSheet` assumes the
 * opposite. When a stack fills the window it drops the card's `flex: 1; overflow: hidden` and
 * uses `minHeight: 100%` so the *document* can scroll. With the document locked, every
 * ScrollView/FlatList inside such a card is sized to its content instead of the window, so
 * it never overflows and content below the fold can neither scroll nor be reached.
 *
 * Passing this as `cardStyle` keeps the card exactly as tall as the window (the same thing
 * WebNavigator already does for the desktop shell), which is what lets a screen's own
 * ScrollView/FlatList scroll. It is `undefined` on iOS/Android/Mac Catalyst, where CardSheet
 * never switches to that mode, so native layouts are untouched.
 */
export const WEB_BOUNDED_CARD_STYLE = Platform.OS === "web" ? { flex: 1 } : undefined;

export function useResponsiveLayout() {
  const { width, height } = useWindowDimensions();
  const isWideLayout =
    width >= WIDE_LAYOUT_MIN_WIDTH && height >= WIDE_LAYOUT_MIN_HEIGHT;

  return { width, height, isWideLayout };
}
