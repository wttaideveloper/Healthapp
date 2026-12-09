import React from "react";
import {
  ActivityIndicator,
  Image,
  ImageSourcePropType,
  Platform,
  Pressable,
  StyleProp,
  Text,
  TextInput,
  TextProps,
  View,
  ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDirection } from "../utils/rtl";
import {
  HISTORY_MAX_WIDTH,
  historyColors,
  historyFontFamily,
  historyGradient,
  historyRadius,
  noOutline,
  raisedShadow,
  softShadow,
} from "./historyTheme";

/**
 * Small presentational building blocks for the History screens. No data, storage or navigation
 * logic lives here: every component receives text that is already translated and callbacks that
 * the screen owns.
 */

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

/** `hovered` is added to Pressable's state by React Native Web only. */
const isHovered = (state: unknown): boolean =>
  Platform.OS === "web" && Boolean((state as { hovered?: boolean }).hovered);

/** The app's body font (the same one the shared Font component uses). */
export const HText: React.FC<TextProps> = ({ style, ...rest }) => (
  <Text
    {...rest}
    style={[{ fontFamily: historyFontFamily, color: historyColors.ink, fontSize: 14 }, style]}
  />
);

/* ------------------------------------------------------------------ *
 * Buttons
 * ------------------------------------------------------------------ */

type ActionButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
  /** Share the row equally with the other `grow` buttons (dialog and bar footers). */
  grow?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export const ActionButton: React.FC<ActionButtonProps> = ({
  label,
  onPress,
  variant = "primary",
  icon,
  disabled = false,
  loading = false,
  compact = false,
  grow = false,
  accessibilityLabel,
  style,
}) => {
  const inactive = disabled || loading;
  const solid = variant === "primary" || variant === "danger";
  const foreground = solid ? "#FFFFFF" : variant === "ghost" ? historyColors.brand : historyColors.navy;
  const content = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        minHeight: compact ? 38 : 46,
        paddingHorizontal: compact ? 14 : 18,
      }}
    >
      {loading ? (
        <ActivityIndicator size="small" color={foreground} />
      ) : icon ? (
        <Ionicons name={icon} size={compact ? 16 : 18} color={foreground} />
      ) : null}
      <HText
        numberOfLines={1}
        style={{ color: foreground, fontSize: compact ? 13 : 15, fontWeight: "600", flexShrink: 1 }}
      >
        {label}
      </HText>
    </View>
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={(state) => [
        {
          borderRadius: historyRadius.control,
          overflow: "hidden",
          opacity: inactive ? 0.5 : state.pressed ? 0.85 : isHovered(state) ? 0.93 : 1,
        },
        variant === "secondary" && {
          backgroundColor: historyColors.surface,
          borderWidth: 1,
          borderColor: historyColors.borderStrong,
        },
        variant === "ghost" && {
          backgroundColor: isHovered(state) ? historyColors.tint : "transparent",
        },
        variant === "danger" && { backgroundColor: historyColors.danger },
        grow && { flexGrow: 1, flexBasis: 0 },
        style,
      ]}
    >
      {variant === "primary" ? (
        <LinearGradient colors={historyGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
          {content}
        </LinearGradient>
      ) : (
        content
      )}
    </Pressable>
  );
};

/* ------------------------------------------------------------------ *
 * Search, segmented control, chips
 * ------------------------------------------------------------------ */

type SearchFieldProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  clearLabel: string;
  style?: StyleProp<ViewStyle>;
};

export const SearchField: React.FC<SearchFieldProps> = ({
  value,
  onChangeText,
  placeholder,
  clearLabel,
  style,
}) => {
  const [focused, setFocused] = React.useState(false);
  return (
    <View
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          minHeight: 46,
          borderRadius: historyRadius.control,
          borderWidth: 1,
          borderColor: focused ? historyColors.brand : historyColors.border,
          backgroundColor: historyColors.surface,
          paddingStart: 12,
          paddingEnd: 6,
          gap: 8,
        },
        style,
      ]}
    >
      <Ionicons name="search-outline" size={18} color={historyColors.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={historyColors.faint}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        autoCorrect={false}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          {
            flex: 1,
            minWidth: 0,
            paddingVertical: 10,
            fontSize: 15,
            fontFamily: historyFontFamily,
            color: historyColors.ink,
          },
          noOutline,
        ]}
      />
      {value.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          hitSlop={8}
          onPress={() => onChangeText("")}
          style={{ padding: 6 }}
        >
          <Ionicons name="close-circle" size={18} color={historyColors.faint} />
        </Pressable>
      ) : null}
    </View>
  );
};

/** Cards / Table switch: two icon buttons, the current one highlighted. */
export const ViewModeToggle: React.FC<{
  value: "cards" | "table";
  onChange: (mode: "cards" | "table") => void;
  cardsLabel: string;
  tableLabel: string;
}> = ({ value, onChange, cardsLabel, tableLabel }) => (
  <View
    accessibilityRole="radiogroup"
    style={{
      flexDirection: "row",
      gap: 2,
      padding: 3,
      borderRadius: historyRadius.control,
      backgroundColor: historyColors.fill,
    }}
  >
    {(
      [
        { mode: "cards", icon: "grid-outline", label: cardsLabel },
        { mode: "table", icon: "reorder-four-outline", label: tableLabel },
      ] as const
    ).map((option) => {
      const selected = value === option.mode;
      return (
        <Pressable
          key={option.mode}
          accessibilityRole="radio"
          accessibilityState={{ selected }}
          accessibilityLabel={option.label}
          onPress={() => onChange(option.mode)}
          hitSlop={4}
          style={(state) => [
            {
              width: 38,
              height: 34,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: historyRadius.control - 3,
              backgroundColor: selected ? historyColors.surface : isHovered(state) ? "rgba(255,255,255,0.6)" : "transparent",
              opacity: state.pressed ? 0.8 : 1,
            },
            selected ? softShadow : null,
          ]}
        >
          <Ionicons name={option.icon} size={19} color={selected ? historyColors.brand : historyColors.muted} />
        </Pressable>
      );
    })}
  </View>
);

/** The Filter button next to the search field; shows how many filters are on. */
export const FilterButton: React.FC<{ label: string; count: number; onPress: () => void }> = ({
  label,
  count,
  onPress,
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    style={(state) => ({
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      minHeight: 46,
      paddingHorizontal: 14,
      borderRadius: historyRadius.control,
      borderWidth: 1,
      borderColor: count > 0 ? historyColors.brand : historyColors.border,
      backgroundColor: count > 0 ? historyColors.tint : historyColors.surface,
      opacity: state.pressed ? 0.85 : isHovered(state) ? 0.93 : 1,
    })}
  >
    <Ionicons name="options-outline" size={18} color={count > 0 ? historyColors.brand : historyColors.body} />
    <HText numberOfLines={1} style={{ fontSize: 14, fontWeight: "600", color: historyColors.navy }}>
      {label}
    </HText>
    {count > 0 ? <CountBadge count={count} /> : null}
  </Pressable>
);

type SegmentOption<K extends string> = { key: K; label: string; icon?: IconName };

export function SegmentedTabs<K extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: SegmentOption<K>[];
  value: string;
  onChange: (key: K) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      accessibilityRole="tablist"
      style={[
        {
          flexDirection: "row",
          backgroundColor: historyColors.fill,
          borderRadius: historyRadius.control + 2,
          padding: 4,
          gap: 4,
        },
        style,
      ]}
    >
      {options.map((option) => {
        const selected = option.key === value;
        return (
          // The whole segment is the touch target, not just its label.
          <Pressable
            key={option.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            onPress={() => onChange(option.key)}
            style={(state) => [
              {
                flex: 1,
                minHeight: 40,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                paddingHorizontal: 12,
                borderRadius: historyRadius.control,
                backgroundColor: selected
                  ? historyColors.surface
                  : isHovered(state)
                  ? "rgba(255,255,255,0.6)"
                  : "transparent",
                opacity: state.pressed ? 0.8 : 1,
              },
              selected ? softShadow : null,
            ]}
          >
            {option.icon ? (
              <Ionicons
                name={option.icon}
                size={17}
                color={selected ? historyColors.brand : historyColors.muted}
              />
            ) : null}
            <HText
              numberOfLines={1}
              style={{
                fontSize: 14,
                fontWeight: "600",
                color: selected ? historyColors.navy : historyColors.muted,
                flexShrink: 1,
              }}
            >
              {option.label}
            </HText>
          </Pressable>
        );
      })}
    </View>
  );
}

type ChipTone = "neutral" | "info" | "success" | "warn" | "danger";

const CHIP_TONES: Record<ChipTone, { bg: string; fg: string; border: string }> = {
  neutral: { bg: historyColors.fill, fg: historyColors.body, border: historyColors.border },
  info: { bg: historyColors.tint, fg: historyColors.navy, border: historyColors.tintStrong },
  success: { bg: historyColors.successSoft, fg: historyColors.success, border: "#BFE3CF" },
  warn: { bg: historyColors.warnSoft, fg: historyColors.warn, border: historyColors.warnBorder },
  danger: { bg: historyColors.dangerSoft, fg: historyColors.dangerDark, border: "#F8C9C6" },
};

export const Chip: React.FC<{
  label: string;
  icon?: IconName;
  tone?: ChipTone;
  /** Makes the chip dismissible (the active-filter chips). */
  onRemove?: () => void;
  removeLabel?: string;
}> = ({ label, icon, tone = "neutral", onRemove, removeLabel }) => {
  const colors = CHIP_TONES[tone];
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        maxWidth: "100%",
        gap: 6,
        paddingVertical: 5,
        paddingStart: 10,
        paddingEnd: onRemove ? 4 : 10,
        borderRadius: historyRadius.pill,
        backgroundColor: colors.bg,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      {icon ? <Ionicons name={icon} size={14} color={colors.fg} /> : null}
      <HText numberOfLines={1} style={{ fontSize: 13, fontWeight: "500", color: colors.fg, flexShrink: 1 }}>
        {label}
      </HText>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={removeLabel ?? label}
          hitSlop={8}
          onPress={onRemove}
          style={{ padding: 2 }}
        >
          <Ionicons name="close-circle" size={16} color={colors.fg} />
        </Pressable>
      ) : null}
    </View>
  );
};

/** The round check mark that shows a card is selected (the card itself handles the press). */
export const SelectIndicator: React.FC<{ selected: boolean }> = ({ selected }) =>
  selected ? (
    <LinearGradient
      colors={historyGradient}
      style={{ width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" }}
    >
      <Ionicons name="checkmark" size={16} color="#FFFFFF" />
    </LinearGradient>
  ) : (
    <View
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: historyColors.borderStrong,
        backgroundColor: historyColors.surface,
      }}
    />
  );

/** A labelled group of fields inside the filter dialog. */
export const FilterSection: React.FC<{ icon: IconName; label: string; children: React.ReactNode }> = ({
  icon,
  label,
  children,
}) => (
  <View
    style={{
      gap: 10,
      padding: 14,
      borderRadius: historyRadius.card - 2,
      backgroundColor: historyColors.fill,
    }}
  >
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Ionicons name={icon} size={16} color={historyColors.muted} />
      <HText style={{ fontSize: 13, fontWeight: "600", color: historyColors.muted }}>{label}</HText>
    </View>
    {children}
  </View>
);

export const CountBadge: React.FC<{ count: number }> = ({ count }) => (
  <View
    style={{
      minWidth: 20,
      height: 20,
      paddingHorizontal: 5,
      borderRadius: 10,
      backgroundColor: historyColors.brand,
      alignItems: "center",
      justifyContent: "center",
    }}
  >
    <HText style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}>{count}</HText>
  </View>
);

/* ------------------------------------------------------------------ *
 * Header pieces
 * ------------------------------------------------------------------ */

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  /** One row (title at the start, badges at the end) on wide layouts. */
  wide: boolean;
  onBack?: () => void;
  backLabel?: string;
  children?: React.ReactNode;
}> = ({ title, subtitle, wide, onBack, backLabel, children }) => {
  const { flipIcon } = useDirection();
  return (
    <View style={{ gap: 10 }}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          onPress={onBack}
          hitSlop={8}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", paddingVertical: 4 }}
        >
          <Ionicons name="chevron-back" size={18} color={historyColors.brand} style={flipIcon as any} />
          <HText style={{ color: historyColors.brand, fontSize: 15, fontWeight: "500" }}>{backLabel}</HText>
        </Pressable>
      ) : null}
      <View
        style={{
          flexDirection: wide ? "row" : "column",
          alignItems: wide ? "center" : "stretch",
          justifyContent: "space-between",
          gap: wide ? 16 : 10,
        }}
      >
        <View style={{ flexShrink: 1, gap: 2 }}>
          <HText
            accessibilityRole="header"
            numberOfLines={2}
            style={{ fontSize: wide ? 28 : 24, fontWeight: "700", color: historyColors.navy }}
          >
            {title}
          </HText>
          {subtitle ? (
            <HText style={{ fontSize: 14, color: historyColors.muted, lineHeight: 20 }}>{subtitle}</HText>
          ) : null}
        </View>
        {children ? (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
              flexShrink: 1,
            }}
          >
            {children}
          </View>
        ) : null}
      </View>
    </View>
  );
};

/** A quiet pill with a number and a label, e.g. the total report count. */
export const StatPill: React.FC<{ icon: IconName; label: string }> = ({ icon, label }) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 7,
      paddingHorizontal: 12,
      borderRadius: historyRadius.pill,
      backgroundColor: historyColors.tint,
    }}
  >
    <Ionicons name={icon} size={15} color={historyColors.brand} />
    <HText style={{ fontSize: 13, fontWeight: "600", color: historyColors.navy }}>{label}</HText>
  </View>
);

export type SyncTone = "neutral" | "info" | "success" | "warn" | "danger";

const SYNC_TONES: Record<SyncTone, { bg: string; fg: string; border: string }> = {
  neutral: { bg: historyColors.fill, fg: historyColors.body, border: historyColors.border },
  info: { bg: "#F0F8FC", fg: historyColors.navy, border: historyColors.tintStrong },
  success: { bg: historyColors.successSoft, fg: historyColors.success, border: "#BFE3CF" },
  warn: { bg: historyColors.warnSoft, fg: historyColors.warn, border: historyColors.warnBorder },
  danger: { bg: historyColors.dangerSoft, fg: historyColors.dangerDark, border: "#F8C9C6" },
};

/** The sync state as a compact tappable pill (the tap behaviour belongs to the screen). */
export const SyncStatus: React.FC<{
  tone: SyncTone;
  icon: IconName;
  text: string;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}> = ({ tone, icon, text, busy = false, disabled = false, onPress }) => {
  const colors = SYNC_TONES[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={(state) => ({
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        maxWidth: "100%",
        gap: 8,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: historyRadius.control,
        backgroundColor: colors.bg,
        borderWidth: 1,
        borderColor: colors.border,
        opacity: state.pressed ? 0.8 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.fg} />
      ) : (
        <Ionicons name={icon} size={16} color={colors.fg} />
      )}
      <HText style={{ fontSize: 13, fontWeight: "500", color: colors.fg, flexShrink: 1, lineHeight: 18 }}>
        {text}
      </HText>
    </Pressable>
  );
};

/* ------------------------------------------------------------------ *
 * Notices, states, grid, bottom bar
 * ------------------------------------------------------------------ */

type NoticeTone = "info" | "success" | "warn";

const NOTICE_TONES: Record<NoticeTone, { bg: string; border: string; fg: string; icon: IconName }> = {
  info: { bg: "#EEF6FB", border: "#C9E2F2", fg: "#1F3F5C", icon: "information-circle-outline" },
  success: { bg: "#EAF7EE", border: "#BFE3C9", fg: "#1E4D2B", icon: "shield-checkmark-outline" },
  warn: { bg: "#FFF8E5", border: "#F0D6BA", fg: "#6B4E00", icon: "alert-circle-outline" },
};

export const NoticeCard: React.FC<{
  tone: NoticeTone;
  text: string;
  actions?: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean }[];
}> = ({ tone, text, actions }) => {
  const colors = NOTICE_TONES[tone];
  return (
    <View
      style={{
        flexDirection: "row",
        gap: 12,
        padding: 14,
        borderRadius: historyRadius.card - 2,
        backgroundColor: colors.bg,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <Ionicons name={colors.icon} size={20} color={colors.fg} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <HText style={{ color: colors.fg, fontSize: 13.5, lineHeight: 20 }}>{text}</HText>
        {actions && actions.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 20 }}>
            {actions.map((action) => (
              <Pressable
                key={action.label}
                accessibilityRole="button"
                disabled={action.disabled}
                onPress={action.onPress}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                style={{ paddingVertical: 8, opacity: action.disabled ? 0.5 : 1 }}
              >
                <HText
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: action.primary ? historyColors.brand : historyColors.muted,
                  }}
                >
                  {action.label}
                </HText>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
};

/** Loading / failed-read message with an optional retry. Never reads as "empty". */
export const StateMessage: React.FC<{
  loading?: boolean;
  icon?: IconName;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ loading = false, icon = "alert-circle-outline", title, actionLabel, onAction }) => (
  <View style={{ alignItems: "center", paddingVertical: 48, paddingHorizontal: 16, gap: 14 }}>
    {loading ? (
      <ActivityIndicator size="large" color={historyColors.brand} />
    ) : (
      <Ionicons name={icon} size={36} color={historyColors.faint} />
    )}
    {title ? (
      <HText
        style={{
          color: loading ? historyColors.muted : historyColors.ink,
          fontSize: loading ? 14 : 16,
          fontWeight: loading ? "400" : "600",
          textAlign: "center",
          maxWidth: 460,
          lineHeight: 24,
        }}
      >
        {title}
      </HText>
    ) : null}
    {actionLabel && onAction ? <ActionButton variant="secondary" compact label={actionLabel} onPress={onAction} /> : null}
  </View>
);

export const EmptyState: React.FC<{
  icon?: IconName;
  image?: ImageSourcePropType;
  title: string;
  message?: string;
  actionLabel?: string;
  actionIcon?: IconName;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  children?: React.ReactNode;
}> = ({ icon, image, title, message, actionLabel, actionIcon, onAction, secondaryLabel, onSecondary, children }) => (
  <View
    style={{
      width: "100%",
      maxWidth: 560,
      alignSelf: "center",
      alignItems: "center",
      gap: 12,
      paddingVertical: 36,
      paddingHorizontal: 24,
      borderRadius: historyRadius.card + 4,
      borderWidth: 1,
      borderColor: historyColors.border,
      backgroundColor: historyColors.surface,
      ...(softShadow as object),
    }}
  >
    {image ? (
      <Image source={image} style={{ width: 225, height: 150 }} resizeMode="contain" />
    ) : icon ? (
      <LinearGradient
        colors={historyGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" }}
      >
        <Ionicons name={icon} size={32} color="#FFFFFF" />
      </LinearGradient>
    ) : null}
    <HText style={{ fontSize: 19, fontWeight: "700", color: historyColors.navy, textAlign: "center" }}>
      {title}
    </HText>
    {message ? (
      <HText style={{ fontSize: 14, color: historyColors.muted, textAlign: "center", lineHeight: 22, maxWidth: 440 }}>
        {message}
      </HText>
    ) : null}
    {children}
    {actionLabel && onAction ? (
      <ActionButton label={actionLabel} icon={actionIcon} onPress={onAction} style={{ marginTop: 6, minWidth: 200 }} />
    ) : null}
    {secondaryLabel && onSecondary ? (
      <ActionButton variant="ghost" compact label={secondaryLabel} onPress={onSecondary} />
    ) : null}
  </View>
);

const COLUMN_WIDTH = { 1: "100%", 2: "50%", 3: "33.3333%" } as const;
const GRID_GAP = 14;

/** Cards in 1-3 equal columns. Items in a row stretch to the same height. */
export const CardGrid: React.FC<{ columns: 1 | 2 | 3; children: React.ReactNode }> = ({ columns, children }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -GRID_GAP / 2 }}>
    {React.Children.map(children, (child) => (
      <View style={{ width: COLUMN_WIDTH[columns], padding: GRID_GAP / 2 }}>{child}</View>
    ))}
  </View>
);

/** Actions that stay reachable while the list scrolls (selection mode). Respects the bottom safe area. */
export const BottomBar: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        {
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: historyColors.surface,
          borderTopWidth: 1,
          borderTopColor: historyColors.border,
          paddingTop: 12,
          paddingHorizontal: 16,
          paddingBottom: Math.max(insets.bottom, 12),
        },
        raisedShadow,
      ]}
    >
      <View
        style={{
          width: "100%",
          maxWidth: HISTORY_MAX_WIDTH,
          alignSelf: "center",
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        {children}
      </View>
    </View>
  );
};
