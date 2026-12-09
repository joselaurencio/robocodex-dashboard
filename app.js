// RoboCodex Stats dashboard. Reads data/latest.json, data/history.json and
// data/manual.json (written by scripts/fetch.py and by you).
const REPO = "joselaurencio/robocodex-dashboard";
const PLATFORMS = {
  youtube: { name: "YouTube", color: "var(--youtube)", follow: "subscribers" },
  instagram: { name: "Instagram", color: "var(--instagram)", follow: "followers" },
  tiktok: { name: "TikTok", color: "var(--tiktok)", follow: "followers" },
};
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = new Intl.NumberFormat("en-US");
const fmt = (n) => (n == null ? "—" : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1e4 ? (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + "K" : nf.format(Math.round(n)));
const DAY = 864e5;
const parseDate = (s) => new Date(s.length === 10 ? s + "T12:00:00Z" : s);
const ago = (s) => {
  const d = Math.floor((Date.now() - parseDate(s)) / DAY);
  return d <= 0 ? "today" : d === 1 ? "1 day ago" : d < 60 ? `${d} days ago` : parseDate(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

let D = { latest: null, history: [], manual: {} };

async function loadJSON(path, fallback) {
  try { const r = await fetch(path + "?t=" + Date.now()); return r.ok ? await r.json() : fallback; } catch { return fallback; }
}

async function init() {
  [D.latest, D.history, D.manual] = await Promise.all([
    loadJSON("data/latest.json", null), loadJSON("data/history.json", []), loadJSON("data/manual.json", {}),
  ]);
  if (!D.latest) { $("#updated").textContent = "No data yet: run the “update stats” Action once."; return; }
  const u = new Date(D.latest.updated);
  $("#updated").textContent = `Updated ${u.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
  if (D.latest.errors?.length) $("#errors").innerHTML = `<div class="errors">Last update had problems: ${D.latest.errors.map(esc).join(" · ")}</div>`;
  renderCards(); renderGrowth(currentRange()); renderTopRecent(); renderFormatSplit();
  renderVideos(); renderTrends(); renderIdeas();
}

/* ---------- follower series (auto history + manual snapshots) ---------- */
function followerSeries(p) {
  const pts = new Map();
  for (const h of D.history) if (h[p]?.followers != null) pts.set(h.date, h[p].followers);
  for (const s of D.manual?.[p]?.snapshots || []) if (s.followers != null) pts.set(s.date, s.followers);
  return [...pts].map(([date, v]) => ({ date, t: parseDate(date).getTime(), v })).sort((a, b) => a.t - b.t);
}
function deltaOver(series, days) {
  if (series.length < 2) return null;
  const last = series.at(-1), target = last.t - days * DAY;
  let base = null;
  for (const p of series) if (p.t <= target + DAY / 2) base = p;
  if (!base || base === last) return null;
  return { d: last.v - base.v, days: Math.round((last.t - base.t) / DAY) };
}

/* ---------- overview cards ---------- */
function renderCards() {
  const vids = D.latest.videos;
  $("#platform-cards").innerHTML = Object.entries(PLATFORMS).map(([p, P]) => {
    const a = D.latest.accounts[p] || {};
    const s = followerSeries(p), dl = deltaOver(s, 30) || deltaOver(s, 7);
    const pv = vids.filter((v) => v.platform === p);
    const v30 = pv.filter((v) => v.published && Date.now() - parseDate(v.published) < 30 * DAY);
    const srcLabel = { live: "● live", api: "daily API", rss: "public feed", manual: a.asOf ? `logged ${ago(a.asOf)}` : "logged", none: "no data" }[a.source] || "";
    const followers = a.followers;
    let body;
    if (followers == null && p === "youtube") {
      body = `<div class="hero">${fmt(pv.reduce((t, v) => t + (v.views || 0), 0))}</div><div class="hero-label">views on the newest ${pv.length} videos</div>
        <p class="empty-card">Subscriber count needs a free YouTube API key (see README).</p>`;
    } else if (followers == null) {
      body = `<p class="empty-card">No numbers yet. Use <b>+ Log TikTok / IG numbers</b> to add today's ${P.follow}.</p>`;
    } else {
      body = `<div class="hero">${nf.format(followers)}${dl ? `<span class="delta ${dl.d >= 0 ? "up" : "down"}">${dl.d >= 0 ? "▲" : "▼"} ${fmt(Math.abs(dl.d))} <span class="muted small">/${dl.days}d</span></span>` : ""}</div>
        <div class="hero-label">${P.follow}</div>`;
    }
    const subs = [];
    if (a.views != null) subs.push([fmt(a.views), p === "youtube" ? "total views" : "views (30d)"]);
    if (a.likes != null) subs.push([fmt(a.likes), "likes"]);
    if (a.posts != null) subs.push([fmt(a.posts), "posts"]);
    if (v30.length) subs.push([String(v30.length), "posted last 30d"]);
    return `<article class="card" style="--c:${P.color}">
      <div class="card-top"><a href="${esc(a.url)}" target="_blank" rel="noopener"><span class="dot"></span>${P.name} <span class="muted small">${esc(a.handle)}</span></a><span class="src">${srcLabel}</span></div>
      ${body}
      ${subs.length ? `<div class="sub">${subs.map(([b, l]) => `<div><b>${b}</b><span>${l}</span></div>`).join("")}</div>` : ""}
    </article>`;
  }).join("");
}

/* ---------- growth line chart ---------- */
function renderGrowth(days) {
  const el = $("#growth-chart");
  const now = Date.now(), from = days ? now - days * DAY : -Infinity;
  const series = Object.keys(PLATFORMS).map((p) => ({ p, pts: followerSeries(p).filter((d) => d.t >= from) })).filter((s) => s.pts.length);
  const allPts = series.flatMap((s) => s.pts);
  if (allPts.length < 2) {
    el.innerHTML = `<div class="chart-empty">The line fills in as daily snapshots pile up. YouTube needs an API key for subscriber counts; TikTok and Instagram come from the numbers you log.</div>`;
    $("#growth-table").innerHTML = ""; return;
  }
  const W = 1000, H = 300, m = { l: 52, r: 110, t: 14, b: 28 };
  const t0 = Math.min(...allPts.map((d) => d.t)), t1 = Math.max(...allPts.map((d) => d.t), t0 + DAY);
  let vmax = Math.max(...allPts.map((d) => d.v)), vmin = Math.min(...allPts.map((d) => d.v));
  const pad = Math.max((vmax - vmin) * 0.15, vmax * 0.02, 5);
  vmin = Math.max(0, vmin - pad); vmax += pad;
  const ticks = niceTicks(vmin, vmax, 5); vmin = ticks[0]; vmax = ticks.at(-1);
  const x = (t) => m.l + ((t - t0) / (t1 - t0)) * (W - m.l - m.r);
  const y = (v) => H - m.b - ((v - vmin) / (vmax - vmin)) * (H - m.t - m.b);
  const xt = [];
  for (let i = 0; i <= 4; i++) xt.push(t0 + ((t1 - t0) * i) / 4);
  const dateLbl = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  // end labels, nudged apart so they don't collide
  const ends = series.map((s) => ({ p: s.p, y: y(s.pts.at(-1).v), v: s.pts.at(-1).v })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 18) ends[i].y = ends[i - 1].y + 18;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Followers over time by platform">
    <g class="grid">${ticks.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`).join("")}</g>
    <g class="axis">${ticks.map((v) => `<text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join("")}
      ${xt.map((t, i) => `<text x="${x(t)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === 4 ? "end" : "middle"}">${dateLbl(t)}</text>`).join("")}</g>
    <g class="series">${series.map((s) => `<path stroke="${PLATFORMS[s.p].color}" d="${s.pts.map((d, i) => (i ? "L" : "M") + x(d.t).toFixed(1) + "," + y(d.v).toFixed(1)).join("")}"/>
      ${s.pts.length === 1 ? `<circle cx="${x(s.pts[0].t)}" cy="${y(s.pts[0].v)}" r="4" fill="${PLATFORMS[s.p].color}"/>` : ""}`).join("")}</g>
    ${ends.map((e) => `<text class="label" x="${W - m.r + 10}" y="${e.y + 4}">${PLATFORMS[e.p].name} ${fmt(e.v)}</text>`).join("")}
    <line class="cross" y1="${m.t}" y2="${H - m.b}" x1="-10" x2="-10"/>
    <g class="hover-dots"></g>
    <rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" class="hit"/>
  </svg>
  <div class="legend">${series.map((s) => `<span><i class="dot" style="--c:${PLATFORMS[s.p].color}"></i>${PLATFORMS[s.p].name}</span>`).join("")}</div>`;
  const svg = $("svg", el), cross = $(".cross", el), dots = $(".hover-dots", el);
  $(".hit", el).addEventListener("mousemove", (ev) => {
    const r = svg.getBoundingClientRect(), sx = ((ev.clientX - r.left) / r.width) * W;
    const t = t0 + ((sx - m.l) / (W - m.l - m.r)) * (t1 - t0);
    const rows = series.map((s) => ({ s, d: s.pts.reduce((b, d) => (Math.abs(d.t - t) < Math.abs(b.t - t) ? d : b)) }));
    const snapT = rows.reduce((b, r) => (Math.abs(r.d.t - t) < Math.abs(b - t) ? r.d.t : b), rows[0].d.t);
    cross.setAttribute("x1", x(snapT)); cross.setAttribute("x2", x(snapT));
    dots.innerHTML = rows.map(({ s, d }) => `<circle cx="${x(d.t)}" cy="${y(d.v)}" r="5" fill="${PLATFORMS[s.p].color}" stroke="var(--surface)" stroke-width="2"/>`).join("");
    showTip(ev, `<div class="t">${dateLbl(snapT)}</div>` + rows.map(({ s, d }) =>
      `<div class="r"><span><i class="dot" style="--c:${PLATFORMS[s.p].color}"></i> ${PLATFORMS[s.p].name}</span><b>${nf.format(d.v)}</b></div>`).join(""));
  });
  $(".hit", el).addEventListener("mouseleave", () => { hideTip(); cross.setAttribute("x1", -10); cross.setAttribute("x2", -10); dots.innerHTML = ""; });
  // table view
  const dates = [...new Set(series.flatMap((s) => s.pts.map((d) => d.date)))].sort().reverse();
  $("#growth-table").innerHTML = `<table><tr><th>Date</th>${series.map((s) => `<th>${PLATFORMS[s.p].name}</th>`).join("")}</tr>
    ${dates.map((dt) => `<tr><td>${dt}</td>${series.map((s) => `<td>${fmt(s.pts.find((d) => d.date === dt)?.v)}</td>`).join("")}</tr>`).join("")}</table>`;
}
const currentRange = () => +($("#range button.on")?.dataset.days ?? 90);
function niceTicks(lo, hi, n) {
  const span = hi - lo, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= step0);
  const out = []; for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.999; v += step) out.push(+v.toFixed(6));
  return out;
}
$("#range").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  $$("#range button").forEach((x) => x.classList.toggle("on", x === b)); renderGrowth(+b.dataset.days);
});

/* ---------- tooltip ---------- */
function showTip(ev, html) {
  const tip = $("#tip"); tip.innerHTML = html; tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let lx = ev.clientX + 14, ly = ev.clientY + 14;
  if (lx + w > innerWidth - 8) lx = ev.clientX - w - 14;
  if (ly + h > innerHeight - 8) ly = ev.clientY - h - 14;
  tip.style.left = lx + "px"; tip.style.top = ly + "px";
}
const hideTip = () => ($("#tip").hidden = true);

/* ---------- video helpers ---------- */
const thumb = (v, cls = "thumb") => v.thumb ? `<img class="${cls}" src="${esc(v.thumb)}" alt="" loading="lazy">` : `<div class="${cls} ph">${PLATFORMS[v.platform]?.name || ""}</div>`;
const fmtTag = (v) => ({ short: v.platform === "youtube" ? "Short" : v.platform === "instagram" ? "Reel" : "Video", reel: "Reel", long: "Long-form" }[v.format] || v.format);
const isShort = (v) => ["short", "reel"].includes(v.format);
const eng = (v) => (v.views && (v.likes != null || v.comments != null) ?((v.likes || 0) + (v.comments || 0)) / v.views : null);

function renderTopRecent() {
  const rows = D.latest.videos.filter((v) => v.viewsPerDay != null && v.published && Date.now() - parseDate(v.published) < 30 * DAY)
    .sort((a, b) => b.viewsPerDay - a.viewsPerDay).slice(0, 6);
  $("#top-recent").innerHTML = rows.length ? rows.map((v) => `<li>${thumb(v)}
    <div><a class="vt" href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title)}</a>
    <div class="meta"><i class="dot" style="--c:${PLATFORMS[v.platform].color}"></i>${PLATFORMS[v.platform].name} · ${fmtTag(v)} · ${ago(v.published)}</div></div>
    <div class="stat">${fmt(v.viewsPerDay)}<span>views/day</span></div></li>`).join("") : `<li class="nodata">Nothing posted in the last 30 days.</li>`;
}

function renderFormatSplit() {
  const yt = D.latest.videos.filter((v) => v.platform === "youtube" && v.views != null);
  const groups = [["Shorts", yt.filter(isShort)], ["Long-form", yt.filter((v) => !isShort(v))]].filter(([, g]) => g.length);
  const max = Math.max(...groups.map(([, g]) => median(g.map((v) => v.views))), 1);
  const src = D.latest.accounts.youtube?.source;
  $("#format-split").innerHTML = `<div class="bars">${groups.map(([name, g]) => {
    const med = median(g.map((v) => v.views));
    return `<div class="bar-row" data-tip="${esc(`${name}: ${g.length} videos, median ${nf.format(Math.round(med))} views, best ${nf.format(Math.max(...g.map((v) => v.views)))}`)}">
      <span>${name} <span class="muted small">(${g.length})</span></span>
      <div class="bar-track"><div class="bar-fill" style="width:${(med / max) * 100}%"></div></div><span class="v">${fmt(med)}</span></div>`;
  }).join("")}</div>
  <p class="note">${src === "rss" ? "Based on the newest 15 uploads only; add an API key for the full catalog." : `Across all ${yt.length} YouTube uploads.`}</p>`;
  $$("#format-split [data-tip]").forEach((r) => {
    r.addEventListener("mousemove", (e) => showTip(e, esc(r.dataset.tip)));
    r.addEventListener("mouseleave", hideTip);
  });
}

/* ---------- videos table ---------- */
let sortKey = "published", sortAsc = false;
function videoHistory(v) {
  const k = v.platform + ":" + v.id;
  return D.history.filter((h) => h.videoViews?.[k] != null).map((h) => h.videoViews[k]);
}
function spark(vals) {
  if (vals.length < 2) return `<span class="muted small">—</span>`;
  const w = 80, h = 22, lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || 1;
  const d = vals.map((v, i) => (i ? "L" : "M") + ((i / (vals.length - 1)) * w).toFixed(1) + "," + (h - 2 - ((v - lo) / r) * (h - 4)).toFixed(1)).join("");
  const gain = vals.at(-1) - vals[0];
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><title>+${nf.format(gain)} views over ${vals.length} days tracked</title><path d="${d}"/></svg>`;
}
function renderVideos() {
  const q = $("#q").value.trim().toLowerCase(), plat = $("#f-platform").value, form = $("#f-format").value, per = +$("#f-period").value;
  let rows = D.latest.videos.filter((v) =>
    (!q || v.title.toLowerCase().includes(q)) && (!plat || v.platform === plat) &&
    (!form || (form === "short" ? isShort(v) : !isShort(v))) &&
    (!per || (v.published && Date.now() - parseDate(v.published) < per * DAY)));
  const val = (v) => (sortKey === "eng" ? eng(v) : sortKey === "published" ? (v.published ? parseDate(v.published).getTime() : null) : v[sortKey]);
  rows.sort((a, b) => {
    const A = val(a), B = val(b);
    if (A == null && B == null) return 0; if (A == null) return 1; if (B == null) return -1;
    const c = typeof A === "string" ? A.localeCompare(B) : A - B;
    return sortAsc ? c : -c;
  });
  $$(".vtable th").forEach((th) => { th.classList.toggle("sorted", th.dataset.sort === sortKey); th.classList.toggle("asc", th.dataset.sort === sortKey && sortAsc); });
  $("#v-count").textContent = `${rows.length} video${rows.length === 1 ? "" : "s"}`;
  $("#vbody").innerHTML = rows.map((v) => {
    const e = eng(v);
    return `<tr><td><div class="vcell">${thumb(v)}<div><a class="vt" href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title)}</a>
      <div class="meta"><i class="dot" style="--c:${PLATFORMS[v.platform].color}"></i>${PLATFORMS[v.platform].name} <span class="tag">${fmtTag(v)}</span>${v.asOf ? ` <span class="muted">logged ${ago(v.asOf)}</span>` : ""}</div></div></div></td>
      <td class="num muted">${v.published ? ago(v.published) : "—"}</td>
      <td class="num"><b>${fmt(v.views)}</b></td><td class="num">${fmt(v.viewsPerDay)}</td>
      <td class="num">${fmt(v.likes)}</td><td class="num">${fmt(v.comments)}</td>
      <td class="num">${e == null ? "—" : (e * 100).toFixed(1) + "%"}</td>
      <td class="num">${spark(videoHistory(v))}</td></tr>`;
  }).join("") || `<tr><td colspan="8" class="nodata" style="padding:20px">No videos match.</td></tr>`;
}
["#q", "#f-platform", "#f-format", "#f-period"].forEach((s) => $(s).addEventListener("input", renderVideos));
$(".vtable thead").addEventListener("click", (e) => {
  const th = e.target.closest("th[data-sort]"); if (!th) return;
  if (sortKey === th.dataset.sort) sortAsc = !sortAsc; else { sortKey = th.dataset.sort; sortAsc = sortKey === "title"; }
  renderVideos();
});

/* ---------- trends ---------- */
function renderTrends() {
  const T = D.latest.trends || {};
  const notes = (T.notes || []).map((n) => `<div class="nodata">${esc(n)}</div>`).join("");
  $("#keywords").innerHTML = (T.keywords || []).map((k) => `<span class="chip">${esc(k.term)} <b>${k.count}</b><button class="save-kw" data-idea="${esc(k.term)}" title="Save as idea">☆</button></span>`).join("")
    || `<div class="nodata">Topics show up once trending videos or r/FTC posts come in.</div>`;
  $("#trend-yt").innerHTML = (T.youtube || []).slice(0, 20).map((v) => `<div class="trow">${thumb(v)}
    <div><a class="vt" href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title)}</a>
    <div class="meta">${esc(v.channel)} · ${ago(v.published)} · ${fmt(v.views)} views · ${fmtTag(v)}</div></div>
    <div class="stat">${fmt(v.viewsPerDay)}<span>views/day</span><button class="save" data-idea="${esc(v.title)}" data-url="${esc(v.url)}">☆ Save</button></div></div>`).join("")
    || notes.split("</div>").filter((n) => /YouTube|YT_API/.test(n)).join("</div>") || `<div class="nodata">No trending videos this run.</div>`;
  $("#trend-reddit").innerHTML = (T.reddit || []).map((r) => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a>
    <button class="save" data-idea="${esc(r.title)}" data-url="${esc(r.url)}">☆</button></li>`).join("")
    || `<li class="nodata">${esc((T.notes || []).find((n) => n.includes("r/FTC")) || "No posts this run.")}</li>`;
  markSaved();
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-idea]"); if (!b) return;
  const ideas = getIdeas();
  if (ideas.some((i) => i.text === b.dataset.idea)) return;
  ideas.unshift({ text: b.dataset.idea, url: b.dataset.url || "", pillar: "From trends", done: false, added: new Date().toISOString().slice(0, 10) });
  setIdeas(ideas); renderIdeas(); markSaved();
});
function markSaved() {
  const saved = new Set(getIdeas().map((i) => i.text));
  $$("[data-idea]").forEach((b) => { const on = saved.has(b.dataset.idea); b.classList.toggle("saved", on); if (b.classList.contains("save") && b.textContent.includes("Save")) b.textContent = on ? "★ Saved" : "☆ Save"; else b.textContent = on ? "★" : "☆"; });
}

/* ---------- ideas (localStorage) ---------- */
const getIdeas = () => { try { return JSON.parse(localStorage.getItem("rc-ideas") || "[]"); } catch { return []; } };
const setIdeas = (a) => localStorage.setItem("rc-ideas", JSON.stringify(a));
function renderIdeas() {
  const ideas = getIdeas();
  $("#idea-count").textContent = ideas.filter((i) => !i.done).length || "";
  $("#ideas").innerHTML = ideas.map((i, n) => `<li class="${i.done ? "done" : ""}"><input type="checkbox" data-n="${n}" ${i.done ? "checked" : ""} aria-label="Done">
    <span class="it">${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.text)}</a>` : esc(i.text)}</span>
    <span class="tag">${esc(i.pillar)}</span><button class="x" data-del="${n}" aria-label="Delete">×</button></li>`).join("")
    || `<li class="nodata">No ideas yet. Add one above or save some from Trending.</li>`;
}
$("#ideas").addEventListener("click", (e) => {
  const ideas = getIdeas();
  if (e.target.dataset.del != null) { ideas.splice(+e.target.dataset.del, 1); setIdeas(ideas); renderIdeas(); markSaved(); }
  else if (e.target.dataset.n != null) { ideas[+e.target.dataset.n].done = e.target.checked; setIdeas(ideas); renderIdeas(); }
});
$("#idea-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const ideas = getIdeas();
  ideas.unshift({ text: $("#idea-text").value.trim(), url: "", pillar: $("#idea-pillar").value, done: false, added: new Date().toISOString().slice(0, 10) });
  setIdeas(ideas); $("#idea-text").value = ""; renderIdeas();
});
$("#export-ideas").addEventListener("click", () => {
  navigator.clipboard.writeText(getIdeas().map((i) => `${i.done ? "[x]" : "[ ]"} ${i.text} (${i.pillar})${i.url ? " " + i.url : ""}`).join("\n"));
  $("#export-ideas").textContent = "Copied!";
});

/* ---------- tabs ---------- */
$(".tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  $$(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
  $$("[data-panel]").forEach((s) => (s.hidden = s.dataset.panel !== b.dataset.tab));
  history.replaceState(null, "", "#" + b.dataset.tab);
});
if (location.hash) $(`.tabs [data-tab="${location.hash.slice(1)}"]`)?.click();

/* ---------- log numbers dialog ---------- */
let logKind = "account";
const dlg = $("#log"), lf = $("#log-form");
$("#log-btn").addEventListener("click", () => { lf.date.value = new Date().toLocaleDateString("en-CA"); updateLog(); dlg.showModal(); });
$("#log-kind").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  logKind = b.dataset.kind; $$("#log-kind button").forEach((x) => x.classList.toggle("on", x === b));
  $$(".acct", lf).forEach((x) => (x.hidden = logKind !== "account"));
  $$(".vid", lf).forEach((x) => (x.hidden = logKind !== "video"));
  updateLog();
});
lf.addEventListener("input", updateLog);
function updateLog() {
  const num = (n) => (lf[n].value === "" ? undefined : +lf[n].value);
  const p = lf.platform.value;
  let obj, where;
  if (logKind === "account") {
    obj = { date: lf.date.value, followers: num("followers"), likes: num("likes"), posts: num("posts"), views: num("views") };
    where = `Paste it inside <code>"${p}": { "snapshots": [ … ] }</code>, with a comma after the line before it.`;
  } else {
    obj = { platform: p, title: lf.title.value, url: lf.url.value || undefined, published: lf.published.value || undefined, asOf: lf.date.value,
      views: num("vviews"), likes: num("vlikes"), comments: num("vcomments"), shares: num("vshares"), saves: num("vsaves") };
    where = `Paste it inside <code>"videos": [ … ]</code>, with a comma after the line before it. To update a video, change its existing line instead.`;
  }
  $("#log-out").textContent = JSON.stringify(obj);
  $("#log-where").innerHTML = where;
  $("#log-edit").href = `https://github.com/${REPO}/edit/main/data/manual.json`;
}
$("#log-copy").addEventListener("click", () => { navigator.clipboard.writeText($("#log-out").textContent); $("#log-copy").textContent = "Copied!"; setTimeout(() => ($("#log-copy").textContent = "Copy line"), 1500); });

const ready = init();
