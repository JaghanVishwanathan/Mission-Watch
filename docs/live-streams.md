# Updating Live Mission Control for a launch

Streams, the mission and timeline corrections for `/live` are edited in the **admin dashboard**. No commit or redeploy is needed: visitors see a change within about 3 minutes.

## One-time setup

1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Repository access:** *Only select repositories* → `Mission-Watch`.
3. **Permissions → Repository permissions → Contents:** *Read and write*. Nothing else is needed.
4. Choose an expiry, generate the token and save it in a password manager. Never put it in a file or a chat.

Open the admin address (it is not linked or written down anywhere in this repository) and paste the token. It is kept **for that browser tab only**, so you sign in again next time. The password manager can fill it in.

To change the address, run this in `frontend/missionwatch-web`, put the printed hash in `ADMIN_PATH_HASH` (`src/app/features/admin/admin-hash.ts`) and deploy:

```bash
npm run admin:path -- <new-secret-path>
```

## Before a launch

1. **Streams:** choose how many (1 to 6). For each, pick YouTube or X, the channel name and paste the link. Known channel names fill in their page. The first stream is the main video.
   - YouTube: any video or live link, the video ID, or the embed code.
   - X: the broadcast link `https://x.com/i/broadcasts/…`. A post link is optional.
   - X does not tell other sites whether a broadcast is live. The panel shows "Scheduled" until an hour before liftoff, then "Stream available". YouTube streams show "Live" when YouTube confirms it.
   - Leave a link empty if it is not announced yet. The panel then links to the channel.
2. **Mission** (optional): follow the next launch of a provider, or pick a specific launch.
3. Press **Publish**. "Discard changes" returns to what is published.

If someone (or another tab) published in the meantime, nothing is overwritten: reload the settings and make the change again.

## During a launch: correcting the timeline

Under **Mission timeline**, click the event that is happening on the broadcast. It is published at once and does not include unpublished stream edits.

- That event is highlighted on `/live`, earlier ones are marked done, and the page says that MissionWatch set it.
- **Also move the countdown to match** (on by default) shifts T-0, so later events advance by themselves. With it off, the event stays current until you click another.
- **Hold count** stops the clock. **Resume count** continues from the same reading.
- **Back to automatic** returns to the launch data. A correction also ends by itself after 12 hours, and it never applies to another launch.
- If the events themselves are wrong, use **Timeline events → Edit events**, then Publish. Choose "Use launch data instead" after the mission.

## How it works

The dashboard writes `live.json` to the `live-data` branch through GitHub's API. The first publish creates the branch. `/live` reads it from the API, or from `raw.githubusercontent.com` when the API's hourly limit is reached, and checks again every 90 seconds while visible. Videos that did not change keep playing.

If nothing is published or GitHub is unreachable, `/live` uses the file shipped with the site, [`frontend/missionwatch-web/public/config/live-missions.json`](../frontend/missionwatch-web/public/config/live-missions.json). It has the same format, described by `live-missions.schema.json`. **Once something is published, edits to the shipped file have no effect** unless `live.json` is deleted.

If the published file has a mistake, `/live` lists it in a warning box and uses the valid parts.

## Security

- The hidden address is a convenience, not protection. What protects the settings is the token: only the repository owner's token with write access is accepted, and GitHub checks it on every write.
- `/live` runs scripts from YouTube and X on the same site. For that reason the token is never kept in `localStorage`, the admin page never loads those scripts, and the token is deleted from a tab before they load in it.
- If a token may have leaked, revoke it on GitHub (same page as above) and create a new one.
