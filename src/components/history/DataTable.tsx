import React from "react";
import { Platform, Pressable, View } from "react-native";
import { HText, SelectIndicator } from "./historyPrimitives";
import { historyColors, historyRadius, softShadow } from "./historyTheme";

export type TableColumn = {
  key: string;
  label: string;
  /** Share of the row width (relative to the other columns). */
  flex: number;
};

export type TableRowSpec = {
  key: string;
  /** Spoken name of the row for screen readers. */
  label: string;
  selected: boolean;
  /** Tapping the row: opens it, or toggles the selection while selecting. */
  onPress: () => void;
  /** One node per column, in column order (used on wide layouts). */
  cells: React.ReactNode[];
  /** The whole row as a stacked block (used on narrow layouts, where columns do not fit). */
  compact: React.ReactNode;
  /** Buttons at the end of the row (View, Export CSV). Always siblings of the row's own button. */
  trailing: React.ReactNode;
};

/** Width of the check-mark column shown while selecting. */
const SELECT_COLUMN = 40;

/**
 * A table of rows with a header (wide layouts) or a list of compact rows (narrow layouts). It only
 * lays things out: what the cells say, and what the buttons do, come from the caller.
 *
 * Each row is a View holding two sibling touch targets (the row body and the trailing buttons),
 * because a button inside a button is invalid on the web and hides the inner one from screen
 * readers on native.
 */
const DataTable: React.FC<{
  columns: TableColumn[];
  rows: TableRowSpec[];
  selecting: boolean;
  wide: boolean;
  /** Width of the trailing-buttons column on wide layouts. */
  trailingWidth: number;
}> = ({ columns, rows, selecting, wide, trailingWidth }) => (
  <View
    style={[
      {
        borderRadius: historyRadius.card,
        borderWidth: 1,
        borderColor: historyColors.border,
        backgroundColor: historyColors.surface,
        overflow: "hidden",
      },
      softShadow,
    ]}
  >
    {wide ? (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingVertical: 12,
          paddingStart: selecting ? 8 : 16,
          paddingEnd: 8,
          backgroundColor: historyColors.fill,
          borderBottomWidth: 1,
          borderBottomColor: historyColors.border,
        }}
      >
        {selecting ? <View style={{ width: SELECT_COLUMN }} /> : null}
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" }}>
          {columns.map((column) => (
            <View key={column.key} style={{ flex: column.flex, minWidth: 0, paddingEnd: 12 }}>
              <HText numberOfLines={1} style={{ fontSize: 13, fontWeight: "700", color: historyColors.muted }}>
                {column.label}
              </HText>
            </View>
          ))}
        </View>
        <View style={{ width: trailingWidth }} />
      </View>
    ) : null}

    {rows.map((row, index) => (
      <View
        key={row.key}
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingStart: selecting ? 8 : wide ? 16 : 14,
          paddingEnd: 8,
          borderTopWidth: index > 0 ? 1 : 0,
          borderTopColor: historyColors.border,
          backgroundColor: row.selected ? historyColors.tint : historyColors.surface,
        }}
      >
        {selecting ? (
          <View style={{ width: SELECT_COLUMN, alignItems: "center", justifyContent: "center" }}>
            <SelectIndicator selected={row.selected} />
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={row.label}
          accessibilityState={{ selected: selecting ? row.selected : undefined }}
          onPress={row.onPress}
          style={(state) => [
            {
              flex: 1,
              minWidth: 0,
              flexDirection: wide ? "row" : "column",
              alignItems: wide ? "center" : "stretch",
              paddingVertical: wide ? 12 : 14,
              opacity: state.pressed ? 0.85 : 1,
            },
            Platform.OS === "web" && (state as { hovered?: boolean }).hovered && !row.selected
              ? { backgroundColor: "#F8FBFD" }
              : null,
          ]}
        >
          {wide
            ? row.cells.map((cell, cellIndex) => (
                <View key={columns[cellIndex].key} style={{ flex: columns[cellIndex].flex, minWidth: 0, paddingEnd: 12 }}>
                  {cell}
                </View>
              ))
            : row.compact}
        </Pressable>
        <View
          style={{
            width: wide ? trailingWidth : undefined,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 2,
          }}
        >
          {row.trailing}
        </View>
      </View>
    ))}
  </View>
);

export default DataTable;
