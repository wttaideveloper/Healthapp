import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import React, { SetStateAction } from "react";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { DialogSheet } from "./history/HistoryDialogs";
import { ActionButton, FilterSection as Section, HText } from "./history/historyPrimitives";
import { historyColors, historyFontFamily, historyRadius, noOutline } from "./history/historyTheme";
import { countActiveFilters } from "./history/reportDisplay";
import { notify } from "./utils/notify";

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

/** A date field that opens the platform date picker. */
const DateField: React.FC<{
  label: string;
  value: Date | null;
  placeholder: string;
  disabled?: boolean;
  onPress: () => void;
}> = ({ label, value, placeholder, disabled, onPress }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={`${label}: ${value ? value.toDateString() : placeholder}`}
    onPress={onPress}
    style={(state) => ({
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: 46,
      paddingHorizontal: 12,
      borderRadius: historyRadius.control,
      borderWidth: 1,
      borderColor: value ? historyColors.brand : historyColors.border,
      backgroundColor: historyColors.surface,
      opacity: disabled ? 0.55 : state.pressed ? 0.85 : 1,
    })}
  >
    <Ionicons name="calendar-outline" size={17} color={value ? historyColors.brand : historyColors.muted} />
    <HText
      numberOfLines={1}
      style={{ flexShrink: 1, fontSize: 14, color: value ? historyColors.ink : historyColors.faint }}
    >
      {value ? value.toDateString() : placeholder}
    </HText>
  </Pressable>
);

const FilterModal: React.FC<FilterModalProps> = ({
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
  const [showFromPicker, setShowFromPicker] = React.useState(false);
  const [showToPicker, setShowToPicker] = React.useState(false);
  const { t } = useTranslation();
  const activeCount = countActiveFilters({ name: filterName, gender: filterGender, fromDate, toDate });

  return (
    <DialogSheet
      visible={isModalVisible}
      onClose={toggleModal}
      title={t("Fs_Filter")}
      subtitle={
        activeCount > 0
          ? t("historyFiltersActive", { number: activeCount, defaultValue: "{{number}} filter(s) applied" })
          : t("historyFilterHint", { defaultValue: "Narrow the list by name, date or gender." })
      }
    >
      <ScrollView
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 12 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        showsVerticalScrollIndicator={false}
      >
        <Section icon="person-outline" label={t("Is_Name")}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              minHeight: 46,
              paddingHorizontal: 12,
              borderRadius: historyRadius.control,
              borderWidth: 1,
              borderColor: filterName ? historyColors.brand : historyColors.border,
              backgroundColor: historyColors.surface,
            }}
          >
            <Ionicons name="search-outline" size={17} color={historyColors.muted} />
            <TextInput
              value={filterName}
              onChangeText={(val) => setFilterName(val)}
              placeholder={t("enterName")}
              placeholderTextColor={historyColors.faint}
              accessibilityLabel={t("Is_Name")}
              style={[styles.input, noOutline]}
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
          <View style={{ flexDirection: "row", gap: 10 }}>
            <DateField
              label={t("Fs_From")}
              value={fromDate}
              placeholder={t("Fs_From")}
              onPress={() => setShowFromPicker(true)}
            />
            <DateField
              label={t("Fs_To")}
              value={toDate}
              placeholder={t("Fs_To")}
              disabled={!fromDate}
              onPress={() => {
                if (!fromDate) {
                  notify(t("historySelectFromFirst", { defaultValue: "Select From Date First" }));
                  return;
                }
                setShowToPicker(true);
              }}
            />
          </View>
          {showFromPicker && (
            <DateTimePicker
              value={fromDate || new Date()}
              mode="date"
              display={Platform.OS === "ios" ? "spinner" : "calendar"}
              onChange={(_, date) => {
                setShowFromPicker(false);
                if (date) {
                  setFromDate(date);
                  if (toDate && date > toDate) {
                    setToDate(null); // Reset "To Date" if it's before "From Date"
                  }
                }
              }}
            />
          )}
          {showToPicker && (
            <DateTimePicker
              value={toDate || (fromDate ? fromDate : new Date())}
              mode="date"
              display={Platform.OS === "ios" ? "spinner" : "calendar"}
              minimumDate={fromDate || new Date()} // Prevents selecting a date before "From Date"
              onChange={(_, date) => {
                setShowToPicker(false);
                if (date) setToDate(date);
              }}
            />
          )}
        </Section>

        <Section icon="male-female-outline" label={t("gender")}>
          <View style={{ flexDirection: "row", gap: 10 }}>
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
                  style={(state) => ({
                    flex: 1,
                    minHeight: 46,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    borderRadius: historyRadius.control,
                    borderWidth: 1,
                    borderColor: selected ? historyColors.brand : historyColors.border,
                    backgroundColor: selected ? historyColors.tint : historyColors.surface,
                    opacity: state.pressed ? 0.85 : 1,
                  })}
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

      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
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
    </DialogSheet>
  );
};

const styles = StyleSheet.create({
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: historyFontFamily,
    color: historyColors.ink,
  },
});

export default FilterModal;
