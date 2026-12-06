import React from "react";
import { AccessibilityInfo, Platform, View, type DimensionValue, type GestureResponderEvent } from "react-native";
import WheelPickerExpo from "react-native-wheel-picker-expo";

import { createWheelIntent } from "./utils/wheelIntent";

type WheelProps = React.ComponentProps<typeof WheelPickerExpo>;

type Props = WheelProps & {
  /** The box this wheel fills is still empty. A tap on the wheel then confirms the number it is resting on. */
  isEmpty: boolean;
};

/**
 * The only wheel the assessment uses for measurements. It passes a position on only when the person put the wheel there
 * (see utils/wheelIntent.ts). Give it a new `key` when the wheel should be rebuilt: the gesture memory is rebuilt with it.
 */
const MeasurementWheel: React.FC<Props> = ({ isEmpty, onChange, items, initialSelectedIndex = 0, width, flatListProps, ...rest }) => {
  const [intent] = React.useState(createWheelIntent);
  const [createdAt] = React.useState(() => Date.now());
  const host = React.useRef<View>(null);
  const screenReader = React.useRef(false);
  // Listeners attached once must see the current props.
  const latest = React.useRef({ isEmpty, onChange, items, initialSelectedIndex });
  latest.current = { isEmpty, onChange, items, initialSelectedIndex };

  const confirmRestingItem = React.useCallback(() => {
    const current = latest.current;
    const item = current.items[current.initialSelectedIndex];
    if (current.isEmpty && item) current.onChange?.({ index: current.initialSelectedIndex, item });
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
    </View>
  );
};

export default MeasurementWheel;
