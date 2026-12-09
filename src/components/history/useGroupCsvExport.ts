import React from "react";
import { Platform } from "react-native";
import { useTranslation } from "react-i18next";
import { exportGroupReportsToCSV } from "../utils/reportService";
import { EmptyGroupExportError } from "../utils/csvGenerator";
import { notify } from "../utils/notify";

/**
 * "Export CSV" for one group, shared by the History group cards and the group's own screen.
 * This is the export flow the History screen has always had, moved here unchanged so both screens
 * run the same code: one export at a time, the desktop save dialog's own confirmation respected,
 * and the same messages.
 */
export const useGroupCsvExport = () => {
  const { t } = useTranslation();
  const [exportingGroupId, setExportingGroupId] = React.useState<string | null>(null);

  const exportGroup = async (groupId: string, groupName: string) => {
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

  return { exportingGroupId, exportGroup };
};
