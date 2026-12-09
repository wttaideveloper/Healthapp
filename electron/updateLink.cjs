"use strict";

// Opens the configured update page in the system browser. The renderer receives a result instead
// of a fire-and-forget log, while the bridge remains limited to this one validated operation.
const { createSenderTrustCheck } = require("./trust.cjs");
const { getAllowedUpdateDownloadUrl } = require("./security.cjs");

const UPDATE_LINK_OPEN_CHANNEL = "healthage:update-link:open";

async function handleUpdateLinkOpenRequest({ isTrusted, request, openExternal, warn = console.warn }) {
  if (!isTrusted) return { ok: false, code: "unsupported" };

  const rawUrl = request && typeof request === "object" ? request.url : undefined;
  const allowed = getAllowedUpdateDownloadUrl(rawUrl);
  if (!allowed) {
    warn("[update-link] refused a request to open an unexpected URL");
    return { ok: false, code: "invalid-url" };
  }

  try {
    await openExternal(allowed);
    return { ok: true };
  } catch (error) {
    warn("[update-link] could not open the update page:", error && error.message);
    return { ok: false, code: "open-failed" };
  }
}

function registerUpdateLinkIpc({ getMainWindow, getAppOrigin }) {
  const { ipcMain, shell } = require("electron");
  const isTrustedSender = createSenderTrustCheck({ getMainWindow, getAppOrigin });

  ipcMain.handle(UPDATE_LINK_OPEN_CHANNEL, (event, request) =>
    handleUpdateLinkOpenRequest({
      isTrusted: isTrustedSender(event),
      request,
      openExternal: (url) => shell.openExternal(url),
    })
  );
}

module.exports = { UPDATE_LINK_OPEN_CHANNEL, handleUpdateLinkOpenRequest, registerUpdateLinkIpc };
