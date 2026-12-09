# RoboCodex Stats

Dashboard for @robocodex (YouTube), @robocodex_ (Instagram) and @robocodexyt (TikTok):
follower growth, every video's numbers, and what's trending in FTC this week.

**Live:** https://joselaurencio.github.io/robocodex-dashboard/

## How it updates

**YouTube is live.** The page calls the YouTube Data API straight from your browser:
subscribers and total views every 60 seconds, every video's numbers every 5 minutes,
FTC trending search every 6 hours (cached). It pauses while the tab is in the background.
Note: YouTube itself rounds public subscriber counts to 3 digits once you pass 1,000.

**History is nightly.** `.github/workflows/update-stats.yml` runs `scripts/fetch.py` every night
(and whenever `data/manual.json` changes) to save that day's numbers to `data/history.json`,
which is what draws the growth chart. Run it any time from **Actions → update stats → Run workflow**.

| Platform | Where the numbers come from |
|---|---|
| YouTube | Live from the YouTube Data API once `ytKey` is set in `config.js`; until then, last night's public feed (newest 15 videos) |
| Instagram | Numbers you log (or nightly Graph API with `IG_ACCESS_TOKEN` + `IG_USER_ID` secrets) |
| TikTok | Numbers you log (TikTok has no public stats API) |
| Trending | YouTube search for FTC videos from the last 7 days (needs the key) + r/FTC top posts |

## Turn on live YouTube (free, ~5 min)

1. Go to https://console.cloud.google.com/ and create a project (any name).
2. **APIs & Services → Library** → **YouTube Data API v3** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**, then edit the key:
   - *Application restrictions* → **Websites** → add `https://joselaurencio.github.io/*`
     and `http://localhost:8771/*`
   - *API restrictions* → **Restrict key** → YouTube Data API v3
4. Paste the key into `config.js` (`ytKey: "..."`) and commit.

The key sits in a public page, which is normal for browser keys: the website restriction means
it only works from this dashboard, and the API restriction means it can only read public YouTube data.
The free quota is 10,000 units a day; one open tab uses about 2,500 over a full day.

## Logging TikTok / Instagram

Click **+ Log TikTok / IG numbers** on the dashboard, fill in what the app shows, copy the line,
and paste it into `data/manual.json` on GitHub (the button links straight to the editor).
Log account totals about once a week so the growth line has points.

Optional: Instagram can be automatic if the account is a Business/Creator account linked to a
Facebook page — make a Meta app, get a long-lived token with `instagram_basic`, and add
`IG_ACCESS_TOKEN` and `IG_USER_ID` secrets.

## Ideas tab

Saved ideas (☆ on anything in Trending, or typed in) stay in your browser's local storage, so
they're per device.

## Local preview

```bash
python3 scripts/fetch.py && python3 -m http.server 8771
```
