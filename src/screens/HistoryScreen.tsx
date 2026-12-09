import React, { useCallback } from "react";
import {
  View,
  StyleSheet,
  TextInput,
  Pressable,
  ScrollView,
  BackHandler,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { icons } from "../components/images";
import { DrawerScreenProps } from "@react-navigation/drawer";
import { DrawerParamList, StackParamList } from "../navigation/DrawerNavigator";
import { StackNavigationProp } from "@react-navigation/stack";
import {
  useFocusEffect,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { DeleteMessageModal } from "../components/modal";
import {
  addReportsToGroup,
  createGroup,
  deleteGroups,
  deleteReports,
  getAllGroups,
  getAllReports,
  getTotalReportCount,
} from "../components/utils/reportService";
import { HealthReport } from "../components/utils/types";
import FilterModal from "../components/filterModal";
import { useTranslation } from "react-i18next";
import UpgradeModal from "../components/upgradeModal";
import { verifySubscriptionStatus } from "../components/utils/purchase";
import { useDirection } from "../components/utils/rtl";
import { notify } from "../components/utils/notify";
import { useDiscardDraftWhenRouteRemoved, useRouteDraft } from "../components/utils/screenDraft";
import { isReportStorageError } from "../components/utils/historyStorage";
import {
  ActionButton,
  BottomBar,
  CardGrid,
  Chip,
  EmptyState,
  FilterButton,
  HText,
  IconName,
  NoticeCard,
  PageHeader,
  SearchField,
  SegmentedTabs,
  SelectIndicator,
  StatPill,
  StateMessage,
  SyncStatus,
  SyncTone,
  ViewModeToggle,
} from "../components/history/historyPrimitives";
import { ConfirmDialog, DialogSheet } from "../components/history/HistoryDialogs";
import GroupCard from "../components/history/GroupCard";
import GroupTable from "../components/history/GroupTable";
import ReportCard from "../components/history/ReportCard";
import ReportTable from "../components/history/ReportTable";
import { useHistoryViewMode } from "../components/history/useHistoryViewMode";
import { useGroupCsvExport } from "../components/history/useGroupCsvExport";
import {
  HISTORY_MAX_WIDTH,
  HISTORY_TABLE_MIN_WIDTH,
  HISTORY_WIDE_TOOLBAR_WIDTH,
  columnsForWidth,
  historyColors,
  historyFontFamily,
  historyRadius,
  noOutline,
} from "../components/history/historyTheme";
import {
  buildFilterChips,
  countActiveFilters,
  describeReport,
  localDateKey,
  safeJsonParse,
} from "../components/history/reportDisplay";
import { useFilterNameSearch } from "../components/history/useFilterNameSearch";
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

// A group as the list shows it: a row from getAllGroups (which adds report_count, and created_at as a date).
type GroupRow = {
  id: string;
  name: string;
  report_count: number | string;
  created_at?: string;
  [column: string]: any;
};

// The screen takes no props (it reads navigation and route through hooks); NavigationProps types that navigation object, it is not
// the component's props.
const HistoryScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProps>();
  const route = useRoute();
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

      // The stored rows carry `user_name: string | null`; HealthReport types it `string | undefined`.
      const rows = newData as HealthReport[];
      setReports((prev) => (reset ? rows : [...prev, ...rows]));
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
  const [groupsArray, setGroupsArray] = React.useState<GroupRow[]>([]);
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
  // False until the first read of this account's groups has finished, so "No groups yet" is never
  // shown while they are still being read.
  const [groupsLoaded, setGroupsLoaded] = React.useState(false);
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

  // The group name was left empty when Create was pressed: the dialog says so under the field.
  const [groupNameInvalid, setGroupNameInvalid] = React.useState(false);
  React.useEffect(() => {
    if (!isGroupModalVisible) setGroupNameInvalid(false);
  }, [isGroupModalVisible]);

  const createAndAddToGroup = () => {
    if (newGroupName.trim() === "") {
      // Was a silent no-op (then an alert): the dialog now shows what is missing next to the field.
      setGroupNameInvalid(true);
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

      setGroupsArray(res as any[]);
      setGroupsError(null);
      setGroupsLoaded(true);
    } catch (error) {
      // A failed read must not crash the screen, and must not look like "no groups": say so. The
      // groups already shown for this account are kept (nothing was deleted).
      console.warn("Failed to load groups:", error);
      if (startedFor !== ownerKeyRef.current) return;
      setGroupsError(isReportStorageError(error) && error.code === "migration-failed" ? "unavailable" : "failed");
      // The read finished (badly): the error state is shown, not "loading".
      setGroupsLoaded(true);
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
    setGroupsLoaded(false);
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

  // Export CSV for a group: the same flow the History screen has always run, now shared with the
  // group's own screen (components/history/useGroupCsvExport.ts).
  const { exportingGroupId, exportGroup } = useGroupCsvExport();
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

  // ---------------------------------------------------------------------------------------------
  // Presentation only: layout measurements, the debounced search box, and the labels derived for
  // display. Nothing below reads or writes storage; it only decides how the state above is shown.
  // ---------------------------------------------------------------------------------------------
  const { width: windowWidth } = useWindowDimensions();
  const { flipIcon } = useDirection();
  // The width of the page content itself (inside the desktop shell's sidebar and padding), so the
  // card grid and toolbar follow the space actually available, not the whole window.
  const [contentWidth, setContentWidth] = React.useState(0);
  const layoutWidth = contentWidth || windowWidth;
  const columns = columnsForWidth(layoutWidth);
  const wideToolbar = layoutWidth >= HISTORY_WIDE_TOOLBAR_WIDTH;
  // Cards or a table. A table needs room for its columns; narrower than that it becomes compact rows.
  const [viewMode, setViewMode] = useHistoryViewMode(draftKey);
  const tableWide = layoutWidth >= HISTORY_TABLE_MIN_WIDTH;

  // The List search box edits the same `filterName` the Filter dialog edits (see the hook).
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

  const inGroupTab = tab == "Group";
  const selectedCount = inGroupTab ? selectedGroupIdsToDelete.length : selectedReportIds.length;
  const allSelected = inGroupTab
    ? visibleGroups.length > 0 && visibleGroups.every((group: any) => selectedGroupIdsToDelete.includes(group.id))
    : reports.length > 0 && reports.every((report) => selectedReportIds.includes(report.id));
  const cancelSelection = () => {
    setIsSelectAll(false);
    setSelectedReportIds([]);
    setSelectedGroupIdsToDelete([]);
  };
  const toggleSelectAll = () => {
    if (allSelected) {
      if (inGroupTab) setSelectedGroupIdsToDelete([]);
      else setSelectedReportIds([]);
      return;
    }
    if (inGroupTab) handleSelectAllToggleForGroups(visibleGroups);
    else handleSelectAllToggle(reports);
  };
  const openNewGroup = () => {
    setIsGroupModalVisible(true);
    setIsNewGroupPressed(true);
  };
  const hasItems = inGroupTab ? groupsArray.length > 0 : reports.length > 0;

  // Sync status. The wording and the order of the checks are the screen's original; only the way it
  // is shown changed (a compact status pill, translated).
  const syncUpgradeToday = reportSync.entitlementChecked && !reportSync.canSyncHistory;
  const syncTodayText = t("historySyncTodayUpgrade", {
    defaultValue: "Today's reports sync. Upgrade to Pro to sync full report history.",
  });
  const syncView = ((): { tone: SyncTone; icon: IconName; text: string } => {
    if (reportSync.status === "syncing") {
      return { tone: "info", icon: "sync-outline", text: t("historySyncSyncing", { defaultValue: "Syncing reports…" }) };
    }
    if (reportSync.status === "premium_required" || reportSync.status === "restricted") {
      return {
        tone: "warn",
        icon: "lock-closed-outline",
        text:
          reportSync.message ||
          t("historySyncUpgrade", {
            defaultValue: "Upgrade to Pro to sync full report history. Your saved reports remain on this device.",
          }),
      };
    }
    if (reportSync.status === "synced") {
      return syncUpgradeToday
        ? { tone: "warn", icon: "lock-closed-outline", text: syncTodayText }
        : { tone: "success", icon: "cloud-done-outline", text: t("historySyncSynced", { defaultValue: "Reports synced" }) };
    }
    if (reportSync.status === "conflict") {
      return {
        tone: "warn",
        icon: "warning-outline",
        text: t("historySyncConflict", {
          defaultValue: "A report changed on another device. Your local copy was preserved for review.",
        }),
      };
    }
    if (reportSync.status === "offline") {
      return {
        tone: "warn",
        icon: "cloud-offline-outline",
        text:
          reportSync.pendingCount === 1
            ? t("historySyncOfflineOne", { defaultValue: "1 change waiting for a connection" })
            : t("historySyncOfflineMany", {
                number: reportSync.pendingCount,
                defaultValue: "{{number}} changes waiting for a connection",
              }),
      };
    }
    if (reportSync.status === "error") {
      return {
        tone: "danger",
        icon: "alert-circle-outline",
        text: t("historySyncError", { defaultValue: "Report sync failed. Tap to retry." }),
      };
    }
    if (reportSync.pendingCount > 0) {
      return {
        tone: "info",
        icon: "cloud-upload-outline",
        text:
          reportSync.pendingCount === 1
            ? t("historySyncPendingOne", { defaultValue: "1 change waiting to sync" })
            : t("historySyncPendingMany", {
                number: reportSync.pendingCount,
                defaultValue: "{{number}} changes waiting to sync",
              }),
      };
    }
    if (syncUpgradeToday) return { tone: "warn", icon: "lock-closed-outline", text: syncTodayText };
    return { tone: "neutral", icon: "cloud-outline", text: t("historySyncIdle", { defaultValue: "Tap to sync reports" }) };
  })();

  const groupCountText =
    groupsArray.length === 1
      ? t("historyGroupCountOne", { defaultValue: "1 group" })
      : t("historyGroupCountMany", { number: groupsArray.length, defaultValue: "{{number}} groups" });
  const listCountText =
    activeFilterCount > 0
      ? t("historyFilteredResults", { defaultValue: "Filtered results" })
      : t("historyShowingCount", {
          shown: reports.length,
          total: Math.max(reportsLength, reports.length),
          defaultValue: "Showing {{shown}} of {{total}} reports",
        });

  // The rows both views draw (cards or table), built once so they cannot drift apart.
  const reportEntries =
    tab == "List"
      ? reports.map((val) => {
          const reportDetails = safeJsonParse<any>(val.report_data, {});
          const answersArray = safeJsonParse<any[]>(val.answers, []);
          // F7: Removed log containing complete reportDetails (sensitive health information)
          const open = () => navigateToReport(reportDetails, answersArray, val.id, val.date);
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
        })
      : [];
  const groupEntries = visibleGroups.map((val) => {
    const openGroup = () =>
      navigation.navigate("GroupDetailsScreen", {
        groupName: val.name,
        groupId: val.id,
      });
    return {
      id: val.id,
      name: val.name,
      reportCount: val.report_count,
      createdAt: val.created_at,
      selected: isSelectedGroup(val.id),
      exporting: exportingGroupId === val.id,
      onPress: () => {
        if (isSelectAll) {
          handleCheckboxToggleForGroups(val.id);
          return;
        }
        openGroup();
      },
      onView: openGroup,
      onExport: () => exportGroup(val.id, val.name),
    };
  });

  const existingGroupMatches = groupsArray.filter((group: { name?: string }) =>
    String(group?.name ?? "")
      .toLowerCase()
      .includes(searchGroupName.trim().toLowerCase())
  );

  return (
    <View style={styles.container}>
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
            title={t("history")}
            subtitle={t("historySubtitle", {
              defaultValue: "View and manage your previous health assessments.",
            })}
          >
            <StatPill icon="documents-outline" label={`${t("total")} ${reportsLength} ${t("reports")}`} />
          </PageHeader>

          {user?.id ? (
            <SyncStatus
              tone={syncView.tone}
              icon={syncView.icon}
              text={syncView.text}
              busy={reportSync.status === "syncing"}
              disabled={reportSync.status === "syncing" || reportSync.status === "conflict"}
              onPress={() => {
                if (
                  reportSync.status === "premium_required" ||
                  ((reportSync.status === "synced" || reportSync.status === "idle") &&
                    reportSync.entitlementChecked &&
                    !reportSync.canSyncHistory)
                ) {
                  navigation.navigate("Purchase");
                  return;
                }
                void reportSync.syncNow().then(() => fetchReports(true));
              }}
            />
          ) : null}

          {(movableGuest && !dismissedNotices.includes("guest-transfer")) ||
          protectionNotices.some((notice) => !dismissedNotices.includes(notice.key)) ||
          offers.some((offer) => !dismissedOffers.includes(offerKey(offer))) ? (
            <View style={{ gap: 10 }}>
              {movableGuest && !dismissedNotices.includes("guest-transfer") ? (
                <NoticeCard
                  tone="success"
                  text={t("guestTransferBanner", {
                    number: movableGuest.reports,
                    defaultValue:
                      "{{number}} report(s) were created on this device before you signed in. They are not part of your account yet.",
                  })}
                  actions={[
                    {
                      label: t("historyOfferReview", { defaultValue: "Review…" }),
                      onPress: reviewGuestTransfer,
                      disabled: transferBusy,
                      primary: true,
                    },
                    {
                      label: t("historyNoticeHide", { defaultValue: "Hide" }),
                      onPress: () => setDismissedNotices((prev) => [...prev, "guest-transfer"]),
                    },
                  ]}
                />
              ) : null}
              {protectionNotices
                .filter((notice) => !dismissedNotices.includes(notice.key))
                .map((notice) => (
                  <NoticeCard
                    key={notice.key}
                    tone="info"
                    text={notice.text}
                    actions={[
                      ...(notice.canRecheck
                        ? [
                            {
                              label: t("historyRecoveryCheckAgain", { defaultValue: "Check again" }),
                              onPress: recheckRecovery,
                              disabled: recheckBusy,
                              primary: true,
                            },
                          ]
                        : []),
                      {
                        label: t("historyNoticeHide", { defaultValue: "Hide" }),
                        onPress: () => setDismissedNotices((prev) => [...prev, notice.key]),
                      },
                    ]}
                  />
                ))}
              {offers
                .filter((offer) => !dismissedOffers.includes(offerKey(offer)))
                .map((offer) => (
                  <NoticeCard
                    key={offerKey(offer)}
                    tone="warn"
                    text={t("historyRecoveredOffer", {
                      number: offer.count,
                      defaultValue:
                        "{{number}} report(s) from an earlier version of Health Age were found on this computer while your account was signed in. That is not proof they are yours. Review them to decide whether to add them to your account.",
                    })}
                    actions={[
                      {
                        label: t("historyOfferReview", { defaultValue: "Review…" }),
                        onPress: () => reviewOffer(offer),
                        disabled: offerBusy,
                        primary: true,
                      },
                      {
                        label: t("historyOfferNotNow", { defaultValue: "Not now" }),
                        onPress: () => setDismissedOffers((prev) => [...prev, offerKey(offer)]),
                      },
                    ]}
                  />
                ))}
            </View>
          ) : null}

          {/* Toolbar: view switch, search, filter. One row when there is room, stacked otherwise. */}
          <View
            style={{
              flexDirection: wideToolbar ? "row" : "column",
              alignItems: wideToolbar ? "center" : "stretch",
              gap: 12,
            }}
          >
            <SegmentedTabs
              style={wideToolbar ? { width: 260 } : undefined}
              value={tab}
              options={[
                { key: "List", label: t("Hs_List"), icon: "list-outline" },
                { key: "Group", label: t("Hs_Group"), icon: "folder-open-outline" },
              ]}
              onChange={(key) => {
                if (key === "List") {
                  setTab("List");
                  if (tab == "Group") {
                    setIsSelectAll(false);
                  }
                } else {
                  setTab("Group");
                  setFilterModalVisible(false);
                  if (tab == "List") {
                    setIsSelectAll(false);
                  }
                }
              }}
            />
            <View style={{ flex: wideToolbar ? 1 : undefined, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <SearchField
                style={{ flex: 1, minWidth: 0 }}
                value={inGroupTab ? groupListSearch : searchInput}
                onChangeText={inGroupTab ? setGroupListSearch : setSearchInput}
                placeholder={t("Hs_Search")}
                clearLabel={t("historyClearSearch", { defaultValue: "Clear search" })}
              />
              {inGroupTab ? null : (
                <FilterButton
                  label={t("Hs_Filter")}
                  count={activeFilterCount}
                  onPress={() => setFilterModalVisible(true)}
                />
              )}
            </View>
          </View>

          {!inGroupTab && activeFilterChips.length > 0 ? (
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
                {`${selectedCount} ${t("Hs_ItemsSelected")}`}
              </HText>
              <ActionButton
                variant="ghost"
                compact
                label={allSelected ? t("historyDeselectAll", { defaultValue: "Deselect all" }) : t("Hs_SelectAll")}
                onPress={toggleSelectAll}
              />
            </View>
          ) : hasItems ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              <HText style={{ fontSize: 13.5, color: historyColors.muted, flexShrink: 1 }}>
                {inGroupTab ? groupCountText : listCountText}
              </HText>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <ViewModeToggle
                  value={viewMode}
                  onChange={setViewMode}
                  cardsLabel={t("historyViewCards", { defaultValue: "Card view" })}
                  tableLabel={t("historyViewTable", { defaultValue: "Table view" })}
                />
                {inGroupTab ? (
                  <ActionButton compact icon="add" label={t("Hs_NewGroup")} onPress={openNewGroup} />
                ) : null}
                {hasItems ? (
                  <ActionButton
                    variant="secondary"
                    compact
                    icon="checkbox-outline"
                    label={t("select")}
                    onPress={() => setIsSelectAll(true)}
                  />
                ) : null}
              </View>
            </View>
          ) : null}

          {tab == "List" ? (
            reports.length ? (
              <View style={{ gap: 8 }}>
                {viewMode === "table" ? (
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
                )}
                {hasMore && (
                  <View style={{ alignItems: "center", paddingTop: 4 }}>
                    <ActionButton
                      variant="secondary"
                      label={isLoadingMore ? t("loading") : t("historyLoadMore", { defaultValue: "Load more" })}
                      loading={isLoadingMore}
                      onPress={loadMore}
                      style={{ minWidth: 200 }}
                    />
                  </View>
                )}
              </View>
            ) : historyStatus === "loading" ? (
              // First read still in flight: say so instead of flashing "Nothing yet".
              <StateMessage loading title={t("loading")} />
            ) : historyStatus === "error" ? (
              // A failed read is NOT an empty history. Nothing was deleted; offer a retry.
              <StateMessage
                title={
                  historyError === "unreadable"
                    ? t("historyUnreadable", {
                        defaultValue:
                          "Your saved reports could not be read. They have not been deleted or changed.",
                      })
                    : t("historyLoadFailed", {
                        defaultValue:
                          "Your reports could not be loaded right now. They have not been deleted.",
                      })
                }
                actionLabel={t("retryLabel")}
                onAction={() => fetchReports(true)}
              />
            ) : activeFilterCount > 0 ? (
              // Reports exist (or may), but none match what was typed / chosen.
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
              <EmptyState image={icons.NothingYet} title={t("Hs_Nothing")} message={t("Hs_NothingDesc")}>
                {showNothingFoundHint ? (
                  // The automatic check for earlier-version history found nothing. Said plainly, with
                  // its limit, because the check is a heuristic and can miss older history.
                  <View style={{ marginTop: 4, alignItems: "center", gap: 4 }}>
                    <HText style={{ color: historyColors.muted, fontSize: 12.5, lineHeight: 18, textAlign: "center" }}>
                      {t("historyRecoveryNothingFound", {
                        defaultValue:
                          "No history from earlier versions of the desktop app was found automatically. This check can miss older history, so that does not mean none was saved.",
                      })}
                    </HText>
                    <ActionButton
                      variant="ghost"
                      compact
                      label={t("historyRecoveryCheckAgain", { defaultValue: "Check again" })}
                      onPress={recheckRecovery}
                      disabled={recheckBusy}
                    />
                  </View>
                ) : null}
              </EmptyState>
            )
          ) : groupsError && groupsArray.length === 0 ? (
            // The groups could not be read. That is NOT "no groups": say so and offer a retry. Nothing
            // was deleted (see database.ts for the one-off preparation that can delay groups).
            <StateMessage
              title={
                groupsError === "unavailable"
                  ? t("historyGroupsUnavailable", {
                      defaultValue:
                        "Groups are temporarily unavailable on this device. Your reports and groups have not been deleted.",
                    })
                  : t("historyGroupLoadFailed", {
                      defaultValue: "This group could not be loaded right now. Nothing has been deleted.",
                    })
              }
              actionLabel={t("retryLabel")}
              onAction={() => GetAllGroupsAvailable()}
            />
          ) : visibleGroups.length ? (
            viewMode === "table" ? (
              <GroupTable
                items={groupEntries}
                selecting={isSelectAll}
                wide={tableWide}
                exportBusy={exportingGroupId !== null}
              />
            ) : (
              <CardGrid columns={columns}>
                {groupEntries.map((entry) => (
                  <GroupCard
                    key={entry.id}
                    name={entry.name}
                    reportCount={entry.reportCount}
                    createdAt={entry.createdAt}
                    selecting={isSelectAll}
                    selected={entry.selected}
                    exporting={entry.exporting}
                    exportBusy={exportingGroupId !== null}
                    onPress={entry.onPress}
                    onView={entry.onView}
                    onExport={entry.onExport}
                  />
                ))}
              </CardGrid>
            )
          ) : groupsArray.length > 0 ? (
            // Groups exist, but none match the search box.
            <EmptyState
              icon="search-outline"
              title={t("historyNoGroupMatchTitle", { defaultValue: "No matching groups" })}
              message={t("historyNoGroupMatchBody", {
                defaultValue: "No group name matches your search. Try a different name.",
              })}
              actionLabel={t("historyClearSearch", { defaultValue: "Clear search" })}
              onAction={() => setGroupListSearch("")}
            />
          ) : !groupsLoaded ? (
            <StateMessage loading title={t("loading")} />
          ) : (
            // No groups yet: explain what a group is and offer to make the first one right here.
            <EmptyState
              icon="folder-open-outline"
              title={t("historyNoGroupsTitle", { defaultValue: "No groups yet" })}
              message={t("historyNoGroupsBody", {
                defaultValue:
                  "Groups keep related reports together, such as a family, a clinic day or a health camp, so you can open them and export them to CSV as a set.",
              })}
              actionLabel={t("Hs_NewGroup")}
              actionIcon="add"
              onAction={openNewGroup}
            />
          )}
        </View>
      </ScrollView>

      {isSelectAll ? (
        <BottomBar>
          {layoutWidth >= 520 ? (
            <HText numberOfLines={1} style={{ flex: 1, fontSize: 14, fontWeight: "600", color: historyColors.navy }}>
              {`${selectedCount} ${t("Hs_ItemsSelected")}`}
            </HText>
          ) : null}
          <ActionButton
            grow
            variant="secondary"
            icon={inGroupTab ? "close" : "folder-open-outline"}
            // title={tab == "Group" ? "Hs_Cancel" : "Hs_Group"}
            label={inGroupTab ? t("Hs_Cancel") : t("Hs_Group")}
            disabled={!inGroupTab && selectedReportIds.length === 0}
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
            }}
            style={layoutWidth >= 520 ? { flexGrow: 0, flexBasis: 160 } : undefined}
          />
          <ActionButton
            grow
            variant="danger"
            icon="trash-outline"
            label={t("Hs_Delete")}
            disabled={selectedCount === 0}
            onPress={() => {
              if (selectedCount > 0) {
                toggleModal();
              }
            }}
            style={layoutWidth >= 520 ? { flexGrow: 0, flexBasis: 160 } : undefined}
          />
        </BottomBar>
      ) : null}

      {/* Delete confirmation */}
      <ConfirmDialog
        visible={isModalVisible}
        title={t("Hs_Confirmation")}
        message={
          inGroupTab
            ? t("historyDeleteGroupsMessage", {
                number: selectedGroupIdsToDelete.length,
                defaultValue: "{{number}} group(s) will be deleted. The reports inside them are kept.",
              })
            : t("historyDeleteReportsMessage", {
                number: selectedReportIds.length,
                defaultValue: "{{number}} report(s) will be deleted.",
              })
        }
        confirmLabel={t("Hs_Delete")}
        cancelLabel={t("Hs_Cancel")}
        onCancel={toggleModal}
        onConfirm={async () => {
          if (tab == "Group") {
            await deleteGroupByArrayOfId();
          } else {
            await deleteItemByArrayOfId(selectedReportIds);
          }
          toggleModal();
        }}
      />

      {/* Group dialog: choose New / Existing, name a new group, or pick an existing one */}
      <DialogSheet
        visible={isGroupModalVisible}
        onClose={toggleGroupModal}
        title={t(
          isNewGroupPressed ? "Hs_NewGroup" : isExistingGroupPressed ? "Hs_ExistingGroup" : "Hs_Group"
        )}
        subtitle={
          isNewGroupPressed || isExistingGroupPressed
            ? selectedReportIds.length > 0
              ? t("historyGroupSelectedReports", {
                  number: selectedReportIds.length,
                  defaultValue: "{{number}} selected report(s) will be added.",
                })
              : undefined
            : t("historyGroupChooseHint", {
                defaultValue: "Put the selected reports in a new group or in one you already have.",
              })
        }
      >
        {isNewGroupPressed ? (
          <>
            <View style={{ gap: 8 }}>
              <HText style={{ fontSize: 13, fontWeight: "600", color: historyColors.muted }}>
                {t("Hs_GroupName")}
              </HText>
              <View
                style={{
                  minHeight: 48,
                  justifyContent: "center",
                  paddingHorizontal: 14,
                  borderRadius: historyRadius.control,
                  borderWidth: 1.5,
                  borderColor: groupNameInvalid ? historyColors.danger : newGroupName ? historyColors.brand : historyColors.border,
                  backgroundColor: historyColors.surface,
                }}
              >
                <TextInput
                  value={newGroupName}
                  onChangeText={(val) => {
                    setNewGroupName(val);
                    if (groupNameInvalid) setGroupNameInvalid(false);
                  }}
                  placeholder={t("Hs_EnterGroupName")}
                  placeholderTextColor={historyColors.faint}
                  accessibilityLabel={t("Hs_GroupName")}
                  returnKeyType="done"
                  onSubmitEditing={() => createAndAddToGroup()}
                  style={[
                    { fontSize: 15, fontFamily: historyFontFamily, color: historyColors.ink, paddingVertical: 10 },
                    noOutline,
                  ]}
                />
              </View>
              {groupNameInvalid ? (
                <HText style={{ fontSize: 13, color: historyColors.dangerDark }}>
                  {t("validation.fieldRequired", { field: t("Hs_GroupName") })}
                </HText>
              ) : selectedReportIds.length === 0 ? (
                <HText style={{ fontSize: 13, color: historyColors.muted, lineHeight: 19 }}>
                  {t("historyGroupEmptyHint", {
                    defaultValue: "The group is created empty. You can add reports to it later.",
                  })}
                </HText>
              ) : null}
            </View>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <ActionButton
                grow
                variant="secondary"
                label={t("Hs_Cancel")}
                onPress={() => {
                  setIsGroupModalVisible(false);
                  setIsNewGroupPressed(false);
                  setNewGroupName("");
                }}
              />
              <ActionButton grow label={t("Hs_Create")} onPress={() => createAndAddToGroup()} />
            </View>
          </>
        ) : isExistingGroupPressed ? (
          <>
            <SearchField
              value={searchGroupName}
              onChangeText={(val) => setSearchGroupName(val)}
              placeholder={t("Hs_Search")}
              clearLabel={t("historyClearSearch", { defaultValue: "Clear search" })}
            />
            <ScrollView
              style={{ flexGrow: 0, maxHeight: 300 }}
              contentContainerStyle={{ gap: 8 }}
              keyboardShouldPersistTaps="handled"
            >
              {existingGroupMatches.length === 0 ? (
                <HText style={{ fontSize: 14, color: historyColors.muted, textAlign: "center", paddingVertical: 20 }}>
                  {groupsArray.length === 0
                    ? t("historyNoGroupsTitle", { defaultValue: "No groups yet" })
                    : t("historyNoGroupMatchTitle", { defaultValue: "No matching groups" })}
                </HText>
              ) : (
                existingGroupMatches.map((val: any, index: number) => {
                  const chosen = isSelectedGroupToAddAReport(val.id);
                  return (
                    <Pressable
                      key={val.id ?? index}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: chosen }}
                      accessibilityLabel={val.name}
                      onPress={() => {
                        setSelectedGroupIdsToAddReport(val.id);
                      }}
                      style={(state) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        padding: 12,
                        borderRadius: historyRadius.control,
                        borderWidth: chosen ? 2 : 1,
                        borderColor: chosen ? historyColors.brand : historyColors.border,
                        backgroundColor: chosen ? historyColors.tint : historyColors.surface,
                        opacity: state.pressed ? 0.9 : 1,
                      })}
                    >
                      <SelectIndicator selected={chosen} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <HText numberOfLines={1} style={{ fontSize: 15, fontWeight: "700", color: historyColors.navy }}>
                          {val.name}
                        </HText>
                        <HText numberOfLines={1} style={{ fontSize: 12.5, color: historyColors.muted }}>
                          {`${val.report_count} ${t("Hs_Reports")}${val.created_at ? ` · ${val.created_at}` : ""}`}
                        </HText>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <ActionButton
                grow
                variant="secondary"
                label={t("Hs_Cancel")}
                onPress={() => {
                  setIsNewGroupPressed(false);
                  setNewGroupName("");
                  setIsExistingGroupPressed(false);
                }}
              />
              <ActionButton
                grow
                label={t("Hs_save")}
                disabled={!selectedGroupIdsToAddReport}
                onPress={() =>
                  runGroupAction(async () => {
                    if (!selectedGroupIdsToAddReport) return;
                    try {
                      // Only this account's own reports, into this account's own group.
                      await addReportsToGroup(selectedGroupIdsToAddReport, selectedReportIds);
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
                  })
                }
              />
            </View>
          </>
        ) : (
          <View style={{ gap: 10 }}>
            {[
              {
                key: "new",
                icon: "add-circle-outline" as IconName,
                title: t("Hs_NewGroup"),
                body: t("historyNewGroupDesc", { defaultValue: "Create a group and add the selected reports to it." }),
                onPress: () => setIsNewGroupPressed(true),
              },
              {
                key: "existing",
                icon: "folder-open-outline" as IconName,
                title: t("Hs_ExistingGroup"),
                body: t("historyExistingGroupDesc", { defaultValue: "Add the selected reports to a group you already have." }),
                onPress: () => setIsExistingGroupPressed(true),
              },
            ].map((option) => (
              <Pressable
                key={option.key}
                accessibilityRole="button"
                accessibilityLabel={option.title}
                onPress={option.onPress}
                style={(state) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 14,
                  padding: 14,
                  borderRadius: historyRadius.card - 2,
                  borderWidth: 1,
                  borderColor: historyColors.border,
                  backgroundColor: state.pressed ? historyColors.tint : historyColors.surface,
                })}
              >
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
                  <Ionicons name={option.icon} size={22} color={historyColors.brand} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <HText style={{ fontSize: 16, fontWeight: "700", color: historyColors.navy }}>{option.title}</HText>
                  <HText style={{ fontSize: 13, color: historyColors.muted, lineHeight: 19 }}>{option.body}</HText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={historyColors.faint} style={flipIcon as any} />
              </Pressable>
            ))}
          </View>
        )}
      </DialogSheet>

      <DeleteMessageModal
        visible={isDeleted}
        onClose={() => setIsDeleted(false)}
      ></DeleteMessageModal>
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
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "white",
    flexDirection: "column",
  },
});

export default HistoryScreen;
