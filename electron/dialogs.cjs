"use strict";

// Message boxes for the desktop app, shown by the main process.
//
// The page must not use window.alert / window.confirm on Windows. After one of those closes,
// Electron leaves the page without keyboard focus while the window still looks active: buttons keep
// working, but clicking a text box shows no caret and typing does nothing (Sign in, search, the
// assessment form...) until the person switches to another program and back, or restarts the app.
// webContents.focus(), BrowserWindow.focus() and blur()+focus() do not repair it. A message box
// opened here, with the main window as its parent, does not have the problem.
const { createSenderTrustCheck } = require("./trust.cjs");

const DIALOG_SHOW_CHANNEL = "healthage:dialog:show";
const MAX_MESSAGE_LENGTH = 4000;
// The same buttons window.alert / window.confirm showed. The first one is the "yes" answer.
const BUTTONS = { alert: ["OK"], confirm: ["OK", "Cancel"] };

async function handleDialogRequest({ isTrusted, request, showMessageBox, warn = console.warn }) {
  if (!isTrusted) return { ok: false, confirmed: false };

  const kind = request && typeof request === "object" ? request.kind : undefined;
  const message = request && typeof request.message === "string" ? request.message : "";
  if ((kind !== "alert" && kind !== "confirm") || !message) {
    return { ok: false, confirmed: false };
  }

  try {
    const buttons = BUTTONS[kind];
    const { response } = await showMessageBox({
      type: "none",
      message: message.slice(0, MAX_MESSAGE_LENGTH),
      buttons,
      defaultId: 0,
      cancelId: buttons.length - 1,
      noLink: true,
    });
    return { ok: true, confirmed: response === 0 };
  } catch (error) {
    warn("[dialog] could not show a message box:", error && error.message);
    return { ok: false, confirmed: false };
  }
}

// window.alert blocked the page, so two messages could never be on screen together. The bridge is
// asynchronous, so they are queued here instead of being stacked on top of each other.
function createDialogQueue() {
  let last = Promise.resolve();
  return (task) => {
    const next = last.then(task, task);
    last = next.catch(() => undefined);
    return next;
  };
}

function registerDialogIpc({ getMainWindow, getAppOrigin }) {
  const { dialog, ipcMain } = require("electron");
  const isTrustedSender = createSenderTrustCheck({ getMainWindow, getAppOrigin });
  const enqueue = createDialogQueue();

  ipcMain.handle(DIALOG_SHOW_CHANNEL, (event, request) => {
    // Checked now: the sending frame may be gone by the time an earlier message box is closed.
    const isTrusted = isTrustedSender(event);
    return enqueue(() =>
      handleDialogRequest({
        isTrusted,
        request,
        showMessageBox: (options) => dialog.showMessageBox(getMainWindow(), options),
      })
    );
  });
}

module.exports = { DIALOG_SHOW_CHANNEL, createDialogQueue, handleDialogRequest, registerDialogIpc };
