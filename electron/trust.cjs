"use strict";

// One definition of "who may call the desktop app's IPC channels", shared by every channel
// (report PDF export, history recovery) so the rule cannot drift between them.
//
// Only the app's own top-level page, in the app's own window, served from the app's own origin,
// is trusted. Anything else (another window, an iframe, a page that navigated elsewhere) is not.

function createSenderTrustCheck({ getMainWindow, getAppOrigin }) {
  return function isTrustedSender(event) {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (event.sender !== mainWindow.webContents) return false;
    const frame = event.senderFrame;
    if (!frame || frame !== event.sender.mainFrame) return false;
    try {
      return new URL(frame.url).origin === getAppOrigin();
    } catch {
      return false;
    }
  };
}

module.exports = { createSenderTrustCheck };
