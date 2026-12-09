import { Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import type { ViewStyle } from "react-native";
import React, { SetStateAction } from "react";
import { createPortal } from "react-dom";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { ActionButton, FilterSection as Section, HText } from "./history/historyPrimitives";
import {
  DIALOG_CENTERED_MIN_WIDTH,
  historyColors,
  historyFontFamily,
  historyRadius,
  noOutline,
} from "./history/historyTheme";
import { countActiveFilters } from "./history/reportDisplay";

type FilterModalProps = {
  isModalVisible: boolean;
  toggleModal: () => void;
  filterName: string;
  setFilterName: React.Dispatch<SetStateAction<string>>;
  filterGender: string;
  setFilterGender: React.Dispatch<SetStateAction<string>>;
  fromDate: Date | null;
  setFromDate: React.Dispatch<SetStateAction<Date | null>>;
  toDate: Date | null;
  setToDate: React.Dispatch<SetStateAction<Date | null>>;
};

const ymd = (date: Date | null): string => {
  if (!date) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const parseYmd = (value: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};

const dateFieldStyle: React.CSSProperties = {
  border: "none",
  background: "transparent",
  fontSize: 14,
  color: historyColors.ink,
  width: "100%",
  minWidth: 0,
  minHeight: 44,
  outline: "none",
  fontFamily: "inherit",
};

const FilterModalWeb: React.FC<FilterModalProps> = ({
  isModalVisible,
  toggleModal,
  filterName,
  setFilterName,
  filterGender,
  setFilterGender,
  fromDate,
  setFromDate,
  toDate,
  setToDate,
}) => {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const centered = width >= DIALOG_CENTERED_MIN_WIDTH;
  const activeCount = countActiveFilters({ name: filterName, gender: filterGender, fromDate, toDate });

  React.useEffect(() => {
    if (!isModalVisible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") toggleModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isModalVisible, toggleModal]);

  const onFromChange = (value: string) => {
    const next = parseYmd(value);
    setFromDate(next);
    if (next && toDate && next > toDate) setToDate(null);
  };

  const onToChange = (value: string) => {
    if (!fromDate) return;
    const next = parseYmd(value);
    if (next && next < fromDate) return;
    setToDate(next);
  };

  if (!isModalVisible) return null;

  return createPortal(
    (
      <View style={[styles.overlay, centered ? styles.overlayCentered : styles.overlaySheet]}>
        {/* The dimmed area: a tap closes the dialog. Not a tab stop (the Close button and Escape are). */}
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={toggleModal} />
        <View
          accessibilityRole="none"
          style={[styles.sheet, centered ? styles.sheetCentered : styles.sheetBottom]}
        >
          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <HText accessibilityRole="header" style={{ fontSize: 20, fontWeight: "700", color: historyColors.navy }}>
                {t("Fs_Filter")}
              </HText>
              <HText style={{ fontSize: 13.5, color: historyColors.muted, lineHeight: 20 }}>
                {activeCount > 0
                  ? t("historyFiltersActive", { number: activeCount, defaultValue: "{{number}} filter(s) applied" })
                  : t("historyFilterHint", { defaultValue: "Narrow the list by name, date or gender." })}
              </HText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Fs_Close")}
              onPress={toggleModal}
              hitSlop={8}
              style={(state) => [styles.closeButton, state.pressed ? { opacity: 0.7 } : null]}
            >
              <Ionicons name="close" size={20} color={historyColors.body} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
          >
            <Section icon="person-outline" label={t("Is_Name")}>
              <View style={[styles.field, filterName ? styles.fieldActive : null]}>
                <Ionicons name="search-outline" size={17} color={historyColors.muted} />
                <TextInput
                  value={filterName}
                  onChangeText={setFilterName}
                  placeholder={t("enterName")}
                  placeholderTextColor={historyColors.faint}
                  accessibilityLabel={t("Is_Name")}
                  style={[styles.nameInput, noOutline]}
                />
                {filterName ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("historyClearSearch", { defaultValue: "Clear search" })}
                    hitSlop={8}
                    onPress={() => setFilterName("")}
                  >
                    <Ionicons name="close-circle" size={18} color={historyColors.faint} />
                  </Pressable>
                ) : null}
              </View>
            </Section>

            <Section icon="calendar-outline" label={t("Fs_Date")}>
              <View style={styles.dateRow}>
                <View style={[styles.field, styles.dateField, fromDate ? styles.fieldActive : null]}>
                  <Ionicons name="calendar-outline" size={17} color={historyColors.muted} />
                  {React.createElement("input", {
                    type: "date",
                    value: ymd(fromDate),
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                      onFromChange(event.target.value),
                    style: dateFieldStyle,
                    "aria-label": t("Fs_From"),
                  })}
                </View>
                <View
                  style={[
                    styles.field,
                    styles.dateField,
                    toDate ? styles.fieldActive : null,
                    !fromDate ? styles.fieldDisabled : null,
                  ]}
                >
                  <Ionicons name="calendar-outline" size={17} color={historyColors.muted} />
                  {React.createElement("input", {
                    type: "date",
                    value: ymd(toDate),
                    min: ymd(fromDate) || undefined,
                    disabled: !fromDate,
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                      onToChange(event.target.value),
                    style: {
                      ...dateFieldStyle,
                      cursor: fromDate ? "pointer" : "not-allowed",
                    },
                    "aria-label": t("Fs_To"),
                    title: fromDate
                      ? undefined
                      : t("historySelectFromFirst", { defaultValue: "Select From Date First" }),
                  })}
                </View>
              </View>
              {!fromDate ? (
                <HText style={{ fontSize: 12.5, color: historyColors.muted }}>
                  {t("historySelectFromFirst", { defaultValue: "Select From Date First" })}
                </HText>
              ) : null}
            </Section>

            <Section icon="male-female-outline" label={t("gender")}>
              <View style={styles.genderRow}>
                {(["male", "female"] as const).map((option) => {
                  const selected = filterGender === option;
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={t(option)}
                      // Choosing the selected option again clears it (the filter is then off).
                      onPress={() => setFilterGender(selected ? "" : option)}
                      style={(state) => [
                        styles.genderOption,
                        selected ? styles.genderOptionSelected : null,
                        state.pressed ? { opacity: 0.85 } : null,
                      ]}
                    >
                      <Ionicons
                        name={selected ? "checkmark-circle" : "ellipse-outline"}
                        size={18}
                        color={selected ? historyColors.brand : historyColors.faint}
                      />
                      <HText
                        style={{
                          fontSize: 14.5,
                          fontWeight: selected ? "600" : "400",
                          color: selected ? historyColors.navy : historyColors.body,
                        }}
                      >
                        {t(option)}
                      </HText>
                    </Pressable>
                  );
                })}
              </View>
            </Section>
          </ScrollView>

          <View style={styles.footer}>
            <ActionButton
              grow
              variant="secondary"
              label={t("Fs_ClearAll")}
              disabled={activeCount === 0}
              onPress={() => {
                setFilterName("");
                setFilterGender("");
                setFromDate(null);
                setToDate(null);
              }}
            />
            <ActionButton grow label={t("Fs_ShowResults")} onPress={toggleModal} />
          </View>
        </View>
      </View>
    ),
    document.body
  );
};

const styles = StyleSheet.create({
  overlay: {
    // The overlay is portaled to document.body, so fixed positioning keeps it viewport-bound.
    // react-native-web passes `fixed` through as CSS; React Native's ViewStyle["position"] does not list it (this file is web-only).
    position: "fixed" as unknown as ViewStyle["position"],
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: historyColors.overlay,
    alignItems: "center",
    zIndex: 100000,
  },
  overlayCentered: {
    justifyContent: "center",
    padding: 24,
  },
  // A phone-sized window: the dialog is a sheet pinned to the bottom edge, full width.
  overlaySheet: {
    justifyContent: "flex-end",
    padding: 0,
  },
  sheet: {
    width: "100%",
    backgroundColor: historyColors.surface,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 20,
    gap: 14,
    zIndex: 1,
  },
  sheetCentered: {
    maxWidth: 520,
    maxHeight: "100%",
    borderRadius: historyRadius.sheet,
  },
  sheetBottom: {
    maxHeight: "92%",
    borderTopLeftRadius: historyRadius.sheet,
    borderTopRightRadius: historyRadius.sheet,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: historyColors.fill,
  },
  body: {
    flexGrow: 0,
    flexShrink: 1,
  },
  bodyContent: {
    gap: 12,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 12,
    borderRadius: historyRadius.control,
    borderWidth: 1,
    borderColor: historyColors.border,
    backgroundColor: historyColors.surface,
    overflow: "hidden",
  },
  fieldActive: {
    borderColor: historyColors.brand,
  },
  fieldDisabled: {
    opacity: 0.55,
  },
  nameInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: historyFontFamily,
    color: historyColors.ink,
  },
  dateRow: {
    flexDirection: "row",
    gap: 10,
  },
  dateField: {
    flex: 1,
    minWidth: 0,
  },
  genderRow: {
    flexDirection: "row",
    gap: 10,
  },
  genderOption: {
    flex: 1,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: historyRadius.control,
    borderWidth: 1,
    borderColor: historyColors.border,
    backgroundColor: historyColors.surface,
  },
  genderOptionSelected: {
    borderColor: historyColors.brand,
    backgroundColor: historyColors.tint,
  },
});

export default FilterModalWeb;
