import React from "react";
import { Platform, Pressable, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { useDirection } from "../utils/rtl";
import { Chip, HText, SelectIndicator } from "./historyPrimitives";
import { historyColors, historyRadius, softShadow } from "./historyTheme";
import type { ReportDisplay } from "./reportDisplay";

type ReportCardProps = {
  display: ReportDisplay;
  /** The date exactly as stored (it is shown as is). */
  date: string;
  selecting: boolean;
  selected: boolean;
  /** Tapping the card: opens the report, or toggles the selection while selecting. */
  onPress: () => void;
  onView: () => void;
};

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const capitalize = (value: string): string => (value ? value.charAt(0).toLocaleUpperCase() + value.slice(1) : value);

/**
 * One saved report. Name first, date under it, Health Age as the prominent figure, the measurements
 * as compact chips. Values the report does not hold are left out, never filled in.
 *
 * The card is a View holding two sibling touch targets (the body and the "View" link) rather than one
 * Pressable around everything: a button inside a button is invalid on the web and hides the inner one
 * from screen readers on native.
 */
const ReportCard: React.FC<ReportCardProps> = ({ display, date, selecting, selected, onPress, onView }) => {
  const { t } = useTranslation();
  const { flipIcon } = useDirection();
  const name = display.name || t("historyUnknownName", { defaultValue: "Unknown" });

  const profileChips: { key: string; icon: IconName; label: string }[] = [];
  if (display.gender) profileChips.push({ key: "gender", icon: "male-female-outline", label: t(display.gender) });
  if (display.age) profileChips.push({ key: "age", icon: "person-outline", label: display.age });
  if (display.height) profileChips.push({ key: "height", icon: "resize-outline", label: display.height });
  if (display.weight) profileChips.push({ key: "weight", icon: "barbell-outline", label: display.weight });

  const glucoseLabel = (reading: ReportDisplay["glucose"][number]): string => {
    const value = `${reading.value} ${reading.unit}`;
    if (reading.measurement === "fasting") return `${t("fasting")} ${value}`;
    if (reading.measurement === "postMeal") return `${capitalize(t("postMeal"))} ${value}`;
    return value;
  };

  return (
    <View
      style={[
        {
          flexGrow: 1,
          borderRadius: historyRadius.card,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? historyColors.brand : historyColors.border,
          backgroundColor: selected ? historyColors.tint : historyColors.surface,
          overflow: "hidden",
        },
        softShadow,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={{ selected: selecting ? selected : undefined }}
        onPress={onPress}
        style={(state) => [
          {
            flexGrow: 1,
            // A selected card has a 1px thicker border, so its padding gives the pixel back: nothing shifts.
            padding: selected ? 15 : 16,
            gap: 14,
            opacity: state.pressed ? 0.9 : 1,
          },
          Platform.OS === "web" && (state as { hovered?: boolean }).hovered && !selected
            ? { backgroundColor: "#F8FBFD" }
            : null,
        ]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: historyColors.tint,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="person-outline" size={22} color={historyColors.brand} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <HText numberOfLines={1} style={{ fontSize: 17, fontWeight: "700", color: historyColors.navy }}>
              {name}
            </HText>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Ionicons name="calendar-outline" size={14} color={historyColors.muted} />
              <HText numberOfLines={1} style={{ fontSize: 13, color: historyColors.muted, flexShrink: 1 }}>
                {date}
              </HText>
            </View>
          </View>
          {selecting ? <SelectIndicator selected={selected} /> : null}
        </View>

        <View style={{ flexDirection: "row", alignItems: "stretch", gap: 12 }}>
          <LinearGradient
            colors={[historyColors.tint, "#DCEFFA"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              minWidth: 96,
              paddingVertical: 10,
              paddingHorizontal: 12,
              borderRadius: historyRadius.control,
              alignItems: "center",
              justifyContent: "center",
              gap: 2,
            }}
          >
            <HText numberOfLines={1} style={{ fontSize: 12, fontWeight: "600", color: historyColors.muted }}>
              {t("Rs_HealthAge")}
            </HText>
            <HText style={{ fontSize: 28, fontWeight: "700", color: historyColors.navy, lineHeight: 36 }}>
              {display.healthAge || "–"}
            </HText>
          </LinearGradient>
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", gap: 6, alignContent: "center" }}>
            {profileChips.map((chip) => (
              <Chip key={chip.key} icon={chip.icon} label={chip.label} />
            ))}
          </View>
        </View>

        {display.bloodPressure || display.glucose.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {display.bloodPressure ? (
              <Chip tone="info" icon="pulse-outline" label={`${display.bloodPressure} mmHg`} />
            ) : null}
            {display.glucose.map((reading) => (
              <Chip key={reading.measurement} tone="info" icon="water-outline" label={glucoseLabel(reading)} />
            ))}
          </View>
        ) : null}
      </Pressable>

      <View
        style={{
          flexDirection: "row",
          justifyContent: "flex-end",
          borderTopWidth: 1,
          borderTopColor: historyColors.border,
          paddingHorizontal: 8,
          paddingVertical: 4,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("Hs_View")}: ${name}`}
          onPress={onView}
          hitSlop={6}
          style={(state) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingVertical: 8,
            paddingHorizontal: 10,
            borderRadius: historyRadius.control,
            opacity: state.pressed ? 0.7 : 1,
          })}
        >
          <HText style={{ fontSize: 14, fontWeight: "600", color: historyColors.brand }}>{t("Hs_View")}</HText>
          <Ionicons name="chevron-forward" size={16} color={historyColors.brand} style={flipIcon as any} />
        </Pressable>
      </View>
    </View>
  );
};

export default React.memo(ReportCard);
