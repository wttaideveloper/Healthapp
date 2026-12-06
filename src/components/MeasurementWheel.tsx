import React from "react";
import { AccessibilityInfo, Platform, StyleSheet, Text, View, type DimensionValue, type GestureResponderEvent } from "react-native";
import WheelPickerExpo from "react-native-wheel-picker-expo";
import { useTranslation } from "react-i18next";

import { confirmableItem, createWheelIntent, wheelSelection } from "./utils/wheelIntent";

type WheelProps = React.ComponentProps<typeof WheelPickerExpo>;

type Props = WheelProps & {
  /**
   * What is stored for the box this wheel fills ("" when nothing is entered). The wheel is drawn as a selection only while
   * this is a number the wheel has; otherwise the number it is resting on is shown as an unconfirmed placeholder.
   */
  value: string;
};

const VEIL = "rgba(255,255,255,0.62)";
const PLACEHOLDER_BORDER = "#8da0c2";
const PLACEHOLDER_TEXT = "#284374";

/**
 * The only wheel the assessment uses for measurements. It passes a position on only when the person put the wheel there
 * (see utils/wheelIntent.ts). Give it a new `key` when the wheel should be rebuilt: the gesture memory is rebuilt with it.
 *
 * A wheel always has a number in its centre, and the library draws it as the selected one. When nothing is stored that
 * number is a stand-in (5 ft, 170 cm, 120/80 ...) and must not look like an answer, so the wheel is drawn faded with a
 * dashed outline around it instead, and says "Select". A tap on that number, or any scroll, makes it the answer.
 */
const MeasurementWheel: React.FC<Props> = ({ value, onChange, items, initialSelectedIndex = 0, width, flatListProps, ...rest }) => {
  const { t } = useTranslation();
  const [intent] = React.useState(createWheelIntent);
  const [createdAt] = React.useState(() => Date.now());
  const host = React.useRef<View>(null);
  const screenReader = React.useRef(false);
  const selection = wheelSelection(
    value,
    items.map((item) => item.label)
  );
  // Listeners attached once must see the current props.
  const latest = React.useRef({ selection, onChange, items, initialSelectedIndex });
  latest.current = { selection, onChange, items, initialSelectedIndex };

  const confirmRestingItem = React.useCallback(() => {
    const current = latest.current;
    // Only an EMPTY box takes the resting number. A typed 165.5 that the wheel cannot show is never replaced by a tap.
    const confirmed = confirmableItem(current.selection, current.items, current.initialSelectedIndex);
    if (confirmed) current.onChange?.(confirmed);
  }, []);

  React.useEffect(() => {
    if (Platform.OS === "web") return;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((on) => {
        screenReader.current = on;
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", (on) => {
      screenReader.current = on;
    });
    return () => subscription.remove();
  }, []);

  // react-native-web does not hand wheel, pointer or key events on from a View, so on web they are heard on the element.
  React.useEffect(() => {
    if (Platform.OS !== "web") return;
    const node = host.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    const gesture = () => intent.gesture();
    const click = () => {
      intent.gesture();
      confirmRestingItem();
    };
    const gestures = ["pointerdown", "touchstart", "wheel", "keydown"];
    gestures.forEach((type) => node.addEventListener(type, gesture, { capture: true, passive: true }));
    node.addEventListener("click", click, true);
    return () => {
      gestures.forEach((type) => node.removeEventListener(type, gesture, true));
      node.removeEventListener("click", click, true);
    };
  }, [confirmRestingItem, intent]);

  const point = (event: GestureResponderEvent) => ({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
  const nativeTouches =
    Platform.OS === "web"
      ? null
      : {
          onTouchStart: (event: GestureResponderEvent) => intent.touchStart(point(event)),
          onTouchEnd: (event: GestureResponderEvent) => {
            if (intent.touchEnd(point(event))) confirmRestingItem();
          },
        };

  // The library lays out five rows in the wheel's height (200 when none is given); the middle one is the resting number.
  const rowHeight = (rest.height ?? 200) / 5;

  return (
    <View ref={host} style={{ width: width as DimensionValue }} {...nativeTouches}>
      <WheelPickerExpo
        {...rest}
        width={"100%"}
        items={items}
        initialSelectedIndex={initialSelectedIndex}
        flatListProps={{ ...flatListProps, onScrollBeginDrag: () => intent.gesture() }}
        onChange={(choice) => {
          const accepted = intent.accepts({
            index: choice.index,
            restingIndex: latest.current.initialSelectedIndex,
            screenReader: screenReader.current,
            ageMs: Date.now() - createdAt,
          });
          if (accepted) latest.current.onChange?.(choice);
        }}
      />
      {selection !== "selected" ? (
        // Touches pass straight through: the overlay only changes how the wheel looks, never what it records.
        <View pointerEvents="none" style={StyleSheet.absoluteFill} testID={`wheel-${selection}`}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: VEIL }]} />
          <View style={[styles.band, { top: rowHeight * 2, height: rowHeight }]}>
            {selection === "empty" ? <Text style={styles.caption}>{t("select")}</Text> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  band: {
    position: "absolute",
    left: 4,
    right: 4,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: PLACEHOLDER_BORDER,
    borderRadius: 99999,
    justifyContent: "center",
    alignItems: "flex-end",
    paddingHorizontal: 12,
  },
  caption: {
    fontSize: 11,
    fontWeight: "600",
    color: PLACEHOLDER_TEXT,
  },
});

export default MeasurementWheel;
