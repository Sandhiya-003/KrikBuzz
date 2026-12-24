# PWA Verification Checklist (`verify-pwa.md`)

Run against the production build served by Express (`npm run build` in `/client`, then `npm start` in `/server`).

1. **Installability (Chrome DevTools → Application)**
   - Manifest loads at `/manifest.webmanifest` with `Content-Type: application/manifest+json`.
   - Icons `192x192`, `512x512`, and `512x512` maskable resolve cleanly with HTTP 200.
   - Service worker `/sw.js` registers in production and shows `activated and is running`.
2. **Offline cold start**
   - Visit the app online and wait for at least one live ball.
   - Set DevTools Network → **Offline**, close the tab, and reopen `http://localhost:4000/`.
   - Confirm: app shell loads, user remains signed in, last known scorecard (score, overs, run rate, this-over chips, feed + commentary) appears with the **OFFLINE · LAST KNOWN** tag and "as of" timestamp + relative age.
3. **Offline while open**
   - Go offline mid-match for ~30s: connection badge switches to Offline, no live straps/popups trigger, and Predict/Leaderboard/Chat/Ask write controls are disabled with visible reasons.
4. **Catch-up**
   - Return online: badge transitions to Live, missed balls replay in ascending `seq` order with no gaps/duplicates, and the banner shows `Back online. Caught up on N balls.` for 5 seconds.
   - Repeat after a >30s offline gap (or cycle rollover): fresh snapshot replaces stale state cleanly.
5. **Privacy & Cache Storage**
   - Inspect Cache Storage (`kb-shell-*` and `kb-data-*`): confirm **no** `/api/auth/*`, `/chat`, `/ask`, `/predictions`, `/leaderboard`, `/simulate`, `/health`, or POST responses are cached.
   - Inspect `localStorage['kb_snapshot_demo']`: confirm no token or user email is stored.
   - Log out: confirm `kb-data-*` caches are cleared.
6. **Update flow**
   - Bump `VERSION` in `client/public/sw.js`, rebuild, restart server.
   - Confirm open tab shows `A new version is ready. Reload to update.` and clicking **Reload** updates once without a reload loop.
7. **Auth expiry vs offline**
   - Network error on `/api/auth/me` keeps the session (`authUnverified`).
   - A real HTTP `401` clears the session and returns to sign-in with the session-expired message.
8. **Standalone install**
   - Confirm the `Install app` button appears where the browser fires `beforeinstallprompt`, opens standalone, and works offline.
