import React, { useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Image,
  ScrollView,
  TouchableOpacity,
  Alert,
  BackHandler,
} from "react-native";
import Font from "../components/CustomisedFont";
import { icons } from "../components/images";
import Modal from "react-native-modal";
import { LinearGradient } from "expo-linear-gradient";
import Button from "../components/Button";
import { DrawerScreenProps } from "@react-navigation/drawer";
import { DrawerParamList, StackParamList } from "../navigation/DrawerNavigator";
import { StackNavigationProp } from "@react-navigation/stack";
import {
  RouteProp,
  useFocusEffect,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { deleteReportsFromGroup, getReportsByGroup } from "../components/utils/reportService";
import FilterModal from "../components/filterModal";
import { HealthReport } from "../components/utils/types";
import CheckBox from "../components/checkbox";
import { useTranslation } from "react-i18next";
import { useDiscardDraftWhenRouteRemoved, useRouteDraft } from "../components/utils/screenDraft";
import { flipIcon, forwardIcon } from "../components/utils/rtl";
import { isReportStorageError } from "../components/utils/historyStorage";
import { notify } from "../components/utils/notify";
import { useAuth } from "../context/authContext";

const localDateKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const dummyArray = [
  {
    name: "John David",
    gender: "Male",
    age: "27",
    height: "174 cm",
    weight: "80.0 kg",
    date: "13/02/2025",
    healthAge: 22,
  },
  {
    name: "John David",
    gender: "Male",
    age: "27",
    height: "174 cm",
    weight: "80.0 kg",
    date: "13/02/2025",
    healthAge: 22,
  },
  {
    name: "John David",
    gender: "Male",
    age: "27",
    height: "174 cm",
    weight: "80.0 kg",
    date: "13/02/2025",
    healthAge: 22,
  },
  {
    name: "John David",
    gender: "Male",
    age: "27",
    height: "174 cm",
    weight: "80.0 kg",
    date: "13/02/2025",
    healthAge: 22,
  },
  {
    name: "John David",
    gender: "Male",
    age: "27",
    height: "174 cm",
    weight: "80.0 kg",
    date: "13/02/2025",
    healthAge: 22,
  },
  {
    name: "John David",
    gender: "Male",
    age: "27",
    height: "174 cm",
    weight: "80.0 kg",
    date: "13/02/2025",
    healthAge: 22,
  },
];

const dummyArray2 = [
  { name: "Albany medical camp", date: "13/02/2025", reports: "22" },
  { name: "Albany medical camp", date: "13/02/2025", reports: "22" },
  { name: "Albany medical camp", date: "13/02/2025", reports: "22" },
  { name: "Albany medical camp", date: "13/02/2025", reports: "22" },
  { name: "Albany medical camp", date: "13/02/2025", reports: "22" },
  { name: "Albany medical camp", date: "13/02/2025", reports: "22" },
  { name: "Albany medical camp", date: "13/02/2025", reports: "22" },
  { name: "Albany medical camp", date: "13/02/2025", reports: "22" },
];
// type GroupDetailsScreenProps = {navigation: DrawerScreenProps<DrawerParamList, "GroupDetailsScreen">}
type NavigationProps = StackNavigationProp<
  StackParamList,
  "GroupDetailsScreen"
>;
// Shared empty selection (never mutated: selections are always replaced).
const NO_IDS: string[] = [];

// A report as getReportsByGroup returns it (the stored row: id, date, the JSON strings report_data and answers, ...).
type GroupReport = Awaited<ReturnType<typeof getReportsByGroup>>[number];

// The screen takes no props (it reads navigation and route through hooks); NavigationProps types that navigation object, it is not
// the component's props.
const GroupDetailsScreen: React.FC = () => {
  const { t } = useTranslation();
  const route = useRoute<RouteProp<StackParamList, "GroupDetailsScreen">>();
  const groupId = route.params.groupId;
  const [reportsArray, setReportsArray] = React.useState<GroupReport[]>([]);
  // "loading" until a read finishes; "ready" only for data read for the CURRENT account;
  // "error" when the read failed. A failed read never leaves the previous list on screen.
  // "unavailable": this account may not open this group. "groups-unavailable": groups cannot be
  // read on this device right now (the local database is still being prepared); nothing was deleted.
  const [groupStatus, setGroupStatus] = React.useState<
    "loading" | "ready" | "error" | "unavailable" | "groups-unavailable"
  >("loading");
  const { user } = useAuth();
  const ownerKey = user?.id ?? "guest";
  const ownerKeyRef = React.useRef(ownerKey);
  ownerKeyRef.current = ownerKey;
  // Bumped on every new read and on every account change; a read only applies its result if it is
  // still the latest, so a slow read for another account or an older filter cannot repaint.
  const readGenerationRef = React.useRef(0);
  // Search, filters and selection live in this route's draft, not component state, so resizing
  // the window across the desktop/mobile breakpoint (which remounts the screen) keeps them.
  const draftKey = route.key;
  const [filterName, setFilterName] = useRouteDraft(draftKey, "filterName", "");
  const [filterGender, setFilterGender] = useRouteDraft(draftKey, "filterGender", "");
  const [fromDate, setFromDate] = useRouteDraft<Date | null>(draftKey, "fromDate", null);
  const [toDate, setToDate] = useRouteDraft<Date | null>(draftKey, "toDate", null);

const [isModalVisible, setModalVisible] = React.useState(false);
    const toggleModal = () => {
    setModalVisible(!isModalVisible);
  };
  let filters = {
    name: filterName,
    fromDate: fromDate ? localDateKey(fromDate) : undefined,
    toDate: toDate ? localDateKey(toDate) : undefined,
    gender: filterGender,
  };

  
  const getReportsOfAGroup = async () => {
    const generation = ++readGenerationRef.current;
    const startedFor = ownerKeyRef.current;
    try {
      const res = await getReportsByGroup(groupId, filters);
      // Superseded (a newer read started, or the account changed): these results are not for now.
      if (generation !== readGenerationRef.current || startedFor !== ownerKeyRef.current) return;

      setReportsArray(res);
      setGroupStatus("ready");
    } catch (error) {
      if (generation !== readGenerationRef.current || startedFor !== ownerKeyRef.current) return;
      console.warn("Failed to load the group's reports:", error);
      // A failed read must NOT keep showing what was loaded before: that data may belong to another
      // account (or to a group this account can no longer open). Clear it and say what happened.
      setReportsArray([]);
      setSelectedReportIds([]);
      setGroupStatus(
        isReportStorageError(error) && error.code === "not-allowed"
          ? "unavailable"
          : isReportStorageError(error) && error.code === "migration-failed"
          ? "groups-unavailable"
          : "error"
      );
    }
  };

  // A different account (or sign-out / sign-in) is now the owner: drop the previous account's
  // reports from memory IMMEDIATELY, before anything new has loaded, then read again. Whether this
  // account may open the group is decided by the storage layer (a group of another account is refused).
  const lastOwnerKeyRef = React.useRef(ownerKey);
  React.useEffect(() => {
    if (lastOwnerKeyRef.current === ownerKey) return;
    lastOwnerKeyRef.current = ownerKey;
    readGenerationRef.current += 1; // anything still in flight is for the previous account
    setReportsArray([]);
    setSelectedReportIds([]);
    setIsSelectAll(false);
    setGroupStatus("loading");
    getReportsOfAGroup();
  }, [ownerKey]);
  // React.useEffect(() => {
  //   getReportsOfAGroup();
  // }, [groupId, filterName, filterGender, fromDate, toDate]);

  useFocusEffect(
    useCallback(() => {
      getReportsOfAGroup();
    }, [groupId, filterName, filterGender, fromDate, toDate])
  );
  // Returning to the group starts with "select all" off; the first focus after mounting keeps it,
  // so a remount caused by resizing the window does not undo the user's selection.
  const firstFocusAfterMountRef = React.useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocusAfterMountRef.current) {
        firstFocusAfterMountRef.current = false;
        return;
      }
      setIsSelectAll(false);
    }, [])
  );

  const navigation = useNavigation<NavigationProps>();
  useDiscardDraftWhenRouteRemoved(navigation, draftKey);
    // const [reports, setReports] = React.useState<HealthReport[]>([]);
  const [searchText, setSearchText] = useRouteDraft(draftKey, "searchText", "");
  const [isSelectAll, setIsSelectAll] = useRouteDraft(draftKey, "isSelectAll", false);
    const [selectedReportIds, setSelectedReportIds] = useRouteDraft<string[]>(
      draftKey,
      "selectedReportIds",
      NO_IDS
    );
      const [selectedReportId, setSelectedReportId] = React.useState("");
  const [filterModalVisible, setFilterModalVisible] = useRouteDraft(draftKey, "filterModalVisible", false);
  const [isDeletePressed, setIsDeletePressed] = useRouteDraft(draftKey, "isDeletePressed", false);
    const handleSelectAllToggle = (reports: { id: string }[]) => {
    setSelectedReportIds(reports.map((report) => report.id));
  };

    const handleCheckboxToggle = (reportId: string) => {
    setSelectedReportIds((prevSelected) => {
      if (prevSelected.includes(reportId)) {
        return prevSelected.filter((id) => id !== reportId);
      } else {
        return [...prevSelected, reportId];
      }
    });
  };

    // Removes reports from the group (only this account's own reports, from this account's own
    // group; anything else is refused by the storage layer). The list is then re-read, so the screen
    // shows what is actually stored rather than what was hoped for.
    const removeFromGroup = async (ids: string[]) => {
      try {
        await deleteReportsFromGroup(groupId, ids);
      } catch (error) {
        console.error("Failed to remove the reports from the group:", error);
        notify(
          t("errorTitle"),
          isReportStorageError(error) && error.code === "migration-failed"
            ? t("historyGroupsUnavailable", {
                defaultValue:
                  "Groups are temporarily unavailable on this device. Your reports and groups have not been deleted.",
              })
            : t("historyGroupFailed", {
                defaultValue: "The group could not be updated. Nothing was deleted. Please try again.",
              })
        );
      } finally {
        setSelectedReportIds([]);
        setIsSelectAll(false);
        getReportsOfAGroup();
      }
    };
    const deleteItemByArrayOfId = (ArrayId: any) => {
      removeFromGroup(ArrayId);
    };
    const deleteItemById = (id: any) => {
      removeFromGroup([id]);
    };
    const isSelected = (reportId: string) => selectedReportIds.includes(reportId);

        React.useEffect(() => {
          const backAction = () => {
            navigation.goBack()
          //   Alert.alert(t("exitApp"), t("appExitConfirmation"), [
          //     {
          //       text: t("Hs_Cancel"),
          //       onPress: () => null,
          //       style: "cancel",
          //     },
          //     {
          //       text: t("Fs_Close"),
          //       onPress: () => BackHandler.exitApp(),
          //     },
          //   ]);
            return true; // Prevent default behavior (going back)
          };
      
          const backHandler = BackHandler.addEventListener(
            "hardwareBackPress",
            backAction
          );
      
          return () => backHandler.remove(); // Cleanup
        }, []);

  return (
    <View style={styles.container}>
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
      >
        <Image source={icons.Arrow} style={[{ width: 10, height: 16 }, flipIcon()]}></Image>
        <Font
          text="back"
          style={{ color: "#0C9FD5", fontWeight: 500, fontSize: 16 }}
        ></Font>
      </TouchableOpacity>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "center",
          width: "100%",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            width: "100%",
            justifyContent: "flex-end",
            marginVertical: 20,
          }}
        >
          {/* <View
            style={{
              width: "60%",
              borderWidth: 1,
              borderColor: "#dfe9f0",
              backgroundColor: "#f4f6f9",
              borderRadius: 99999,
              flexDirection: "row",
              alignItems: "center",
              padding: 5,
            }}
          >
            <LinearGradient
              colors={["#1195CD", "#2B5EA2"]}
              style={{
                padding: 10,
                borderRadius: 99999,
                backgroundColor: "#1195CD",
              }}
            >
              <Image
                source={icons.search}
                style={{ width: 14, height: 14 }}
              ></Image>
            </LinearGradient>
            <TextInput
              value={searchText}
              placeholder={t("Hs_Search")}
              placeholderTextColor={"#b2b2b2"}
              onChangeText={(val) => setSearchText(val)}
              style={{ padding: 10 }}
            />
          </View> */}
          <TouchableOpacity
            onPress={() => setFilterModalVisible(true)}
            style={{
              width: "30%",
              borderWidth: 1,
              borderColor: "#dfe9f0",
              backgroundColor: "white",
              borderRadius: 99999,
              flexDirection: "row",
              alignItems: "center",
              padding: 5,
            }}
          >
            <LinearGradient
              colors={["#1195CD", "#2B5EA2"]}
              style={{
                padding: 10,
                borderRadius: 99999,
                backgroundColor: "#1195CD",
              }}
            >
              <Image
                source={icons.filter}
                style={{ width: 14, height: 14 }}
              ></Image>
            </LinearGradient>

            <View style={{ padding: 10 }}>
              <Font text="Hs_Filter" style={{ color: "#262F40" }}></Font>
            </View>
          </TouchableOpacity>
        </View>
      </View>
      <View
        style={{
          width: "100%",
          borderWidth: 1,
          borderColor: "#F4F6F9",
          marginVertical: 10,
        }}
      ></View>
      {isSelectAll ? (
        <>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <TouchableOpacity
              onPress={() => {
                setIsSelectAll(false);
                setSelectedReportIds([]);
              }}
            >
              <Font
                text={`Hs_Cancel`}
                style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
              ></Font>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {handleSelectAllToggle(reportsArray);
              }}
            >
              <Font
                text={`Hs_SelectAll`}
                style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
              ></Font>
            </TouchableOpacity>
          </View>
        </>
      ) : (
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Font
            text={`Total ${reportsArray.length} reports`}
            style={{ fontSize: 11, color: "#92979f" }}
          ></Font>
          <TouchableOpacity onPress={() => setIsSelectAll(true)}>
            <Font
              text={`Select`}
              style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
            ></Font>
          </TouchableOpacity>
        </View>
      )}
      <ScrollView>
        <View style={{ flexDirection: "column", justifyContent: "center" }}>
          {groupStatus === "error" || groupStatus === "unavailable" || groupStatus === "groups-unavailable" ? (
            // A failed read is NOT an empty group, and nothing from an earlier read is shown.
            <View style={{ alignItems: "center", paddingVertical: 40, gap: 12 }}>
              <Text style={{ color: "#262F40", fontSize: 16, fontWeight: "600", textAlign: "center" }}>
                {groupStatus === "unavailable"
                  ? t("historyGroupUnavailable", {
                      defaultValue: "This group is not available to the account you are signed in with.",
                    })
                  : groupStatus === "groups-unavailable"
                  ? t("historyGroupsUnavailable", {
                      defaultValue:
                        "Groups are temporarily unavailable on this device. Your reports and groups have not been deleted.",
                    })
                  : t("historyGroupLoadFailed", {
                      defaultValue: "This group could not be loaded right now. Nothing has been deleted.",
                    })}
              </Text>
              <TouchableOpacity
                onPress={() => (groupStatus === "unavailable" ? navigation.goBack() : getReportsOfAGroup())}
                style={{ padding: 10 }}
              >
                <Text style={{ color: "#0B9FD4", fontWeight: "bold" }}>
                  {groupStatus === "unavailable" ? t("back") : t("retryLabel")}
                </Text>
              </TouchableOpacity>
            </View>
          ) : groupStatus === "loading" && reportsArray.length === 0 ? (
            <Text style={{ color: "#92979f", textAlign: "center", paddingVertical: 40 }}>{t("loading")}</Text>
          ) : null}
          {reportsArray.map((val, index) => {
            const reportDetails = JSON.parse(val.report_data);
            const answersArray = JSON.parse(val.answers);
            return (
              <TouchableOpacity
              onPress={() =>
                        isSelectAll ? handleCheckboxToggle(val.id) : null
                      }
                key={index}
                style={{
                  borderWidth: 1,
                  borderColor: isSelected(val.id) ? "#284374" : "#F2F5F9",
                        backgroundColor: isSelected(val.id)
                          ? "#dfe9f0"
                          : "white",
                  borderRadius: 20,
                  padding: 10,
                  marginVertical: 10,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                  }}
                >
                  <Font
                    text={reportDetails.name}
                    style={{
                      color: "#274273",
                      fontWeight: 700,
                      fontSize: 16,
                    }}
                  ></Font>
                <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <Font
                            text={val.date}
                            style={{
                              color: "#92979f",
                              fontWeight: 400,
                              fontSize: 11,
                            }}
                          ></Font>
                          {isSelectAll && (
                            <CheckBox
                              value={isSelected(val.id)}
                              setValue={() => handleCheckboxToggle(val.id)}
                            ></CheckBox>
                          )}
                        </View>
                </View>
                <View
                  style={{
                    backgroundColor: "#EFF4F780",
                    borderRadius: 20,
                    padding: 5,
                    marginVertical: 10,
                    alignSelf: "flex-start",
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 20,
                    }}
                  >
                    <Font
                      text={reportDetails.gender}
                      style={{
                        color: "#274273",
                        fontWeight: 500,
                        fontSize: 11,
                      }}
                    ></Font>
                    <Font
                      text={reportDetails.age}
                      style={{
                        color: "#274273",
                        fontWeight: 500,
                        fontSize: 11,
                      }}
                    ></Font>
                    <Font
                      text={reportDetails.height}
                      style={{
                        color: "#274273",
                        fontWeight: 500,
                        fontSize: 11,
                      }}
                    ></Font>
                    <Font
                      text={reportDetails.weight}
                      style={{
                        color: "#274273",
                        fontWeight: 500,
                        fontSize: 11,
                      }}
                    ></Font>
                  </View>
                </View>

                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    gap: 20,
                  }}
                >
                  <View
                    style={{ flexDirection: "row", justifyContent: "center" }}
                  >
                    <Font
                      text="Rs_HealthAge"
                      style={{
                        color: "#274273",
                        fontWeight: 700,
                        fontSize: 12,
                      }}
                    ></Font>
                    <Font
                      text={` : ${reportDetails.healthAge}`}
                      style={{
                        color: "#274273",
                        fontWeight: 700,
                        fontSize: 12,
                      }}
                    ></Font>
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      navigation.navigate("ReportScreen", {
                        age: reportDetails.age,
                        answers: answersArray,
                        reportId: val.id,
                        reportDate: val.date,
                        reportData: {
                          name: reportDetails.name,
                          height: reportDetails.height,
                          age: reportDetails.age,
                          gender: reportDetails.gender,
                          weight: reportDetails.weight,
                          bloodGlucose: reportDetails.bloodGlucose,
                          bloodGlucoseFasting: reportDetails?.bloodGlucoseFasting,
                          bloodGlucosePostMeal: reportDetails?.bloodGlucosePostMeal,
                          bloodPressure: reportDetails.bloodPressure,
                          fasting: reportDetails.fasting,
                          bloodPressureSys: reportDetails?.bloodPressureSys,
                          bloodPressureDia: reportDetails?.bloodPressureDia,
                          bloodGlucose_mg: reportDetails?.bloodGlucose_mg,
                          bloodGlucose_mmol: reportDetails?.bloodGlucose_mmol,
                          blood_glucose_mmol_points:
                            reportDetails?.blood_glucose_mmol_points,
                          selectedGlucoseUnit:
                            reportDetails?.selectedGlucoseUnit,
                          healthAge: reportDetails.healthAge,
                          potentialAge: reportDetails.potentialAge,
                          selectedHeightUnit: reportDetails.selectedHeightUnit,
                          selectedWeightUnit: reportDetails.selectedWeightUnit,
                          weightValue: reportDetails.weightValue,
                          heightValue: reportDetails.heightValue,
                        },
                      })
                    }
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <Font
                      text="Hs_View"
                      style={{
                        color: "#0B9FD4",
                        fontWeight: 500,
                        fontSize: 13,
                      }}
                    ></Font>
                    <Image
                      source={icons.Arrow}
                      style={{
                        width: 10,
                        height: 16,
                        ...forwardIcon(),
                      }}
                    ></Image>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
        <FilterModal
          isModalVisible={filterModalVisible}
          toggleModal={() => setFilterModalVisible(!filterModalVisible)}
          filterName={filterName}
          setFilterName={setFilterName}
          filterGender={filterGender}
          setFilterGender={setFilterGender}
          fromDate={fromDate}
          setFromDate={setFromDate}
          toDate={toDate}
          setToDate={setToDate}
        ></FilterModal>
      </ScrollView>

<Modal
        isVisible={isModalVisible}
        onBackdropPress={toggleModal}
        // Android Back and web Escape close the sheet; react-native-modal ignores both without this.
        onBackButtonPress={toggleModal}
        onSwipeComplete={toggleModal}
        swipeDirection="down"
        style={styles.modal}
      >
        <View style={styles.modalContent}>
          <Font
            text={"Hs_Options"}
            style={{ color: "#274273", fontSize: 18, fontWeight: 700 }}
          ></Font>
          <View
            style={{
              width: "100%",
              borderWidth: 1,
              borderColor: "#F4F6F9",
              marginVertical: 10,
            }}
          ></View>

          
              <View
                style={{
                  flexDirection: "column",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <Image
                  source={icons.deleteModal}
                  style={{ width: 180, height: 120 }}
                ></Image>
                <Font
                  text="Hs_Confirmation"
                  style={{
                    textAlign: "center",
                    color: "#262F40",
                    fontSize: 18,
                    fontWeight: 500,
                  }}
                ></Font>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: 10,
                  marginVertical: 20,
                }}
              >
                <Button
                  type="cancel"
                  title="Hs_Cancel"
                  style={{ padding: 10 }}
                  onPress={() => {
                    setIsDeletePressed(false);
                    toggleModal();
                  }}
                ></Button>
                <Button
                  type="delete"
                  title="Hs_Delete"
                  style={{ padding: 10 }}
                  onPress={() => {
                    if (isSelectAll) {
                      
                        deleteItemByArrayOfId(selectedReportIds);
                        setIsDeletePressed(false);
                        toggleModal();
                      
                    } else {
                      deleteItemById(selectedReportId);
                      setIsDeletePressed(false);
                      toggleModal();
                    }
                    
                  }}
                ></Button>
              </View>
            
          
        </View>
      </Modal>

        {isSelectAll && (
        <View
          style={{
            position: "absolute",
            bottom: 10,
            left: 10,
            right: 10,
            // backgroundColor:"red",
            flexDirection: "row",
            justifyContent: "center",
            gap: 10,
            marginVertical: 20,
          }}
        >
          <Button
            title="Hs_Cancel"
            style={{ padding: 10 }}
            onPress={() => {
              if (selectedReportIds.length > 0) {
                // setIsGroupModalVisible(true);
                setIsSelectAll(false);
                setSelectedReportIds([]);
              }
              // setIsDeletePressed(false);
              // toggleModal();
            }}
          ></Button>
          <Button
            type="delete"
            title="Hs_Delete"
            style={{ padding: 10 }}
            onPress={() => {
              if (selectedReportIds.length > 0) {
                toggleModal();
                setIsDeletePressed(true);
              }
            
            }}
          ></Button>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    // justifyContent: "center",
    // alignItems: "center",
    backgroundColor: "white",
    paddingHorizontal: 20,
    paddingVertical: 10,
    flexDirection: "column",
    // justifyContent: "space-between",
  },
  text: {
    fontSize: 24,
  },
  modal: {
    justifyContent: "flex-end",
    margin: 0,
  },
  modalContent: {
    backgroundColor: "white",
    padding: 20,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    alignItems: "center",
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "bold",
    marginBottom: 15,
  },
  option: {
    backgroundColor: "#f9fafc",
    marginVertical: 5,
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: 999999,
    width: "100%",
    alignItems: "center",
  },
  optionText: {
    fontSize: 16,
  },
});

export default GroupDetailsScreen;
