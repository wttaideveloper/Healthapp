import React from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { useDirection } from "../utils/rtl";
import DataTable, { TableColumn, TableRowSpec } from "./DataTable";
import { Chip, HText } from "./historyPrimitives";
import { historyColors, historyRadius } from "./historyTheme";
import type { ReportDisplay } from "./reportDisplay";

export type ReportTableItem = {
  id: string;
  display: ReportDisplay;
  /** The date exactly as stored. */
  date: string;
  selected: boolean;
  onPress: () => void;
  onView: () => void;
};

/** The View column holds a text link on wide layouts and just the chevron on narrow ones. */
const TRAILING_WIDTH = 104;

const capitalize = (value: string): string => (value ? value.charAt(0).toLocaleUpperCase() + value.slice(1) : value);

/**
 * Reports as a table (wide layouts) or as compact rows (narrow layouts): the same information as
 * the report cards, laid out for scanning many reports at once. A value the report does not hold
 * shows an en dash in its cell; nothing is made up.
 */
const ReportTable: React.FC<{ items: ReportTableItem[]; selecting: boolean; wide: boolean }> = ({
  items,
  selecting,
  wide,
}) => {
  const { t } = useTranslation();
  const { flipIcon } = useDirection();

  const columns: TableColumn[] = [
    { key: "name", label: t("Is_Name"), flex: 2.4 },
    { key: "date", label: t("Fs_Date"), flex: 1.3 },
    { key: "gender", label: t("gender"), flex: 0.9 },
    { key: "age", label: t("age"), flex: 0.6 },
    { key: "height", label: t("height"), flex: 1 },
    { key: "weight", label: t("weight"), flex: 0.9 },
    { key: "healthAge", label: t("Rs_HealthAge"), flex: 1.1 },
    { key: "bp", label: t("BloodPressure"), flex: 1.3 },
    { key: "glucose", label: t("BloodGlucose"), flex: 1.9 },
  ];

  const glucoseLabel = (reading: ReportDisplay["glucose"][number]): string => {
    const value = `${reading.value} ${reading.unit}`;
    if (reading.measurement === "fasting") return `${t("fasting")} ${value}`;
    if (reading.measurement === "postMeal") return `${capitalize(t("postMeal"))} ${value}`;
    return value;
  };

  const cellText = (value: string) => (
    <HText numberOfLines={1} style={{ fontSize: 14, color: value ? historyColors.body : historyColors.faint }}>
      {value || "–"}
    </HText>
  );

  const rows: TableRowSpec[] = items.map((item) => {
    const { display } = item;
    const name = display.name || t("historyUnknownName", { defaultValue: "Unknown" });
    const gender = display.gender ? t(display.gender) : "";
    const profile = [gender, display.age, display.height, display.weight].filter(Boolean).join(" · ");

    return {
      key: item.id,
      label: name,
      selected: item.selected,
      onPress: item.onPress,
      cells: [
        <View key="name" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: historyColors.tint,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="person-outline" size={17} color={historyColors.brand} />
          </View>
          <HText numberOfLines={1} style={{ flexShrink: 1, fontSize: 15, fontWeight: "700", color: historyColors.navy }}>
            {name}
          </HText>
        </View>,
        cellText(item.date),
        cellText(gender),
        cellText(display.age),
        cellText(display.height),
        cellText(display.weight),
        <HText
          key="healthAge"
          numberOfLines={1}
          style={{ fontSize: 16, fontWeight: "700", color: display.healthAge ? historyColors.navy : historyColors.faint }}
        >
          {display.healthAge || "–"}
        </HText>,
        cellText(display.bloodPressure ? `${display.bloodPressure} mmHg` : ""),
        display.glucose.length > 0 ? (
          <View key="glucose" style={{ gap: 2 }}>
            {display.glucose.map((reading) => (
              <HText key={reading.measurement} numberOfLines={1} style={{ fontSize: 13.5, color: historyColors.body }}>
                {glucoseLabel(reading)}
              </HText>
            ))}
          </View>
        ) : (
          cellText("")
        ),
      ],
      compact: (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <HText numberOfLines={1} style={{ fontSize: 16, fontWeight: "700", color: historyColors.navy }}>
                {name}
              </HText>
              <HText numberOfLines={1} style={{ fontSize: 13, color: historyColors.muted }}>
                {item.date}
              </HText>
            </View>
            <View
              style={{
                minWidth: 72,
                alignItems: "center",
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: historyRadius.control,
                backgroundColor: historyColors.tint,
              }}
            >
              <HText numberOfLines={1} style={{ fontSize: 12, fontWeight: "600", color: historyColors.muted }}>
                {t("Rs_HealthAge")}
              </HText>
              <HText style={{ fontSize: 18, fontWeight: "700", color: historyColors.navy }}>
                {display.healthAge || "–"}
              </HText>
            </View>
          </View>
          {profile ? (
            <HText numberOfLines={2} style={{ fontSize: 13.5, color: historyColors.body }}>
              {profile}
            </HText>
          ) : null}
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
        </View>
      ),
      trailing: (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("Hs_View")}: ${name}`}
          onPress={item.onView}
          hitSlop={6}
          style={(state) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingVertical: 10,
            paddingHorizontal: 10,
            borderRadius: historyRadius.control,
            opacity: state.pressed ? 0.7 : 1,
          })}
        >
          {wide ? (
            <HText style={{ fontSize: 14, fontWeight: "600", color: historyColors.brand }}>{t("Hs_View")}</HText>
          ) : null}
          <Ionicons name="chevron-forward" size={wide ? 16 : 20} color={historyColors.brand} style={flipIcon as any} />
        </Pressable>
      ),
    };
  });

  return <DataTable columns={columns} rows={rows} selecting={selecting} wide={wide} trailingWidth={TRAILING_WIDTH} />;
};

export default ReportTable;
