import { app, type Session } from "electron";
import { basename } from "node:path";

/**
 * Exports (Word, backups saved as a download, PDF files, CSV) are browser downloads from the web app.
 * Every one opens the system Save dialog with only the file name filled in, so the writer picks the
 * folder each time and macOS starts in the folder they used last. Litma never saves to a preset
 * folder such as Downloads (Mac App Store review, guideline 2.4.5(i)), and the sandboxed store copy
 * has no Downloads entitlement: the Save dialog grants access to the place the writer chose.
 */
function askWhere(session: Session) {
  session.on("will-download", (_event, item) => {
    item.setSaveDialogOptions({ title: "Save", defaultPath: basename(item.getFilename() || "Litma"), properties: ["createDirectory", "showOverwriteConfirmation"] });
  });
}

export function registerDownloads() {
  app.on("session-created", askWhere);
}
