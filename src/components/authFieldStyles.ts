import { Platform, type TextStyle } from "react-native";

/**
 * Hide the inner input outline so only the field box (email, or password + eye) shows the ring.
 *
 * `outlineStyle: "none"` is plain CSS that react-native-web passes through, but React Native's TextStyle only allows
 * "solid" | "dotted" | "dashed" for it, so the web object is widened here, once, and only when Platform.OS is "web".
 */
export const authInnerInputStyle = Platform.OS === "web"
  ? ({ outlineWidth: 0, outlineStyle: "none" } as unknown as TextStyle)
  : {};

/**
 * Same gold focus ring as the email box: 2px around the whole rounded field.
 * Web uses outline so it sits outside the 1px grey border (like the browser email ring).
 * iOS/Android use a 2px gold border.
 */
export const authFieldFocusedStyle = Platform.OS === "web"
  ? {
      outlineWidth: 2,
      outlineStyle: "solid" as const,
      outlineColor: "#E8A84A",
      outlineOffset: 0,
    }
  : {
      borderWidth: 2,
      borderColor: "#E8A84A",
    };
