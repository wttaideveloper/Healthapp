import {
  Image,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import React, { SetStateAction } from "react";
import { createPortal } from "react-dom";
import Button from "./Button";
import { icons } from "./images";
import Font from "./CustomisedFont";
import CheckBox from "./checkbox";
import { useTranslation } from "react-i18next";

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
  color: "#8d929d",
  width: "100%",
  minWidth: 0,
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
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={toggleModal} />
        <View style={styles.sheet}>
          <ScrollView
            style={styles.modalContent}
            contentContainerStyle={styles.modalContentContainer}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.header}>
              <Font
                text="Fs_Filter"
                style={{ fontWeight: 700, fontSize: 20, color: "#262F40" }}
              />
              <TouchableOpacity onPress={toggleModal} style={styles.closeRow}>
                <Font
                  text="Fs_Close"
                  style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
                />
                <Image source={icons.close} style={{ width: 25, height: 25 }} />
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <Font
                text="Is_Name"
                style={{ color: "#8d929d", fontSize: 12, fontWeight: 500 }}
              />
              <View style={styles.pill}>
                <TextInput
                  value={filterName}
                  onChangeText={setFilterName}
                  placeholder={t("enterName")}
                  placeholderTextColor="#8d929d"
                  style={styles.nameInput}
                />
              </View>
            </View>

            <View style={styles.card}>
              <Font
                text="Fs_Date"
                style={{ color: "#8d929d", fontSize: 12, fontWeight: 500 }}
              />
              <View style={styles.dateRow}>
                <View style={styles.datePill}>
                  <Image source={icons.calendar} style={{ width: 15, height: 16 }} />
                  {React.createElement("input", {
                    type: "date",
                    value: ymd(fromDate),
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                      onFromChange(event.target.value),
                    style: dateFieldStyle,
                    "aria-label": t("Fs_From"),
                  })}
                </View>
                <View style={[styles.datePill, !fromDate ? styles.datePillDisabled : null]}>
                  <Image source={icons.calendar} style={{ width: 15, height: 16 }} />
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
                    title: fromDate ? undefined : "Select From Date First",
                  })}
                </View>
              </View>
            </View>

            <View style={styles.card}>
              <Font
                text="gender"
                style={{ color: "#8d929d", fontSize: 12, fontWeight: 500 }}
              />
              <View style={styles.genderRow}>
                <CheckBox
                  value={filterGender === "male"}
                  setValue={() => setFilterGender("male")}
                />
                <Font text="male" style={{ color: "#262F40", fontSize: 12 }} />
              </View>
              <View style={styles.genderRow}>
                <CheckBox
                  value={filterGender === "female"}
                  setValue={() => setFilterGender("female")}
                />
                <Font text="female" style={{ color: "#262F40", fontSize: 12 }} />
              </View>
            </View>
          </ScrollView>
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={() => {
                setFilterName("");
                setFilterGender("");
                setFromDate(null);
                setToDate(null);
              }}
              style={styles.clearRow}
            >
              <Font
                text="Fs_ClearAll"
                style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
              />
            </TouchableOpacity>
            <Button title="Fs_ShowResults" style={{ padding: 10 }} onPress={toggleModal} />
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
    position: "fixed" as any,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(15, 23, 42, 0.35)",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 100000,
    paddingTop: 24,
    paddingLeft: 24,
    paddingRight: 24,
    paddingBottom: 88,
  },
  sheet: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "100%",
    backgroundColor: "white",
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 20,
    zIndex: 1,
  },
  modalContent: {
    backgroundColor: "white",
    flexGrow: 0,
    flexShrink: 1,
  },
  modalContentContainer: {
    paddingBottom: 8,
  },
  footer: {
    paddingTop: 8,
    gap: 8,
  },
  header: {
    marginTop: 12,
    marginBottom: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  closeRow: {
    flexDirection: "row",
    gap: 4,
    justifyContent: "center",
    alignItems: "center",
  },
  card: {
    flexDirection: "column",
    gap: 10,
    backgroundColor: "#F4F6F9",
    padding: 12,
    borderRadius: 24,
    marginVertical: 6,
  },
  pill: {
    backgroundColor: "#E2E7F0",
    borderRadius: 40,
    borderWidth: 1,
    borderColor: "#DFE9F0",
    padding: 10,
  },
  nameInput: {
    outlineWidth: 0,
    // RN's TextStyle omits the browser-only `none` value, although RN Web supports it.
    outlineStyle: "none" as any,
  } as any,
  dateRow: {
    flexDirection: "row",
    justifyContent: "center",
    width: "100%",
    gap: 10,
  },
  datePill: {
    backgroundColor: "#E2E7F0",
    borderRadius: 40,
    borderWidth: 1,
    borderColor: "#DFE9F0",
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    overflow: "hidden",
  },
  datePillDisabled: {
    opacity: 0.55,
  },
  genderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 5,
  },
  clearRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingVertical: 8,
    minHeight: 36,
  },
});

export default FilterModalWeb;
