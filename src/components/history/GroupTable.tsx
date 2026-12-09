import React from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { useDirection } from "../utils/rtl";
import DataTable, { TableColumn, TableRowSpec } from "./DataTable";
import { ActionButton, Chip, HText } from "./historyPrimitives";
import { historyColors, historyRadius } from "./historyTheme";

export type GroupTableItem = {
  id: string;
  name: string;
  reportCount: number | string;
  /** Creation date as stored (YYYY-MM-DD); empty when the group has none. */
  createdAt?: string;
  selected: boolean;
  exporting: boolean;
  onPress: () => void;
  onView: () => void;
  onExport: () => void;
};

/** Room for the Export CSV button and the View link on wide layouts. */
const TRAILING_WIDTH = 250;

/** Groups as a table (wide layouts) or as compact rows (narrow layouts). */
const GroupTable: React.FC<{
  items: GroupTableItem[];
  selecting: boolean;
  wide: boolean;
  /** Another group is being exported: the export buttons wait (one export at a time). */
  exportBusy: boolean;
}> = ({ items, selecting, wide, exportBusy }) => {
  const { t } = useTranslation();
  const { flipIcon } = useDirection();

  const columns: TableColumn[] = [
    { key: "name", label: t("Hs_GroupName"), flex: 3 },
    { key: "created", label: t("historyCreatedColumn", { defaultValue: "Created" }), flex: 1.4 },
    { key: "reports", label: t("Hs_Reports"), flex: 1 },
  ];

  const rows: TableRowSpec[] = items.map((item) => ({
    key: item.id,
    label: item.name,
    selected: item.selected,
    onPress: item.onPress,
    cells: [
      <View key="name" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: historyRadius.control - 4,
            backgroundColor: historyColors.tint,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Ionicons name="folder-open-outline" size={17} color={historyColors.brand} />
        </View>
        <HText numberOfLines={1} style={{ flexShrink: 1, fontSize: 15, fontWeight: "700", color: historyColors.navy }}>
          {item.name}
        </HText>
      </View>,
      <HText
        key="created"
        numberOfLines={1}
        style={{ fontSize: 14, color: item.createdAt ? historyColors.body : historyColors.faint }}
      >
        {item.createdAt || "–"}
      </HText>,
      <HText key="reports" numberOfLines={1} style={{ fontSize: 15, fontWeight: "700", color: historyColors.navy }}>
        {String(item.reportCount)}
      </HText>,
    ],
    compact: (
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <HText numberOfLines={2} style={{ fontSize: 16, fontWeight: "700", color: historyColors.navy }}>
              {item.name}
            </HText>
            {item.createdAt ? (
              <HText numberOfLines={1} style={{ fontSize: 13, color: historyColors.muted }}>
                {t("historyGroupCreated", { date: item.createdAt, defaultValue: "Created {{date}}" })}
              </HText>
            ) : null}
          </View>
          <Chip tone="info" icon="documents-outline" label={`${item.reportCount} ${t("Hs_Reports")}`} />
        </View>
      </View>
    ),
    trailing: (
      <>
        {wide ? (
          <ActionButton
            variant="ghost"
            compact
            icon="download-outline"
            label={t("exportCsv")}
            accessibilityLabel={`${t("exportCsv")}: ${item.name}`}
            loading={item.exporting}
            disabled={exportBusy && !item.exporting}
            onPress={item.onExport}
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t("exportCsv")}: ${item.name}`}
            disabled={exportBusy}
            onPress={item.onExport}
            hitSlop={6}
            style={(state) => ({
              padding: 10,
              borderRadius: historyRadius.control,
              opacity: exportBusy && !item.exporting ? 0.4 : state.pressed ? 0.7 : 1,
            })}
          >
            <Ionicons name="download-outline" size={20} color={historyColors.brand} />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("Hs_View")}: ${item.name}`}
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
      </>
    ),
  }));

  return <DataTable columns={columns} rows={rows} selecting={selecting} wide={wide} trailingWidth={TRAILING_WIDTH} />;
};

export default GroupTable;
