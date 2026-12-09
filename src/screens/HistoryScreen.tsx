import React, { useCallback } from "react";
import {
  ActivityIndicator,
  View,
  Text,
  StyleSheet,
  TextInput,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableOpacity,
  Alert,
  BackHandler,
  useWindowDimensions,
} from "react-native";
import Font from "../components/CustomisedFont";
import { icons } from "../components/images";
import { LinearGradient } from "expo-linear-gradient";
import Button from "../components/Button";
import { DrawerScreenProps } from "@react-navigation/drawer";
import { DrawerParamList, StackParamList } from "../navigation/DrawerNavigator";
import { StackNavigationProp } from "@react-navigation/stack";
import {
  useFocusEffect,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import Modal from "react-native-modal";
import { DeleteMessageModal } from "../components/modal";
import {
  addReportsToGroup,
  createGroup,
  deleteGroups,
  deleteReports,
  exportGroupReportsToCSV,
  getAllGroups,
  getAllReports,
  getTotalReportCount,
} from "../components/utils/reportService";
import { HealthReport } from "../components/utils/types";
import CheckBox from "../components/checkbox";
import CustomInput from "../components/CustomInput";
import FilterModal from "../components/filterModal";
import { useTranslation } from "react-i18next";
import UpgradeModal from "../components/upgradeModal";
import { verifySubscriptionStatus } from "../components/utils/purchase";
import { forwardIcon } from "../components/utils/rtl";
import { notify } from "../components/utils/notify";
import { useDiscardDraftWhenRouteRemoved, useRouteDraft } from "../components/utils/screenDraft";
import { EmptyGroupExportError } from "../components/utils/csvGenerator";
import { isReportStorageError } from "../components/utils/historyStorage";
import {
  getMovableGuestHistory,
  notifyGuestTransferOutcome,
  offerGuestTransfer,
} from "../components/utils/guestTransfer";
import {
  acceptHistoryOffer,
  getHistoryOffers,
  getHistoryProtectionStatus,
  HistoryOffer,
  HistoryProtectionStatus,
  requestRecoveryScan,
} from "../components/utils/historyOffers";
import { useAuth } from "../context/authContext";
import { useReportSync } from "../context/reportSyncContext";

// type HistoryScreenProps = {navigation: DrawerScreenProps<DrawerParamList, "HistoryScreen">}
type NavigationProps = StackNavigationProp<StackParamList, "HistoryScreen">;
// Shared empty selection (never mutated: selections are always replaced).
const NO_IDS: string[] = [];

const localDateKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// The screen takes no props (it reads navigation and route through hooks); NavigationProps types that navigation object, it is not
// the component's props.
const HistoryScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProps>();
  const route = useRoute();
  const { height: windowHeight } = useWindowDimensions();
  // What the user typed, chose or selected here lives in this route's draft, not component state,
  // so resizing the window across the desktop/mobile breakpoint (which remounts the screen) keeps
  // the search, filters, selections and an open group dialog with its typed name. See screenDraft.ts.
  const draftKey = route.key;
  useDiscardDraftWhenRouteRemoved(navigation, draftKey);
  const [isModalVisible, setModalVisible] = React.useState(false);
  const [isUpgradeModalVisible, setIsUpgradeModalVisible] =
    React.useState(false);
  const [isGroupModalVisible, setIsGroupModalVisible] = useRouteDraft(draftKey, "isGroupModalVisible", false);
  const [isNewGroupPressed, setIsNewGroupPressed] = useRouteDraft(draftKey, "isNewGroupPressed", false);
  const [newGroupName, setNewGroupName] = useRouteDraft(draftKey, "newGroupName", "");
  const [searchGroupName, setSearchGroupName] = useRouteDraft(draftKey, "searchGroupName", "");
  const [groupListSearch, setGroupListSearch] = useRouteDraft(draftKey, "groupListSearch", "");
  const [isExistingGroupPressed, setIsExistingGroupPressed] =
    useRouteDraft(draftKey, "isExistingGroupPressed", false);

  // const [arrayDummy, setArrayDummy] = React.useState(dummyArray);
  const [isDeleted, setIsDeleted] = React.useState(false);
  const [filterModalVisible, setFilterModalVisible] = useRouteDraft(draftKey, "filterModalVisible", false);
  const [filterName, setFilterName] = useRouteDraft(draftKey, "filterName", "");
  const [filterGender, setFilterGender] = useRouteDraft(draftKey, "filterGender", "");
  const [fromDate, setFromDate] = useRouteDraft<Date | null>(draftKey, "fromDate", null);
  const [toDate, setToDate] = useRouteDraft<Date | null>(draftKey, "toDate", null);
  const [reportsLength, setReportsLength] = React.useState<number>(0);
  // "loading" until the first read finishes, so an empty list is never shown while storage is
  // still being read; "error" when a read failed (which is not the same as "no reports").
  const [historyStatus, setHistoryStatus] = React.useState<"loading" | "ready" | "error">("loading");
  const [historyError, setHistoryError] = React.useState<string>("unavailable");
  // History is per account: when the signed-in account changes, drop what is on screen so one
  // account's reports can never flash up for another while the new list loads.
  const { user } = useAuth();
  const reportSync = useReportSync();
  const ownerKey = user?.id ?? "guest";
  // The owner the screen is showing RIGHT NOW. Every asynchronous read remembers the owner it
  // started for and is dropped if the account changed before it finished, so a slow read for the
  // previous account can never repaint this one.
  const ownerKeyRef = React.useRef(ownerKey);
  ownerKeyRef.current = ownerKey;
  // Bumped on every list reset and on every account change. A list read only applies its result
  // if no newer reset (a filter change, a refresh, an account change) has started since.
  const listGenerationRef = React.useRef(0);
  const previousSyncStatusRef = React.useRef(reportSync.status);
  // console.log(filterGender, "filterGender");

  const getReportsCount = async () => {
    const startedFor = ownerKeyRef.current;
    try {
      const res = await getTotalReportCount();
      if (startedFor !== ownerKeyRef.current) return;
      // F7: Removed log of total report count (sensitive aggregate, not needed in production)
      setReportsLength(res);
    } catch (error) {
      // The list below reports the failure; the counter just keeps its last value.
      console.warn("Failed to load the total report count:", error);
    }
  };

  let filters = {
    name: filterName,
    fromDate: fromDate ? localDateKey(fromDate) : undefined,
    toDate: toDate ? localDateKey(toDate) : undefined,
    gender: filterGender,
  };

  const safeJsonParse = useCallback(<T,>(value: unknown, fallback: T): T => {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    if (!trimmed || trimmed === "undefined" || trimmed === "null") return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }, []);

  // const checkSubscription = async () => {
  //   const { isValid } = await verifySubscriptionStatus();
  //   console.log("Subscription is valid:", isValid);
  //   return true;
  // };

  const fetchReports = async (reset = false) => {
    // F1: Capture both the generation counter and the owner key at the start of this read.
    // The read is discarded if either changes before it finishes (account switch or newer reset).
    const generation = reset ? ++listGenerationRef.current : listGenerationRef.current;
    const startedForOwner = ownerKeyRef.current;
    try {
      if (reset) {
        setPage(0);
        setHasMore(true);
        // Retrying after an error shows the spinner again; a plain refresh keeps what is shown.
        setHistoryStatus((status) => (status === "error" ? "loading" : status));
      }
      const offset = reset ? 0 : page * limit;
      const newData = await getAllReports(filters, limit, offset);
      // console.log(newData,"new data");

      // F1: Superseded while it was running (newer reset, or a different account): drop it.
      if (generation !== listGenerationRef.current || startedForOwner !== ownerKeyRef.current) return;

      if (newData.length < limit) setHasMore(false);

      setReports((prev) => (reset ? newData : [...prev, ...newData]));
      setHistoryStatus("ready");
    } catch (error) {
      if (generation !== listGenerationRef.current || startedForOwner !== ownerKeyRef.current) return;
      console.error("Failed to load reports:", error);
      // Not "no reports": keep whatever is already listed and say the read failed.
      setHistoryError(isReportStorageError(error) ? error.code : "unavailable");
      setHistoryStatus("error");
    } finally {
      setIsLoadingMore(false);
    }
  };
  const toggleModal = () => {
    setModalVisible(!isModalVisible);
  };
  const toggleGroupModal = () => {
    setIsGroupModalVisible(!isGroupModalVisible);
    setIsNewGroupPressed(false);
    setIsExistingGroupPressed(false);
    // setIsExportPressed(false);
  };
  const deleteItemByArrayOfId = async (ArrayId: string[]) => {
    try {
      await deleteReports(ArrayId);
      setReports((current) => current.filter((item) => !ArrayId.includes(item.id)));
      setIsDeleted(true);
    } catch (error) {
      console.error("Failed to delete reports:", error);
      notify(t("errorTitle"), t("historyDeleteFailed", {
        defaultValue: "The reports could not be deleted. Nothing was changed. Please try again.",
      }));
    } finally {
      setSelectedReportIds([]);
      setIsSelectAll(false);
    }
  };
  const deleteGroupByArrayOfId = async () => {
    const ids = selectedGroupIdsToDelete;
    try {
      // Only this account's own groups can be deleted; anything else is refused and nothing changes.
      await deleteGroups(ids);
      setIsDeleted(true);
    } catch (error) {
      console.error("Failed to delete the groups:", error);
      notify(
        t("errorTitle"),
        groupActionErrorText(
          error,
          t("historyGroupFailed", {
            defaultValue: "The group could not be updated. Nothing was deleted. Please try again.",
          })
        )
      );
    } finally {
      setSelectedGroupIdsToDelete([]);
      setIsSelectAll(false);
      // Show what is actually stored, not what we hoped happened.
      GetAllGroupsAvailable();
    }
  };
  const [tab, setTab] = useRouteDraft(draftKey, "tab", "List");
  const [isSelectAll, setIsSelectAll] = useRouteDraft(draftKey, "isSelectAll", false);
  const [isSelectAllGroup, setIsSelectAllGroup] = useRouteDraft(draftKey, "isSelectAllGroup", false);
  const [selectedGroupIdsToDelete, setSelectedGroupIdsToDelete] =
    useRouteDraft<string[]>(draftKey, "selectedGroupIdsToDelete", NO_IDS);
  const [groupsArray, setGroupsArray] = React.useState([]);
  const visibleGroups = React.useMemo(() => {
    const query = groupListSearch.trim().toLowerCase();
    if (!query) return groupsArray;
    return groupsArray.filter((group: { name?: string }) =>
      String(group?.name ?? "").toLowerCase().includes(query)
    );
  }, [groupsArray, groupListSearch]);
  // Why the groups could not be loaded (null = they loaded). An empty list and a failed read are
  // different things: a failure is shown as an error with a retry, never as "no groups".
  const [groupsError, setGroupsError] = React.useState<null | "unavailable" | "failed">(null);
  // Text for a failed group action; the local-database-preparation failure gets its own wording.
  const groupActionErrorText = (error: unknown, fallback: string): string =>
    isReportStorageError(error) && error.code === "migration-failed"
      ? t("historyGroupsUnavailable", {
          defaultValue:
            "Groups are temporarily unavailable on this device. Your reports and groups have not been deleted.",
        })
      : fallback;

  const [reports, setReports] = React.useState<HealthReport[]>([]);

  const [selectedReportIds, setSelectedReportIds] = useRouteDraft<string[]>(
    draftKey,
    "selectedReportIds",
    NO_IDS
  );
  const [selectedGroupIdsToAddReport, setSelectedGroupIdsToAddReport] =
    useRouteDraft(draftKey, "selectedGroupIdsToAddReport", "");
      // F7: Removed log of selectedReportIds (not health data, but unnecessary debug output in production)

  const handleCheckboxToggle = (reportId: string) => {
    setSelectedReportIds((prevSelected) => {
      if (prevSelected.includes(reportId)) {
        return prevSelected.filter((id) => id !== reportId);
      } else {
        return [...prevSelected, reportId];
      }
    });
  };

  const handleSelectAllToggle = (reports: { id: string }[]) => {
    setSelectedReportIds(reports.map((report) => report.id));
  };

  const [page, setPage] = React.useState(0);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [hasMore, setHasMore] = React.useState(true);
  const [hasMoreData, setHasMoreData] = React.useState(true);
  const limit = 10;

  // Returning to History (or changing the tab or a filter) starts with nothing selected. The first
  // focus after mounting keeps what is selected: a newly opened History has no selection anyway,
  // and a remount caused by resizing the window must keep the selection the user made.
  const firstFocusAfterMountRef = React.useRef(true);
  useFocusEffect(
    useCallback(() => {
      fetchReports(true);
      if (firstFocusAfterMountRef.current) {
        firstFocusAfterMountRef.current = false;
      } else {
        setSelectedReportIds([]);
      }
    }, [route, tab, filterName, filterGender, fromDate, toDate])
  );

  React.useEffect(() => {
    if (page === 0) return;
    fetchReports();
  }, [page]);

  useFocusEffect(
    useCallback(() => {
      getReportsCount();
    }, [reports])
  );
  const loadMore = () => {
    if (!hasMore || isLoadingMore) return;
    setIsLoadingMore(true);
    setPage((prev) => prev + 1);
  };

  const handleCheckboxToggleForGroups = (groupId: string) => {
    setSelectedGroupIdsToDelete((prevSelected) => {
      if (prevSelected.includes(groupId)) {
        return prevSelected.filter((id) => id !== groupId);
      } else {
        return [...prevSelected, groupId];
      }
    });
  };

  const handleSelectAllToggleForGroups = (groups: { id: string }[]) => {
    setSelectedGroupIdsToDelete(groups.map((group) => group.id));
  };
      // F7: Removed log of selectedGroupIdsToDelete (unnecessary debug output in production)

  const isSelected = (reportId: string) => selectedReportIds.includes(reportId);
  const isSelectedGroup = (groupId: string) =>
    selectedGroupIdsToDelete.includes(groupId);
  const isSelectedGroupToAddAReport = (groupId: string) =>
    selectedGroupIdsToAddReport.includes(groupId);

  // One group action at a time: the buttons stay enabled while the storage call runs, so a
  // double click on Create used to create the same group twice (and Save added twice).
  const groupActionLockRef = React.useRef(false);
  const runGroupAction = async (action: () => Promise<void>) => {
    if (groupActionLockRef.current) return;
    groupActionLockRef.current = true;
    try {
      await action();
    } finally {
      groupActionLockRef.current = false;
    }
  };

  const createAndAddToGroup = () => {
    if (newGroupName.trim() === "") {
      // Was a silent no-op: say what is missing.
      notify(t("validation.title"), t("validation.fieldRequired", { field: t("Hs_GroupName") }));
      return;
    }
    return runGroupAction(createAndAddToGroupNow);
  };

  const createAndAddToGroupNow = async () => {
    try {
      const groupId = await createGroup(newGroupName, "Description");
      if (selectedReportIds.length > 0) {
        await addReportsToGroup(groupId, selectedReportIds);
      }
    } catch (error) {
      console.error("Failed to create the group:", error);
      notify(
        t("errorTitle"),
        groupActionErrorText(
          error,
          t("historyGroupFailed", {
            defaultValue: "The group could not be updated. Nothing was deleted. Please try again.",
          })
        )
      );
      // The group may exist even if adding the reports failed: show what is really stored.
      GetAllGroupsAvailable();
      return;
    }
    GetAllGroupsAvailable();
    setIsGroupModalVisible(false);
    setIsNewGroupPressed(false);
    setNewGroupName("");
    setIsSelectAll(false);
    setSelectedReportIds([]);
    setSelectedGroupIdsToDelete([]);
    // notify, not Alert.alert: the latter shows nothing on web/Electron, so the success was silent.
    notify(t("groupCreatedSuccessfully"));
  };

  const GetAllGroupsAvailable = async () => {
    const startedFor = ownerKeyRef.current;
    try {
      const res = await getAllGroups();
      // The account changed while this was running: these groups belong to the previous one.
      if (startedFor !== ownerKeyRef.current) return;
      // F7: Removed log of group list contents (may contain group names, counts — not needed in production)

      setGroupsArray(res);
      setGroupsError(null);
    } catch (error) {
      // A failed read must not crash the screen, and must not look like "no groups": say so. The
      // groups already shown for this account are kept (nothing was deleted).
      console.warn("Failed to load groups:", error);
      if (startedFor !== ownerKeyRef.current) return;
      setGroupsError(isReportStorageError(error) && error.code === "migration-failed" ? "unavailable" : "failed");
    }
  };

  React.useEffect(() => {
    const previous = previousSyncStatusRef.current;
    previousSyncStatusRef.current = reportSync.status;
    if (previous !== "syncing" || reportSync.status === "syncing" || !user?.id) return;
    fetchReports(true);
    GetAllGroupsAvailable();
    getReportsCount();
  }, [reportSync.status, user?.id]);

  useFocusEffect(
    useCallback(() => {
      GetAllGroupsAvailable();
    }, [tab])
  );

  useFocusEffect(
    useCallback(() => {
      if (!user?.id) return;
      const startedFor = ownerKeyRef.current;
      void reportSync.syncNow().then(() => {
        if (startedFor !== ownerKeyRef.current) return;
        fetchReports(true);
        GetAllGroupsAvailable();
        getReportsCount();
      });
    }, [reportSync.syncNow, user?.id])
  );

  // A different account (or sign-out / sign-in) is now the owner: clear the previous owner's
  // reports from memory immediately and load this owner's list. Nothing in storage is touched.
  const lastOwnerKeyRef = React.useRef(ownerKey);
  React.useEffect(() => {
    if (lastOwnerKeyRef.current === ownerKey) return;
    lastOwnerKeyRef.current = ownerKey;
    // Anything still in flight for the previous account is now stale: it must not repaint this one.
    listGenerationRef.current += 1;
    setReports([]);
    setReportsLength(0);
    setGroupsArray([]);
    setGroupsError(null);
    setSelectedReportIds([]);
    setSelectedGroupIdsToDelete([]);
    setSelectedGroupIdsToAddReport("");
    setIsSelectAll(false);
    setOffers([]);
    setProtection(null);
    setMovableGuest(null);
    setDismissedOffers([]);
    setDismissedNotices([]);
    setHistoryStatus("loading");
    fetchReports(true);
    getReportsCount();
    GetAllGroupsAvailable();
    loadOffers();
    loadProtection();
    loadMovableGuest();
  }, [ownerKey]);

  const [exportingGroupId, setExportingGroupId] = React.useState<string | null>(
    null
  );
  const handleExport = async (groupId: string, groupName: string) => {
    if (exportingGroupId) return;
    setExportingGroupId(groupId);
    try {
      const result = await exportGroupReportsToCSV(groupId, groupName, {
        title: t("success"),
        message: t("csvSavedSuccessfully", {
          defaultValue: "CSV saved successfully.",
        }),
        close: t("Fs_Close"),
        saveTitle: t("csvSaveDialogTitle", { defaultValue: "Save CSV" }),
        reveal:
          Platform.OS === "web" &&
          typeof navigator !== "undefined" &&
          /Win/i.test(`${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`)
            ? t("showInFileExplorer", {
                defaultValue: "Show in File Explorer",
              })
            : t("showInFinder", { defaultValue: "Show in Finder" }),
      });
      // Desktop already showed file name + folder + Show in Finder. Cancelling Save is not success.
      if (result.status === "cancelled" || result.confirmed) return;
      if (result.status === "browser-download") {
        notify(
          t("success"),
          `${t("exportedTo")} ${result.location}\n${t("csvCheckDownloads", {
            defaultValue: "Look in your Downloads folder.",
          })}`
        );
        return;
      }
      notify(t("success"), `${t("exportedTo")} ${result.location}`);
    } catch (error) {
      notify(
        t("Error"),
        error instanceof EmptyGroupExportError
          ? t("csvExportEmptyGroup")
          : t("csvExportFailed")
      );
    } finally {
      setExportingGroupId(null);
    }
  };
  const { t } = useTranslation();

  // History that is on this device but not tied to the signed-in account (see
  // utils/historyOffers.ts). The screen only ever shows COUNTS and progress, never contents:
  //   - unassigned reports from before accounts were tracked: visible to nobody, kept untouched;
  //   - desktop recovery progress, including when it is incomplete (the discovery step is a
  //     heuristic, so "found nothing" is never presented as proof that nothing exists);
  //   - recovered history offered to the one account it was found signed in as. The desktop app asks
  //     for the confirmation itself, in a native dialog. Nothing is merged in automatically.
  const [offers, setOffers] = React.useState<HistoryOffer[]>([]);
  const [protection, setProtection] = React.useState<HistoryProtectionStatus | null>(null);
  const [dismissedOffers, setDismissedOffers] = useRouteDraft<string[]>(draftKey, "dismissedOffers", NO_IDS);
  const [dismissedNotices, setDismissedNotices] = useRouteDraft<string[]>(draftKey, "dismissedNotices", NO_IDS);
  const [offerBusy, setOfferBusy] = React.useState(false);
  const [recheckBusy, setRecheckBusy] = React.useState(false);
  const offerKey = (offer: HistoryOffer) => `recovered:${offer.sourceId}`;

  const loadOffers = async () => {
    const startedFor = ownerKeyRef.current;
    const next = await getHistoryOffers();
    if (startedFor === ownerKeyRef.current) setOffers(next);
  };

  const loadProtection = async () => {
    const startedFor = ownerKeyRef.current;
    const next = await getHistoryProtectionStatus();
    if (startedFor === ownerKeyRef.current) setProtection(next);
  };

  // Reports the person created on this device before signing in (the guest's), which they can move
  // into their account. Counts only; nothing moves until they confirm (utils/guestTransfer.ts).
  const [movableGuest, setMovableGuest] = React.useState<{ reports: number; groups: number } | null>(null);
  const [transferBusy, setTransferBusy] = React.useState(false);

  const loadMovableGuest = async () => {
    const startedFor = ownerKeyRef.current;
    const next = await getMovableGuestHistory();
    if (startedFor === ownerKeyRef.current) {
      setMovableGuest(next ? { reports: next.reports, groups: next.groups } : null);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadOffers();
      loadProtection();
      loadMovableGuest();
    }, [ownerKey])
  );

  const reviewGuestTransfer = async () => {
    if (transferBusy) return;
    setTransferBusy(true);
    try {
      // Asks first; the move is all-or-nothing and leaves the guest data untouched on any failure.
      notifyGuestTransferOutcome(t, await offerGuestTransfer(t));
    } finally {
      setTransferBusy(false);
    }
    fetchReports(true);
    getReportsCount();
    GetAllGroupsAvailable();
    loadMovableGuest();
  };

  const reviewOffer = async (offer: HistoryOffer) => {
    if (offerBusy) return;
    setOfferBusy(true);
    try {
      // The desktop app shows its own confirmation dialog first; declining changes nothing.
      await acceptHistoryOffer(offer);
    } catch (error) {
      console.error("Could not add the reports to this account:", error);
      notify(
        t("errorTitle"),
        t("historyOfferFailed", {
          defaultValue: "The reports could not be added. Nothing was changed.",
        })
      );
    } finally {
      setOfferBusy(false);
    }
    fetchReports(true);
    getReportsCount();
    GetAllGroupsAvailable();
    loadOffers();
    loadProtection();
  };

  const recheckRecovery = async () => {
    if (recheckBusy) return;
    setRecheckBusy(true);
    try {
      await requestRecoveryScan();
    } finally {
      setRecheckBusy(false);
    }
    // The scan runs in the background; show its latest state (the notice refreshes on focus too).
    loadProtection();
    loadOffers();
  };

  // The notices to show, as plain text. Counts and progress only.
  const protectionNotices: { key: string; text: string; canRecheck?: boolean }[] = [];
  if (protection) {
    if (protection.unassignedReports && protection.unassignedReports > 0) {
      protectionNotices.push({
        key: "unassigned",
        text: t("historyUnassignedNotice", {
          number: protection.unassignedReports,
          defaultValue:
            "{{number}} report(s) saved by an earlier version of Health Age on this device cannot be linked to any account, so we cannot tell whose they are. They are kept safely and untouched, but they are not shown in History, groups or exports.",
        }),
      });
    }
    const desktop = protection.desktop;
    if (desktop) {
      if (desktop.reportsNotLinked > 0) {
        protectionNotices.push({
          key: "recovered-not-linked",
          text: t("historyRecoveredNotLinkedNotice", {
            number: desktop.reportsNotLinked,
            defaultValue:
              "{{number}} report(s) from earlier versions of the desktop app were found on this computer but cannot be linked to your account. They are kept safely and are not shown.",
          }),
        });
      }
      if (desktop.unreadableSources > 0) {
        protectionNotices.push({
          key: "recovered-unreadable",
          text: t("historyRecoveredUnreadableNotice", {
            defaultValue:
              "Some history stored by an earlier version of the desktop app could not be read. It was kept untouched.",
          }),
        });
      }
      if (desktop.scanState === "running" || desktop.scanState === "scheduled") {
        protectionNotices.push({
          key: "recovery-running",
          text: t("historyRecoveryRunning", {
            defaultValue: "Checking this computer for history saved by earlier versions of the desktop app…",
          }),
        });
      } else if (desktop.scanState === "incomplete") {
        const parts = [
          t("historyRecoveryIncompleteNotice", {
            defaultValue:
              "Checking for history from earlier versions of the desktop app is incomplete. This check can miss older history, so finding nothing does not mean nothing was saved.",
          }),
        ];
        if (desktop.unresolved > 0) {
          parts.push(
            t("historyRecoveryUnresolved", {
              number: desktop.unresolved,
              total: desktop.candidates,
              defaultValue: "{{number}} of {{total}} possible location(s) could not be read yet.",
            })
          );
        }
        if (desktop.filesSkipped > 0 || desktop.filesFailed > 0) {
          parts.push(
            t("historyRecoveryFilesNote", {
              defaultValue: "Some stored files could not be scanned.",
            })
          );
        }
        if (!desktop.backupOk) {
          parts.push(
            t("historyRecoveryBackupNote", {
              defaultValue: "A complete safety copy of the stored data could not be made this time.",
            })
          );
        }
        protectionNotices.push({ key: "recovery-incomplete", text: parts.join(" "), canRecheck: true });
      }
    }
  }
  // Said under the empty list: the automatic check finished without finding anything, which is NOT
  // proof that nothing was saved.
  const showNothingFoundHint =
    protection?.desktop?.scanState === "finished" &&
    protection.desktop.reportsForThisAccount === 0 &&
    protection.desktop.reportsNotLinked === 0;

  const navigateToReport = React.useCallback(
    (reportDetails: any, answersArray: any[], reportId: string, reportDate?: string) => {
      navigation.navigate("ReportScreen", {
        age: reportDetails?.age,
        answers: answersArray,
        reportId,
        reportDate,
        reportData: {
          name: reportDetails?.name,
          height: reportDetails?.height,
          age: reportDetails?.age,
          gender: reportDetails?.gender,
          weight: reportDetails?.weight,
          bloodGlucose: reportDetails?.bloodGlucose,
          bloodGlucoseFasting: reportDetails?.bloodGlucoseFasting,
          bloodGlucosePostMeal: reportDetails?.bloodGlucosePostMeal,
          bloodPressure: reportDetails?.bloodPressure,
          fasting: reportDetails?.fasting,
          bloodPressureSys: reportDetails?.bloodPressureSys,
          bloodPressureDia: reportDetails?.bloodPressureDia,
          bloodGlucose_mg: reportDetails?.bloodGlucose_mg,
          bloodGlucose_mmol: reportDetails?.bloodGlucose_mmol,
          blood_glucose_mmol_points: reportDetails?.blood_glucose_mmol_points,
          selectedGlucoseUnit: reportDetails?.selectedGlucoseUnit,
          healthAge: reportDetails?.healthAge,
          potentialAge: reportDetails?.potentialAge,
          selectedWeightUnit: reportDetails?.selectedWeightUnit,
          selectedHeightUnit: reportDetails?.selectedHeightUnit,
          weightValue: reportDetails?.weightValue,
          heightValue: reportDetails?.heightValue,
        },
      });
    },
    [navigation]
  );

  React.useEffect(() => {
    const backAction = () => {
      setIsGroupModalVisible(false);
      navigation.goBack();
      return true; // Prevent default behavior
    };

    const backHandler = BackHandler.addEventListener(
      "hardwareBackPress",
      backAction
    );

    return () => backHandler.remove(); // Cleanup
  }, [navigation]);

  return (
    <View style={styles.container}>
      {user?.id ? (
        <TouchableOpacity
          disabled={
            reportSync.status === "syncing" ||
            reportSync.status === "conflict"
          }
          onPress={() => {
            if (reportSync.status === "premium_required" ||
              ((reportSync.status === "synced" || reportSync.status === "idle") &&
                reportSync.entitlementChecked && !reportSync.canSyncHistory)) {
              navigation.navigate("Purchase");
              return;
            }
            void reportSync.syncNow().then(() => fetchReports(true));
          }}
          style={styles.syncBanner}
        >
          {reportSync.status === "syncing" ? <ActivityIndicator size="small" color="#0B9FD4" /> : null}
          <Text style={styles.syncBannerText}>
            {reportSync.status === "syncing"
              ? "Syncing reports…"
              : reportSync.status === "premium_required" || reportSync.status === "restricted"
                ? reportSync.message || "Upgrade to Pro to sync full report history. Your saved reports remain on this device."
                : reportSync.status === "synced"
                ? reportSync.entitlementChecked && !reportSync.canSyncHistory
                  ? "Today's reports sync. Upgrade to Pro to sync full report history."
                  : "Reports synced"
                : reportSync.status === "conflict"
                  ? "A report changed on another device. Your local copy was preserved for review."
                  : reportSync.status === "offline"
                    ? `${reportSync.pendingCount} change${reportSync.pendingCount === 1 ? "" : "s"} waiting for a connection`
                    : reportSync.status === "error"
                      ? "Report sync failed. Tap to retry."
                      : reportSync.pendingCount > 0
                        ? `${reportSync.pendingCount} change${reportSync.pendingCount === 1 ? "" : "s"} waiting to sync`
                        : reportSync.entitlementChecked && !reportSync.canSyncHistory
                          ? "Today's reports sync. Upgrade to Pro to sync full report history."
                          : "Tap to sync reports"}
          </Text>
        </TouchableOpacity>
      ) : null}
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
          {tab == "Group" ? (
            <View
              style={{
                width: "60%",
                maxWidth: 420,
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
                  source={icons.search}
                  style={{ width: 14, height: 14 }}
                ></Image>
              </LinearGradient>
              <TextInput
                value={groupListSearch}
                placeholder={t("Hs_Search")}
                placeholderTextColor={"#b2b2b2"}
                onChangeText={setGroupListSearch}
                style={[
                  { padding: 10, flex: 1 },
                  Platform.OS === "web"
                    ? ({ outlineWidth: 0, outlineStyle: "none" } as any)
                    : null,
                ]}
              />
            </View>
          ) : (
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
          )}
        </View>
      </View>
      <View
        style={{ width: "100%", borderWidth: 1, borderColor: "#F4F6F9" }}
      ></View>
      {movableGuest && !dismissedNotices.includes("guest-transfer") ? (
        <View
          style={{
            marginTop: 10,
            padding: 12,
            borderRadius: 12,
            backgroundColor: "#EAF7EE",
            borderWidth: 1,
            borderColor: "#BFE3C9",
          }}
        >
          <Text style={{ color: "#1E4D2B", fontSize: 13, lineHeight: 18 }}>
            {t("guestTransferBanner", {
              number: movableGuest.reports,
              defaultValue:
                "{{number}} report(s) were created on this device before you signed in. They are not part of your account yet.",
            })}
          </Text>
          <View style={{ flexDirection: "row", gap: 16, marginTop: 8 }}>
            <TouchableOpacity onPress={reviewGuestTransfer} disabled={transferBusy}>
              <Text style={{ color: "#0B9FD4", fontWeight: "bold" }}>
                {t("historyOfferReview", { defaultValue: "Review…" })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setDismissedNotices((prev) => [...prev, "guest-transfer"])}
            >
              <Text style={{ color: "#92979f", fontWeight: "bold" }}>
                {t("historyNoticeHide", { defaultValue: "Hide" })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {protectionNotices
        .filter((notice) => !dismissedNotices.includes(notice.key))
        .map((notice) => (
          <View
            key={notice.key}
            style={{
              marginTop: 10,
              padding: 12,
              borderRadius: 12,
              backgroundColor: "#EEF6FB",
              borderWidth: 1,
              borderColor: "#C9E2F2",
            }}
          >
            <Text style={{ color: "#1F3F5C", fontSize: 13, lineHeight: 18 }}>{notice.text}</Text>
            <View style={{ flexDirection: "row", gap: 16, marginTop: 8 }}>
              {notice.canRecheck ? (
                <TouchableOpacity onPress={recheckRecovery} disabled={recheckBusy}>
                  <Text style={{ color: "#0B9FD4", fontWeight: "bold" }}>
                    {t("historyRecoveryCheckAgain", { defaultValue: "Check again" })}
                  </Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => setDismissedNotices((prev) => [...prev, notice.key])}
              >
                <Text style={{ color: "#92979f", fontWeight: "bold" }}>
                  {t("historyNoticeHide", { defaultValue: "Hide" })}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      {offers
        .filter((offer) => !dismissedOffers.includes(offerKey(offer)))
        .map((offer) => (
          <View
            key={offerKey(offer)}
            style={{
              marginTop: 10,
              padding: 12,
              borderRadius: 12,
              backgroundColor: "#FFF8E5",
              borderWidth: 1,
              borderColor: "#F0D6BA",
            }}
          >
            <Text style={{ color: "#6B4E00", fontSize: 13, lineHeight: 18 }}>
              {t("historyRecoveredOffer", {
                number: offer.count,
                defaultValue:
                  "{{number}} report(s) from an earlier version of Health Age were found on this computer while your account was signed in. That is not proof they are yours. Review them to decide whether to add them to your account.",
              })}
            </Text>
            <View style={{ flexDirection: "row", gap: 16, marginTop: 8 }}>
              <TouchableOpacity onPress={() => reviewOffer(offer)} disabled={offerBusy}>
                <Text style={{ color: "#0B9FD4", fontWeight: "bold" }}>
                  {t("historyOfferReview", { defaultValue: "Review…" })}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setDismissedOffers((prev) => [...prev, offerKey(offer)])}
              >
                <Text style={{ color: "#92979f", fontWeight: "bold" }}>
                  {t("historyOfferNotNow", { defaultValue: "Not now" })}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      <View
        style={{
          flexDirection: "row",
          justifyContent: "center",
          alignItems: "center",
          marginVertical: 10,
          gap: 10,
          width: "100%",
        }}
      >
        <Button
          title="Hs_List"
          style={{ padding: 5 }}
          // `inactive`, not `disabled`: the unselected tab must look pale but stay clickable over its whole box.
          inactive={tab == "Group"}
          onPress={() => {
            setTab("List");
            if (tab == "Group") {
              setIsSelectAll(false);
            }
          }}
        ></Button>
        <Button
          onPress={() => {
            setTab("Group");
            setFilterModalVisible(false);
            if (tab == "List") {
              setIsSelectAll(false);
            }
          }}
          inactive={tab == "List"}
          title="Hs_Group"
          style={{ padding: 5 }}
        ></Button>
      </View>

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
                setSelectedGroupIdsToDelete([]);
              }}
            >
              <Font
                text={`Hs_Cancel`}
                style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
              ></Font>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                tab == "Group"
                  ? handleSelectAllToggleForGroups(visibleGroups)
                  : handleSelectAllToggle(reports);
              }}
            >
              <Font
                text={`Hs_SelectAll`}
                style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
              ></Font>
            </TouchableOpacity>
          </View>
        </>
      ) : tab == "Group" ? (
        groupsArray.length > 0 ? (
          <>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <View style={{ flexDirection: "row" }}>
                <Font
                  text={`total`}
                  style={{ fontSize: 11, color: "#92979f" }}
                ></Font>
                <Font
                  text={" " + `${reportsLength}` + " "}
                  style={{ fontSize: 11, color: "#92979f" }}
                ></Font>
                <Font
                  text={`reports`}
                  style={{ fontSize: 11, color: "#92979f" }}
                ></Font>
              </View>
              <View
                style={{ flexDirection: "row", gap: 10, alignItems: "center" }}
              >
                <TouchableOpacity onPress={() => setIsSelectAll(true)}>
                  <Font
                    text={`select`}
                    style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
                  ></Font>
                </TouchableOpacity>
                {/* <View
                style={{
                  padding: 10,
                  borderWidth: 1,
                  borderColor: "#EAECF1",
                  borderRadius: 999999,
                }}
              >
                <Image
                  source={icons.edit}
                  style={{ width: 14, height: 14 }}
                ></Image>
              </View> */}
              </View>
            </View>
          </>
        ) : (
          <></>
        )
      ) : tab == "List" ? (
        reports.length > 0 ? (
          <>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              {/* <Font
                text={`Total ${reports.length} reports`}
                style={{ fontSize: 11, color: "#92979f" }}
              ></Font> */}
              <View style={{ flexDirection: "row" }}>
                <Font
                  text={`total`}
                  style={{ fontSize: 11, color: "#92979f" }}
                ></Font>
                <Font
                  text={" " + `${reportsLength}` + " "}
                  style={{ fontSize: 11, color: "#92979f" }}
                ></Font>
                <Font
                  text={`reports`}
                  style={{ fontSize: 11, color: "#92979f" }}
                ></Font>
              </View>
              <View
                style={{ flexDirection: "row", gap: 10, alignItems: "center" }}
              >
                <TouchableOpacity onPress={() => setIsSelectAll(true)}>
                  <Font
                    text={`select`}
                    style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
                  ></Font>
                </TouchableOpacity>
                {/* <View
                style={{
                  padding: 10,
                  borderWidth: 1,
                  borderColor: "#EAECF1",
                  borderRadius: 999999,
                }}
              >
                <Image
                  source={icons.edit}
                  style={{ width: 14, height: 14 }}
                ></Image>
              </View> */}
              </View>
            </View>
          </>
        ) : (
          <></>
        )
      ) : (
        <></>
      )}
      <ScrollView>
        <View
          style={{
            flexDirection: "column",
            justifyContent: "center",
            paddingBottom: 200,
          }}
        >
          {tab == "List" ? (
            reports.length ? (
              <View>
                {reports.map((val, index) => {
                  const reportDetails = safeJsonParse<any>(val.report_data, {});
                  const answersArray = safeJsonParse<any[]>(val.answers, []);
  // F7: Removed log containing complete reportDetails (sensitive health information)
                  const displayName =
                    reportDetails?.name ??
                    reportDetails?.Name ??
                    (val as any)?.user_name ??
                    (val as any)?.userName ??
                    "Unknown";
                  const displayGender =
                    reportDetails?.gender ?? reportDetails?.Gender ?? "Unknown";
                  const displayAge = reportDetails?.age ?? reportDetails?.Age ?? "-";
                  const displayHeight =
                    reportDetails?.height ?? reportDetails?.Height ?? "-";
                  const displayWeight =
                    reportDetails?.weight ?? reportDetails?.Weight ?? "-";
                  const displayHealthAge =
                    reportDetails?.healthAge ??
                    reportDetails?.HealthAge ??
                    reportDetails?.health_age ??
                    "-";

                  return (
                    <TouchableOpacity
                      onPress={() => {
                        if (isSelectAll) {
                          handleCheckboxToggle(val.id);
                          return;
                        }
                        navigateToReport(reportDetails, answersArray, val.id, val.date);
                      }}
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
                          text={String(displayName)}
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
                            text={String(displayGender)}
                            style={{
                              color: "#274273",
                              fontWeight: 500,
                              fontSize: 11,
                            }}
                          ></Font>
                          <Font
                            text={String(displayAge)}
                            style={{
                              color: "#274273",
                              fontWeight: 500,
                              fontSize: 11,
                            }}
                          ></Font>
                          <Font
                            text={String(displayHeight)}
                            style={{
                              color: "#274273",
                              fontWeight: 500,
                              fontSize: 11,
                            }}
                          ></Font>
                          <Font
                            text={String(displayWeight)}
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
                          style={{
                            flexDirection: "row",
                            justifyContent: "center",
                          }}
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
                            text={` : ${String(displayHealthAge)}`}
                            style={{
                              color: "#274273",
                              fontWeight: 700,
                              fontSize: 12,
                            }}
                          ></Font>
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            navigateToReport(reportDetails, answersArray, val.id, val.date);
                          }}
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
                {hasMore && (
                  <TouchableOpacity
                    onPress={loadMore}
                    style={{ padding: 10, alignItems: "center" }}
                  >
                    <Text style={{ color: "#0B9FD4", fontWeight: "bold" }}>
                      {isLoadingMore ? "Loading..." : "Load More"}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : historyStatus === "loading" ? (
              // First read still in flight: say so instead of flashing "Nothing yet".
              <View style={{ alignItems: "center", paddingVertical: 40, gap: 12 }}>
                <ActivityIndicator size="large" color="#0B9FD4" />
                <Text style={{ color: "#92979f" }}>{t("loading")}</Text>
              </View>
            ) : historyStatus === "error" ? (
              // A failed read is NOT an empty history. Nothing was deleted; offer a retry.
              <View style={{ alignItems: "center", paddingVertical: 40, gap: 12 }}>
                <Text style={{ color: "#262F40", fontSize: 16, fontWeight: "600", textAlign: "center" }}>
                  {historyError === "unreadable"
                    ? t("historyUnreadable", {
                        defaultValue:
                          "Your saved reports could not be read. They have not been deleted or changed.",
                      })
                    : t("historyLoadFailed", {
                        defaultValue:
                          "Your reports could not be loaded right now. They have not been deleted.",
                      })}
                </Text>
                <TouchableOpacity onPress={() => fetchReports(true)} style={{ padding: 10 }}>
                  <Text style={{ color: "#0B9FD4", fontWeight: "bold" }}>{t("retryLabel")}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View
                style={{
                  flexDirection: "column",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <View
                  style={{ flexDirection: "row", justifyContent: "center" }}
                >
                  <Image
                    source={icons.NothingYet}
                    style={{ width: 225, height: 150 }}
                  ></Image>
                </View>
                <Font
                  text="Hs_Nothing"
                  style={{ fontSize: 18, fontWeight: 600, color: "#262F40" }}
                ></Font>
                <Font
                  text="Hs_NothingDesc"
                  style={{
                    fontSize: 14,
                    fontWeight: 400,
                    color: "#262F40",
                    textAlign: "center",
                  }}
                ></Font>
                {showNothingFoundHint ? (
                  // The automatic check for earlier-version history found nothing. Said plainly, with
                  // its limit, because the check is a heuristic and can miss older history.
                  <View style={{ marginTop: 16, paddingHorizontal: 12, alignItems: "center", gap: 8 }}>
                    <Text style={{ color: "#5B6573", fontSize: 12, lineHeight: 17, textAlign: "center" }}>
                      {t("historyRecoveryNothingFound", {
                        defaultValue:
                          "No history from earlier versions of the desktop app was found automatically. This check can miss older history, so that does not mean none was saved.",
                      })}
                    </Text>
                    <TouchableOpacity onPress={recheckRecovery} disabled={recheckBusy}>
                      <Text style={{ color: "#0B9FD4", fontWeight: "bold" }}>
                        {t("historyRecoveryCheckAgain", { defaultValue: "Check again" })}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            )
          ) : groupsError && groupsArray.length === 0 ? (
            // The groups could not be read. That is NOT "no groups": say so and offer a retry. Nothing
            // was deleted (see database.ts for the one-off preparation that can delay groups).
            <View style={{ alignItems: "center", paddingVertical: 40, gap: 12 }}>
              <Text style={{ color: "#262F40", fontSize: 16, fontWeight: "600", textAlign: "center" }}>
                {groupsError === "unavailable"
                  ? t("historyGroupsUnavailable", {
                      defaultValue:
                        "Groups are temporarily unavailable on this device. Your reports and groups have not been deleted.",
                    })
                  : t("historyGroupLoadFailed", {
                      defaultValue: "This group could not be loaded right now. Nothing has been deleted.",
                    })}
              </Text>
              <TouchableOpacity onPress={() => GetAllGroupsAvailable()} style={{ padding: 10 }}>
                <Text style={{ color: "#0B9FD4", fontWeight: "bold" }}>{t("retryLabel")}</Text>
              </TouchableOpacity>
            </View>
          ) : visibleGroups.length ? (
            visibleGroups.map((val, index) => (
              <TouchableOpacity
                onPress={() => {
                  if (isSelectAll) {
                    handleCheckboxToggleForGroups(val.id);
                    return;
                  }
                  navigation.navigate("GroupDetailsScreen", {
                    groupName: val.name,
                    groupId: val.id,
                  });
                }}
                key={index}
                style={{
                  borderWidth: 1,
                  borderColor: isSelectedGroup(val.id) ? "#284374" : "#F2F5F9",
                  backgroundColor: isSelectedGroup(val.id)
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
                    text={val.name}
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
                      gap: 10,
                    }}
                  >
                    <Font
                      text={val.created_at}
                      style={{
                        color: "#92979f",
                        fontWeight: 400,
                        fontSize: 11,
                      }}
                    ></Font>
                    {isSelectAll && (
                      <CheckBox
                        value={isSelectedGroup(val.id)}
                        setValue={() => handleCheckboxToggleForGroups(val.id)}
                      ></CheckBox>
                    )}
                  </View>
                </View>

                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    gap: 20,
                    marginTop: 10,
                  }}
                >
                  <View
                    style={{ flexDirection: "row", justifyContent: "center" }}
                  >
                    <Font
                      text={`${val.report_count} `}
                      style={{
                        color: "#274273",
                        fontWeight: 700,
                        fontSize: 12,
                      }}
                    ></Font>
                    <Font
                      text="Hs_Reports"
                      style={{
                        color: "#274273",
                        fontWeight: 700,
                        fontSize: 12,
                      }}
                    ></Font>
                  </View>
                  <View
                    style={{ flexDirection: "row", alignItems: "center", gap: 16 }}
                  >
                    <TouchableOpacity
                      onPress={() => handleExport(val.id, val.name)}
                      disabled={exportingGroupId !== null}
                      accessibilityRole="button"
                      accessibilityLabel={`${t("exportCsv")}: ${val.name}`}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 4,
                        opacity: exportingGroupId !== null ? 0.5 : 1,
                      }}
                    >
                      <Image
                        source={icons.csv}
                        style={{ width: 16, height: 16 }}
                        resizeMode="contain"
                      />
                      <Font
                        text="exportCsv"
                        style={{ color: "#0B9FD4", fontWeight: 500, fontSize: 13 }}
                      ></Font>
                    </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      navigation.navigate("GroupDetailsScreen", {
                        groupName: val.name,
                        groupId: val.id,
                      });
                    }}
                    // onPress={() =>
                    //   navigation.navigate("GroupDetailsScreen", {
                    //     groupName: val.name,
                    //     groupId: val.id,
                    //   })
                    // }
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
                </View>
              </TouchableOpacity>
            ))
          ) : (
            <>
              <View
                style={{
                  flexDirection: "column",
                  justifyContent: "center",
                  marginTop: 40,
                  gap: 10,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "center",
                    alignItems: "center",
                  }}
                >
                  <Font text="Hs_Nothing"></Font>
                </View>
              </View>
            </>
          )}
        </View>
      </ScrollView>
      {tab == "Group" && !isSelectAll && (
        <View
          style={{
            position: "absolute",
            bottom: 0,
            right: 0,
            left: 0,
            padding: 10,
          }}
        >
          <Button
            title="Hs_Create"
            style={{ padding: 10 }}
            onPress={() => {
              setIsGroupModalVisible(true);
              setIsNewGroupPressed(true);
            }}
          ></Button>
        </View>
      )}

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
            text="Hs_Confirmation"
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
                toggleModal();
              }}
            ></Button>
            <Button
              type="delete"
              title="Hs_Delete"
              style={{ padding: 10 }}
              onPress={async () => {
                if (tab == "Group") {
                  await deleteGroupByArrayOfId();
                } else {
                  await deleteItemByArrayOfId(selectedReportIds);
                }
                toggleModal();
              }}
            ></Button>
          </View>
        </View>
      </Modal>

      {/* Group modal  */}
      <Modal
        isVisible={isGroupModalVisible}
        onBackdropPress={toggleGroupModal}
        onBackButtonPress={toggleGroupModal}
        onSwipeComplete={toggleGroupModal}
        swipeDirection="down"
        style={styles.modal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 24 : 0}
        >
          <View
            style={[
              styles.modalContent,
              {
                // A hardcoded 600 was taller than the viewport itself on small
                // phones (e.g. 320x568) - this is a bottom-sheet modal, so the
                // excess just pushed its top (title, search) off-screen. Capping
                // to a fraction of the actual window height keeps it on-screen at
                // any size while still giving the group list room to scroll.
                height: isExistingGroupPressed
                  ? Math.min(600, windowHeight * 0.75)
                  : "auto",
              },
            ]}
          >
          <Font
            text={
              isNewGroupPressed
                ? "Hs_NewGroup"
                : isExistingGroupPressed
                ? "Hs_ExistingGroup"
                : "Hs_Group"
            }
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
          {isNewGroupPressed ? (
            <>
              <CustomInput
                title="Hs_GroupName"
                placeHolder={t("Hs_EnterGroupName")}
                value={newGroupName}
                onChangeText={(val) => setNewGroupName(val)}
              ></CustomInput>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: 10,
                  marginVertical: 20,
                }}
              >
                <Button
                  onPress={() => {
                    setIsGroupModalVisible(false);
                    setIsNewGroupPressed(false);
                    setNewGroupName("");
                  }}
                  type="cancel"
                  title="Hs_Cancel"
                  style={{ padding: 10 }}
                ></Button>
                <Button
                  // disabled={!newGroupName}
                  title="Hs_Create"
                  style={{ padding: 10 }}
                  onPress={() => createAndAddToGroup()}
                ></Button>
              </View>
            </>
          ) : isExistingGroupPressed ? (
            <>
              <View
                style={{
                  width: "100%",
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
                  value={searchGroupName}
                  placeholder={t("Hs_Search")}
                  placeholderTextColor={"#b2b2b2"}
                  onChangeText={(val) => setSearchGroupName(val)}
                  style={{ padding: 10 }}
                />
              </View>

              <ScrollView
                contentContainerStyle={{ flexGrow: 1 }}
                keyboardShouldPersistTaps="handled"
              >
                {groupsArray.map((val, index) => (
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedGroupIdsToAddReport(val.id);
                    }}
                    key={index}
                    style={{
                      width: "100%",
                      // flex:1,
                      borderWidth: 1,
                      backgroundColor: isSelectedGroupToAddAReport(val.id)
                        ? "#dfe9f0"
                        : "white",
                      borderColor: isSelectedGroupToAddAReport(val.id)
                        ? "#274273"
                        : "#F2F5F9",
                      borderRadius: 20,
                      padding: 10,
                      marginVertical: 10,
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
                        text={val.name}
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
                          gap: 10,
                        }}
                      >
                        <Font
                          text={val.created_at}
                          style={{
                            color: "#92979f",
                            fontWeight: 400,
                            fontSize: 11,
                          }}
                        ></Font>
                        <CheckBox
                          value={isSelectedGroupToAddAReport(val.id)}
                          setValue={() =>
                            setSelectedGroupIdsToAddReport(val.id)
                          }
                        ></CheckBox>
                      </View>
                    </View>

                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        gap: 20,
                        marginTop: 10,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "center",
                        }}
                      >
                        <Font
                          text={`${val.report_count} `}
                          style={{
                            color: "#274273",
                            fontWeight: 700,
                            fontSize: 12,
                          }}
                        ></Font>
                        <Font
                          text="reports"
                          style={{
                            color: "#274273",
                            fontWeight: 700,
                            fontSize: 12,
                          }}
                        ></Font>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: 10,
                  marginVertical: 20,
                }}
              >
                <Button
                  onPress={() => {
                    setIsNewGroupPressed(false);
                    setNewGroupName("");
                    setIsExistingGroupPressed(false);
                    // setIsGroupModalVisible(false)
                  }}
                  type="cancel"
                  title="Hs_Cancel"
                  style={{ padding: 10 }}
                ></Button>
                <Button
                  title="Hs_save"
                  style={{ padding: 10 }}
                  onPress={() => runGroupAction(async () => {
                    if (!selectedGroupIdsToAddReport) return;
                    try {
                      // Only this account's own reports, into this account's own group.
                      await addReportsToGroup(
                        selectedGroupIdsToAddReport,
                        selectedReportIds
                      );
                    } catch (error) {
                      console.error("Failed to add the reports to the group:", error);
                      notify(
                        t("errorTitle"),
                        groupActionErrorText(
                          error,
                          t("historyGroupFailed", {
                            defaultValue: "The group could not be updated. Nothing was deleted. Please try again.",
                          })
                        )
                      );
                      GetAllGroupsAvailable();
                      return;
                    }
                    // notify, not Alert.alert: the latter shows nothing on web/Electron.
                    notify(t("addedToGroup"));
                    GetAllGroupsAvailable();
                    setSelectedReportIds([]);
                    setIsGroupModalVisible(false);
                    setNewGroupName("");
                    setIsExistingGroupPressed(false);
                  })}
                ></Button>
              </View>
            </>
          ) : (
            <>
              <TouchableOpacity
                onPress={() => setIsNewGroupPressed(true)}
                style={{
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: 14,
                  backgroundColor: "#f9fafc",
                  marginVertical: 5,
                  paddingVertical: 16,
                  paddingHorizontal: 12,
                  borderRadius: 999999,
                  width: "100%",
                  alignItems: "center",
                }}
              >
                <Font
                  text="Hs_NewGroup"
                  style={{
                    color: "#0B9FD4",
                    fontWeight: 500,
                    fontSize: 16,
                  }}
                ></Font>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setIsExistingGroupPressed(true)}
                style={{
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: 14,
                  backgroundColor: "#f9fafc",
                  marginVertical: 5,
                  paddingVertical: 16,
                  paddingHorizontal: 12,
                  borderRadius: 999999,
                  width: "100%",
                  alignItems: "center",
                }}
              >
                <Font
                  text="Hs_ExistingGroup"
                  style={{ color: "#274273", fontWeight: 500, fontSize: 16 }}
                ></Font>
              </TouchableOpacity>
            </>
          )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <DeleteMessageModal
        visible={isDeleted}
        onClose={() => setIsDeleted(false)}
      ></DeleteMessageModal>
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
            // title="Hs_Group"
            title={tab == "Group" ? "Hs_Cancel" : "Hs_Group"}
            style={{ padding: 10 }}
            onPress={() => {
              if (tab == "Group") {
                setIsSelectAll(false);
                setSelectedReportIds([]);
                setSelectedGroupIdsToDelete([]);
              } else {
                if (selectedReportIds.length > 0) {
                  setIsGroupModalVisible(true);
                }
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
              }
              if (selectedGroupIdsToDelete.length > 0) {
                toggleModal();
              }
            }}
          ></Button>
        </View>
      )}
      <FilterModal
        isModalVisible={filterModalVisible && tab !== "Group"}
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
      {/* { isUpgradeModalVisible && <UpgradeModal
        visible={true}
        onClose={() => {
          setIsUpgradeModalVisible(false);
          navigation.goBack();
        }}
        navigationTo={() => {setIsUpgradeModalVisible(false); navigation.navigate("Purchase")}}
      ></UpgradeModal>} */}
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
  syncBanner: {
    minHeight: 36,
    borderRadius: 10,
    backgroundColor: "#F0F8FC",
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  syncBannerText: {
    color: "#274273",
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
  },
  text: {
    fontSize: 24,
  },
  button: {
    backgroundColor: "#007BFF",
    padding: 12,
    borderRadius: 8,
  },
  buttonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "bold",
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

export default HistoryScreen;
