import React, { useCallback } from "react";
import { View, ScrollView, BackHandler, useWindowDimensions } from "react-native";
import { StackNavigationProp } from "@react-navigation/stack";
import {
  RouteProp,
  useFocusEffect,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { StackParamList } from "../navigation/DrawerNavigator";
import { deleteReportsFromGroup, getReportsByGroup } from "../components/utils/reportService";
import FilterModal from "../components/filterModal";
import { useTranslation } from "react-i18next";
import { useDiscardDraftWhenRouteRemoved, useRouteDraft } from "../components/utils/screenDraft";
import { isReportStorageError } from "../components/utils/historyStorage";
import { notify } from "../components/utils/notify";
import { useAuth } from "../context/authContext";
import {
  ActionButton,
  BottomBar,
  CardGrid,
  Chip,
  EmptyState,
  FilterButton,
  HText,
  PageHeader,
  SearchField,
  StatPill,
  StateMessage,
  ViewModeToggle,
} from "../components/history/historyPrimitives";
import { ConfirmDialog } from "../components/history/HistoryDialogs";
import ReportCard from "../components/history/ReportCard";
import ReportTable from "../components/history/ReportTable";
import { useHistoryViewMode } from "../components/history/useHistoryViewMode";
import { useGroupCsvExport } from "../components/history/useGroupCsvExport";
import { useFilterNameSearch } from "../components/history/useFilterNameSearch";
import {
  HISTORY_MAX_WIDTH,
  HISTORY_TABLE_MIN_WIDTH,
  HISTORY_WIDE_TOOLBAR_WIDTH,
  columnsForWidth,
  historyColors,
} from "../components/history/historyTheme";
import {
  buildFilterChips,
  countActiveFilters,
  describeReport,
  localDateKey,
  safeJsonParse,
} from "../components/history/reportDisplay";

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
      navigation.goBack();
      return true; // Prevent default behavior (going back)
    };

    const backHandler = BackHandler.addEventListener(
      "hardwareBackPress",
      backAction
    );

    return () => backHandler.remove(); // Cleanup
  }, []);

  // ---------------------------------------------------------------------------------------------
  // Presentation only: layout, the search box and the labels derived for display.
  // ---------------------------------------------------------------------------------------------
  const groupName = route.params.groupName;
  const { exportingGroupId, exportGroup } = useGroupCsvExport();
  const { width: windowWidth } = useWindowDimensions();
  const [contentWidth, setContentWidth] = React.useState(0);
  const layoutWidth = contentWidth || windowWidth;
  const columns = columnsForWidth(layoutWidth);
  const wideToolbar = layoutWidth >= HISTORY_WIDE_TOOLBAR_WIDTH;
  // Cards or a table (the same choice as on History). Too narrow for the columns, it becomes compact rows.
  const [viewMode, setViewMode] = useHistoryViewMode(draftKey);
  const tableWide = layoutWidth >= HISTORY_TABLE_MIN_WIDTH;

  const { searchInput, setSearchInput, resetSearch } = useFilterNameSearch(filterName, setFilterName);
  const activeFilterCount = countActiveFilters({
    name: filterName,
    gender: filterGender,
    fromDate,
    toDate,
  });
  const clearAllFilters = () => {
    resetSearch();
    setFilterName("");
    setFilterGender("");
    setFromDate(null);
    setToDate(null);
  };
  const activeFilterChips = buildFilterChips(
    t,
    { name: filterName, gender: filterGender, fromDate, toDate },
    {
      name: () => setFilterName(""),
      gender: () => setFilterGender(""),
      fromDate: () => setFromDate(null),
      toDate: () => setToDate(null),
    }
  );

  const failed =
    groupStatus === "error" || groupStatus === "unavailable" || groupStatus === "groups-unavailable";
  const allSelected =
    reportsArray.length > 0 && reportsArray.every((report) => selectedReportIds.includes(report.id));
  const cancelSelection = () => {
    setIsSelectAll(false);
    setSelectedReportIds([]);
  };
  const exporting = exportingGroupId === groupId;
  const reportCountText = `${reportsArray.length} ${t("reports")}`;

  // The rows both views draw (cards or table), built once so they cannot drift apart.
  const reportEntries = reportsArray.map((val) => {
    const reportDetails = safeJsonParse<any>(val.report_data, {});
    const answersArray = safeJsonParse<any[]>(val.answers, []);
    const open = () =>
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
          blood_glucose_mmol_points: reportDetails?.blood_glucose_mmol_points,
          selectedGlucoseUnit: reportDetails?.selectedGlucoseUnit,
          healthAge: reportDetails.healthAge,
          potentialAge: reportDetails.potentialAge,
          selectedHeightUnit: reportDetails.selectedHeightUnit,
          selectedWeightUnit: reportDetails.selectedWeightUnit,
          weightValue: reportDetails.weightValue,
          heightValue: reportDetails.heightValue,
        },
      });
    return {
      id: val.id,
      display: describeReport(val, reportDetails),
      date: val.date,
      selected: isSelected(val.id),
      onPress: () => {
        if (isSelectAll) {
          handleCheckboxToggle(val.id);
          return;
        }
        open();
      },
      onView: open,
    };
  });


  return (
    <View style={{ flex: 1, backgroundColor: "white" }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 16,
          // Room for the selection bar, so the last card is never hidden behind it.
          paddingBottom: isSelectAll ? 140 : 48,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View
          onLayout={(event) => setContentWidth(Math.round(event.nativeEvent.layout.width))}
          style={{ width: "100%", maxWidth: HISTORY_MAX_WIDTH, alignSelf: "center", gap: 16 }}
        >
          <PageHeader
            wide={wideToolbar}
            title={groupName}
            subtitle={t("historyGroupDetailsSubtitle", {
              defaultValue: "Reports saved in this group.",
            })}
            onBack={() => navigation.goBack()}
            backLabel={t("back")}
          >
            {groupStatus === "ready" ? <StatPill icon="documents-outline" label={reportCountText} /> : null}
            <ActionButton
              variant="secondary"
              compact
              icon="download-outline"
              label={t("exportCsv")}
              accessibilityLabel={`${t("exportCsv")}: ${groupName}`}
              loading={exporting}
              disabled={exportingGroupId !== null && !exporting}
              onPress={() => exportGroup(groupId, groupName)}
            />
          </PageHeader>

          {/* Search and filter. One row; the search box takes the free width. */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <SearchField
              style={{ flex: 1, minWidth: 0 }}
              value={searchInput}
              onChangeText={setSearchInput}
              placeholder={t("Hs_Search")}
              clearLabel={t("historyClearSearch", { defaultValue: "Clear search" })}
            />
            <FilterButton
              label={t("Hs_Filter")}
              count={activeFilterCount}
              onPress={() => setFilterModalVisible(true)}
            />
          </View>

          {activeFilterChips.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              {activeFilterChips.map((chip) => (
                <Chip
                  key={chip.key}
                  tone="info"
                  label={chip.label}
                  onRemove={chip.onRemove}
                  removeLabel={`${t("historyRemoveFilter", { defaultValue: "Remove filter" })}: ${chip.label}`}
                />
              ))}
              <ActionButton variant="ghost" compact label={t("Fs_ClearAll")} onPress={clearAllFilters} />
            </View>
          ) : null}

          {isSelectAll ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: 6,
                borderRadius: 14,
                backgroundColor: historyColors.tint,
                borderWidth: 1,
                borderColor: historyColors.tintStrong,
              }}
            >
              <ActionButton variant="ghost" compact icon="close" label={t("Hs_Cancel")} onPress={cancelSelection} />
              <HText
                numberOfLines={1}
                style={{ flexShrink: 1, fontSize: 14, fontWeight: "700", color: historyColors.navy, textAlign: "center" }}
              >
                {`${selectedReportIds.length} ${t("Hs_ItemsSelected")}`}
              </HText>
              <ActionButton
                variant="ghost"
                compact
                label={allSelected ? t("historyDeselectAll", { defaultValue: "Deselect all" }) : t("Hs_SelectAll")}
                onPress={() => {
                  if (allSelected) setSelectedReportIds([]);
                  else handleSelectAllToggle(reportsArray);
                }}
              />
            </View>
          ) : reportsArray.length > 0 ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <HText style={{ fontSize: 13.5, color: historyColors.muted, flexShrink: 1 }}>{reportCountText}</HText>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <ViewModeToggle
                  value={viewMode}
                  onChange={setViewMode}
                  cardsLabel={t("historyViewCards", { defaultValue: "Card view" })}
                  tableLabel={t("historyViewTable", { defaultValue: "Table view" })}
                />
                <ActionButton
                  variant="secondary"
                  compact
                  icon="checkbox-outline"
                  label={t("select")}
                  onPress={() => setIsSelectAll(true)}
                />
              </View>
            </View>
          ) : null}

          {failed ? (
            // A failed read is NOT an empty group, and nothing from an earlier read is shown.
            <StateMessage
              title={
                groupStatus === "unavailable"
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
                    })
              }
              actionLabel={groupStatus === "unavailable" ? t("back") : t("retryLabel")}
              onAction={() => (groupStatus === "unavailable" ? navigation.goBack() : getReportsOfAGroup())}
            />
          ) : groupStatus === "loading" && reportsArray.length === 0 ? (
            <StateMessage loading title={t("loading")} />
          ) : reportsArray.length > 0 ? (
            viewMode === "table" ? (
              <ReportTable items={reportEntries} selecting={isSelectAll} wide={tableWide} />
            ) : (
              <CardGrid columns={columns}>
                {reportEntries.map((entry) => (
                  <ReportCard
                    key={entry.id}
                    display={entry.display}
                    date={entry.date}
                    selecting={isSelectAll}
                    selected={entry.selected}
                    onPress={entry.onPress}
                    onView={entry.onView}
                  />
                ))}
              </CardGrid>
            )
          ) : activeFilterCount > 0 ? (
            <EmptyState
              icon="search-outline"
              title={t("historyNoMatchTitle", { defaultValue: "No matching reports" })}
              message={t("historyNoMatchBody", {
                defaultValue: "No report matches your search or filters. Try a different name or clear the filters.",
              })}
              actionLabel={t("Fs_ClearAll")}
              onAction={clearAllFilters}
            />
          ) : (
            <EmptyState
              icon="documents-outline"
              title={t("historyGroupEmptyTitle", { defaultValue: "This group is empty" })}
              message={t("historyGroupEmptyBody", {
                defaultValue:
                  "To add reports, select them in History, choose Group, and then pick this group.",
              })}
              actionLabel={t("back")}
              onAction={() => navigation.goBack()}
            />
          )}
        </View>
      </ScrollView>

      {isSelectAll ? (
        <BottomBar>
          {layoutWidth >= 520 ? (
            <HText numberOfLines={1} style={{ flex: 1, fontSize: 14, fontWeight: "600", color: historyColors.navy }}>
              {`${selectedReportIds.length} ${t("Hs_ItemsSelected")}`}
            </HText>
          ) : null}
          <ActionButton
            grow
            variant="secondary"
            icon="close"
            label={t("Hs_Cancel")}
            onPress={cancelSelection}
            style={layoutWidth >= 520 ? { flexGrow: 0, flexBasis: 160 } : undefined}
          />
          <ActionButton
            grow
            variant="danger"
            icon="remove-circle-outline"
            label={t("historyRemoveFromGroup", { defaultValue: "Remove from group" })}
            disabled={selectedReportIds.length === 0}
            onPress={() => {
              if (selectedReportIds.length > 0) {
                toggleModal();
                setIsDeletePressed(true);
              }
            }}
            style={layoutWidth >= 520 ? { flexGrow: 0, flexBasis: 200 } : undefined}
          />
        </BottomBar>
      ) : null}

      {/* Removing reports from a group does not delete the reports themselves. */}
      <ConfirmDialog
        visible={isModalVisible}
        title={t("historyRemoveConfirmTitle", { defaultValue: "Remove from this group?" })}
        message={t("historyRemoveConfirmBody", {
          number: selectedReportIds.length,
          defaultValue: "{{number}} report(s) will be removed from this group. The reports themselves are not deleted.",
        })}
        confirmLabel={t("historyRemoveAction", { defaultValue: "Remove" })}
        cancelLabel={t("Hs_Cancel")}
        onCancel={() => {
          setIsDeletePressed(false);
          toggleModal();
        }}
        onConfirm={() => {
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
      />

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
    </View>
  );
};

export default GroupDetailsScreen;
