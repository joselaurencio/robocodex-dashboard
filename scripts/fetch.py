#!/usr/bin/env python3
"""Pull RoboCodex stats into data/*.json for the dashboard.

Runs in GitHub Actions once a day (and by hand with `python3 scripts/fetch.py`).
Standard library only.

Sources
  YouTube   - Data API v3 when YT_API_KEY is set (subs, every video, likes,
              comments, trend search). Without a key: the public RSS feed
              (15 newest videos + views, no subscriber count).
  Instagram - Graph API when IG_ACCESS_TOKEN + IG_USER_ID are set
              (needs a Business/Creator account linked to a Facebook page).
              Otherwise the numbers you log in data/manual.json.
  TikTok    - the numbers you log in data/manual.json.
  Trends    - YouTube search for FTC videos from the last 7 days (needs key),
              plus r/FTC top posts of the week (public RSS).
"""
import json, os, re, sys, urllib.parse, urllib.request, xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
CHANNEL_ID = "UCh8_Svg38qlhjtEVjOb4-MQ"  # @robocodex
UA = "robocodex-dashboard/1.0 (+github pages stats page)"
def _config_key():
    # the same browser key the live page uses (config.js), if no secret is set
    try:
        m = re.search(r'ytKey:\s*"([^"]*)"', open(os.path.join(ROOT, "config.js")).read())
        return m.group(1) if m else ""
    except FileNotFoundError:
        return ""


YT_KEY = os.environ.get("YT_API_KEY", "").strip() or _config_key()
SITE = "https://joselaurencio.github.io/robocodex-dashboard/"
IG_TOKEN = os.environ.get("IG_ACCESS_TOKEN", "").strip()
IG_USER = os.environ.get("IG_USER_ID", "").strip()
NOW = datetime.now(timezone.utc)
TODAY = NOW.date().isoformat()

# Searches used to find what is trending in FTC right now.
TREND_QUERIES = ["FTC robot", "FTC BIOBUZZ", "FIRST Tech Challenge", "FTC programming"]


def get(url, headers=None):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def get_json(url):
    return json.loads(get(url))


def load(name, default):
    try:
        with open(os.path.join(DATA, name)) as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def save(name, obj):
    with open(os.path.join(DATA, name), "w") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False)
        f.write("\n")


def iso_seconds(d):
    m = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", d or "")
    if not m:
        return None
    dd, h, mi, s = (int(x or 0) for x in m.groups())
    return dd * 86400 + h * 3600 + mi * 60 + s


def days_since(ts):
    t = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    return max((NOW - t).total_seconds() / 86400, 0.5)


def yt_api(path, **params):
    params["key"] = YT_KEY
    # The key is restricted to the dashboard's address, so say where the call is for.
    return json.loads(get(f"https://www.googleapis.com/youtube/v3/{path}?" + urllib.parse.urlencode(params),
                          {"Referer": SITE}))


def yt_video_details(ids):
    out = []
    for i in range(0, len(ids), 50):
        res = yt_api("videos", part="snippet,statistics,contentDetails", id=",".join(ids[i:i + 50]))
        out += res.get("items", [])
    return out


def yt_video_row(v):
    s, st = v["snippet"], v.get("statistics", {})
    secs = iso_seconds(v.get("contentDetails", {}).get("duration"))
    views = int(st.get("viewCount", 0))
    return {
        "platform": "youtube",
        "id": v["id"],
        "title": s["title"],
        "url": f"https://www.youtube.com/watch?v={v['id']}",
        "thumb": f"https://i.ytimg.com/vi/{v['id']}/mqdefault.jpg",
        "published": s["publishedAt"],
        "seconds": secs,
        # Shorts can run up to 3 minutes; anything longer is long-form.
        "format": "short" if secs is not None and secs <= 180 else "long",
        "views": views,
        "likes": int(st["likeCount"]) if "likeCount" in st else None,
        "comments": int(st["commentCount"]) if "commentCount" in st else None,
        "channel": s.get("channelTitle"),
        "channelId": s.get("channelId"),
        "viewsPerDay": round(views / days_since(s["publishedAt"]), 1),
    }


def youtube():
    if YT_KEY:
        ch = yt_api("channels", part="statistics,contentDetails", id=CHANNEL_ID)["items"][0]
        uploads = ch["contentDetails"]["relatedPlaylists"]["uploads"]
        ids, token = [], None
        while True:
            p = {"part": "contentDetails", "playlistId": uploads, "maxResults": 50}
            if token:
                p["pageToken"] = token
            res = yt_api("playlistItems", **p)
            ids += [i["contentDetails"]["videoId"] for i in res.get("items", [])]
            token = res.get("nextPageToken")
            if not token or len(ids) >= 1000:
                break
        videos = [yt_video_row(v) for v in yt_video_details(ids)]
        st = ch["statistics"]
        return {
            "source": "api",
            "followers": int(st.get("subscriberCount", 0)),
            "views": int(st.get("viewCount", 0)),
            "posts": int(st.get("videoCount", 0)),
        }, videos

    # No key: the public feed has the newest 15 uploads with view counts.
    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015",
          "media": "http://search.yahoo.com/mrss/"}
    root = ET.fromstring(get(f"https://www.youtube.com/feeds/videos.xml?channel_id={CHANNEL_ID}"))
    videos = []
    for e in root.findall("a:entry", ns):
        vid = e.find("yt:videoId", ns).text
        link = e.find("a:link", ns).get("href", "")
        stats = e.find("media:group/media:community/media:statistics", ns)
        views = int(stats.get("views", 0)) if stats is not None else 0
        pub = e.find("a:published", ns).text
        videos.append({
            "platform": "youtube", "id": vid, "title": e.find("a:title", ns).text,
            "url": link or f"https://www.youtube.com/watch?v={vid}",
            "thumb": f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg",
            "published": pub, "seconds": None,
            "format": "short" if "/shorts/" in link else "long",
            "views": views, "likes": None, "comments": None,
            "viewsPerDay": round(views / days_since(pub), 1),
        })
    return {"source": "rss", "followers": None, "views": None, "posts": None}, videos


def instagram():
    if not (IG_TOKEN and IG_USER):
        return None, []
    base = "https://graph.facebook.com/v21.0"
    q = urllib.parse.urlencode({"fields": "followers_count,media_count", "access_token": IG_TOKEN})
    acct = get_json(f"{base}/{IG_USER}?{q}")
    q = urllib.parse.urlencode({
        "fields": "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count",
        "limit": 100, "access_token": IG_TOKEN})
    media = get_json(f"{base}/{IG_USER}/media?{q}").get("data", [])
    videos = []
    for m in media:
        cap = (m.get("caption") or "").split("\n")[0][:120] or "(no caption)"
        videos.append({
            "platform": "instagram", "id": m["id"], "title": cap, "url": m.get("permalink"),
            "thumb": m.get("thumbnail_url") or m.get("media_url"), "published": m["timestamp"],
            "format": "reel" if m.get("media_product_type") == "REELS" else m.get("media_type", "post").lower(),
            "views": None, "likes": m.get("like_count"), "comments": m.get("comments_count"),
        })
    return {"source": "api", "followers": acct.get("followers_count"), "views": None,
            "posts": acct.get("media_count")}, videos


def latest_manual(manual, platform):
    snaps = sorted(manual.get(platform, {}).get("snapshots", []), key=lambda s: s["date"])
    return snaps[-1] if snaps else None


STOP = set("""a an the and or of to in on for with is are was be it this that my our your you we i at by from as
how what why when who vs not no new can do does did make made get got will just all one two my me us its it's
ftc first tech challenge robot robots robotics team teams video short shorts part ep episode official live
2025 2026 2027 season into out up so than then them they their more most best top using use""".split())


def keywords(titles):
    words, pairs = Counter(), Counter()
    for t in titles:
        toks = [w for w in re.findall(r"[a-z0-9][a-z0-9'+-]*", t.lower()) if len(w) > 2]
        keep = [w for w in toks if w not in STOP and not w.isdigit()]
        words.update(set(keep))
        pairs.update({f"{a} {b}" for a, b in zip(toks, toks[1:]) if a not in STOP and b not in STOP})
    combined = [(k, c) for k, c in pairs.items() if c >= 2] + [(k, c) for k, c in words.items() if c >= 2]
    combined.sort(key=lambda kc: (-kc[1], -len(kc[0])))
    seen, out = [], []
    for k, c in combined:
        if any(k in s for s in seen):
            continue
        seen.append(k)
        out.append({"term": k, "count": c})
        if len(out) >= 24:
            break
    return out


def trends():
    out = {"youtube": [], "reddit": [], "keywords": [], "notes": []}
    if YT_KEY:
        after = (NOW - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
        ids = []
        for q in TREND_QUERIES:
            try:
                res = yt_api("search", part="id", q=q, type="video", order="viewCount",
                             publishedAfter=after, maxResults=25, relevanceLanguage="en")
                ids += [i["id"]["videoId"] for i in res.get("items", []) if i["id"].get("videoId")]
            except Exception as e:
                out["notes"].append(f"search '{q}' failed: {e}")
        ids = list(dict.fromkeys(ids))
        rows = [yt_video_row(v) for v in yt_video_details(ids)]
        rows = [r for r in rows if r.get("channelId") != CHANNEL_ID]
        rows.sort(key=lambda r: -r["viewsPerDay"])
        out["youtube"] = rows[:40]
    else:
        out["notes"].append("Add a YT_API_KEY secret to see trending FTC YouTube videos.")
    try:
        root = ET.fromstring(get("https://www.reddit.com/r/FTC/top/.rss?t=week&limit=25"))
        a = {"a": "http://www.w3.org/2005/Atom"}
        for e in root.findall("a:entry", a):
            out["reddit"].append({"title": e.find("a:title", a).text,
                                  "url": e.find("a:link", a).get("href"),
                                  "published": e.find("a:updated", a).text})
    except Exception as e:
        out["notes"].append(f"r/FTC feed unavailable this run ({e.__class__.__name__}).")
    out["keywords"] = keywords([r["title"] for r in out["youtube"]] + [r["title"] for r in out["reddit"]])
    return out


def main():
    os.makedirs(DATA, exist_ok=True)
    manual = load("manual.json", {})
    errors = []

    try:
        yt_acct, yt_videos = youtube()
    except Exception as e:
        errors.append(f"youtube: {e}")
        prev = load("latest.json", {})
        yt_acct = prev.get("accounts", {}).get("youtube", {})
        yt_videos = [v for v in prev.get("videos", []) if v["platform"] == "youtube"]

    try:
        ig_acct, ig_videos = instagram()
    except Exception as e:
        errors.append(f"instagram: {e}")
        ig_acct, ig_videos = None, []

    accounts = {"youtube": {**yt_acct, "handle": "@robocodex", "url": "https://www.youtube.com/@robocodex"}}
    for plat, handle, url, api in [("instagram", "@robocodex_", "https://www.instagram.com/robocodex_/", ig_acct),
                                   ("tiktok", "@robocodexyt", "https://www.tiktok.com/@robocodexyt", None)]:
        snap = latest_manual(manual, plat)
        acct = api or {"source": "manual" if snap else "none",
                       "followers": snap and snap.get("followers"),
                       "views": snap and snap.get("views"),
                       "likes": snap and snap.get("likes"),
                       "posts": snap and snap.get("posts"),
                       "asOf": snap and snap["date"]}
        accounts[plat] = {**acct, "handle": handle, "url": url}

    # Per-video numbers logged by hand for TikTok / Instagram.
    manual_videos = []
    for v in manual.get("videos", []):
        row = {"platform": v["platform"], "id": v.get("url") or v["title"], "title": v["title"],
               "url": v.get("url"), "thumb": None, "published": v.get("published"),
               "format": v.get("format", "short"), "views": v.get("views"), "likes": v.get("likes"),
               "comments": v.get("comments"), "shares": v.get("shares"), "saves": v.get("saves"),
               "asOf": v.get("asOf")}
        if row["published"] and row["views"] is not None:
            row["viewsPerDay"] = round(row["views"] / days_since(row["published"] + "T12:00:00Z"
                                                                 if len(row["published"]) == 10 else row["published"]), 1)
        manual_videos.append(row)
    if ig_videos:
        manual_videos = [v for v in manual_videos if v["platform"] != "instagram"]

    videos = yt_videos + ig_videos + manual_videos
    videos.sort(key=lambda v: v.get("published") or "", reverse=True)

    try:
        trend = trends()
    except Exception as e:
        errors.append(f"trends: {e}")
        trend = load("latest.json", {}).get("trends", {})

    save("latest.json", {"updated": NOW.isoformat(timespec="seconds"), "accounts": accounts,
                         "videos": videos, "trends": trend, "errors": errors})

    # Daily history: one row per day, re-written if run twice the same day.
    hist = load("history.json", [])
    hist = [h for h in hist if h["date"] != TODAY]
    row = {"date": TODAY}
    for plat, a in accounts.items():
        row[plat] = {k: a.get(k) for k in ("followers", "views", "posts", "likes")}
    row["videoViews"] = {v["platform"] + ":" + v["id"]: v["views"] for v in yt_videos + ig_videos if v.get("views") is not None}
    hist.append(row)
    hist.sort(key=lambda h: h["date"])
    save("history.json", hist)

    print(f"youtube via {yt_acct.get('source')}: {len(yt_videos)} videos; "
          f"{len(trend.get('youtube', []))} trending; {len(trend.get('reddit', []))} reddit; errors={errors}")


if __name__ == "__main__":
    sys.exit(main())
