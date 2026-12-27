# Ctrl

Video review for a manager and a team of editors.

| Part | Where |
|---|---|
| Code | GitHub |
| Data | Google Sheet |
| Videos and scripts | Google Drive, folder `Ctrl`, one folder per client |
| App | Vercel |

## 1. Google Sheet

1. Make a new Google Sheet. Keep it private.
2. Extensions, Apps Script. Replace everything in `Code.gs` with [google/Code.gs](google/Code.gs).
3. Project Settings, tick **Show "appsscript.json"**. Replace that file with [google/appsscript.json](google/appsscript.json). Save.
4. Choose `setup` at the top, press Run and allow access. The log shows `CTRL_SECRET`. Do not share it.
5. In the Sheet, tab `users`, add yourself: `name`, `phone`, `pin` (4 digits) and `role` (`Manager`). Leave the rest empty. The app hides the PIN when it first reads it.
6. Deploy, New deployment, Web app. Execute as **Me**, access **Anyone**. Copy the URL that ends in `/exec`.

After changing `Code.gs`, use Deploy, Manage deployments, Edit, New version. The URL stays the same.

## 2. Vercel

1. Add New, Project, import this repository.
2. Add the environment variables `CTRL_SHEET_URL` (the `/exec` URL) and `CTRL_SECRET`.
3. Deploy.

## Good to know

- Deleting a video in the app removes its rows from the Sheet and moves its files to the Drive bin within about a minute. They stay in the bin for 30 days.
- The Sheet can be edited by hand. The app picks it up in a few seconds. `Overview` is for reading only.
- Online, edits must be MP4 (H.264), WebM, MP3, WAV or M4A.

## On a computer

`npm install`, then `npm start` (needs Node 24 and ffmpeg). Data stays in `data/`. The example logins are in `starter-users.example.json`.

`npm test` tests local mode and `npm run test:online` tests online mode with a stand-in for Google.
