# Finora

An installable, responsive personal finance web app. GitHub Pages hosts only the application code; financial records remain in your existing Finora Google Sheet.

## Setup

1. In GitHub repository **Settings → Pages**, choose **Deploy from a branch**, then **main** and **/ (root)**. Save and wait for deployment.
2. In Google Cloud Console, create or select a project you own and enable the **Google Sheets API**.
3. Configure Google Auth Platform (OAuth consent screen): choose External if using a personal Google account; while in Testing, add your own Google account as a test user. Add the Google Sheets scope `https://www.googleapis.com/auth/spreadsheets`.
4. Under Google Auth Platform → Clients, create an OAuth client of type **Web application**. Under Authorized JavaScript origins, enter the GitHub Pages site's origin (scheme and hostname only, without a path). For this repository that is `https://ocadodp.github.io`. No redirect URI is needed for this browser token flow.
5. Open the published app. Enter the OAuth **client ID** (not a client secret) and the URL of your existing Finora spreadsheet. Connect with Google and authorize your account.
6. On Android Chrome, use Install app / Add to Home screen; on iPad, open in Safari, use Share → Add to Home Screen. Launch the installed app and connect if needed.

Use the original spreadsheet with the existing Finora JSON-record tables. Do not create new empty tabs or import data into GitHub. Keep the spreadsheet and legacy Apps Script deployment private when possible. This app does not change their sharing.

## Data and synchronization

- Only the client ID and spreadsheet identifier are remembered locally; authorization tokens are held in memory, and no financial records are written to browser storage or cached by the service worker.
- Google Sheets access uses the user's own OAuth authorization. The requested scope permits spreadsheets accessible to that Google account; the app reads/writes only the entered sheet.
- The app needs an internet connection and Google authorization for data. The installed shell can load offline, but offline finance editing is not supported.
- The app checks for changes since the last load before writes and verifies saved rows. Google Sheets does not offer an atomic cross-device compare-and-swap for this implementation. Avoid simultaneous writes, including via the old Apps Script app; refresh before changing devices. The old application is not automatically retired.
- Existing historical ledger rows are retained. Bank-interest figures are estimates until actual credited interest is recorded.

No financial records, spreadsheet identifiers, OAuth credentials, or access tokens should be committed to the repository.
