import React from "react";
import { Platform, Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { useDirection } from "../utils/rtl";
import { ActionButton, Chip, HText, SelectIndicator } from "./historyPrimitives";
import { historyColors, historyRadius, softShadow } from "./historyTheme";

type GroupCardProps = {
  name: string;
  /** Number of reports in the group. */
  reportCount: number | string;
  /** Creation date as stored (YYYY-MM-DD); omitted when the group has none. */
  createdAt?: string;
  selecting: boolean;
  selected: boolean;
  exporting: boolean;
  /** Another group is being exported: the export buttons wait (one export at a time). */
  exportBusy: boolean;
  /** Tapping the card: opens the group, or toggles the selection while selecting. */
  onPress: () => void;
  onView: () => void;
  onExport: () => void;
};

/**
 * One group of reports. The card is a View holding sibling touch targets (the body, Export CSV and
 * View), because a button inside a button is invalid on the web and hides the inner one from screen
 * readers on native.
 */
const GroupCard: React.FC<GroupCardProps> = ({
  name,
  reportCount,
  createdAt,
  selecting,
  selected,
  exporting,
  exportBusy,
  onPress,
  onView,
  onExport,
}) => {
  const { t } = useTranslation();
  const { flipIcon } = useDirection();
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
            padding: selected ? 15 : 16,
            gap: 12,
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
              borderRadius: historyRadius.control,
              backgroundColor: historyColors.tint,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="folder-open-outline" size={22} color={historyColors.brand} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <HText numberOfLines={2} style={{ fontSize: 17, fontWeight: "700", color: historyColors.navy }}>
              {name}
            </HText>
            {createdAt ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Ionicons name="calendar-outline" size={14} color={historyColors.muted} />
                <HText numberOfLines={1} style={{ fontSize: 13, color: historyColors.muted, flexShrink: 1 }}>
                  {t("historyGroupCreated", { date: createdAt, defaultValue: "Created {{date}}" })}
                </HText>
              </View>
            ) : null}
          </View>
          {selecting ? <SelectIndicator selected={selected} /> : null}
        </View>
        <Chip tone="info" icon="documents-outline" label={`${reportCount} ${t("Hs_Reports")}`} />
      </Pressable>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          borderTopWidth: 1,
          borderTopColor: historyColors.border,
          paddingHorizontal: 8,
          paddingVertical: 6,
        }}
      >
        <ActionButton
          variant="ghost"
          compact
          icon="download-outline"
          label={t("exportCsv")}
          accessibilityLabel={`${t("exportCsv")}: ${name}`}
          loading={exporting}
          disabled={exportBusy && !exporting}
          onPress={onExport}
          style={{ flexShrink: 1 }}
        />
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

export default GroupCard;
