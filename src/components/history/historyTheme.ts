import { Platform } from "react-native";
import type { TextStyle, ViewStyle } from "react-native";

/**
 * Visual constants shared by the History screens (History, Group details) and the filter dialog.
 * Presentation only: nothing here touches data, storage or navigation.
 */
export const historyColors = {
  brand: "#0B9FD4",
  brandStart: "#0F9AD1",
  brandEnd: "#2D579D",
  navy: "#274273",
  ink: "#1F2A3C",
  body: "#475467",
  muted: "#667085",
  faint: "#98A2B3",
  border: "#E3EAF2",
  borderStrong: "#CBD5E1",
  surface: "#FFFFFF",
  fill: "#F3F6FA",
  tint: "#EAF6FC",
  tintStrong: "#D3ECF9",
  danger: "#E5484D",
  dangerDark: "#B42318",
  dangerSoft: "#FEECEC",
  success: "#18794E",
  successSoft: "#E7F6EE",
  warn: "#8A5300",
  warnSoft: "#FFF3DC",
  warnBorder: "#F0D6A8",
  overlay: "rgba(15, 23, 42, 0.45)",
} as const;

/**
 * The app asks for "Poppins" everywhere, but that font is never loaded, so on native the system font
 * is used. A browser has no such fallback: an unknown family renders in its default SERIF font. On
 * the web the History screens therefore name a sans-serif stack.
 */
export const historyFontFamily =
  Platform.OS === "web"
    ? 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
    : "Poppins";

/** The brand gradient already used by the app's buttons. */
export const historyGradient: [string, string] = [historyColors.brandStart, historyColors.brandEnd];

export const historyRadius = {
  card: 16,
  control: 12,
  sheet: 24,
  pill: 999,
} as const;

/** Page content never grows wider than this, so cards stay readable on very wide windows. */
export const HISTORY_MAX_WIDTH = 1180;

/** From this window width a dialog is a centered card; below it, a bottom sheet. */
export const DIALOG_CENTERED_MIN_WIDTH = 600;

/** Content width (px) from which the table view shows all its columns; narrower, it shows compact rows. */
export const HISTORY_TABLE_MIN_WIDTH = 860;

/** Content width (px) from which the toolbar is laid out on one row. */
export const HISTORY_WIDE_TOOLBAR_WIDTH = 640;

/** Cards per row for a measured content width: 1 on phones, 2 on tablets / small windows, 3 on desktop. */
export const columnsForWidth = (width: number): 1 | 2 | 3 => (width >= 980 ? 3 : width >= 640 ? 2 : 1);

/** A soft elevation. RN Web takes a CSS box-shadow; native takes shadow props / elevation. */
export const softShadow: ViewStyle =
  Platform.OS === "web"
    ? ({ boxShadow: "0 1px 2px rgba(16, 42, 67, 0.06), 0 6px 18px rgba(16, 42, 67, 0.06)" } as any)
    : {
        shadowColor: "#102A43",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.07,
        shadowRadius: 8,
        elevation: 2,
      };

/** A slightly stronger elevation for floating bars and dialogs. */
export const raisedShadow: ViewStyle =
  Platform.OS === "web"
    ? ({ boxShadow: "0 -4px 20px rgba(16, 42, 67, 0.10)" } as any)
    : {
        shadowColor: "#102A43",
        shadowOffset: { width: 0, height: -2 },
        shadowOpacity: 0.1,
        shadowRadius: 10,
        elevation: 8,
      };

/** Removes the browser's focus outline from a TextInput that draws its own focus ring. */
export const noOutline: TextStyle = Platform.OS === "web" ? ({ outlineWidth: 0, outlineStyle: "none" } as any) : {};
