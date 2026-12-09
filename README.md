# RoboCodex Stats

Dashboard for @robocodex (YouTube), @robocodex_ (Instagram) and @robocodexyt (TikTok):
follower growth, every video's numbers, and what's trending in FTC this week.

**Live:** https://joselaurencio.github.io/robocodex-dashboard/

## How it updates

`.github/workflows/update-stats.yml` runs `scripts/fetch.py` every day at 7 AM Central
(and whenever `data/manual.json` changes). It writes `data/latest.json` and adds a row to
`data/history.json`, so growth charts fill in day by day. Run it any time from
**Actions → update stats → Run workflow**.

| Platform | Where the numbers come from |
|---|---|
| YouTube | YouTube Data API if `YT_API_KEY` is set; otherwise the public feed (newest 15 videos, views only) |
| Instagram | Graph API if `IG_ACCESS_TOKEN` + `IG_USER_ID` are set; otherwise numbers you log |
| TikTok | Numbers you log (TikTok has no public stats API without app review) |
| Trending | YouTube search for FTC videos from the last 7 days (needs `YT_API_KEY`) + r/FTC top posts |

## Turn on the YouTube API (free, ~5 min) — recommended

This unlocks subscriber count, every video ever posted, likes/comments, and the trending tab.

1. Go to https://console.cloud.google.com/ → create a project (any name).
2. **APIs & Services → Library** → search **YouTube Data API v3** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**. Then edit the key:
   API restrictions → *Restrict key* → YouTube Data API v3.
4. In this repo: **Settings → Secrets and variables → Actions → New repository secret**,
   name `YT_API_KEY`, paste the key.
5. **Actions → update stats → Run workflow.**

Daily use is ~500 of the free 10,000 quota units.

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
