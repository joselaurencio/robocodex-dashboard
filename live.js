// Live YouTube numbers, fetched straight from the YouTube Data API in the browser.
// The daily GitHub Action still saves a snapshot so the growth chart has history.
(() => {
  const C = window.RC_CONFIG || {};
  if (!C.ytKey) return; // no key yet: the page shows the last saved snapshot
  const API = "https://www.googleapis.com/youtube/v3/";
  const TREND_QUERIES = ["FTC robot", "FTC BIOBUZZ", "FIRST Tech Challenge", "FTC programming"];
  let lastOk = null, uploads = null, failed = false;

  const yt = async (path, params) => {
    const r = await fetch(API + path + "?" + new URLSearchParams({ ...params, key: C.ytKey }));
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || r.status);
    return j;
  };
  const secs = (d) => {
    const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || "");
    return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : null;
  };
  const row = (v) => {
    const s = v.snippet, st = v.statistics || {}, sec = secs(v.contentDetails?.duration), views = +(st.viewCount || 0);
    const days = Math.max((Date.now() - new Date(s.publishedAt)) / 864e5, 0.5);
    return {
      platform: "youtube", id: v.id, title: s.title, url: `https://www.youtube.com/watch?v=${v.id}`,
      thumb: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, published: s.publishedAt, seconds: sec,
      format: sec != null && sec <= 180 ? "short" : "long", views,
      likes: st.likeCount != null ? +st.likeCount : null, comments: st.commentCount != null ? +st.commentCount : null,
      channel: s.channelTitle, channelId: s.channelId, viewsPerDay: Math.round((views / days) * 10) / 10,
    };
  };
  const details = async (ids) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 50)
      out.push(...(await yt("videos", { part: "snippet,statistics,contentDetails", id: ids.slice(i, i + 50).join(",") })).items);
    return out.map(row);
  };

  function setStatus() {
    const pill = $("#live"), up = $("#updated");
    if (failed) { pill.hidden = true; return; }
    pill.hidden = !lastOk;
    if (lastOk) {
      const s = Math.round((Date.now() - lastOk) / 1000);
      up.textContent = `YouTube checked ${s < 5 ? "just now" : s < 60 ? s + "s ago" : Math.round(s / 60) + " min ago"}`;
    }
  }
  function flash(sel) { const el = $(sel); if (!el) return; el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }

  async function channel() {
    const ch = (await yt("channels", { part: "statistics,contentDetails", id: C.channelId })).items[0];
    uploads = ch.contentDetails.relatedPlaylists.uploads;
    const st = ch.statistics, a = D.latest.accounts.youtube;
    const before = a.followers;
    Object.assign(a, { source: "live", followers: +st.subscriberCount, views: +st.viewCount, posts: +st.videoCount });
    // today's point on the growth chart = live number
    const today = new Date().toISOString().slice(0, 10);
    let h = D.history.find((x) => x.date === today);
    if (!h) { h = { date: today }; D.history.push(h); }
    h.youtube = { ...(h.youtube || {}), followers: a.followers, views: a.views, posts: a.posts };
    renderCards(); renderGrowth(currentRange());
    if (before != null && before !== a.followers) flash('.card[style*="youtube"] .hero');
  }

  async function videos() {
    if (!uploads) return;
    const ids = [];
    let token;
    do {
      const r = await yt("playlistItems", { part: "contentDetails", playlistId: uploads, maxResults: 50, ...(token ? { pageToken: token } : {}) });
      ids.push(...r.items.map((i) => i.contentDetails.videoId));
      token = r.nextPageToken;
    } while (token && ids.length < 1000);
    const live = await details(ids);
    D.latest.videos = [...live, ...D.latest.videos.filter((v) => v.platform !== "youtube")]
      .sort((a, b) => (b.published || "").localeCompare(a.published || ""));
    renderCards(); renderTopRecent(); renderFormatSplit(); renderVideos();
  }

  function keywords(titles) {
    const STOP = new Set(("a an the and or of to in on for with is are was be it this that my our your you we i at by from as how what why when who vs not no new can do does did make made get got will just all one two me us its it's ftc first tech challenge robot robots robotics team teams video short shorts part ep episode official live 2025 2026 2027 season into out up so than then them they their more most best top using use").split(" "));
    const words = new Map(), pairs = new Map(), inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    for (const t of titles) {
      const toks = (t.toLowerCase().match(/[a-z0-9][a-z0-9'+-]*/g) || []).filter((w) => w.length > 2);
      new Set(toks.filter((w) => !STOP.has(w) && !/^\d+$/.test(w))).forEach((w) => inc(words, w));
      new Set(toks.slice(1).map((b, i) => [toks[i], b]).filter(([a, b]) => !STOP.has(a) && !STOP.has(b)).map((p) => p.join(" "))).forEach((p) => inc(pairs, p));
    }
    const all = [...pairs, ...words].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
    const seen = [], out = [];
    for (const [term, count] of all) { if (seen.some((s) => s.includes(term))) continue; seen.push(term); out.push({ term, count }); if (out.length >= 24) break; }
    return out;
  }

  async function trends() {
    const cached = JSON.parse(localStorage.getItem("rc-trends") || "null");
    let list;
    if (cached && Date.now() - cached.at < C.trendsEvery * 1000) list = cached.list;
    else {
      const after = new Date(Date.now() - 7 * 864e5).toISOString().replace(/\.\d+Z$/, "Z"), ids = [];
      for (const q of TREND_QUERIES) {
        const r = await yt("search", { part: "id", q, type: "video", order: "viewCount", publishedAfter: after, maxResults: 25, relevanceLanguage: "en" });
        ids.push(...r.items.map((i) => i.id.videoId).filter(Boolean));
      }
      list = (await details([...new Set(ids)])).filter((v) => v.channelId !== C.channelId)
        .sort((a, b) => b.viewsPerDay - a.viewsPerDay).slice(0, 40);
      localStorage.setItem("rc-trends", JSON.stringify({ at: Date.now(), list }));
    }
    const T = (D.latest.trends ||= {});
    T.youtube = list;
    T.notes = (T.notes || []).filter((n) => !/YT_API_KEY/.test(n));
    T.keywords = keywords([...list.map((v) => v.title), ...(T.reddit || []).map((r) => r.title)]);
    renderTrends();
  }

  const safe = (fn) => async () => {
    if (document.hidden) return; // don't spend quota on a background tab
    try { await fn(); lastOk = Date.now(); failed = false; $("#live-err")?.remove(); }
    catch (e) {
      failed = true;
      if (!$("#live-err")) $("#errors").insertAdjacentHTML("beforeend", `<div class="errors" id="live-err">Live YouTube update failed (${esc(e.message)}). Showing the last saved numbers.</div>`);
    }
    setStatus();
  };
  const tickChannel = safe(channel), tickVideos = safe(videos), tickTrends = safe(trends);

  ready.then(async () => {
    if (!D.latest) return;
    await tickChannel(); await tickVideos(); tickTrends();
    setInterval(tickChannel, C.channelEvery * 1000);
    setInterval(tickVideos, C.videosEvery * 1000);
    setInterval(tickTrends, 15 * 60 * 1000); // checks the cache; only searches when it's stale
    setInterval(setStatus, 5000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - (lastOk || 0) > C.channelEvery * 1000) { tickChannel(); } });
  });
})();
