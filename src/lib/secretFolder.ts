/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  SECRET FOLDER
 * ─────────────────────────────────────────────────────────────────────────────
 *  Password to open the 🔒 Secret folder:   0786
 *
 *  To change it, edit SECRET_PASSWORD below and redeploy.
 *
 *  NOTE: this is a convenience lock that hides the folder's pages inside the app
 *  (sidebar, search, favorites, reminders). The password lives in the client
 *  bundle and the notes themselves are stored unencrypted in Firestore, so it is
 *  NOT strong security against someone with access to your account or devtools.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const SECRET_PASSWORD = '0786';

/** Pages whose folderId equals this value belong to the Secret folder. */
export const SECRET_FOLDER_ID = 'secret';

export const SECRET_SESSION_KEY = 'folio_secret_unlocked_v1';
