/* React/ReactDOM は index.html の CDN から global で読み込む */
const { useState, useEffect, useRef, useMemo } = React;

/* ============================================================
   トークン（きっぷ / 発車案内の世界観）
   ink=藍色, paper=きっぷ紙, signal=駅名標の緑
   ============================================================ */
const C = {
  ink: "#17263A",
  inkSoft: "#33455F",
  inkLine: "#22334C",
  paper: "#F0EDE4",
  paperCard: "#FBFAF5",
  signal: "#0E8C81",
  signalBright: "#13A899",
  signalDim: "#0B6E66",
  amber: "#E29A3B",
  muted: "#8A93A0",
  line: "#DED9CC",
  danger: "#C0553E",
};
const MONO = 'ui-monospace, "SFMono-Regular", "SF Mono", Menlo, Consolas, monospace';
const SANS =
  'system-ui, -apple-system, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", Meiryo, sans-serif';
const ROUND = '"M PLUS Rounded 1c", ' + SANS;

/* ============================================================
   候補一覧を1枚の画像にする（友だちへの共有用）

   DOMのスクリーンショット系ライブラリは絵文字や日本語フォントが
   崩れやすいので、canvas に直接描く。件数で体裁を変える：
     〜12件 … 特徴文つきの大きめの行
     〜20件 … 駅名と所要時間だけの1列
     それ以上 … 2列（最大60件まで。残りは件数で示す）
   ============================================================ */
const SHARE_W = 680;
const SHARE_MAX = 60;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
// 幅に収まるように末尾を「…」で詰める
function fitText(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

function buildShareCanvas({ heading, sub, items, note }) {
  const dpr = 2;
  const pad = 36;
  const shown = items.slice(0, SHARE_MAX);
  // 出発駅が複数あると所要時間を駅ごとに縦に並べるので、行が高くなり幅も要る。
  // そのときは2列にせず1列にする。
  const maxTimeLines = shown.reduce((m, it) => Math.max(m, (it.times || []).length), 0);
  const multi = maxTimeLines > 1;
  const twoCol = shown.length > 20 && !multi;
  const withFeature = shown.length <= 12;
  const gap = 10;
  const colW = twoCol ? (SHARE_W - pad * 2 - 18) / 2 : SHARE_W - pad * 2;
  const timesH = multi ? 10 + maxTimeLines * 20 : 0;
  const rowH = Math.max(withFeature ? 74 : 46, timesH) + gap;
  const rowsPerCol = twoCol ? Math.ceil(shown.length / 2) : shown.length;
  const headH = 158;
  const footH = 84;
  const noteH = note ? 34 : 0;
  const H = headH + rowsPerCol * rowH + noteH + footH;

  const cv = document.createElement("canvas");
  cv.width = SHARE_W * dpr;
  cv.height = H * dpr;
  const ctx = cv.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, SHARE_W, H);

  // 見出し
  ctx.fillStyle = C.signal;
  ctx.font = `800 21px ${SANS}`;
  ctx.fillText("ドコイク？", pad, 52);
  ctx.fillStyle = C.ink;
  ctx.font = `800 34px ${SANS}`;
  ctx.fillText(fitText(ctx, heading, SHARE_W - pad * 2), pad, 100);
  ctx.fillStyle = C.inkSoft;
  ctx.font = `500 19px ${SANS}`;
  ctx.fillText(fitText(ctx, sub, SHARE_W - pad * 2), pad, 130);

  // 一覧
  shown.forEach((it, i) => {
    const col = twoCol && i >= rowsPerCol ? 1 : 0;
    const row = twoCol ? i - col * rowsPerCol : i;
    const x = pad + col * (colW + 18);
    const y = headH + row * rowH;
    const h = rowH - gap;

    ctx.fillStyle = C.paperCard;
    roundRect(ctx, x, y, colW, h, 12);
    ctx.fill();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const ix = x + 14;
    ctx.fillStyle = C.muted;
    ctx.font = `700 13px ${MONO}`;
    const numW = 26;
    ctx.fillText(String(i + 1), ix, y + (withFeature ? 29 : 29));

    // 所要時間。出発駅が1つなら右に1行、複数なら「駅名 ○分」を縦に並べる。
    let tw = 0;
    const lines = it.times && it.times.length ? it.times : (it.time ? [it.time] : []);
    if (lines.length) {
      ctx.font = lines.length > 1 ? `700 14px ${SANS}` : `700 15px ${MONO}`;
      lines.forEach((t) => { tw = Math.max(tw, ctx.measureText(t).width); });
      ctx.fillStyle = C.signalDim;
      const top = lines.length > 1 ? y + 26 : y + 29;
      lines.forEach((t, k) => ctx.fillText(t, x + colW - 14 - ctx.measureText(t).width, top + k * 20));
    }

    ctx.fillStyle = C.ink;
    ctx.font = `800 ${withFeature ? 23 : 20}px ${SANS}`;
    const nameMax = colW - 28 - numW - (tw ? tw + 14 : 0);
    ctx.fillText(fitText(ctx, it.name, nameMax), ix + numW, y + 30);

    if (withFeature && it.feature) {
      ctx.fillStyle = C.muted;
      ctx.font = `400 16px ${SANS}`;
      ctx.fillText(fitText(ctx, it.feature, colW - 28 - numW - (lines.length > 1 ? tw + 14 : 0)), ix + numW, y + 56);
    }
  });

  let y = headH + rowsPerCol * rowH;
  if (note) {
    ctx.fillStyle = C.muted;
    ctx.font = `500 17px ${SANS}`;
    ctx.fillText(note, pad, y + 20);
    y += noteH;
  }

  // 下の帯
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, y + 18);
  ctx.lineTo(SHARE_W - pad, y + 18);
  ctx.stroke();
  ctx.fillStyle = C.muted;
  ctx.font = `500 16px ${SANS}`;
  ctx.fillText("ドコイク？ — 今日のおでかけ先をおまかせで", pad, y + 48);
  return cv;
}

/* アプリのロゴ：一文字ずつ緑の丸で囲む（ド・コ・イ・ク）＋ ？ */
function Logo({ size = 34 }) {
  const chars = ["ド", "コ", "イ", "ク"];
  return (
    <div
      aria-label="ドコイク？"
      style={{ display: "inline-flex", alignItems: "center", gap: size * 0.16, flexWrap: "wrap", justifyContent: "center" }}
    >
      {chars.map((ch, i) => (
        <span
          key={i}
          style={{
            width: size, height: size, borderRadius: "50%",
            background: `radial-gradient(circle at 32% 26%, ${C.signalBright}, ${C.signal} 72%)`,
            boxShadow: `0 ${size * 0.08}px ${size * 0.24}px ${C.signal}44, inset 0 1px 2px rgba(255,255,255,.4)`,
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            color: "#fff", fontFamily: ROUND, fontWeight: 800, fontSize: size * 0.5,
            lineHeight: 1, flex: "0 0 auto", userSelect: "none",
          }}
        >
          {ch}
        </span>
      ))}
      <span style={{ fontFamily: ROUND, fontWeight: 800, fontSize: size * 0.82, color: C.signal, marginLeft: size * 0.02 }}>？</span>
    </div>
  );
}

/* ============================================================
   データ（東京・神奈川・埼玉・千葉 1518レコード＝重複排除後1515駅 / おでかけ先ネットワーク v2）
   RAW: i=id, n=駅名, p=県(0東京/1神奈川), r=searchPriority,
        f=dateFeature, s=dateScores(下記SCORE_KEYS順の19値)
   ROUTE: 経路データ（所要時間と乗換回数の計算用）
   ============================================================ */
const SCORE_KEYS = ["drinking","gourmet","cafe","shopping","entertainment","nature","walk","scenery","nightView","indoor","outdoor","rainyDay","active","relax","romantic","unique","lateNight","fullDay","shortStay"];
const AREA_LABEL = ["東京", "神奈川"];
const BASE_DEFAULT = "1130208"; // 新宿
// 検索条件のデフォルト値（ホームに戻ると常にこの状態に戻す）
// baseIncludeOn: 出発駅そのものを行き先の候補に入れるか。既定はオフ＝入れない
//   （所要時間0分の自駅が「近い順」の先頭に出てしまうため）。
// baseInclude:   オンのとき、駅ごとに入れる／入れないを持つ（駅id→true）。
const DEFAULT_HF = { priority: "standard", timeOn: true, timeMin: 0, timeMax: 60, timePerBase: false, timeRanges: {}, history: "prefer", baseIncludeOn: false, baseInclude: {} };

/* 経路データは data/routing.json から起動時に読み込む。
   駅ごとに「乗っている路線」を持ち、路線が変わるときだけ乗換時間を足す。
   tools/build_routing.py が国土数値情報（国土交通省）から作る。 */
let ROUTE = null;      // { transferMinutes, lines[], G: {駅: [[相手,分,路線],...]}, SL: {駅:[路線...]} }

// 駅データは data/stations.json から起動時に読み込む（各駅=1オブジェクト）
let DEFAULT_STATIONS = [];

/* ============================================================
   永続化（localStorage。window.storage があればそちらを優先）

   window.storage は元の Artifact 環境の API で、GitHub Pages には存在しない。
   以前はそれしか見ていなかったため、ココイッタの記録がこの端末に一切
   保存されず、クラウド（Supabase）だけが頼りになっていた。匿名セッションが
   切れると記録が消えたように見えるのはこれが原因。localStorage に保存して、
   認証が切れても端末側に残るようにする。
   ============================================================ */
const STORE_KEY = "wheretogo:stations:v2";
const LS = {
  get(k) {
    try { if (typeof localStorage !== "undefined") return localStorage.getItem(k); } catch (e) { /* 無効化されている */ }
    return null;
  },
  set(k, v) {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(k, v); return true; } catch (e) { /* 容量超過/無効 */ }
    return false;
  },
};
async function loadStations() {
  try {
    if (typeof window !== "undefined" && window.storage) {
      const r = await window.storage.get(STORE_KEY);
      if (r && r.value) return JSON.parse(r.value);
    }
  } catch (e) { /* 未対応なら localStorage を見る */ }
  try {
    const raw = LS.get(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* 壊れていたら既定データ */ }
  return null;
}
async function saveStations(list) {
  // 保存するのは記録した駅だけ。1518駅ぶん全部書くと容量を無駄に食う。
  const slim = (list || [])
    .filter((s) => s.visitCount > 0 || s.visited)
    .map((s) => ({ id: s.id, visited: !!s.visited, visitCount: s.visitCount || 0, lastVisit: s.lastVisit || null }));
  try {
    if (typeof window !== "undefined" && window.storage) {
      await window.storage.set(STORE_KEY, JSON.stringify(slim));
    }
  } catch (e) { /* noop */ }
  LS.set(STORE_KEY, JSON.stringify(slim));
}
// 保存済みの記録（駅IDと回数だけ）を、読み込んだ駅データに重ねる
function mergeSaved(stations, saved) {
  if (!Array.isArray(saved) || !saved.length) return stations;
  const m = {};
  saved.forEach((s) => { if (s && s.id) m[s.id] = s; });
  return stations.map((s) => {
    const e = m[s.id];
    if (!e) return s;
    return { ...s, visited: !!e.visited, visitCount: e.visitCount || 0, lastVisit: e.lastVisit || null };
  });
}

/* ============================================================
   ロジック（絶対条件フィルタ / 任意条件の重み付け抽選）
   ============================================================ */
const NOW = Date.now();
const RECENT_MS = 30 * 24 * 60 * 60 * 1000;
const isRecent = (st) => st.lastVisit && NOW - Date.parse(st.lastVisit) < RECENT_MS;

// 絶対条件：searchPriority と 所要時間（＋訪問履歴）で候補から除外する
// priorityMode: standard=有名な所だけ(P1) / hidden=あまり知られてない所も(P1,2) / adventure=どんな駅でもOK(P1,2,3)
const PRIORITY_SET = { standard: [1], hidden: [1, 2], adventure: [1, 2, 3] };
// timeFilters: [{ map, min, max }] 各出発駅ごとの所要時間マップと許容範囲
function applyHard(list, hf, timeFilters, wishes, mainWish, companion) {
  const allowed = PRIORITY_SET[hf.priority] || PRIORITY_SET.standard;
  const wishKeys = wishes ? Object.keys(wishes) : [];
  const musts = MAIN_GROUPS.filter((g) => mainWish && mainWish[g.k] === "must");
  const filters = timeFilters && timeFilters.length ? timeFilters : [];
  return list.filter((st) => {
    if (!allowed.includes(st.pr)) return false;
    if (hf.timeOn && filters.length) {
      // すべての出発駅について、その駅の所要時間が範囲内であること
      for (const f of filters) {
        const t = f.map[st.id];
        const upper = f.max >= 120 ? Infinity : f.max;
        if (t == null || t < f.min || t > upper) return false; // 経路不明 or 範囲外は除外
      }
    }
    // 履歴：only=行ってない場所だけ（訪問済み除外）／prefer=優先（除外せず10件抽選で重み）／all=気にしない
    if (hf.history === "only" && st.visited) return false;
    // 「今日のメイン」で“絶対”を選んだ系統は、4以上の駅だけ残す
    for (const g of musts) {
      if (mainScore(st, g) < 4) return false;
    }
    // 子ども連れは、子どもが楽しめる駅だけ（飲み屋街などを外す）
    if (companion === "kids" && (st.scores.kids || 0) < 4) return false;
    // 絶対条件フェーズの気分＝絞り込み：on は 4以上、top（長押し=最優先）は 5 のみ。
    for (const k of wishKeys) {
      const need = wishes[k] === "top" ? 5 : 4;
      if ((st.scores[k] || 0) < need) return false;
    }
    return true;
  });
}

// 任意条件フェーズ: 除外せず抽選確率だけ極端に上げる重み付け
// 平均スコア(1..5)を 3.2^(avg-3) に変換（3で等倍、5で約10倍、4で約3.2倍、1で約0.1倍）
function wishKeysOf(wishes) {
  if (!wishes) return [];
  return Array.isArray(wishes) ? wishes : Object.keys(wishes);
}
function weightOf(st, wishes) {
  const keys = wishKeysOf(wishes);
  if (!keys.length) return 1;
  let sum = 0;
  keys.forEach((k) => { sum += st.scores[k] || 3; });
  const avg = sum / keys.length;
  return Math.pow(3.2, avg - 3);
}
function pickWeighted(pool, wishes) {
  if (!pool.length) return null;
  const weights = pool.map((st) => weightOf(st, wishes));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return pool[i]; }
  return pool[pool.length - 1];
}

// 同じ駅（例：路線違いの「浅草」）を1件にまとめる。rank(小さいほど優先)で代表を選ぶ。
// キーは「駅名＋エリア」。同名でもエリアが違えば別の場所として残す（例：入谷=東京/神奈川）。
function dedupeByName(list, rank) {
  const keyOf = (st) => st.name + "" + (st.area || "");
  const best = new Map();
  for (const st of list) {
    const k = keyOf(st);
    const cur = best.get(k);
    if (!cur || rank(st) < rank(cur)) best.set(k, st);
  }
  const seen = new Set();
  const out = [];
  for (const st of list) {
    const k = keyOf(st);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(best.get(k));
  }
  return out;
}

// プールからランダムに n 件（重複なし）
function sample(pool, n) {
  const a = [...pool];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}
// 希望条件の重みでランダムに n 件（重複なし）。希望なしなら均等。
function sampleWeighted(pool, wishes, n) {
  if (!wishKeysOf(wishes).length) return sample(pool, n);
  const items = [...pool];
  const out = [];
  while (out.length < n && items.length) {
    const w = items.map((s) => weightOf(s, wishes));
    const total = w.reduce((a, b) => a + b, 0);
    let r = Math.random() * total, idx = 0;
    for (; idx < items.length; idx++) { r -= w[idx]; if (r <= 0) break; }
    idx = Math.min(idx, items.length - 1);
    out.push(items[idx]);
    items.splice(idx, 1);
  }
  return out;
}

// 汎用：重み関数 wfn(st)>0 で 1 件を抽選
function pickBy(pool, wfn) {
  if (!pool.length) return null;
  const w = pool.map((s) => Math.max(0, wfn(s)));
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= 0) return pool[Math.floor(Math.random() * pool.length)];
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return pool[i]; }
  return pool[pool.length - 1];
}
// 汎用：重み関数で n 件（重複なし）
function sampleBy(pool, n, wfn) {
  const items = [...pool];
  const out = [];
  while (out.length < n && items.length) {
    const w = items.map((s) => Math.max(0, wfn(s)));
    const total = w.reduce((a, b) => a + b, 0);
    let idx;
    if (total <= 0) { idx = Math.floor(Math.random() * items.length); }
    else { let r = Math.random() * total; for (idx = 0; idx < items.length; idx++) { r -= w[idx]; if (r <= 0) break; } idx = Math.min(idx, items.length - 1); }
    out.push(items[idx]); items.splice(idx, 1);
  }
  return out;
}
// 任意条件フェーズ(10→1)の重み：選択した気分スコア(1..5)の掛け算。未選択なら等倍(=完全ランダム)。
// ※ いまは未使用。「今日の気分」画面を外したため（戻せるよう残してある）。
function softWeight(st, softWishes) {
  if (!softWishes || !softWishes.length) return 1;
  let w = 1;
  softWishes.forEach((k) => { w *= (st.scores[k] || 1); });
  return w;
}
// 履歴「行ってない場所を優先」：行った回数に応じて 0.7^visitCount（10件の絞り込みにだけ効かせる）
/* 10件を引くときの重み。「ちょっと」と「恋人と」はここで効かせる。
   絞り込まないので候補は減らないが、当たりやすさが変わる。 */
function softWeight2(st, mainWish, companion) {
  let w = 1;
  if (mainWish) {
    for (const g of MAIN_GROUPS) {
      if (mainWish[g.k] === "soft") w *= Math.pow(2.2, mainScore(st, g) - 3);
    }
  }
  if (companion === "lover") w *= Math.pow(2.2, (st.scores.romantic || 3) - 3);
  return w;
}

function historyWeight(st, hf) {
  // 0.7 だと「前に行った駅がまた出る」が最大の不満要因（全体の14%）だった。
  // 0.2 にすると1回行った駅は5分の1、2回なら25分の1の確率になり、
  // 「行ってない場所だけ」にして候補が0件になる事故も起こさない。
  return hf.history === "prefer" ? Math.pow(0.2, st.visitCount || 0) : 1;
}
const prefersReduce = () =>
  typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Cookie ヘルパー（出発駅などの保存用） */
function getCookie(name) {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/([.$?*|{}()[\]\\/+^])/g, "\\$1") + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}
function setCookie(name, value, days) {
  if (typeof document === "undefined") return;
  const exp = new Date(Date.now() + (days || 365) * 864e5).toUTCString();
  document.cookie = name + "=" + encodeURIComponent(value) + "; expires=" + exp + "; path=/; SameSite=Lax";
}
const BASE_COOKIE = "dokoiku_base";
// 地図アプリの選択。既定は Googleマップ。
const MAP_COOKIE = "dokoiku_map";
const MAP_APPS = [
  { k: "google", label: "Googleマップ", url: (q) => `https://www.google.com/maps/search/?api=1&query=${q}` },
  { k: "apple", label: "Appleマップ", url: (q) => `https://maps.apple.com/?q=${q}` },
];
const mapApp = () => MAP_APPS.find((m) => m.k === getCookie(MAP_COOKIE)) || MAP_APPS[0];
const setMapApp = (k) => setCookie(MAP_COOKIE, k, 365);
// 座標を持っていないので駅名で検索させる。データ側の重複よけの括弧は外し、
// 県名を足して取り違えを防ぐ（同名は「入谷」だけだが保険）。
const PREF = { 東京: "東京都", 神奈川: "神奈川県", 埼玉: "埼玉県", 千葉: "千葉県" };
function mapQuery(st) {
  let n = String(st.name || "")
    .replace(/[（(]\s*(東京|神奈川|埼玉|千葉)\s*[）)]\s*$/, "")  // 「大宮(埼玉)」など
    .replace(/[（(〈].*$/, "")                                      // 「押上（スカイツリー前）」など
    .trim();
  if (!n) n = st.name;
  const suffix = /ステーション$/.test(n) ? "" : "駅";   // 「〜・ステーション」に駅は付けない
  return `${n}${suffix} ${PREF[st.area] || st.area}`;
}
const mapUrl = (st, app) => (app || mapApp()).url(encodeURIComponent(mapQuery(st)));

// 演出（抽選アニメーション）のON/OFF。効果音と同じくCookieに持つ。既定はON。
const MOTION_COOKIE = "dokoiku_motion";
const motionEnabled = () => getCookie(MOTION_COOKIE) !== "0";
const setMotionEnabled = (v) => setCookie(MOTION_COOKIE, v ? "1" : "0", 365);

// 出発駅からの所要時間（隣接グラフのダイクストラ・概算／乗換ペナルティなし）
// dist = 乗車時間の合計（分）, hops = 経由する駅数。hops は「表示時間と実際のズレ」の目安に使う。
/* 小さな二分ヒープ。駅×路線の状態を扱うので、線形探索だと遅すぎる。 */
function Heap() { this.a = []; }
Heap.prototype.push = function (x) {
  const a = this.a; a.push(x);
  let i = a.length - 1;
  while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; const t = a[p]; a[p] = a[i]; a[i] = t; i = p; }
};
Heap.prototype.pop = function () {
  const a = this.a, top = a[0], last = a.pop();
  if (a.length) {
    a[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1; let m = i;
      if (l < a.length && a[l][0] < a[m][0]) m = l;
      if (r < a.length && a[r][0] < a[m][0]) m = r;
      if (m === i) break;
      const t = a[m]; a[m] = a[i]; a[i] = t; i = m;
    }
  }
  return top;
};

/* 出発駅から各駅への所要時間と乗換回数。
   状態を「駅＋いま乗っている路線」にして、路線が変わるときだけ乗換時間を足す。
   同じ所要時間なら乗換が少ないほうを選ぶ。 */
function shortestTimes(sourceId) {
  const dist = {}, tr = {};
  if (!ROUTE) return { dist, tr };
  const TR = ROUTE.transferMinutes;
  const best = new Map();                 // "駅|路線" → 所要時間
  const h = new Heap();
  const start = ROUTE.SL[sourceId] || [-1];
  for (const L of start) { best.set(sourceId + "|" + L, 0); h.push([0, 0, sourceId, L]); }
  dist[sourceId] = 0; tr[sourceId] = 0;
  while (h.a.length) {
    const [d, t, u, L] = h.pop();
    if (d > (best.get(u + "|" + L) ?? Infinity)) continue;
    if (dist[u] == null || d < dist[u] || (d === dist[u] && t < tr[u])) { dist[u] = d; tr[u] = t; }
    const ns = ROUTE.G[u];
    if (!ns) continue;
    for (let i = 0; i < ns.length; i++) {
      const v = ns[i][0], w = ns[i][1], M = ns[i][2];
      const change = M !== L;
      const nd = d + w + (change ? TR : 0);
      const nt = t + (change ? 1 : 0);
      const key = v + "|" + M;
      const cur = best.get(key);
      if (cur == null || nd < cur) { best.set(key, nd); h.push([nd, nt, v, M]); }
    }
  }
  return { dist, tr };
}

/* 「今日のメインは？」の4択。細かい気分19個のうち「何をするか」系12個を
   過不足なく4つに畳んだもの。1つずつ3段階で答える。
     絶対      … 絞り込む（その系統が4以上の駅だけ）
     ちょっと  … 絞り込まないが、抽選で当たりやすくする
     どっちでも … 何もしない                                            */
const MAIN_GROUPS = [
  // 「カフェ(cafe)」はここに入れない。個人店が1〜2軒あるだけの住宅街にも4が付いていて
  // （311駅がカフェだけ4）、ごはん目当てで選んだ人の期待と合わない。カフェは下の
  // 「ぶらぶら・のんびり」側に入れている。
  { k: "eat", icon: "🍽", label: "食べる・飲む", keys: ["gourmet", "drinking"] },
  { k: "play", icon: "🛍", label: "買う・遊ぶ", keys: ["shopping", "entertainment"] },
  { k: "green", icon: "🌿", label: "自然・景色", keys: ["nature", "outdoor", "scenery"] },
  // 「変わった場所(unique)」は入れない。工場地帯や空港整備地区のように
  // 珍しくても歩く街ではない駅が混ざるため。unique は下の細かい指定に残す。
  { k: "stroll", icon: "🚶", label: "ぶらぶら・のんびり", keys: ["walk", "relax", "cafe"] },
];
const mainScore = (st, g) => Math.max(...g.keys.map((k) => st.scores[k] || 0));

/* 誰と出かけるか。求めるものが根本から変わるので最初に聞く。
   子ども連れだけは絞り込む（飲み屋街を出さないため）。他は重み付けに留める。 */
const COMPANIONS = [
  { k: "solo", label: "ひとり" },
  { k: "lover", label: "恋人と" },
  { k: "friend", label: "友だちと" },
  { k: "kids", label: "家族と（子どもあり）" },
  { k: "family", label: "家族と（大人だけ）" },
];

// 状況の条件。4択とは別に、その日の事情として常に出しておく。
// 「今日の事情」。押すとその条件を満たす駅だけに絞る。
// 「お酒を飲む」をここに置いているのは、4択の「食べる・飲む」だけでは
// ご飯の街と飲みの街を区別できず、飲みたい人の期待外れが一番多かったため。
const SITUATIONS = [
  ["drinking", "🍺 お酒を飲む"],
  ["rainyDay", "☔ 雨でも"], ["lateNight", "🌙 深夜も"], ["fullDay", "🗓 一日"], ["shortStay", "⏱ 少しだけ"],
];

// 希望条件のUI定義（グループ・絵文字・ラベル・dateScoresキー）
const WISH_GROUPS = [
  { title: "食べる・飲む", items: [["drinking", "🍺 飲みに行きたい"], ["gourmet", "🍽 ご飯を楽しみたい"], ["cafe", "☕ カフェに行きたい"]] },
  { title: "遊ぶ", items: [["shopping", "🛍 買い物したい"], ["entertainment", "🎮 何かして遊びたい"], ["nature", "🌿 自然に行きたい"], ["walk", "🚶 ぶらぶらしたい"], ["scenery", "🌆 景色を見たい"], ["nightView", "🌃 夜景を見たい"]] },
  { title: "今日の気分", items: [["relax", "😴 まったりしたい"], ["active", "🏃 アクティブに"], ["romantic", "💕 デートっぽく"], ["unique", "💎 ちょっと変わった"]] },
  { title: "今日の状況", items: [["rainyDay", "☔ 雨でも楽しみたい"], ["indoor", "🏠 屋内がいい"], ["outdoor", "☀️ 外で遊びたい"], ["lateNight", "🌙 深夜から遊びたい"], ["fullDay", "🗓 一日遊びたい"], ["shortStay", "⏱ 少しだけ"]] },
];
// 気分キー → 表示名（絵文字を除いたもの）。緩和ヒントなどで使う。
const WISH_LABEL = {};
WISH_GROUPS.forEach((g) => g.items.forEach(([k, l]) => { WISH_LABEL[k] = l.replace(/^[^\s]+\s/, ""); }));

// 候補カードに出す「この街の強み」タグ用の短いラベル
const WISH_SHORT = {
  drinking: "🍺 飲み", gourmet: "🍽 ご飯", cafe: "☕ カフェ", shopping: "🛍 買い物",
  entertainment: "🎮 遊ぶ", nature: "🌿 自然", walk: "🚶 ぶらぶら", scenery: "🌆 景色",
  nightView: "🌃 夜景", relax: "😴 まったり", active: "🏃 アクティブ", romantic: "💕 デート",
  unique: "💎 変わってる", rainyDay: "☔ 雨でも", indoor: "🏠 屋内", outdoor: "☀️ 外遊び",
  lateNight: "🌙 深夜", fullDay: "🗓 一日", shortStay: "⏱ 少しだけ",
};
// 「雨でも」と「屋内」、「一日」と「少しだけ」は重複しやすいので代表だけ出す
const TAG_SKIP = ["indoor", "fullDay", "shortStay"];
// その駅が何に強いかを上位3つまで返す（5=◎ / 4=○）
function strengthTags(st, max = 3) {
  return Object.keys(WISH_SHORT)
    .filter((k) => TAG_SKIP.indexOf(k) < 0 && (st.scores[k] || 0) >= 4)
    .sort((a, b) => (st.scores[b] || 0) - (st.scores[a] || 0))
    .slice(0, max)
    .map((k) => ({ k, label: WISH_SHORT[k], top: (st.scores[k] || 0) >= 5 }));
}

/* ── 行ってみて「思ってたのと違った」を防ぐための表示 ────────────────────
   ① 設備アイコン行：どのカードにも同じ4項目を必ず出し、「ある/ない」を明示する。
      強みタグは "あるもの" しか出ないので、「無いもの」はここでしか分からない。
   ② 注意書き：アイコンでは分からない懸念だけを、必要なときだけ1行で添える。
   ─────────────────────────────────────────────────────── */
// 4項目は「その街に何があるか」だけで揃える。時間帯（夜/昼）は街の性質ではなく
// ユーザー側の予定なので、ここには混ぜない。終電後も遊べる街は強みタグ
// 「🌙 深夜 ◎」で出るし、深夜に出かける人は STEP01 の「深夜から遊びたい」で
// 絞り込める。
// 各アイコンは対応する強みタグの上位集合にしてある（強みタグに出た項目が
// ✕になることは無い）。
const FACILITY = [
  { k: "food", icon: "🍽", label: "ごはん", keys: ["gourmet", "cafe"] },
  { k: "drink", icon: "🍺", label: "飲み", keys: ["drinking"] },
  { k: "shop", icon: "🛍", label: "買い物", keys: ["shopping"] },
  { k: "rain", icon: "☔", label: "雨", keys: ["rainyDay", "indoor"] },
];
function hasFacility(st, f) {
  return f.keys.some((k) => (st.scores[k] || 0) >= 4);
}
function FacilityRow({ st, compact }) {
  // 特徴が未登録の駅は全部✕になってしまい誤解を招くので出さない（注意書き側で伝える）
  if (!(st.dateFeature || "").trim()) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 6, marginTop: compact ? 12 : 10 }}>
      {FACILITY.map((f) => {
        const ok = hasFacility(st, f);
        return (
          <div key={f.k} style={{
            textAlign: "center", borderRadius: 10, padding: "5px 2px 4px",
            background: ok ? "rgba(14,140,129,.10)" : "rgba(23,38,58,.05)",
            border: `1px solid ${ok ? "rgba(14,140,129,.28)" : "rgba(23,38,58,.10)"}`,
          }}>
            <div style={{ fontSize: 14, lineHeight: 1.3, filter: ok ? "none" : "grayscale(1)", opacity: ok ? 1 : 0.45 }}>{f.icon}</div>
            <div style={{
              fontFamily: SANS, fontSize: 10.5, fontWeight: 700, marginTop: 1,
              color: ok ? C.signalDim : C.muted, opacity: ok ? 1 : 0.75,
            }}>
              {f.label}{ok ? "○" : "✕"}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* 全件一覧用の1行表示。件数が多いので、外す判断に要るものだけを
   1行に詰める（駅名・所要時間・ごはん/飲み/買い物/雨の可否）。 */
function CompactRow({ st, index, timeText, ng, onToggleNg }) {
  const hasFeature = !!(st.dateFeature || "").trim();
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 9,
      background: C.paperCard, border: `1.5px solid ${ng ? C.line : C.line}`,
      borderRadius: 11, padding: "9px 10px 9px 11px",
      opacity: ng ? 0.45 : 1, transition: "opacity .15s ease",
    }}>
      <span style={{ flex: "0 0 auto", fontFamily: MONO, fontSize: 10.5, color: C.muted, width: 22, textAlign: "right" }}>
        {index + 1}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: 6, minWidth: 0 }}>
          <b style={{
            fontFamily: SANS, fontSize: 14.5, fontWeight: 800, color: C.ink,
            minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            textDecoration: ng ? "line-through" : "none",
          }}>{st.name}</b>
          {timeText && (
            <span style={{ flex: "0 0 auto", fontFamily: MONO, fontSize: 11, color: C.signalDim, fontWeight: 700 }}>{timeText}</span>
          )}
        </span>
        <span style={{ display: "flex", gap: 6, marginTop: 3, flexWrap: "wrap" }}>
          {hasFeature ? FACILITY.map((f) => {
            const ok = hasFacility(st, f);
            return (
              <span key={f.k} style={{
                fontFamily: SANS, fontSize: 10, fontWeight: 700,
                color: ok ? C.signalDim : C.muted, opacity: ok ? 1 : 0.6,
              }}>{f.icon}{f.label}{ok ? "○" : "✕"}</span>
            );
          }) : (
            <span style={{ fontFamily: SANS, fontSize: 10, color: C.muted }}>情報がほとんどありません</span>
          )}
        </span>
      </span>
      <button
        onClick={() => { if (window.Sfx) { window.Sfx.unlock(); if (ng) window.Sfx.plus(); else window.Sfx.minus(); } onToggleNg(); }}
        aria-label={ng ? `${st.name}を候補に戻す` : `${st.name}をここは嫌だにする`}
        style={{
          flex: "0 0 auto", width: 46, padding: "9px 0", borderRadius: 9, cursor: "pointer",
          border: `1.5px solid ${ng ? C.signal : C.line}`,
          background: ng ? C.signal : C.paper, color: ng ? "#fff" : C.danger,
          fontFamily: SANS, fontSize: 12, fontWeight: 800,
        }}>{ng ? "戻す" : "嫌だ"}</button>
    </div>
  );
}

// 季節ものの街かどうかを特徴文から判定する（時期を外すと空振りしやすい）
const SEASON_KW = ["桜", "紫陽花", "あじさい", "花火", "紅葉", "海水浴", "イルミネーション", "梅林", "ひまわり", "菜の花", "初詣", "チューリップ", "藤棚"];
// アイコン行では伝わらない懸念だけを文章にする。多すぎると読まれないので2件まで。
// 一覧では「外す判断に使えるもの」だけに絞り、滞在時間の目安は決定後のきっぷでだけ出す
// （半日向けの街は多く、一覧に並べると全部に同じ注意が付いて読まれなくなるため）。
function cautionNotes(st, hops, withStay) {
  const out = [];
  const text = (st.dateFeature || "").trim();
  if (!text) {
    out.push("この駅は情報がほとんどありません。何があるかは行ってみてのお楽しみです。");
  }
  if (hops != null && hops >= 2) {
    // 乗換が増えるほど、待ち時間や歩く距離で表示より長くかかりやすい。
    out.push(`乗換が${hops}回あります。表示の時間は標準的な乗換時間で計算した概算なので、時間帯や乗り場の位置によって前後します。`);
  }
  const kw = SEASON_KW.find((k) => text.indexOf(k) >= 0);
  if (kw) out.push(`「${kw}」が見どころの街です。時期を外すと静かかもしれません。`);
  // 市場は昼で店じまい（豊洲市場は一般の入場が15時まで、築地場外も夕方には閉まる）
  if (/市場/.test(text)) {
    out.push("市場のお店は朝から昼までが中心です。夕方以降はほとんど閉まっているので、午前中に行くのがおすすめです。");
  }
  // 改札の外に出られない駅（海芝浦など）。行ってから気づくと取り返しがつかない。
  if (st.name === "海芝浦") {
    out.push("改札の外に出られない駅です。ホームに面した海芝公園（9時〜20時半）だけが目的地になります。本数も少ないので帰りの時刻を先に調べてください。");
  }
  // スタジアムや競馬場など、開催日しか成立しない場所
  if (/スタジアム|競馬場|イベント会場|展示会場|ドーム/.test(text)) {
    out.push("イベントや試合の開催日が前提の場所です。開催がない日は静かなので、日程を確かめてから行ってください。");
  }
  if (text && strengthTags(st, 5).length <= 1) {
    out.push("目立つ見どころが少なめです。目的がはっきりしているとき向きです。");
  }
  if (withStay && (st.scores.fullDay || 0) <= 2 && (st.scores.shortStay || 0) >= 4) {
    out.push("数時間〜半日くらいが目安の街です。丸一日いる予定だと持て余すかもしれません。");
  }
  // 一覧は読み飛ばされないよう2件まで。決める直前のきっぷでは全部見せる。
  return withStay ? out : out.slice(0, 2);
}
function CautionNote({ st, hops, withStay }) {
  const notes = cautionNotes(st, hops, withStay);
  if (!notes.length) return null;
  // きっぷ（決定後）は行くかどうかの最終判断なので、少し目立たせる
  return (
    <div style={{ marginTop: withStay ? 14 : 10, display: "grid", gap: 4, textAlign: "left" }}>
      {withStay && (
        <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: 2, color: C.amber, fontWeight: 700 }}>
          行く前に
        </div>
      )}
      {notes.map((n, i) => (
        <div key={i} style={{
          fontFamily: SANS, fontSize: 11.5, lineHeight: 1.5,
          color: withStay ? C.inkSoft : C.muted,
          background: withStay ? "rgba(226,154,59,.09)" : "rgba(23,38,58,.04)",
          borderRadius: 8, padding: "6px 9px",
          borderLeft: `3px solid ${withStay ? "rgba(226,154,59,.5)" : "rgba(23,38,58,.16)"}`,
        }}>
          ※ {n}
        </div>
      ))}
    </div>
  );
}

// 結果カードで見せる相性（選んだ希望のうちスコアの高いもの）
function matchTags(st, wishes) {
  const label = {};
  WISH_GROUPS.forEach((g) => g.items.forEach(([k, l]) => { label[k] = l.replace(/^[^\s]+\s/, ""); }));
  const keys = wishes ? Object.keys(wishes) : [];
  return keys
    .map((k) => ({ k, label: label[k], score: st.scores[k] || 3, top: wishes[k] === "top" }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((x) => ({ label: x.label, mark: x.top ? "★" : (x.score >= 4 ? "◎" : "○") }));
}

/* ミッション（結果画面で 1〜3 個をランダム生成） */
const MISSIONS = [
  { c: "📸 記録・写真", t: "今日一番の写真を1枚撮る" },
  { c: "📸 記録・写真", t: "2人で写真を撮る" },
  { c: "📸 記録・写真", t: "今日一番笑った瞬間を写真に残す" },
  { c: "📸 記録・写真", t: "「なんかいい」と思った景色を撮る" },
  { c: "📸 記録・写真", t: "お互いに相手のベストショットを撮る" },
  { c: "📸 記録・写真", t: "同じものをそれぞれの視点で撮る" },
  { c: "📸 記録・写真", t: "今日一番変だったものを撮る" },
  { c: "📸 記録・写真", t: "SNSに載せたくなる写真を1枚撮る" },
  { c: "📸 記録・写真", t: "あえて映えない写真を撮る" },
  { c: "📸 記録・写真", t: "今日を象徴するものを1枚撮る" },
  { c: "📸 記録・写真", t: "帰る直前に写真を1枚撮る" },
  { c: "📸 記録・写真", t: "5年後に見返したい写真を撮る" },
  { c: "🆕 挑戦・初体験", t: "今日何か1つ初めてのことをする" },
  { c: "🆕 挑戦・初体験", t: "普段なら選ばないものを1つ選ぶ" },
  { c: "🆕 挑戦・初体験", t: "少しだけ勇気がいることをやる" },
  { c: "🆕 挑戦・初体験", t: "苦手なことに1回挑戦する" },
  { c: "🆕 挑戦・初体験", t: "相手が選んだことに文句を言わず乗ってみる" },
  { c: "🆕 挑戦・初体験", t: "気になったことをその場でやってみる" },
  { c: "🆕 挑戦・初体験", t: "「また今度」を1つ今日やる" },
  { c: "🆕 挑戦・初体験", t: "入ったことのないタイプの場所に入る" },
  { c: "🆕 挑戦・初体験", t: "普段なら通り過ぎる場所に立ち寄る" },
  { c: "🆕 挑戦・初体験", t: "知らないものを1つ試す" },
  { c: "🆕 挑戦・初体験", t: "いつもと違う選択を3回する" },
  { c: "🆕 挑戦・初体験", t: "今日だけは優柔不断をやめて即決する" },
  { c: "🆕 挑戦・初体験", t: "逆に、普段即決するものをじっくり選ぶ" },
  { c: "🆕 挑戦・初体験", t: "ちょっと恥ずかしいことを1つやる" },
  { c: "🆕 挑戦・初体験", t: "相手がおすすめするものを試す" },
  { c: "🆕 挑戦・初体験", t: "「絶対選ばない」と思った方をあえて選ぶ" },
  { c: "🆕 挑戦・初体験", t: "今日の予定を途中で1回変更する" },
  { c: "🆕 挑戦・初体験", t: "帰るまでに「初めてだった」と言えることを作る" },
  { c: "🔍 発見・探索", t: "今日一番面白いものを見つける" },
  { c: "🔍 発見・探索", t: "今日一番変なものを見つける" },
  { c: "🔍 発見・探索", t: "見たことのないものを3つ見つける" },
  { c: "🔍 発見・探索", t: "気になる路地を1本歩いてみる" },
  { c: "🔍 発見・探索", t: "面白い看板を見つける" },
  { c: "🔍 発見・探索", t: "変な名前を見つける" },
  { c: "🔍 発見・探索", t: "その街ならではのものを1つ見つける" },
  { c: "🔍 発見・探索", t: "一番落ち着く場所を探す" },
  { c: "🔍 発見・探索", t: "一番テンションが上がる場所を探す" },
  { c: "🔍 発見・探索", t: "隠れた良スポットを1つ見つける" },
  { c: "🔍 発見・探索", t: "「なんでこれあるんだろう？」を1つ見つける" },
  { c: "🔍 発見・探索", t: "一番古そうなものを探す" },
  { c: "🔍 発見・探索", t: "一番新しそうなものを探す" },
  { c: "🔍 発見・探索", t: "次回来たい場所を1つ見つける" },
  { c: "🔍 発見・探索", t: "今日初めて知ったことを1つ持ち帰る" },
  { c: "🎲 偶然・運任せ", t: "何か1回、直感だけで決める" },
  { c: "🎲 偶然・運任せ", t: "迷ったら右に進む" },
  { c: "🎲 偶然・運任せ", t: "迷ったら左に進む" },
  { c: "🎲 偶然・運任せ", t: "じゃんけんで何か1つ決める" },
  { c: "🎲 偶然・運任せ", t: "相手に行き先を1回丸投げする" },
  { c: "🎲 偶然・運任せ", t: "目に入った気になるものに近づいてみる" },
  { c: "🎲 偶然・運任せ", t: "予定になかった場所に1ヶ所入る" },
  { c: "🎲 偶然・運任せ", t: "その場のノリで何か1つ決める" },
  { c: "🎲 偶然・運任せ", t: "二択になったら普段選ばない方を選ぶ" },
  { c: "🎲 偶然・運任せ", t: "「せーの」で指差した方向へ進む" },
  { c: "🎲 偶然・運任せ", t: "最初に「面白そう」と言ったものをやる" },
  { c: "🎲 偶然・運任せ", t: "今日1回だけ「考えずに決める」" },
  { c: "🎲 偶然・運任せ", t: "予定を1つ捨てて、その場で新しい予定を作る" },
  { c: "👫 2人・会話", t: "相手の意外な一面を1つ見つける" },
  { c: "👫 2人・会話", t: "相手の知らなかった話を1つ聞く" },
  { c: "👫 2人・会話", t: "お互いの第一印象を話す" },
  { c: "👫 2人・会話", t: "次に行きたい場所を1つずつ決める" },
  { c: "👫 2人・会話", t: "相手に今日一番やりたいことを聞く" },
  { c: "👫 2人・会話", t: "昔ハマっていたものについて話す" },
  { c: "👫 2人・会話", t: "子どもの頃の話を1つする" },
  { c: "👫 2人・会話", t: "もし100万円あったら何するか話す" },
  { c: "👫 2人・会話", t: "お互いの最近のマイブームを教える" },
  { c: "👫 2人・会話", t: "今日の相手の良かったところを1つ伝える" },
  { c: "👫 2人・会話", t: "10年後何してそうか予想する" },
  { c: "👫 2人・会話", t: "今日一番楽しかったことを帰る前に発表する" },
  { c: "😂 ネタ・くだらない", t: "今日一番ダサいものを探す" },
  { c: "😂 ネタ・くだらない", t: "一番変なポーズで写真を撮る" },
  { c: "😂 ネタ・くだらない", t: "変な看板と一緒に写真を撮る" },
  { c: "😂 ネタ・くだらない", t: "100円以内で一番いらないものを探す" },
  { c: "😂 ネタ・くだらない", t: "今日見つけたものに勝手に名前をつける" },
  { c: "😂 ネタ・くだらない", t: "一番高そうなものを予想する" },
  { c: "😂 ネタ・くだらない", t: "一番安そうなものを予想する" },
  { c: "😂 ネタ・くだらない", t: "「誰が買うんだこれ」を探す" },
  { c: "😂 ネタ・くだらない", t: "今日一番しょうもない発見を発表する" },
  { c: "😂 ネタ・くだらない", t: "お互いを動物に例える" },
  { c: "😂 ネタ・くだらない", t: "その街に勝手なキャッチコピーをつける" },
  { c: "😂 ネタ・くだらない", t: "今日を映画にするならタイトルを決める" },
  { c: "😂 ネタ・くだらない", t: "今日一番意味不明だったものを決める" },
  { c: "🏆 ミニゲーム・勝負", t: "赤いものを先に5個見つけた方が勝ち" },
  { c: "🏆 ミニゲーム・勝負", t: "犬を先に見つけた方が勝ち" },
  { c: "🏆 ミニゲーム・勝負", t: "珍しい名字を先に見つけた方が勝ち" },
  { c: "🏆 ミニゲーム・勝負", t: "面白い看板を先に見つけた方が勝ち" },
  { c: "🏆 ミニゲーム・勝負", t: "相手を先に3回笑わせた方が勝ち" },
  { c: "🏆 ミニゲーム・勝負", t: "一番高い建物を先に見つけた方が勝ち" },
  { c: "🏆 ミニゲーム・勝負", t: "「これ絶対相手好きそう」を1つずつ探す" },
  { c: "🏆 ミニゲーム・勝負", t: "500円以内で相手が一番喜びそうなものを探す" },
  { c: "🏆 ミニゲーム・勝負", t: "今日のベストスポットをそれぞれ1ヶ所選ぶ" },
  { c: "🏆 ミニゲーム・勝負", t: "今日一番良かった写真を1枚ずつ出して勝負する" },
  { c: "🏆 ミニゲーム・勝負", t: "お互いに「今日一番○○だったもの」を当てる" },
  { c: "🎨 自由", t: "今日のお出かけにタイトルをつける" },
  { c: "🎨 自由", t: "今日を漢字一文字で表す" },
  { c: "🎨 自由", t: "今日のテーマソングを1曲決める" },
  { c: "🎨 自由", t: "今日起きたことを3行でまとめる" },
  { c: "🎨 自由", t: "今日の満足度を最後に100点満点で採点する" },
  { c: "🎨 自由", t: "「今日やってよかった」と思えることを1つ作る" },
];

/* カウントの数値をなめらかに変える */
function useTween(value, dur = 450) {
  const [disp, setDisp] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current, b = value;
    if (a === b) { setDisp(b); return; }
    let raf;
    const step = (t) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisp(Math.round(a + (b - a) * eased));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, dur]);
  return disp;
}

/* ============================================================
   小さなUI部品
   ============================================================ */
/* 2つのつまみで範囲（min〜max）を選ぶバー */
function RangeSlider({ min = 0, max = 120, step = 5, valueMin, valueMax, onChange }) {
  const span = max - min || 1;
  const pct = (v) => ((v - min) / span) * 100;
  const setLo = (v) => onChange(Math.min(v, valueMax - step), valueMax);
  const setHi = (v) => onChange(valueMin, Math.max(v, valueMin + step));
  return (
    <div style={{ position: "relative", height: 40 }}>
      <div style={{ position: "absolute", left: 11, right: 11, top: 17, height: 6, borderRadius: 6, background: C.line }} />
      <div
        style={{
          position: "absolute", top: 17, height: 6, borderRadius: 6, background: C.signal,
          left: `calc(11px + (100% - 22px) * ${pct(valueMin) / 100})`,
          width: `calc((100% - 22px) * ${(pct(valueMax) - pct(valueMin)) / 100})`,
        }}
      />
      <input className="rng" type="range" min={min} max={max} step={step} value={valueMin}
        onMouseDown={() => { if (typeof window !== "undefined" && window.Sfx) window.Sfx.unlock(); }}
        onChange={(e) => setLo(+e.target.value)} aria-label="最短" />
      <input className="rng" type="range" min={min} max={max} step={step} value={valueMax}
        onChange={(e) => setHi(+e.target.value)} aria-label="最長" />
    </div>
  );
}
function Chip({ active, onClick, children, danger }) {
  return (
    <button
      onClick={onClick}
      style={{
        appearance: "none",
        border: `1.5px solid ${active ? C.signal : C.line}`,
        background: active ? C.signal : C.paperCard,
        color: active ? "#fff" : C.ink,
        borderRadius: 999,
        padding: "11px 16px",
        fontFamily: SANS,
        fontSize: 15,
        fontWeight: active ? 700 : 500,
        cursor: "pointer",
        transition: "all .15s ease",
        boxShadow: active ? `0 2px 0 ${C.signalDim}` : "none",
      }}
    >
      {children}
    </button>
  );
}

function FieldLabel({ eyebrow, title }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700 }}>
        {eyebrow}
      </div>
      <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.ink, marginTop: 2 }}>{title}</div>
    </div>
  );
}

/* 今日の気分（希望条件）チップ群：STEP1・STEP3で共用 */
/* 気分チップ：タップ=4以上に絞る / 長押し=★最優先(5のみ) */
function WishChip({ label, state, onToggle, onTop }) {
  const timer = useRef(null);
  const longRef = useRef(false);
  const start = () => {
    longRef.current = false;
    timer.current = setTimeout(() => {
      longRef.current = true;
      if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.plus(); }
      onTop();
    }, 450);
  };
  const end = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  const click = () => {
    if (longRef.current) { longRef.current = false; return; } // 長押し後のクリックは無視
    if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); }
    onToggle();
  };
  const top = state === "top";
  const on = state === "on" || top;
  const bg = top ? C.amber : on ? C.signal : C.paperCard;
  const fg = on ? "#fff" : C.ink;
  const bd = top ? C.amber : on ? C.signal : C.line;
  return (
    <button
      onPointerDown={start}
      onPointerUp={end}
      onPointerLeave={end}
      onPointerCancel={end}
      onClick={click}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        appearance: "none", border: `1.5px solid ${bd}`, background: bg, color: fg,
        borderRadius: 999, padding: "11px 16px", fontFamily: SANS, fontSize: 15,
        fontWeight: on ? 700 : 500, cursor: "pointer", transition: "all .15s ease",
        boxShadow: on ? `0 2px 0 ${top ? "#b9791f" : C.signalDim}` : "none",
        touchAction: "manipulation", userSelect: "none", WebkitUserSelect: "none",
      }}
    >
      {top ? "★ " : ""}{label}
    </button>
  );
}
function WishPicker({ wishes, onToggle, onTop }) {
  return (
    <>
      {WISH_GROUPS.map((g) => (
        <div key={g.title}>
          <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700, margin: "12px 0 8px" }}>
            {g.title}
          </div>
          <Row>
            {g.items.map(([k, label]) => (
              <WishChip key={k} label={label} state={wishes[k]} onToggle={() => onToggle(k)} onTop={() => onTop(k)} />
            ))}
          </Row>
        </div>
      ))}
    </>
  );
}
/* 任意条件フェーズ用：タップのみの重み付けピッカー（絞り込みなし） */
// ※ いまは未使用。「今日の気分」画面を外したため（戻せるよう残してある）。
function SoftWishPicker({ selected, onToggle }) {
  return (
    <>
      {WISH_GROUPS.map((g) => (
        <div key={g.title}>
          <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700, margin: "12px 0 8px" }}>
            {g.title}
          </div>
          <Row>
            {g.items.map(([k, label]) => (
              <Chip key={k} active={selected.includes(k)} onClick={() => { if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } onToggle(k); }}>{label}</Chip>
            ))}
          </Row>
        </div>
      ))}
    </>
  );
}

/* 発車案内風カウント */
function Board({ count, note }) {
  const n = useTween(count);
  return (
    <div style={{
      background: C.ink, borderRadius: 18, padding: "22px 18px", textAlign: "center",
      boxShadow: `inset 0 0 0 1px ${C.inkLine}, 0 10px 30px -18px rgba(23,38,58,.6)`,
    }}>
      <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 3, color: C.signalBright, fontWeight: 700 }}>
        CANDIDATES ・ 候補
      </div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "center", gap: 8, marginTop: 6 }}>
        <span style={{ fontFamily: MONO, fontSize: 64, fontWeight: 700, color: "#fff", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
          {String(n).padStart(2, "0")}
        </span>
        <span style={{ fontFamily: SANS, fontSize: 18, color: "#B9C3CE", fontWeight: 600 }}>件</span>
      </div>
      {note && (
        <div style={{ fontFamily: SANS, fontSize: 13, color: C.signalBright, marginTop: 8, fontWeight: 600 }}>
          {note}
        </div>
      )}
    </div>
  );
}

/* 候補カード */
function StationCard({ st, index, dim, highlight, excludedMark, onToggleExclude, excludeLabel, timeText, hops, times }) {
  const hasActions = !!onToggleExclude;
  const faded = dim || excludedMark;
  return (
    <div
      style={{
        width: "100%", textAlign: "left",
        background: C.paperCard, borderRadius: 16, padding: "16px 18px",
        border: `2px solid ${highlight ? C.signal : C.line}`,
        boxShadow: highlight ? `0 8px 22px -12px ${C.signalDim}` : "0 2px 8px -6px rgba(23,38,58,.35)",
        opacity: faded ? 0.42 : 1, transition: "all .18s ease",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 1.5, color: C.signal, fontWeight: 700 }}>
          {index != null ? `NO.${index + 1}` : st.area}
        </div>
        <div style={{ fontFamily: MONO, fontSize: 12, color: C.muted }}>{timeText || st.area}</div>
      </div>
      <div style={{
        fontFamily: SANS, fontSize: 26, fontWeight: 800, color: C.ink, margin: "4px 0 6px", letterSpacing: 0.5,
        textDecoration: excludedMark ? "line-through" : "none", textDecorationColor: C.muted,
      }}>
        {st.name}
      </div>
      {st.dateFeature && (
        <div style={{ fontFamily: SANS, fontSize: 13.5, color: C.inkSoft, lineHeight: 1.5 }}>
          {st.dateFeature}
        </div>
      )}
      {/* 出発駅が複数のときは、駅ごとの所要時間も出す。
          上の表記は全員ぶんの最大なので、誰がどれだけ乗るかは分からないため。 */}
      {times && times.length > 1 && (
        <div style={{
          display: "flex", flexWrap: "wrap", gap: "3px 14px", marginTop: 9,
          padding: "7px 10px", borderRadius: 10,
          background: "rgba(23,38,58,.04)", border: `1px solid ${C.line}`,
        }}>
          {times.map((r, i) => (
            <span key={i} style={{ display: "inline-flex", alignItems: "baseline", gap: 5, whiteSpace: "nowrap" }}>
              <span style={{ fontFamily: SANS, fontSize: 11.5, fontWeight: 700, color: C.inkSoft }}>{r.name}</span>
              <span style={{
                fontFamily: MONO, fontSize: 12, fontWeight: 700,
                color: r.t == null ? C.danger : C.signalDim,
              }}>{r.t == null ? "経路なし" : `約${r.t}分`}</span>
            </span>
          ))}
        </div>
      )}
      {/* この街が何に強いか。条件を選ばなかった人でも中身を判断できるように出す */}
      {(() => {
        const tags = strengthTags(st);
        if (!tags.length) return null;
        return (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            {tags.map((t) => (
              <span key={t.k} style={{
                fontFamily: SANS, fontSize: 12, fontWeight: 700, borderRadius: 999,
                padding: "4px 9px", whiteSpace: "nowrap",
                background: t.top ? C.signal : "rgba(14,140,129,.10)",
                color: t.top ? "#fff" : C.signalDim,
                border: `1px solid ${t.top ? C.signal : "rgba(14,140,129,.28)"}`,
              }}>
                {t.label}{t.top ? " ◎" : ""}
              </span>
            ))}
          </div>
        );
      })()}
      {/* 「無いもの」を必ず見せる固定アイコン行 */}
      <FacilityRow st={st} />
      {/* アイコンでは分からない懸念だけ文章で補う */}
      <CautionNote st={st} hops={hops} />
      {hasActions && (
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          {onToggleExclude && (
            <button onClick={onToggleExclude} style={{
              flex: 1, padding: "10px", borderRadius: 10, cursor: "pointer",
              border: `1.5px solid ${excludedMark ? C.signal : C.line}`,
              background: excludedMark ? C.signal : C.paper,
              color: excludedMark ? "#fff" : C.danger,
              fontFamily: SANS, fontSize: 14, fontWeight: 700,
            }}>{excludedMark ? "候補に戻す" : (excludeLabel || "ここは嫌だ")}</button>
          )}
        </div>
      )}
    </div>
  );
}

/* 10件を「引く」演出。
   最後の1件はルーレットで選ばれる実感があるのに、その手前の10件は
   ただ一覧が出るだけで「たくさんの中から引いた」感が無かった。
   候補プールの駅名を高速で回してから、1枚ずつ配る。 */
function DrawTen({ poolNames, total, count, onTick, onDone }) {
  const [name, setName] = useState(poolNames[0] || "");
  const [n, setN] = useState(0);          // 配り終えた枚数
  const doneRef = useRef(false);
  const finish = () => { if (doneRef.current) return; doneRef.current = true; onDone(); };
  useEffect(() => {
    // 視差軽減の設定でも「出さない」のではなく、ゆっくり回す。
    // 動きそのもの（落下・スライド）は style.css 側で止めてあるので、
    // ここでは駅名の切り替えとカードの出現だけが残る。ルーレット(Reveal)と
    // 同じ考え方。前は丸ごと飛ばしていて、設定をONにしている人には
    // 演出が一度も出なかった。
    const reduce = prefersReduce();
    let alive = true;
    const timers = [];
    const pool = poolNames.length ? poolNames : [""];
    // 前半：候補プールをシャッフルして見せる
    const spin = setInterval(() => {
      if (!alive) return;
      setName(pool[Math.floor(Math.random() * pool.length)]);
      if (onTick) onTick();
    }, reduce ? 110 : 55);
    timers.push(setTimeout(() => {
      clearInterval(spin);
      // 後半：1枚ずつ配る
      for (let i = 1; i <= count; i++) {
        timers.push(setTimeout(() => {
          if (!alive) return;
          setN(i);
          if (onTick) onTick();
          if (i === count) timers.push(setTimeout(finish, 260));
        }, i * 105));
      }
    }, 850));
    return () => { alive = false; clearInterval(spin); timers.forEach(clearTimeout); };
  }, []);

  return (
    <div style={{ padding: "10px 0 4px" }}>
      <div style={{ fontFamily: MONO, fontSize: 12, letterSpacing: 2, color: C.signal, fontWeight: 700, textAlign: "center" }}>
        DRAWING
      </div>
      <div style={{ fontFamily: SANS, fontSize: 15, color: C.inkSoft, textAlign: "center", margin: "6px 0 14px" }}>
        <b style={{ fontFamily: MONO, fontSize: 22, color: C.ink }}>{total}</b> 件のなかから <b>{count}</b> 件を引いています
      </div>
      {/* 回っている駅名 */}
      <div style={{
        background: C.ink, borderRadius: 16, padding: "22px 16px", textAlign: "center",
        boxShadow: `0 10px 26px -14px rgba(23,38,58,.8)`, overflow: "hidden",
      }}>
        <span key={name} className="reel" style={{
          display: "inline-block", fontFamily: SANS, fontSize: 30, fontWeight: 900,
          color: n ? C.signalBright : "#fff", letterSpacing: 1,
        }}>{n ? `${n} / ${count} 枚` : (name || "…")}</span>
      </div>
      {/* 引いた枚数のドット */}
      <div style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 14 }}>
        {Array.from({ length: count }).map((_, i) => (
          <span key={i} style={{
            width: 9, height: 9, borderRadius: "50%",
            background: i < n ? C.signal : C.line,
            transition: "background .18s ease",
          }} />
        ))}
      </div>
    </div>
  );
}

/* 抽選機：駅名が高速で切り替わり、減速して「ガコン」と止まる */
function Reveal({ names, targetName, onDone }) {
  const [display, setDisplay] = useState(names[0] || targetName);
  const [locked, setLocked] = useState(false);
  const [spin, setSpin] = useState(0); // ティックごとに増える（リールの落下モーション用）
  useEffect(() => {
    // 表示がしっかり切り替わるよう、重複を除いた候補プールを用意（最低2件）
    let pool = Array.from(new Set((names && names.length ? names : [targetName])));
    if (pool.length < 2) pool = pool.concat(["…", targetName]);
    const reduce = prefersReduce();      // 視差軽減時も「止まる」のではなく、ゆっくり回す
    let alive = true, timer;
    let elapsed = 0, delay = reduce ? 95 : 55;
    const tick = () => {
      if (!alive) return;
      // 直前と同じ名前は避けて必ず切り替わって見せる
      setDisplay((cur) => {
        let n = pool[Math.floor(Math.random() * pool.length)];
        if (n === cur) n = pool[(pool.indexOf(cur) + 1) % pool.length];
        return n;
      });
      setSpin((s) => s + 1);
      if (typeof window !== "undefined" && window.Sfx) window.Sfx.tick(); // 回転のカチカチ音
      elapsed += delay;
      if (elapsed > 1900) delay += 26;             // 少し回してから減速（短め）
      if (delay > 240 || elapsed > 3200) {          // 着地
        setDisplay(targetName); setLocked(true);
        if (typeof window !== "undefined" && window.Sfx) window.Sfx.win(); // きまり！の音
        timer = setTimeout(() => alive && onDone(), 650);
        return;
      }
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => { alive = false; clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="fade" style={{ paddingTop: 8 }}>
      <div style={{
        background: C.ink, borderRadius: 22, padding: "44px 20px 46px", textAlign: "center",
        boxShadow: `inset 0 0 0 1px ${C.inkLine}, 0 16px 44px -22px rgba(23,38,58,.75)`,
      }}>
        <div style={{ fontFamily: MONO, fontSize: 12, letterSpacing: 5, color: C.signalBright, fontWeight: 700 }}>
          {locked ? "きまり！" : "抽選中"}
        </div>
        <div style={{ height: 24 }} />
        <div style={{ height: 64, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          <div
            key={locked ? "lock" : "spin-" + spin}
            className={locked ? "" : "reel"}
            style={{
              fontFamily: SANS, fontWeight: 900, color: "#fff", letterSpacing: 1, lineHeight: 1.1,
              fontSize: locked ? 54 : 38,
              animation: locked ? "pop .55s cubic-bezier(.2,.9,.2,1) both" : undefined,
              padding: "2px 4px",
            }}
          >
            {display}
          </div>
        </div>
        <div style={{ height: 22 }} />
        {locked ? (
          <div style={{ fontFamily: SANS, fontSize: 14, color: C.signalBright, fontWeight: 700 }}>きっぷを発券中…</div>
        ) : (
          <div style={{ fontFamily: MONO, fontSize: 18, color: "#7E8CA0", letterSpacing: 4 }}>
            <span className="dot">●</span><span className="dot">●</span><span className="dot">●</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* きっぷ（結果） */
function Ticket({ st, timeText, wishes = [], hops }) {
  const tags = matchTags(st, wishes);
  const prLabel = st.pr === 1 ? "王道" : st.pr === 2 ? "穴場" : "冒険";
  return (
    <div style={{ position: "relative", filter: "drop-shadow(0 18px 30px rgba(23,38,58,.28))" }}>
      <div style={{
        background: C.paperCard, borderRadius: 20, overflow: "hidden",
        border: `1px solid ${C.line}`,
      }}>
        {/* 上部：ヘッダ帯 */}
        <div style={{ background: C.ink, padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontFamily: MONO, fontSize: 12, letterSpacing: 3, color: C.signalBright, fontWeight: 700 }}>きっぷ ・ TICKET</span>
          <span style={{ fontFamily: MONO, fontSize: 12, color: "#9FB0C0" }}>{new Date().toLocaleDateString("ja-JP")}</span>
        </div>
        {/* 本体 */}
        <div style={{ padding: "26px 20px 8px" }}>
          <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 3, color: C.signal, fontWeight: 700, textAlign: "center" }}>
            今日はここへ
          </div>
          <div style={{ fontFamily: SANS, fontSize: 44, fontWeight: 900, color: C.ink, textAlign: "center", margin: "6px 0 4px", letterSpacing: 1 }}>
            {st.name}
          </div>
          {st.dateFeature && (
            <div style={{ fontFamily: SANS, fontSize: 14, color: C.inkSoft, textAlign: "center", lineHeight: 1.55, padding: "0 4px" }}>
              {st.dateFeature}
            </div>
          )}
          {tags.length > 0 && (
            <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
              {tags.map((t) => (
                <span key={t.label} style={{ fontFamily: SANS, fontSize: 12.5, color: C.signalDim, background: "rgba(14,140,129,.1)", borderRadius: 999, padding: "4px 10px", fontWeight: 700 }}>
                  {t.label} {t.mark}
                </span>
              ))}
            </div>
          )}
          <FacilityRow st={st} compact />
          <CautionNote st={st} hops={hops} withStay />
        </div>
        {/* 破線＋パンチ穴 */}
        <div style={{ position: "relative", height: 24, margin: "12px 0" }}>
          <div style={{ position: "absolute", top: "50%", left: 22, right: 22, borderTop: `2px dashed ${C.line}` }} />
          <span style={punch("left")} /><span style={punch("right")} />
        </div>
        {/* 情報行 */}
        <div style={{ padding: "6px 20px 22px", display: "flex", justifyContent: "space-around", textAlign: "center" }}>
          <Info k="エリア" v={st.area} />
          <Info k="所要" v={timeText || "—"} />
          <Info k="タイプ" v={prLabel} />
        </div>
      </div>
    </div>
  );
}
const punch = (side) => ({
  position: "absolute", top: 0, [side]: -12, width: 24, height: 24, borderRadius: "50%",
  background: C.paper, boxShadow: `inset 0 0 0 2px ${C.line}`,
});
function Info({ k, v }) {
  return (
    <div>
      <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: 2, color: C.muted }}>{k}</div>
      <div style={{ fontFamily: SANS, fontSize: 15, fontWeight: 700, color: C.ink, marginTop: 3 }}>{v}</div>
    </div>
  );
}

/* 全幅ボタン */
function Btn({ onClick, children, kind = "primary", disabled }) {
  const styles = {
    primary: { bg: C.signal, fg: "#fff", bd: C.signal, sh: `0 3px 0 ${C.signalDim}` },
    dark: { bg: C.ink, fg: "#fff", bd: C.ink, sh: `0 3px 0 #0d1826` },
    ghost: { bg: "transparent", fg: C.ink, bd: C.line, sh: "none" },
  }[kind];
  return (
    <button
      onClick={(e) => { if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } if (onClick) onClick(e); }}
      disabled={disabled}
      style={{
        width: "100%", padding: "16px", borderRadius: 14, cursor: disabled ? "not-allowed" : "pointer",
        background: styles.bg, color: styles.fg, border: `1.5px solid ${styles.bd}`,
        fontFamily: SANS, fontSize: 17, fontWeight: 700, boxShadow: disabled ? "none" : styles.sh,
        opacity: disabled ? 0.45 : 1, transition: "transform .1s ease",
      }}
    >
      {children}
    </button>
  );
}

/* ミッション生成（結果画面）：1〜3個をランダムに出す。状態は App が保持（共有・復元のため） */
function MissionBox({ n, onN, list, onGenerate }) {
  const generate = () => {
    if (window.Sfx) { window.Sfx.unlock(); window.Sfx.win(); }
    onGenerate(sample(MISSIONS, n));
  };
  return (
    <div style={{ background: C.paperCard, border: `1.5px solid ${C.line}`, borderRadius: 16, padding: "16px 16px 18px" }}>
      <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700 }}>MISSION</div>
      <div style={{ fontFamily: SANS, fontSize: 17, fontWeight: 800, color: C.ink, margin: "2px 0 4px" }}>今日のミッション</div>
      <p style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, margin: "0 0 12px", lineHeight: 1.6 }}>
        おでかけがちょっと楽しくなるお題を、ランダムで出します。
      </p>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <span style={{ fontFamily: SANS, fontSize: 13, color: C.inkSoft, fontWeight: 600 }}>個数</span>
        {[1, 2, 3].map((v) => (
          <Chip key={v} active={n === v} onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } onN(v); }}>{v}個</Chip>
        ))}
      </div>
      <Btn kind="dark" onClick={generate}>{list ? "🎯 ミッションを引き直す" : "🎯 ミッションを生成"}</Btn>
      {list && (
        <div className="fade" style={{ display: "grid", gap: 10, marginTop: 14 }}>
          {list.map((m, i) => (
            <div key={i} className="deal" style={{ animationDelay: `${i * 70}ms`, background: "#fff", border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px" }}>
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.signal, fontWeight: 700, marginBottom: 3 }}>{m.c}</div>
              <div style={{ fontFamily: SANS, fontSize: 15.5, fontWeight: 700, color: C.ink, lineHeight: 1.5 }}>{m.t}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* 日別データを直近n日で0埋めして時系列配列にする */
function fillDays(rows, key, n) {
  const map = {};
  (rows || []).forEach((r) => { map[String(r.day)] = Number(r[key]) || 0; });
  const out = [];
  const base = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(base); d.setDate(base.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    out.push({ iso, label: `${d.getMonth() + 1}/${d.getDate()}`, value: map[iso] || 0 });
  }
  return out;
}

/* 軽量な日別バーグラフ（棒をタップでその日の値） */
function MiniBars({ data }) {
  const [sel, setSel] = useState(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((a, d) => a + d.value, 0);
  const H = 150;
  const selD = sel != null ? data[sel] : null;
  return (
    <div>
      <div style={{ height: 22, textAlign: "center", fontFamily: MONO, fontSize: 13, color: C.signalDim, fontWeight: 700 }}>
        {selD ? `${selD.label} ・ ${selD.value}` : `直近${data.length}日 ・ 合計 ${total}`}
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: H, padding: "6px 0", borderBottom: `1px solid ${C.line}` }}>
        {data.map((d, i) => {
          const h = Math.round((d.value / max) * (H - 14));
          const on = sel === i;
          return (
            <button key={d.iso} onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } setSel(on ? null : i); }}
              aria-label={`${d.label} ${d.value}`}
              style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", alignItems: "flex-end", background: "none", border: "none", padding: 0, cursor: "pointer" }}>
              <span style={{ width: "100%", height: Math.max(2, h), borderRadius: 3, background: on ? C.amber : (d.value ? C.signal : C.line) }} />
            </button>
          );
        })}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontFamily: MONO, fontSize: 10, color: C.muted }}>
        <span>{data[0] && data[0].label}</span>
        <span>{data[data.length - 1] && data[data.length - 1].label}</span>
      </div>
      <div style={{ fontFamily: SANS, fontSize: 11, color: C.muted, textAlign: "center", marginTop: 8 }}>
        棒をタップすると、その日の値が見られます（1日の最大 {max}）
      </div>
    </div>
  );
}

/* ============================================================
   アカウント（IDとパスワードだけの簡易登録）

   記録は端末の localStorage にも置いているが、iOS Safari は
   「しばらく開かないサイト」の保存領域を自動で消す。端末が消えても
   記録を取り戻せるようにするには、本人が覚えているもの＝IDとパスワードが要る。
   メールは使わないので、パスワードの再発行はできない。そこは明示して警告する。
   ============================================================ */
const AUTH_SKIP_KEY = "wheretogo:authskip:v1";
const inputBase = {
  width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 12,
  border: `1.5px solid ${C.line}`, background: "#fff", fontFamily: SANS, fontSize: 16, color: C.ink,
};

/* パスワード入力。再発行できない以上、打ち間違いに気づけないと詰むので
   目のボタンで表示を切り替えられるようにする。text に切り替えたときに
   iOS が勝手に大文字化・自動修正しないよう属性で止める。 */
function PasswordInput({ value, onChange, autoComplete }) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <input
        type={show ? "text" : "password"}
        value={value} onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder="8文字以上"
        style={{ ...inputBase, marginTop: 4, paddingRight: 52 }}
      />
      <button
        type="button"
        aria-label={show ? "パスワードを隠す" : "パスワードを表示"}
        onClick={() => setShow((v) => !v)}
        style={{
          position: "absolute", top: 4, right: 0, height: "calc(100% - 4px)", width: 48,
          background: "none", border: "none", cursor: "pointer", fontSize: 18,
          display: "flex", alignItems: "center", justifyContent: "center", color: C.muted,
        }}
      >{show ? "🙈" : "👁"}</button>
    </div>
  );
}

function AuthModal({ onClose, onDone, onSkip }) {
  const [mode, setMode] = useState("signup");   // signup | signin
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const SH = typeof window !== "undefined" ? window.SupaHistory : null;

  const submit = async () => {
    if (busy) return;
    setErr(""); setBusy(true);
    try {
      if (!SH || !(await SH.ready())) throw new Error("クラウドに接続できていません。時間をおいてお試しください。");
      const who = mode === "signup"
        ? await SH.signUpWithId(id, pw)
        : await SH.signInWithId(id, pw);
      onDone(who, mode);
    } catch (e) {
      setErr((e && e.message) || String(e));
    } finally {
      setBusy(false);
    }
  };

  const Tab = ({ v, children }) => (
    <button onClick={() => { setMode(v); setErr(""); }} style={{
      flex: 1, padding: "10px 8px", borderRadius: 10, cursor: "pointer",
      border: `1.5px solid ${mode === v ? C.signal : C.line}`,
      background: mode === v ? C.signal : C.paperCard,
      color: mode === v ? "#fff" : C.inkSoft,
      fontFamily: SANS, fontSize: 14, fontWeight: 700,
    }}>{children}</button>
  );

  return (
    <div style={modalWrap} onClick={onClose}>
      <div style={modalCard} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <div style={{ fontFamily: SANS, fontSize: 19, fontWeight: 800, color: C.ink }}>記録を残す</div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: SANS, fontSize: 15, fontWeight: 700, color: C.muted }}>とじる ✕</button>
        </div>
        <p style={{ fontFamily: SANS, fontSize: 13, color: C.inkSoft, lineHeight: 1.7, margin: "0 0 14px" }}>
          ココイッタの記録は、いまこの端末にだけ入っています。
          <b>しばらく開かないと、スマホが自動で消してしまうことがあります。</b><br />
          IDとパスワードを決めておくと、消えても・機種を変えても元に戻せます。
        </p>

        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          <Tab v="signup">はじめて登録する</Tab>
          <Tab v="signin">登録済みの人</Tab>
        </div>

        <label style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 1.5, color: C.signal, fontWeight: 700 }}>ID</label>
        <input
          value={id} onChange={(e) => setId(e.target.value)} autoComplete="username"
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          placeholder="半角英数と _ で4〜20文字" style={{ ...inputBase, marginTop: 4 }}
        />
        <div style={{ height: 12 }} />
        <label style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 1.5, color: C.signal, fontWeight: 700 }}>
          パスワード <span style={{ fontFamily: SANS, letterSpacing: 0, color: C.muted, fontWeight: 600 }}>（👁 で表示して確認できます）</span>
        </label>
        <PasswordInput
          value={pw} onChange={setPw}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
        />

        {mode === "signup" && (
          <div style={{
            marginTop: 14, background: "rgba(192,85,62,.08)", border: `1.5px solid rgba(192,85,62,.35)`,
            borderRadius: 12, padding: "11px 13px",
          }}>
            <div style={{ fontFamily: SANS, fontSize: 13, fontWeight: 800, color: C.danger, marginBottom: 4 }}>
              ⚠ パスワードは再発行できません
            </div>
            <p style={{ fontFamily: SANS, fontSize: 12, color: C.inkSoft, margin: 0, lineHeight: 1.65 }}>
              メールアドレスを預からないので、忘れると記録を取り出す方法がありません。
              スマホのパスワード保存機能や、パスワード管理アプリに必ず控えてください。
            </p>
          </div>
        )}

        {err && (
          <p style={{ fontFamily: SANS, fontSize: 13, fontWeight: 700, color: C.danger, margin: "12px 0 0", lineHeight: 1.6 }}>{err}</p>
        )}

        <div style={{ height: 16 }} />
        <Btn onClick={submit} disabled={busy}>
          {busy ? "処理中…" : (mode === "signup" ? "登録して記録する" : "ログインして記録する")}
        </Btn>
        <div style={{ height: 10 }} />
        <Btn kind="ghost" onClick={onSkip}>あとで（登録せずに記録する）</Btn>
        <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.danger, textAlign: "center", margin: "8px 0 0", lineHeight: 1.6 }}>
          ※ 登録しないと、この端末から記録が消えたときに戻せません
        </p>
      </div>
    </div>
  );
}

/* 未登録の人に出す注意書き。ココイッタ画面などに常設する。 */
function AccountNotice({ accountId, onOpen, onSignOut }) {
  if (accountId) {
    return (
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
        background: "rgba(14,140,129,.08)", border: `1px solid rgba(14,140,129,.28)`,
        borderRadius: 12, padding: "10px 13px", marginBottom: 14,
      }}>
        <span style={{ fontFamily: SANS, fontSize: 12.5, color: C.signalDim, fontWeight: 700 }}>
          ✓ {accountId} でログイン中。記録はクラウドにも保存されています
        </span>
        <button onClick={onSignOut} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: SANS, fontSize: 12, fontWeight: 700, color: C.muted, whiteSpace: "nowrap" }}>
          ログアウト
        </button>
      </div>
    );
  }
  return (
    <div style={{
      background: "rgba(226,154,59,.10)", border: `1.5px solid rgba(226,154,59,.45)`,
      borderRadius: 12, padding: "11px 13px", marginBottom: 14,
    }}>
      <div style={{ fontFamily: SANS, fontSize: 13, fontWeight: 800, color: C.ink, marginBottom: 3 }}>
        ⚠ この記録は消えることがあります
      </div>
      <p style={{ fontFamily: SANS, fontSize: 12, color: C.inkSoft, margin: "0 0 9px", lineHeight: 1.65 }}>
        いまの記録はこの端末にだけあります。しばらく開かないとスマホが自動で消すことがあり、
        機種を変えても引き継げません。IDとパスワードを決めておけば元に戻せます。
      </p>
      <button onClick={onOpen} style={{
        background: C.signal, color: "#fff", border: "none", borderRadius: 10,
        padding: "9px 14px", cursor: "pointer", fontFamily: SANS, fontSize: 13, fontWeight: 700,
      }}>記録を守る（登録・ログイン）</button>
    </div>
  );
}

/* 集計画面（隠しURL #stats）：主要数値の表示＋リロード＋日別グラフ */
function StatsScreen() {
  const [data, setData] = useState(null);
  const [pvDaily, setPvDaily] = useState(null);
  const [ceDaily, setCeDaily] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ok | error | disabled
  const [err, setErr] = useState("");
  const [updated, setUpdated] = useState(null);
  const [detail, setDetail] = useState(null); // タップしたカード（グラフ表示）

  const load = async () => {
    setStatus("loading"); setErr("");
    const SH = typeof window !== "undefined" ? window.SupaHistory : null;
    if (!SH) { setStatus("disabled"); setErr("Supabase未接続"); return; }
    try {
      const ok = await SH.ready();
      if (!ok) { setStatus("disabled"); setErr(SH.lastError || "Supabase未接続"); return; }
      const d = await SH.getStats();
      let pv = null, ce = null;
      try { pv = await SH.getPvDaily(30); } catch (e) { /* 日別関数が未作成でも合計は表示 */ }
      try { ce = await SH.getCheckinsDaily(30); } catch (e) { /* 同上 */ }
      setData(d); setPvDaily(pv); setCeDaily(ce); setUpdated(new Date()); setStatus("ok");
    } catch (e) {
      setErr((e && e.message) || String(e)); setStatus("error");
    }
  };
  useEffect(() => { load(); }, []);

  const num = (v) => (v == null ? "—" : Number(v).toLocaleString("ja-JP"));
  const cards = data ? [
    { key: "pv", k: "総アクセス数 (PV)", v: data.page_views, hint: "アプリを開いた延べ回数", avail: pvDaily != null, series: () => fillDays(pvDaily, "pv", 30) },
    { key: "uniq", k: "ユニーク人数", v: data.unique_users, hint: "端末数の目安。別のブラウザやプライベートモードは別で数えます", avail: pvDaily != null, series: () => fillDays(pvDaily, "uniques", 30) },
    { key: "pv7", k: "直近7日のPV", v: data.pv_last_7d, hint: "ここ7日間のアクセス", avail: pvDaily != null, series: () => fillDays(pvDaily, "pv", 30) },
    { key: "ck", k: "ココイク総数", v: data.total_checkins, hint: "「行った」記録の合計", avail: ceDaily != null, series: () => fillDays(ceDaily, "checkins", 30) },
    { key: "cku", k: "ココイクした人数", v: data.users_who_checked_in, hint: "記録した端末数", avail: ceDaily != null, series: () => fillDays(ceDaily, "users", 30) },
  ] : [];

  return (
    <Fade key="stats">
      <StepHead n="—" title="統計" sub="このページは隠しURL（#stats）です。数値は合計のみで、個人情報は含みません。" />

      <Btn onClick={load} disabled={status === "loading"}>
        {status === "loading" ? "読み込み中…" : "🔄 最新の数値に更新"}
      </Btn>
      {updated && (
        <p style={{ fontFamily: MONO, fontSize: 12, color: C.muted, textAlign: "center", margin: "10px 0 0" }}>
          最終更新 {updated.toLocaleString("ja-JP")}
        </p>
      )}
      {status === "ok" && (
        <p style={{ fontFamily: SANS, fontSize: 12, color: C.signal, textAlign: "center", margin: "8px 0 0", fontWeight: 700 }}>
          📈 カードをタップすると日別グラフが見られます
        </p>
      )}
      <div style={{ height: 18 }} />

      {status === "ok" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {cards.map((c) => (
            <button key={c.key} onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } setDetail(c); }}
              style={{ textAlign: "left", background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 16, padding: "16px 14px", cursor: "pointer" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, fontWeight: 700 }}>{c.k}</span>
                <span style={{ fontSize: 13, opacity: 0.7 }}>📈</span>
              </div>
              <div style={{ fontFamily: MONO, fontSize: 34, fontWeight: 800, color: C.ink, margin: "4px 0 2px", fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}>
                {num(c.v)}
              </div>
              <div style={{ fontFamily: SANS, fontSize: 11, color: C.muted, lineHeight: 1.5 }}>{c.hint}</div>
            </button>
          ))}
        </div>
      )}

      {status === "loading" && !data && (
        <div style={{ textAlign: "center", padding: 40, fontFamily: MONO, color: C.muted }}>読み込み中…</div>
      )}

      {(status === "error" || status === "disabled") && (
        <div style={{ background: C.paperCard, border: `1.5px solid ${C.danger}`, borderRadius: 16, padding: 18 }}>
          <div style={{ fontFamily: SANS, fontSize: 15, fontWeight: 800, color: C.danger, marginBottom: 6 }}>
            {status === "disabled" ? "Supabaseに接続できません" : "集計の取得に失敗しました"}
          </div>
          <p style={{ fontFamily: SANS, fontSize: 13, color: C.inkSoft, margin: "0 0 8px", lineHeight: 1.6 }}>
            {String(err).indexOf("get_app_stats") >= 0 || String(err).indexOf("function") >= 0 || String(err).indexOf("does not exist") >= 0
              ? "集計関数 get_app_stats がまだ作成されていない可能性があります。sql/analytics.sql の関数SQLを Supabase の SQL Editor で実行してください。"
              : "しばらくしてからもう一度お試しください。"}
          </p>
          <div style={{ fontFamily: MONO, fontSize: 11, color: C.muted, wordBreak: "break-all" }}>{err}</div>
        </div>
      )}

      {/* カードをタップ → 日別グラフ */}
      {detail && (
        <div style={modalWrap} onClick={() => setDetail(null)}>
          <div style={modalCard} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
              <div style={{ fontFamily: SANS, fontSize: 18, fontWeight: 800, color: C.ink }}>{detail.k}</div>
              <button onClick={() => setDetail(null)} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: SANS, fontSize: 15, fontWeight: 700, color: C.muted }}>とじる ✕</button>
            </div>
            <div style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, marginBottom: 14 }}>{detail.hint}・日別（直近30日）</div>
            {detail.avail ? (
              <MiniBars data={detail.series()} />
            ) : (
              <p style={{ fontFamily: SANS, fontSize: 13, color: C.inkSoft, lineHeight: 1.7 }}>
                グラフ用の関数（get_pv_daily / get_checkins_daily）がまだ作成されていない可能性があります。sql/analytics.sql の日別関数SQLを Supabase の SQL Editor で実行してください。
              </p>
            )}
            <div style={{ height: 16 }} />
            <Btn onClick={() => setDetail(null)}>とじる</Btn>
          </div>
        </div>
      )}
    </Fade>
  );
}

/* ============================================================
   メイン
   ============================================================ */
function App() {
  const [stations, setStations] = useState(DEFAULT_STATIONS);
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState("home"); // home askbase step1 pick10 reveal final manage stats
  const [hf, setHf] = useState({ ...DEFAULT_HF, timeRanges: {} });
  const [fromShare, setFromShare] = useState(false); // 共有リンクで開いた結果を閲覧中か（他人の条件を見せない対策）
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false); // 使い方モーダル
  // アカウント（ID+パスワード）。未登録なら accountId は ""
  const [accountId, setAccountId] = useState("");
  const [authOpen, setAuthOpen] = useState(false);      // ログイン/登録モーダル
  const [drawing, setDrawing] = useState(false);        // 10件を引く演出中
  const [motionOn, setMotionOn] = useState(motionEnabled()); // 演出のON/OFF（設定）
  const [mapKey, setMapKey] = useState(mapApp().k);          // 地図アプリ（設定）
  const pendingAction = useRef(null);                   // 認証後に実行したい操作
  const [moodOpen, setMoodOpen] = useState(false); // STEP1「もっと細かく」の折りたたみ
  const [companion, setCompanion] = useState("");  // 誰と出かける？
  const [mainWish, setMainWish] = useState({});    // 今日のメイン: {eat:"must"|"soft", ...}
  const [bases, setBases] = useState([BASE_DEFAULT]); // 出発駅（複数可）
  const [hardWishes, setHardWishes] = useState({}); // 絶対条件フェーズ(STEP1)：絞り込み { key:"on"(4以上)|"top"(5のみ) }
  // 結果表示（相性タグ）用に両方を合成
  const shownWishes = useMemo(() => {
    const m = { ...hardWishes };
    return m;
  }, [hardWishes]);
  const [shown, setShown] = useState([]);
  const [excluded, setExcluded] = useState([]);
  const [chosen, setChosen] = useState(null);
  // 【全件一覧】自分で絞り込むルート。
  //   listKeep … 一覧で「残す」と決めた駅のid（null＝条件に合う候補すべて）
  //   listQ / listArea … 一覧内の絞り（表示を変えるだけ。押して初めて確定する）
  //   listSort … 並び替え
  const [listKeep, setListKeep] = useState(null);
  const [listQ, setListQ] = useState("");
  const [listArea, setListArea] = useState("all");
  const [listSort, setListSort] = useState("time");
  // 一覧で個別に「ここは嫌だ」を付けた駅。母集団からは消さず、印として持つ
  // （気が変わったら戻せるようにするため）。決めるときだけ除いて渡す。
  const [listNg, setListNg] = useState([]);
  // 件数が多いので、既定は1行ずつの詰まった表示。カード表示にも切り替えられる。
  const [listCompact, setListCompact] = useState(true);
  // 【駅を選んで決める】条件を使わず、自分たちで並べた駅から1件に絞るモード
  const [customIds, setCustomIds] = useState([]);
  // いま「1件に絞る」画面に出ている集合の出どころ。見出しと戻り先が変わる。
  const [pickSource, setPickSource] = useState("random"); // random | list | custom
  const [revealNames, setRevealNames] = useState([]);
  const [revealTarget, setRevealTarget] = useState("");
  const [lastRecordedId, setLastRecordedId] = useState(null); // 結果画面「ココイク」で+1済みの駅（重複+1防止）
  const [lastChosen, setLastChosen] = useState(null); // 直前にメイン検索で選ばれた駅（ココイッタ登録の初期表示用・resetでは消さない）
  const [chosenHistory, setChosenHistory] = useState([]); // メイン検索で選ばれた駅の履歴（新しい順・重複なし）

  // 初期ロード（駅データ）。出発駅の復元は「条件を選んで決める」時のみ行う（ホームは条件ゼロ）。
  useEffect(() => {
    (async () => {
      // ① この端末に保存された記録を先に重ねる（クラウドが使えなくてもここは残る）
      const saved = await loadStations();
      if (saved && Array.isArray(saved) && saved.length) {
        // 旧形式（駅データを丸ごと保存）も読めるようにしておく
        setStations((cur) => (saved[0] && saved[0].scores ? saved : mergeSaved(cur, saved)));
      }
      try { /* 出発駅はここでは復元しない（条件ゼロを保つ） */ } catch (e) { /* noop */ }
      setReady(true);

      // ② クラウド（Supabase）の記録を上に重ねる。設定時のみ／失敗しても表示は維持。
      //    多い方を採用する。匿名セッションが作り直されるとクラウド側が空になるが、
      //    その場合でも端末の記録が消えないようにするため。
      try {
        const SH = typeof window !== "undefined" ? window.SupaHistory : null;
        if (SH && (await SH.ready())) {
          setAccountId(SH.accountId || "");
          const summary = await SH.getCountsSummary();
          setStations((cur) => {
            const next = cur.map((s) => {
              const e = summary[s.id];
              if (!e || e.count <= (s.visitCount || 0)) return s;
              return { ...s, visited: true, visitCount: e.count, lastVisit: e.lastVisit || s.lastVisit };
            });
            saveStations(next);   // クラウドから戻した記録も端末に残す
            return next;
          });
        }
      } catch (e) { /* クラウド未設定/失敗時はローカル表示のまま */ }
    })();
  }, []);
  // 画面が切り替わったら必ず一番上から表示する（前の画面のスクロール位置を引き継がない）
  useEffect(() => {
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  }, [screen]);

  // STEP1：大きな候補ボードが画面外に出たら、上部に小さな件数バッジを固定表示
  const boardRef = useRef(null);
  const [boardVisible, setBoardVisible] = useState(true);
  useEffect(() => {
    setBoardVisible(true);
    if (screen !== "step1" || typeof IntersectionObserver === "undefined") return;
    const el = boardRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setBoardVisible(e.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [screen]);

  // 共有リンク(#r=駅&b=出発駅&m=ミッション)で開かれたら、同じ結果画面を復元する
  const sharedApplied = useRef(false);
  useEffect(() => {
    if (!ready || sharedApplied.current) return;
    try {
      const h = (typeof location !== "undefined" && location.hash) || "";
      // 隠しURL：#stats → 集計画面
      if (h.replace(/^#/, "").split(/[?&]/)[0] === STATS_HASH) {
        setScreen("stats");
        sharedApplied.current = true;
        return;
      }
      const rm = h.match(/[#&]r=([^&]+)/);
      if (rm) {
        const st = stations.find((s) => s.id === decodeURIComponent(rm[1]));
        if (st) {
          const bm = h.match(/[#&]b=([^&]+)/);
          if (bm) { // 表示用のみ（Cookieには保存しない）。複数出発駅は "." 区切り
            const arr = decodeURIComponent(bm[1]).split(".").map((x) => x.trim()).filter(Boolean);
            if (arr.length) setBases(arr);
          }
          const mm = h.match(/[#&]m=([^&]+)/);
          if (mm) {
            const idxs = decodeURIComponent(mm[1]).split(",").map(Number).filter((i) => !isNaN(i) && MISSIONS[i]);
            if (idxs.length) { setMissionList(idxs.map((i) => MISSIONS[i])); setMissionN(idxs.length); }
          }
          setChosen(st);
          setLastChosen(st);
          setFromShare(true); // 他人の共有結果 → 条件編集画面には入れない（条件を見せない）
          setScreen("final");
        }
      }
    } catch (e) { /* 不正なリンクは無視して通常起動 */ }
    sharedApplied.current = true;
  }, [ready, stations]);

  // 保存
  // next は配列でも「いまの配列を受け取って新しい配列を返す関数」でもよい。
  // ログインを挟む操作は実行が後回しになるので、古い配列を元に書き換えると
  // その間に入った更新（クラウドからの復元など）を巻き戻してしまう。
  // 関数形式で渡せば、必ず最新の状態を元に更新できる。
  const persist = (next) => setStations((cur) => {
    const v = typeof next === "function" ? next(cur) : next;
    saveStations(v);
    return v;
  });
  const saveBases = (arr) => {
    const clean = arr.filter(Boolean);
    setCookie(BASE_COOKIE, clean.join(","), 365); // 出発駅を Cookie に保存（1年）
    LS.set("wheretogo:base:v1", clean.join(","));   // Cookie が消えても残るように二重で持つ
  };
  const setBasesAndSave = (arr) => { const a = arr.length ? arr : [BASE_DEFAULT]; setBases(a); saveBases(a); };
  const setBaseAt = (i, id) => { const a = [...bases]; a[i] = id; setBasesAndSave(a); };
  const addBase = () => setBasesAndSave([...bases, ""]);           // 空 = 駅未選択（ピッカーが開く）
  const removeBase = (i) => setBasesAndSave(bases.filter((_, j) => j !== i));

  // 各出発駅からの所要時間マップ（出発駅が変わった時だけ再計算）
  const routeMaps = useMemo(() => bases.map((b) => (b ? shortestTimes(b) : { dist: {}, tr: {} })), [bases]);
  const timeMaps = useMemo(() => routeMaps.map((r) => r.dist), [routeMaps]);
  // 乗換回数（最も多く乗り換える出発駅のもの）。カードと注意書きに出す。
  const maxHops = (st) => {
    let m = null;
    for (let i = 0; i < bases.length; i++) {
      if (!bases[i]) continue;
      const h = routeMaps[i].tr[st.id];
      if (h == null) return null;
      if (m == null || h > m) m = h;
    }
    return m;
  };
  const baseNames = useMemo(() => bases.map((b) => { const s = stations.find((x) => x.id === b); return s ? s.name : ""; }), [stations, bases]);
  // 候補駅への「各出発駅からの所要時間」リスト
  const stTimes = (st) => bases.map((b, i) => ({ id: b, name: baseNames[i] || "出発駅", t: b && timeMaps[i] ? timeMaps[i][st.id] : null }));
  // 全出発駅のうち最長の所要時間（誰か1人でも経路不明なら null）
  const maxTime = (st) => {
    let m = 0;
    for (let i = 0; i < bases.length; i++) {
      if (!bases[i]) continue;
      const t = timeMaps[i][st.id];
      if (t == null) return null;
      if (t > m) m = t;
    }
    return m;
  };
  // カード等に出す短い所要時間表記（複数出発駅なら「最大約○分」）
  const timeSummary = (st) => {
    const m = maxTime(st);
    if (m == null) return "経路なし";
    return bases.filter(Boolean).length > 1 ? `最大約${m}分` : `約${m}分`;
  };

  // 各出発駅ごとの許容時間範囲（timePerBase=false なら全駅とも共通の [timeMin,timeMax]）
  const timeFilters = useMemo(() => (
    bases.map((b, i) => {
      if (!b) return null;
      const r = hf.timePerBase ? (hf.timeRanges[b] || { min: hf.timeMin, max: hf.timeMax }) : { min: hf.timeMin, max: hf.timeMax };
      return { map: timeMaps[i] || {}, min: r.min, max: r.max };
    }).filter(Boolean)
  ), [bases, timeMaps, hf]);

  // 候補から外す出発駅の名前（「候補に入れる」を選んでいない駅）
  const excludedBaseNames = useMemo(() => {
    const out = new Set();
    bases.filter(Boolean).forEach((b) => {
      if (hf.baseIncludeOn && hf.baseInclude && hf.baseInclude[b]) return;
      const st = stations.find((x) => x.id === b);
      if (st) out.add(st.name);
    });
    return out;
  }, [stations, bases, hf.baseIncludeOn, hf.baseInclude]);

  const candidates = useMemo(() => {
    const filtered = applyHard(stations, hf, timeFilters, hardWishes, mainWish, companion);
    // 出発駅そのものは既定で行き先から外す（所要時間0分で一覧の先頭に出てしまう）。
    // 「この駅も候補に入れる」を選んだ駅だけは残す。同名の別路線も同じ街なので同じ扱い。
    const away = filtered.filter((st) => !excludedBaseNames.has(st.name));
    // 同名駅（路線違い）は、一番早く着ける1件だけを候補に残す
    return dedupeByName(away, (st) => { const m = maxTime(st); return m == null ? Infinity : m; });
  }, [stations, hf, timeFilters, hardWishes, mainWish, companion, bases, excludedBaseNames]);
  const count = candidates.length;
  const hardWishKeyCount = Object.keys(hardWishes).length;

  /* ---- 全件一覧（自分で絞り込むルート）--------------------------------
     母集団は「条件に合う候補」。そこから一覧の絞り/並べ替えで表示を変え、
     ボタンを押したときだけ母集団そのものを削る（listKeep）。
     こうしないと、絞りを重ねがけできない。 */
  const listPool = useMemo(() => {
    if (!listKeep) return candidates;
    const keep = new Set(listKeep);
    return candidates.filter((s) => keep.has(s.id));
  }, [candidates, listKeep]);

  // 並べ替えの基準。「メインの強さ」は今日のメインで選んだ系統（未選択なら全系統）の最大値。
  const mainBest = (st) => {
    const picked = MAIN_GROUPS.filter((g) => mainWish[g.k]);
    const use = picked.length ? picked : MAIN_GROUPS;
    return Math.max(...use.map((g) => mainScore(st, g)));
  };
  const listView = useMemo(() => {
    const q = listQ.trim();
    const t = (s) => { const v = maxTime(s); return v == null ? Infinity : v; };
    const hit = listPool.filter((s) => (
      (listArea === "all" || s.area === listArea) &&
      (!q || s.name.includes(q) || (s.dateFeature || "").includes(q))
    ));
    const cmp = {
      time: (a, b) => t(a) - t(b) || a.name.localeCompare(b.name, "ja"),
      far: (a, b) => t(b) - t(a) || a.name.localeCompare(b.name, "ja"),
      iconic: (a, b) => (b.iconic || 0) - (a.iconic || 0) || t(a) - t(b),
      main: (a, b) => mainBest(b) - mainBest(a) || t(a) - t(b),
      name: (a, b) => a.name.localeCompare(b.name, "ja"),
    }[listSort];
    return cmp ? [...hit].sort(cmp) : hit;
  }, [listPool, listQ, listArea, listSort, mainWish, timeMaps, bases]);
  // 押せば母集団を削れる状態か。0件に絞った状態で押せてしまうと
  // 全消しになってしまうので、1件以上残るときだけ有効にする。
  const listFiltered = listView.length > 0 && listView.length < listPool.length;

  // 「いま表示している分だけ残す」＝フィルター外を捨てる
  const keepFiltered = () => {
    setListKeep(listView.map((s) => s.id));
    setListQ(""); setListArea("all");
  };
  // 「この行より下を捨てる」＝並べた順の途中で切る
  const cutBelow = (i) => {
    setListKeep(listView.slice(0, i + 1).map((s) => s.id));
    setListQ(""); setListArea("all");
  };
  const resetList = () => { setListKeep(null); setListQ(""); setListArea("all"); setListNg([]); };

  /* ---- 一覧の「ここは嫌だ」（個別＋一括）---- */
  const listNgSet = useMemo(() => new Set(listNg), [listNg]);
  // 決めるときに渡すのは、表示中のうち「嫌だ」を付けていないもの
  const listReady = useMemo(() => listView.filter((s) => !listNgSet.has(s.id)), [listView, listNgSet]);
  const listNgShown = listView.length - listReady.length;
  const toggleListNg = (id) => setListNg((cur) => (
    cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  // 一括：表示中をまとめて外す／戻す。多いときに1件ずつ押さなくて済むように。
  const ngAllShown = () => setListNg((cur) => {
    const next = new Set(cur);
    listView.forEach((s) => next.add(s.id));
    return [...next];
  });
  const unNgAllShown = () => setListNg((cur) => {
    const shown = new Set(listView.map((s) => s.id));
    return cur.filter((id) => !shown.has(id));
  });
  // 外した分を母集団からも消して確定する（印のままだと絞りを重ねたとき分かりにくい）
  const dropNg = () => {
    setListKeep(listPool.filter((s) => !listNgSet.has(s.id)).map((s) => s.id));
    setListNg([]);
  };

  /* ---- 駅を選んで決める（カスタム）---- */
  const customList = useMemo(
    () => customIds.map((id) => stations.find((s) => s.id === id)).filter(Boolean),
    [customIds, stations]);
  const toggleCustom = (id) => setCustomIds((cur) => (
    cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  // 候補が少ない/0件のとき、「どの条件をどうゆるめると何件になるか」を計算して提案する。
  // 実際に効く順に並べ、押すとその条件に切り替わる。
  const relaxSuggestions = useMemo(() => {
    if (count >= 10) return [];
    const countWith = (nextHf, nextWishes) => {
      const tfs = bases.map((b, i) => {
        if (!b) return null;
        const r = nextHf.timePerBase
          ? (nextHf.timeRanges[b] || { min: nextHf.timeMin, max: nextHf.timeMax })
          : { min: nextHf.timeMin, max: nextHf.timeMax };
        return { map: timeMaps[i] || {}, min: r.min, max: r.max };
      }).filter(Boolean);
      const list = applyHard(stations, nextHf, tfs, nextWishes, mainWish, companion)
        .filter((st) => !excludedBaseNames.has(st.name));
      return dedupeByName(list, () => 0).length;
    };
    const out = [];

    // ① 所要時間を広げる
    if (hf.timeOn && hf.timeMax < 120) {
      const nextMax = hf.timeMax + 30 >= 120 ? 120 : hf.timeMax + 30;
      const label = nextMax >= 120 ? "上限なし" : `${nextMax}分`;
      out.push({
        key: "time",
        label: `所要時間を${label}まで広げる`,
        n: countWith({ ...hf, timeMax: nextMax, timePerBase: false }, hardWishes),
        apply: () => setHf((c) => ({ ...c, timeMax: nextMax, timePerBase: false })),
      });
    }
    // ② 種別を広げる
    if (hf.priority !== "adventure") {
      const next = hf.priority === "standard" ? "hidden" : "adventure";
      const nlabel = next === "hidden" ? "あまり知られてない所も" : "どんな駅でもOK";
      out.push({
        key: "prio",
        label: `「${nlabel}」に広げる`,
        n: countWith({ ...hf, priority: next }, hardWishes),
        apply: () => setHf((c) => ({ ...c, priority: next })),
      });
    }
    // ③ ★最優先をふつうの条件に戻す
    const tops = Object.keys(hardWishes).filter((k) => hardWishes[k] === "top");
    if (tops.length) {
      const soft = { ...hardWishes };
      tops.forEach((k) => { soft[k] = "on"; });
      out.push({
        key: "untop",
        label: "★最優先をふつうの条件に戻す",
        n: countWith(hf, soft),
        apply: () => setHardWishes(soft),
      });
    }
    // ④ 気分を1つ外す（複数選んでいるとき）
    const keys = Object.keys(hardWishes);
    if (keys.length > 1) {
      keys.forEach((k) => {
        const rest = { ...hardWishes };
        delete rest[k];
        out.push({
          key: "drop-" + k,
          label: `「${WISH_LABEL[k] || k}」を条件から外す`,
          n: countWith(hf, rest),
          apply: () => setHardWishes(rest),
        });
      });
    } else if (keys.length === 1) {
      const k = keys[0];
      out.push({
        key: "drop-" + k,
        label: `「${WISH_LABEL[k] || k}」を条件から外す`,
        n: countWith(hf, {}),
        apply: () => setHardWishes({}),
      });
    }
    // ⑤ 時間で絞るのをやめる
    if (hf.timeOn && hf.timeMax < 120) {
      out.push({
        key: "notime",
        label: "所要時間で絞るのをやめる",
        n: countWith({ ...hf, timeOn: false }, hardWishes),
        apply: () => setHf((c) => ({ ...c, timeOn: false })),
      });
    }
    // 実際に増えるものだけ、多い順に最大3件
    return out.filter((o) => o.n > count).sort((a, b) => b.n - a.n).slice(0, 3);
  }, [count, stations, hf, hardWishes, bases, timeMaps, mainWish, companion, excludedBaseNames]);
  // 全駅（同名は1件に集約）。おまかせ＝出発駅/距離を無視して全駅から。

  // 所要時間：駅ごとに設定するトグル。ONにしたら各出発駅の範囲を現在の共通範囲で初期化。
  const setTimePerBase = (on) => setHf((cur) => {
    if (!on) return { ...cur, timePerBase: false };
    const tr = { ...cur.timeRanges };
    bases.filter(Boolean).forEach((b) => { if (!tr[b]) tr[b] = { min: cur.timeMin, max: cur.timeMax }; });
    return { ...cur, timePerBase: true, timeRanges: tr };
  });
  const setBaseRange = (baseId, lo, hi) => setHf((cur) => ({ ...cur, timeRanges: { ...cur.timeRanges, [baseId]: { min: lo, max: hi } } }));

  // 条件を丸ごとリセット（デフォルト値へ）。出発駅も既定に戻す（Cookieは消さない）。
  const resetConditions = () => {
    setHf({ ...DEFAULT_HF, timeRanges: {}, baseIncludeOn: false, baseInclude: {} });
    setHardWishes({}); setCompanion(""); setMainWish({}); setBases([BASE_DEFAULT]);
    setShown([]); setExcluded([]); setChosen(null); setDrawing(false);
    setListKeep(null); setListQ(""); setListArea("all"); setListSort("time"); setListNg([]);
    setCustomIds([]); setPickSource("random");
    setMissionList(null); setMissionN(1);
    setLastRecordedId(null); setFromShare(false);
  };
  const clearHash = () => { try { if (typeof history !== "undefined" && history.replaceState && location.hash) history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* noop */ } };

  // ホームへ戻る＝毎回条件をリセット（他人の共有条件も引き継がない）
  const goHome = () => {
    setMenuOpen(false); setSettingsOpen(false);
    clearHash(); resetConditions();
    setScreen("home");
  };
  const navTo = (s) => {
    setMenuOpen(false); setSettingsOpen(false);
    if (s === "home") { goHome(); return; }
    setScreen(s);
  };

  // Cookie から出発駅を復元して配列で返す（無ければ既定）
  // 一度も出発駅を決めていない＝初回。既定の新宿のまま結果を出すと、
  // 新宿から遠い人には的外れな提案になり、そこで見限られてしまう。
  const hasSavedBase = () => !!(getCookie(BASE_COOKIE) || LS.get("wheretogo:base:v1"));
  const basesFromCookie = () => {
    const c = getCookie(BASE_COOKIE) || LS.get("wheretogo:base:v1");
    const arr = c ? c.split(",").map((x) => x.trim()).filter(Boolean) : [];
    return arr.length ? arr : [BASE_DEFAULT];
  };
  // ホームの「はじめる」：Cookieの出発駅を復元してSTEP1へ（条件はデフォルト値）。
  // 初回だけ、先に出発駅を聞く。
  const startConditions = () => {
    setBases(basesFromCookie());
    setScreen(hasSavedBase() ? "step1" : "askbase");
  };
  // 共有結果を見ている人が「自分でも試す」：自分の条件（デフォルト＋自分のCookie出発駅）でSTEP1へ
  const startOwnConditions = () => { resetConditions(); setBases(basesFromCookie()); clearHash(); setScreen("step1"); };

  // ミッション（結果画面）：共有・復元のため App が保持
  const [missionN, setMissionN] = useState(1);
  const [missionList, setMissionList] = useState(null);

  // 共有：Web Share API →（非対応なら）クリップボードにコピー
  const [shareToast, setShareToast] = useState("");
  const shareToastTimer = useRef(null);
  const showShareToast = (msg) => {
    setShareToast(msg);
    if (shareToastTimer.current) clearTimeout(shareToastTimer.current);
    shareToastTimer.current = setTimeout(() => setShareToast(""), 2800);
  };
  const appUrl = () => (typeof location !== "undefined" ? location.origin + location.pathname : "");
  const shareWith = async (text, url) => {
    const data = { title: "ドコイク？", text, url };
    try {
      if (typeof navigator !== "undefined" && navigator.share) { await navigator.share(data); return; }
    } catch (e) { if (e && e.name === "AbortError") return; /* それ以外はコピーへ */ }
    try {
      await navigator.clipboard.writeText((text ? text + "\n" : "") + url);
      showShareToast("📋 リンクをコピーしました。友だちに送れます！");
    } catch (e) {
      showShareToast("コピーできませんでした。URL: " + url);
    }
  };
  // アプリの共有（トップページ）
  const doShare = () => shareWith("迷ったらこれ。今日のおでかけ先をおまかせで提案してくれるアプリ「ドコイク？」", appUrl());

  /* ---- 候補一覧を友だちに送る ----------------------------------------
     「ここからランダムでイイ？」と聞ける形にする。画像が一番伝わるので
     canvas で1枚にして共有し、画像共有に対応していない環境では
     ダウンロードに落とす。文字だけで送りたい人のために文章版も用意する。 */
  const shareHeading = (n) => (n <= 20 ? "ここからランダムでイイ？" : "この中から決めよう");
  const shareSub = (n) => {
    const b = baseNames.filter(Boolean).join("・") || "出発駅";
    const t = !hf.timeOn ? "時間の指定なし"
      : hf.timePerBase ? "駅ごとに時間を指定"
        : `${hf.timeMin > 0 ? hf.timeMin + "〜" : ""}${hf.timeMax >= 120 ? "制限なし" : hf.timeMax + "分"}`;
    return `${b}から ${t} ・ ${n}件`;
  };
  // 所要時間は各駅の乗車時間を足した概算なので、画像にもその断りを入れる
  const shareNote = (n) => {
    const over = n > SHARE_MAX ? `…ほか ${n - SHARE_MAX} 件　` : "";
    return over + "※所要時間は乗換を考えない概算です";
  };
  // 出発駅が複数のときは「最大約○分」では、どの駅から何分か分からない。
  // 駅ごとに「新宿 18分」の形で出す（多すぎると読めないので3駅まで）。
  const sharePerBaseTimes = (st) => {
    if (bases.filter(Boolean).length < 2) return null;
    return stTimes(st).filter((x) => x.id).slice(0, 3)
      .map((x) => `${x.name} ${x.t == null ? "経路なし" : x.t + "分"}`);
  };
  const shareItems = (list) => list.map((st) => ({
    name: st.name,
    time: timeSummary(st),
    times: sharePerBaseTimes(st),
    feature: (st.dateFeature || "").trim(),
  }));
  // 文章版。画像が見られない相手にも駅名だけは伝わるようにする
  const shareListText = (list) => {
    const n = list.length;
    const head = shareHeading(n) + `（${shareSub(n)}）`;
    const lines = list.slice(0, 15).map((st, i) => {
      const per = sharePerBaseTimes(st);
      return `${i + 1}. ${st.name}（${per ? per.join(" / ") : timeSummary(st)}）`;
    });
    if (n > 15) lines.push(`…ほか ${n - 15} 件`);
    return head + "\n" + lines.join("\n");
  };
  const shareListImage = async (list) => {
    if (!list.length) return;
    const n = list.length;
    try {
      const cv = buildShareCanvas({
        heading: shareHeading(n),
        sub: shareSub(n),
        items: shareItems(list),
        note: shareNote(n),
      });
      const blob = await new Promise((res) => cv.toBlob(res, "image/png"));
      if (!blob) throw new Error("toBlob failed");
      const file = new File([blob], "dokoiku.png", { type: "image/png" });
      const text = shareHeading(n) + "\n" + appUrl();
      if (typeof navigator !== "undefined" && navigator.share && navigator.canShare
          && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text, title: "ドコイク？" });
        return;
      }
      // 画像共有に対応していない（PCブラウザなど）。保存して手で送ってもらう。
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "dokoiku.png";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      showShareToast("🖼 画像を保存しました。友だちに送れます！");
    } catch (e) {
      if (e && e.name === "AbortError") return;
      showShareToast("画像を作れませんでした。文字で送ってみてください。");
    }
  };
  const shareListTextOnly = (list) => {
    if (!list.length) return;
    shareWith(shareListText(list) + "\n\nこのアプリで出しました👇", appUrl());
  };
  // 結果の共有：駅・出発駅・ミッションを URL(#) に埋め込み、開くと同じ結果画面を復元
  const shareResult = () => {
    if (!chosen) return;
    const idxs = (missionList || []).map((m) => MISSIONS.indexOf(m)).filter((i) => i >= 0);
    const parts = ["r=" + encodeURIComponent(chosen.id), "b=" + encodeURIComponent(bases.filter(Boolean).join("."))];
    if (idxs.length) parts.push("m=" + idxs.join(","));
    const link = appUrl() + "#" + parts.join("&");
    let text = `ドコイク？のおまかせで、今日は『${chosen.name}』に行くことに決まった！`;
    if (missionList && missionList.length) {
      text += "\n\n🎯 今日のミッション\n" + missionList.map((m) => "・" + m.t).join("\n");
    }
    text += "\n\nあなたも行き先に迷ったら👇";
    shareWith(text, link);
  };

  // 【絶対条件フェーズ/STEP1】タップ：off ⇄ on（4以上に絞る）。選択中(on/top)ならoff。
  const toggleHardWish = (k) => setHardWishes((cur) => {
    const next = { ...cur };
    if (next[k]) delete next[k]; else next[k] = "on";
    return next;
  });
  // 【絶対条件フェーズ/STEP1】長押し：最優先(top＝5のみ)。既にtopならoff。
  const topHardWish = (k) => setHardWishes((cur) => {
    const next = { ...cur };
    if (next[k] === "top") delete next[k]; else next[k] = "top";
    return next;
  });
  // 【任意条件フェーズ/STEP3】タップのみ：重み付け用に選択/解除。
  const toggleExclude = (st) => setExcluded((cur) => (cur.includes(st.id) ? cur.filter((x) => x !== st.id) : [...cur, st.id]));

  // ① 絶対条件で候補を出す → 10件を表示（「行ってない場所を優先」時は 0.2^行った回数 で重み付け）
  const search10 = () => {
    setShown(sampleBy(candidates, 10, (s) => historyWeight(s, hf) * softWeight2(s, mainWish, companion)));
    setExcluded([]); setChosen(null); setPickSource("random"); setDrawing(motionOn); setScreen("pick10");
  };

  // ランダムの10件以外のルート（全件一覧で絞った集合／自分で選んだ駅）から
  // 「1件に絞る」画面へ。抽選演出は挟まない（自分で選んだものなので）。
  const pickFrom = (pool, source) => {
    if (!pool.length) return;
    setShown(pool); setExcluded([]); setChosen(null);
    setPickSource(source); setDrawing(false); setScreen("pick10");
  };
  // 全件一覧を開く。候補が変わっている可能性があるので絞りは初期化しない
  // （listKeep は候補との積で効くため、条件を変えても壊れない）
  const openList = () => { setListQ(""); setListArea("all"); setScreen("listall"); };
  // 駅を選んで決めるモードを開く。出発駅は所要時間の表示に使うので復元する
  const openCustom = () => {
    setBases(basesFromCookie()); setMenuOpen(false); setSettingsOpen(false);
    clearHash(); setScreen("custom");
  };

  // 今日の気分（任意条件フェーズ）画面へ
  // 10件を引き直す。回数の制限はしない（同じ条件で気が済むまで引ける）。
  const reroll = () => {
    setShown(sampleBy(candidates, 10, (s) => historyWeight(s, hf) * softWeight2(s, mainWish, companion)));
    setExcluded([]); setChosen(null); setDrawing(motionOn); setScreen("pick10");
  };

  // 10件（「ここは嫌だ」除外後）から1件。完全ランダム。
  const runReveal = (pool) => {
    if (!pool.length) return;
    const target = pickBy(pool, () => 1);
    setMissionList(null); setMissionN(1); // 新しい結果ではミッションをリセット
    setChosen(target);
    setLastChosen(target);
    setChosenHistory((h) => [target, ...h.filter((x) => x.id !== target.id)].slice(0, 30));
    setRevealNames(pool.map((p) => p.name));
    setRevealTarget(target.name);
    if (!motionOn) { if (typeof window !== "undefined" && window.Sfx) window.Sfx.win(); setScreen("final"); return; }
    setScreen("reveal");
  };
  // いま出ている10件（除外を除く）から1つ決める
  const decideOne = () => { setDrawing(false); runReveal(shown.filter((s) => !excluded.includes(s.id))); };

  // 「行った」記録：訪問回数+1・最終訪問日を今日に
  // 記録する操作の前に一度だけ登録をすすめる。「あとで」を選んだ人には
  // 二度と自動では出さず、代わりに注意書きを常設する（しつこくしない）。
  const requireAccount = (fn) => {
    const SH = typeof window !== "undefined" ? window.SupaHistory : null;
    const skipped = LS.get(AUTH_SKIP_KEY) === "1";
    if (accountId || skipped || !SH || !SH.configured) { fn(); return; }
    pendingAction.current = fn;
    setAuthOpen(true);
  };
  const onAuthDone = async (who, mode) => {
    setAccountId(who || "");
    setAuthOpen(false);
    LS.set(AUTH_SKIP_KEY, "0");
    // ログイン（別端末からの復帰）はクラウドを正とする。登録（昇格）は
    // user_id が変わらないので、いまの表示のままでよい。
    if (mode === "signin") {
      try {
        const SH = window.SupaHistory;
        const summary = await SH.getCountsSummary();
        setStations((cur) => {
          const next = cur.map((s) => {
            const e = summary[s.id];
            if (!e || e.count <= (s.visitCount || 0)) return s;
            return { ...s, visited: true, visitCount: e.count, lastVisit: e.lastVisit || s.lastVisit };
          });
          saveStations(next);
          return next;
        });
      } catch (e) { /* 取得に失敗しても、いまの表示は保つ */ }
    }
    const fn = pendingAction.current; pendingAction.current = null;
    if (fn) fn();
  };
  const onAuthSkip = () => {
    LS.set(AUTH_SKIP_KEY, "1");
    setAuthOpen(false);
    const fn = pendingAction.current; pendingAction.current = null;
    if (fn) fn();
  };
  const signOut = async () => {
    const SH = typeof window !== "undefined" ? window.SupaHistory : null;
    if (!SH) return;
    try { await SH.signOutToAnonymous(); } catch (e) { /* 続行 */ }
    setAccountId("");
    // この端末の表示も空にする（他人の端末に記録を残さない）
    setStations((cur) => {
      const next = cur.map((s) => ({ ...s, visited: false, visitCount: 0, lastVisit: null }));
      saveStations(next);
      return next;
    });
  };

  const recordVisit = (st) => {
    const today = new Date().toISOString().slice(0, 10);
    const bump = (x) => ({ ...x, visited: true, visitCount: (x.visitCount || 0) + 1, lastVisit: today });
    persist((cur) => cur.map((x) => (x.id === st.id ? bump(x) : x)));
    setChosen((c) => (c && c.id === st.id ? bump(c) : c));
  };

  if (!ready) {
    return <Shell><div style={{ textAlign: "center", padding: 60, fontFamily: MONO, color: C.muted }}>読み込み中…</div></Shell>;
  }

  // 固定バーの中身。画面ごとに「もどる先」と「次に進むボタン」を決める。
  const remainingShown = shown.filter((s) => !excluded.includes(s.id)).length;
  const bar = (() => {
    if (screen === "home" || screen === "reveal") return null;
    const backTo = (fromShare && screen === "final") ? "home"
      : (screen === "pick10" ? PICK_BACK[pickSource] : BACK_TO[screen]);
    const backLabel = backTo === "home" ? "ホーム" : "もどる";
    if (screen === "askbase") {
      return { backTo, backLabel };
    }
    if (screen === "step1") {
      return {
        backTo, backLabel,
        subLabel: "📋 全件", onSub: openList,
        ctaLabel: "ランダムに10件 →", ctaDisabled: count === 0, onCta: search10,
      };
    }
    if (screen === "listall") {
      // 進めない状態のときは、押せないボタンを置いて行き止まりにするのではなく、
      // そこから抜け出す操作そのものをボタンにする。
      if (listReady.length === 0) {
        // 全部「嫌だ」にした／絞りに合わない／全部捨てた／条件が0件 の4通り
        if (listView.length > 0) {
          return {
            backTo: "step1", backLabel: "条件へ",
            ctaLabel: "外したのをぜんぶ戻す", onCta: unNgAllShown,
          };
        }
        const byFilter = listPool.length > 0;   // 絞りのせいか、全部捨てたのか
        return {
          backTo: "step1", backLabel: "条件へ",
          ctaLabel: byFilter ? "絞りをクリアする" : count === 0 ? "条件を見直す" : "絞り込みを戻す",
          onCta: byFilter ? () => { setListQ(""); setListArea("all"); }
            : count === 0 ? () => setScreen("step1") : resetList,
        };
      }
      return {
        backTo: "step1", backLabel: "条件へ",
        ctaLabel: `この${listReady.length}件から決める →`,
        onCta: () => pickFrom(listReady, "list"),
      };
    }
    if (screen === "custom") {
      return {
        backTo, backLabel,
        ctaLabel: customList.length < 2 ? "2駅以上えらんでください" : `この${customList.length}件から決める →`,
        ctaDisabled: customList.length < 2,
        onCta: () => pickFrom(customList, "custom"),
      };
    }
    if (screen === "pick10" && drawing && shown.length > 0) return null;
    if (screen === "pick10" && shown.length > 0) {
      return {
        backTo, backLabel,
        // 引き直しはランダム抽選のときだけ。自分で選んだ集合では意味がない。
        ...(pickSource === "random" ? { subLabel: "🔄 引き直す", onSub: reroll } : {}),
        ctaLabel: "🎲 決める", ctaDisabled: remainingShown === 0, onCta: decideOne, ctaKind: "dark",
      };
    }
    return { backTo, backLabel };
  })();

  return (
    <Shell hasBar={!!bar} noMotion={!motionOn}>

      {/* ヘッダ：ロゴ / パンくず / ホームアイコン / ハンバーガー
          ホームは画面内に大きなロゴとパンくず相当の情報があるので、
          小さいロゴ・ホームアイコン・パンくずは出さずメニューだけ置く。 */}
      <div style={{ marginBottom: screen === "home" ? 0 : 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          {screen === "home" ? <span /> : (
          <button onClick={goHome} style={{ background: "none", border: "none", cursor: "pointer", textAlign: "left", padding: 0, display: "flex", alignItems: "center" }}>
            <Logo size={26} />
          </button>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {screen !== "home" && <HomeIconBtn onClick={goHome} />}
            <ShareIconBtn onClick={doShare} />
            <button
              aria-label="メニュー"
              onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } setMenuOpen(true); }}
              style={{
                width: 40, height: 40, borderRadius: 12, border: `1.5px solid ${C.line}`,
                background: C.paperCard, cursor: "pointer", display: "flex", alignItems: "center",
                justifyContent: "center", fontSize: 20, lineHeight: 1, color: C.ink,
              }}
            >☰</button>
          </div>
        </div>
        {screen !== "home" && <Breadcrumb screen={screen} onNav={navTo} fromShare={fromShare} pickSource={pickSource} />}
      </div>

      {/* ハンバーガーメニュー */}
      {menuOpen && (
        <div style={modalWrap} onClick={() => setMenuOpen(false)}>
          <div style={modalCard} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <div style={{ fontFamily: SANS, fontSize: 19, fontWeight: 800, color: C.ink }}>メニュー</div>
              <button onClick={() => setMenuOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: SANS, fontSize: 15, fontWeight: 700, color: C.muted }}>とじる ✕</button>
            </div>
            <MenuItem
              icon="📖" title="使い方"
              desc="このアプリの使い方をおさらいします。"
              onClick={() => { setMenuOpen(false); setHowToOpen(true); }}
            />
            <div style={{ height: 10 }} />
            <MenuItem
              icon="⚙️" title="設定"
              desc="効果音・演出のオン・オフと、地図アプリを選べます。"
              onClick={() => { setMenuOpen(false); setSettingsOpen(true); }}
            />
            <div style={{ height: 10 }} />
            <MenuItem
              icon="🔑" title={accountId ? `アカウント（${accountId}）` : "アカウント（記録を守る）"}
              desc={accountId ? "ログイン中。別の端末からも同じ記録が見られます。" : "IDとパスワードを決めると、端末が変わっても記録を戻せます。"}
              onClick={() => { setMenuOpen(false); pendingAction.current = null; setAuthOpen(true); }}
            />
            <div style={{ height: 10 }} />
            <MenuItem
              icon="📍" title="ココイッタ登録"
              desc="行った場所を記録して、回数を管理します。"
              onClick={() => { setMenuOpen(false); setScreen("manage"); }}
            />
          </div>
        </div>
      )}

      {/* ログイン / 新規登録 */}
      {authOpen && (
        <AuthModal
          onClose={() => { pendingAction.current = null; setAuthOpen(false); }}
          onDone={onAuthDone}
          onSkip={onAuthSkip}
        />
      )}

      {/* 設定モーダル */}
      {settingsOpen && (
        <div style={modalWrap} onClick={() => setSettingsOpen(false)}>
          <div style={modalCard} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <div style={{ fontFamily: SANS, fontSize: 19, fontWeight: 800, color: C.ink }}>設定</div>
              <button onClick={() => setSettingsOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: SANS, fontSize: 15, fontWeight: 700, color: C.muted }}>とじる ✕</button>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 14, padding: "14px 16px" }}>
              <div>
                <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.ink }}>効果音</div>
                <div style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, marginTop: 2 }}>抽選やタップ時の音を鳴らします。</div>
              </div>
              <SoundToggle />
            </div>
            <div style={{ height: 10 }} />
            <div style={{ background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 14, padding: "14px 16px" }}>
              <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.ink }}>地図アプリ</div>
              <div style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, marginTop: 2, lineHeight: 1.55 }}>
                結果画面の「地図でこの駅を見る」で開くアプリを選べます。
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                {MAP_APPS.map((m) => (
                  <button
                    key={m.k}
                    onClick={() => { setMapApp(m.k); setMapKey(m.k); if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } }}
                    style={{
                      flex: 1, padding: "10px 8px", borderRadius: 10, cursor: "pointer",
                      border: `1.5px solid ${mapKey === m.k ? C.signal : C.line}`,
                      background: mapKey === m.k ? C.signal : "#fff",
                      color: mapKey === m.k ? "#fff" : C.inkSoft,
                      fontFamily: SANS, fontSize: 14, fontWeight: 700,
                    }}
                  >{m.label}</button>
                ))}
              </div>
              <div style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, marginTop: 8, lineHeight: 1.55 }}>
                AppleマップはiPhone・Mac以外では地図のページが開きます。
              </div>
            </div>
            <div style={{ height: 10 }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 14, padding: "14px 16px" }}>
              <div style={{ paddingRight: 10 }}>
                <div style={{ fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.ink }}>演出</div>
                <div style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, marginTop: 2, lineHeight: 1.55 }}>
                  候補を引くアニメーションとルーレットを見せます。オフにすると結果がすぐ出ます。
                </div>
              </div>
              <button
                aria-label={motionOn ? "演出オン" : "演出オフ"}
                onClick={() => {
                  const v = !motionOn;
                  setMotionEnabled(v); setMotionOn(v);
                  if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); }
                }}
                style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, lineHeight: 1, padding: "4px 4px", flex: "0 0 auto" }}
              >{motionOn ? "🎬" : "⏭"}</button>
            </div>
          </div>
        </div>
      )}

      {/* 使い方モーダル */}
      {howToOpen && (
        <div style={modalWrap} onClick={() => setHowToOpen(false)}>
          <div style={modalCard} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <div style={{ fontFamily: SANS, fontSize: 19, fontWeight: 800, color: C.ink }}>使い方</div>
              <button onClick={() => setHowToOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: SANS, fontSize: 15, fontWeight: 700, color: C.muted }}>とじる ✕</button>
            </div>
            <p style={{ fontFamily: SANS, fontSize: 14, color: C.inkSoft, margin: "0 0 14px", lineHeight: 1.7 }}>
              <b>ドコイク？</b>は、行き先に迷ったときに<b>今日のおでかけ先を1つ選んでくれる</b>アプリです。
            </p>
            <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
              {[
                ["1", "条件を選ぶ", "出発駅・所要時間・気分などを選びます。何も選ばず「おまかせ」でもOK。"],
                ["2", "候補から外す", "条件に合う候補が出ます。行きたくない所は「ここは嫌だ」で外せます。"],
                ["3", "1つに決める", "「ここから一つ決める」→ ルーレットが回って、今日の行き先が決定！"],
              ].map(([no, t, sub]) => (
                <div key={no} style={{ display: "flex", gap: 10, alignItems: "flex-start", background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px" }}>
                  <span style={{ flex: "0 0 auto", width: 24, height: 24, borderRadius: "50%", background: C.signal, color: "#fff", fontFamily: MONO, fontWeight: 800, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center" }}>{no}</span>
                  <span style={{ flex: 1 }}>
                    <span style={{ display: "block", fontFamily: SANS, fontSize: 15, fontWeight: 800, color: C.ink }}>{t}</span>
                    <span style={{ display: "block", fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, marginTop: 2, lineHeight: 1.55 }}>{sub}</span>
                  </span>
                </div>
              ))}
            </div>
            <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700, marginBottom: 8 }}>ことばの意味</div>
            <div style={{ display: "grid", gap: 8 }}>
              {[
                ["ココイク", "行き先が決まったあと、「ここに行く！」と決定＆記録するボタン。"],
                ["ココイッタ", "実際に行った場所の記録。行った回数を貯めて振り返れます。"],
                ["ミッション", "おでかけがちょっと楽しくなるお題。結果画面でランダムに出せます。"],
              ].map(([k, v]) => (
                <div key={k} style={{ fontFamily: SANS, fontSize: 13, color: C.inkSoft, lineHeight: 1.6 }}>
                  <b style={{ color: C.ink }}>{k}</b> … {v}
                </div>
              ))}
            </div>
            <div style={{ height: 16 }} />
            {/* 所要時間の作り方と出典。国土数値情報は利用時に出典の明示が要る。 */}
            <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700, marginBottom: 8 }}>所要時間について</div>
            <p style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, margin: "0 0 6px", lineHeight: 1.7 }}>
              乗換の時間（1回 {ROUTE ? ROUTE.transferMinutes : 5} 分）と、急行・快速などの速達列車を考えた概算です。
              時間帯によって走る列車が変わるので、実際とは数分ずれます。出発前に乗換案内で確かめてください。
            </p>
            <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, margin: 0, lineHeight: 1.6 }}>
              路線と駅の位置：{ROUTE ? ROUTE.source : "国土数値情報（鉄道データ）国土交通省"}
            </p>
            <div style={{ height: 16 }} />
            <Btn onClick={() => setHowToOpen(false)}>とじる</Btn>
          </div>
        </div>
      )}
      {screen === "home" && (
        <Fade key="home">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "18px 6px 8px" }}>
            <Logo size={62} />
            <p style={{ fontFamily: ROUND, fontSize: 13, fontWeight: 700, color: C.signalDim, letterSpacing: 4, margin: "22px 0 18px" }}>
              WHERE TO GO
            </p>
            <p style={{ fontFamily: SANS, fontSize: 15, color: C.inkSoft, lineHeight: 1.9, maxWidth: 330, margin: 0 }}>
              「今日どこ行く？」を、<b style={{ color: C.signal }}>アプリが代わりに決めてくれる</b>。<br />
              東京・神奈川・埼玉・千葉の1515駅から、<br />
              今日のおでかけ先をおまかせでご提案します。
            </p>
            <div style={{ height: 22 }} />
            <div style={{ width: "100%", maxWidth: 340, background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 16, padding: "16px 16px 8px", textAlign: "left" }}>
              <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700, marginBottom: 12, textAlign: "center" }}>
                つかいかた（3ステップ）
              </div>
              {[
                ["1", "出発駅や気分など、条件を選ぶ", "ぜんぶ「おまかせ」でもOK"],
                ["2", "出てきた候補から、行きたくない所を外す", null],
                ["3", "ルーレットで、今日の行き先が1つに決定！", null],
              ].map(([no, t, sub]) => (
                <div key={no} style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 12 }}>
                  <span style={{ flex: "0 0 auto", width: 24, height: 24, borderRadius: "50%", background: C.signal, color: "#fff", fontFamily: MONO, fontWeight: 800, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center" }}>{no}</span>
                  <span style={{ flex: 1 }}>
                    <span style={{ display: "block", fontFamily: SANS, fontSize: 14.5, fontWeight: 700, color: C.ink, lineHeight: 1.45 }}>{t}</span>
                    {sub && <span style={{ display: "block", fontFamily: SANS, fontSize: 12, color: C.muted, marginTop: 1 }}>{sub}</span>}
                  </span>
                </div>
              ))}
            </div>
            <div style={{ height: 22 }} />
            <div style={{ width: "100%", maxWidth: 340 }}>
              <Btn onClick={startConditions}>はじめる →</Btn>
              <div style={{ height: 20 }} />
              <div style={{ height: 12 }} />
              <Btn kind="ghost" onClick={openCustom}>🚉 駅を選んで決める →</Btn>
              <p style={{ fontFamily: SANS, fontSize: 12, color: C.muted, textAlign: "center", margin: "6px 0 0", lineHeight: 1.6 }}>
                候補が頭にあるときは、自分で駅を並べて<br />そこから1件に絞れます
              </p>
              <div style={{ height: 20 }} />
              <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 18 }}>
                <Btn kind="ghost" onClick={() => setScreen("manage")}>📍 ココイッタ登録 →</Btn>
                <p style={{ fontFamily: SANS, fontSize: 12, color: C.muted, textAlign: "center", margin: "6px 0 0" }}>
                  行った場所を記録・確認する
                </p>
              </div>
            </div>
          </div>
        </Fade>
      )}

      {screen === "askbase" && (
        <Fade key="askbase">
          <StepHead n="00" title="どこから出かける？" sub="最寄り駅を教えてください。ここからの所要時間で行き先を探します。次からは聞きません。" />
          <BasePicker
            stations={stations}
            baseId=""
            alwaysOpen
            onPick={(id) => { setBasesAndSave([id]); setScreen("step1"); }}
          />
          <div style={{ height: 14 }} />
          <div style={{
            background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 12,
            padding: "11px 13px", fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, lineHeight: 1.7,
          }}>
            よく使う駅を1つ選んでおくと、次からはすぐ候補が出ます。<br />
            あとから「条件」の画面でいつでも変えられますし、出発駅を足すこともできます。
          </div>
          <div style={{ height: 14 }} />
          <button
            onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } setScreen("step1"); }}
            style={{
              width: "100%", background: "none", border: "none", cursor: "pointer",
              fontFamily: SANS, fontSize: 13, color: C.muted, textDecoration: "underline", padding: "6px",
            }}
          >あとで決める（いまは新宿から探す）</button>
        </Fade>
      )}

      {screen === "step1" && (
        <Fade key="step1">
          <StepHead n="01" title="ゆずれない条件" sub="ここで選ぶと、合わない場所は最初から候補に出なくなります。ぜんぶ選ばずに進んでもOK。" />
          <div ref={boardRef}>
            <Board count={count} note={count === 0 ? "しぼりすぎかも" : count <= 6 ? "だいぶ絞れてきました" : null} />
          </div>
          {count > 0 && (
            <button
              onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } openList(); }}
              style={{
                width: "100%", marginTop: 10, background: C.paperCard, border: `1.5px solid ${C.line}`,
                borderRadius: 12, padding: "11px 14px", cursor: "pointer", textAlign: "left",
                display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8,
              }}>
              <span style={{ fontFamily: SANS, fontSize: 13.5, fontWeight: 700, color: C.ink }}>
                📋 {count}件を全部見て、自分で絞る
              </span>
              <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 800, color: C.signal, flex: "0 0 auto" }}>→</span>
            </button>
          )}
          <div style={{ height: 22 }} />

          <FieldLabel eyebrow="FROM" title="どこから出かける？" />
          <div style={{ display: "grid", gap: 8 }}>
            {bases.map((bid, i) => (
              <div key={i} style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <BasePicker stations={stations} baseId={bid} onPick={(id) => setBaseAt(i, id)} index={bases.length > 1 ? i + 1 : null} />
                </div>
                {bases.length > 1 && (
                  <button onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.minus(); } removeBase(i); }}
                    aria-label="この出発駅を削除"
                    style={{ flex: "0 0 auto", width: 44, borderRadius: 12, border: `1.5px solid ${C.line}`, background: C.paperCard, color: C.danger, fontFamily: SANS, fontSize: 18, fontWeight: 800, cursor: "pointer" }}>✕</button>
                )}
              </div>
            ))}
          </div>
          <button onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.plus(); } addBase(); }}
            style={{ marginTop: 8, background: "none", border: `1.5px dashed ${C.signal}`, color: C.signal, borderRadius: 12, padding: "10px 14px", fontFamily: SANS, fontSize: 14, fontWeight: 700, cursor: "pointer", width: "100%" }}>
            ＋ 出発駅を追加
          </button>
          {bases.filter(Boolean).length > 1 && (
            <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, margin: "8px 0 0", lineHeight: 1.6 }}>
              複数のときは、<b>すべての出発駅から時間内に行ける場所</b>だけを候補にします（所要時間は各駅ぶん表示します）。
            </p>
          )}
          {/* 出発駅そのものを行き先にするか。既定は外す（所要時間0分で先頭に出るため）だが、
              「地元で済ませたい」「友人の最寄りに行く」こともあるので選べるようにする。
              まず入れるかどうかを決め、入れるときだけ駅ごとの二択を出す。 */}
          {bases.filter(Boolean).length > 0 && (() => {
            const list = bases.filter(Boolean);
            const on = !!hf.baseIncludeOn;
            const setOn = (v) => setHf((cur) => (v
              // 入れるに切り替えたら、ひとまず全部の出発駅を入れる扱いにする
              ? { ...cur, baseIncludeOn: true, baseInclude: Object.fromEntries(list.map((b) => [b, true])) }
              : { ...cur, baseIncludeOn: false, baseInclude: {} }));
            return (
              <div style={{ marginTop: 10, background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 12, padding: "11px 13px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ flex: 1, minWidth: 150, fontFamily: SANS, fontSize: 12.5, fontWeight: 700, color: C.ink }}>
                    出発駅そのものも行き先にする
                  </span>
                  <button
                    onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } setOn(!on); }}
                    aria-pressed={on}
                    style={{
                      flex: "0 0 auto", borderRadius: 999, cursor: "pointer", padding: "8px 16px",
                      border: `1.5px solid ${on ? C.signal : C.line}`,
                      background: on ? C.signal : C.paper, color: on ? "#fff" : C.inkSoft,
                      fontFamily: SANS, fontSize: 13, fontWeight: 800, whiteSpace: "nowrap",
                    }}>
                    {on ? "入れる" : "入れない"}
                  </button>
                </div>
                {!on && (
                  <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, margin: "8px 0 0", lineHeight: 1.6 }}>
                    いまは出発駅を候補から外しています。入れると所要時間0分でいちばん近い候補として出ます。
                  </p>
                )}
                {on && (
                  <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                    {list.map((b) => {
                      const st = stations.find((x) => x.id === b);
                      const yes = !!(hf.baseInclude && hf.baseInclude[b]);
                      const seg = (v, label) => (
                        <button
                          onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); }
                            setHf((cur) => {
                              const next = { ...(cur.baseInclude || {}) };
                              if (v) next[b] = true; else delete next[b];
                              return { ...cur, baseInclude: next };
                            }); }}
                          style={{
                            flex: 1, padding: "8px 4px", cursor: "pointer", border: "none",
                            borderLeft: v ? `1px solid ${C.line}` : "none",
                            background: yes === v ? (v ? C.signal : "rgba(23,38,58,.10)") : "transparent",
                            color: yes === v ? (v ? "#fff" : C.ink) : C.muted,
                            fontFamily: SANS, fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap",
                          }}>{label}</button>
                      );
                      return (
                        <div key={b} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span style={{
                            flex: 1, minWidth: 0, fontFamily: SANS, fontSize: 13.5, fontWeight: 700, color: C.ink,
                            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                          }}>{st ? st.name : "出発駅"}</span>
                          <div style={{
                            flex: "0 0 auto", width: 150, display: "flex",
                            border: `1.5px solid ${C.line}`, borderRadius: 10, overflow: "hidden", background: C.paper,
                          }}>
                            {seg(false, "入れない")}
                            {seg(true, "入れる")}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
          <div style={{ height: 18 }} />

          <FieldLabel eyebrow="TIME" title={bases.filter(Boolean).length > 1 ? "各出発駅からの所要時間" : `${baseNames[0] || "出発駅"}からの所要時間`} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 9, marginBottom: hf.timeOn ? 6 : 18 }}>
            <Chip active={!hf.timeOn} onClick={() => setHf({ ...hf, timeOn: false })}>おまかせ</Chip>
            <Chip active={hf.timeOn} onClick={() => setHf({ ...hf, timeOn: true })}>時間で絞る</Chip>
          </div>
          {hf.timeOn && (
            <div style={{ marginBottom: 18 }}>
              {bases.filter(Boolean).length > 1 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 9, marginBottom: 12 }}>
                  <Chip active={!hf.timePerBase} onClick={() => setTimePerBase(false)}>全駅まとめて</Chip>
                  <Chip active={hf.timePerBase} onClick={() => setTimePerBase(true)}>駅ごとに設定</Chip>
                </div>
              )}

              {(!hf.timePerBase || bases.filter(Boolean).length <= 1) ? (
                <>
                  <div style={{ fontFamily: MONO, fontSize: 15, color: C.signal, fontWeight: 800, textAlign: "center", marginBottom: 2 }}>
                    {hf.timeMin}分 〜 {hf.timeMax >= 120 ? "上限なし" : `${hf.timeMax}分`}
                  </div>
                  <RangeSlider
                    valueMin={hf.timeMin}
                    valueMax={hf.timeMax}
                    onChange={(lo, hi) => setHf({ ...hf, timeMin: lo, timeMax: hi })}
                  />
                </>
              ) : (
                <div style={{ display: "grid", gap: 16 }}>
                  {bases.map((b, i) => {
                    if (!b) return null;
                    const r = hf.timeRanges[b] || { min: hf.timeMin, max: hf.timeMax };
                    return (
                      <div key={b + "-" + i}>
                        <div style={{ fontFamily: SANS, fontSize: 14, fontWeight: 700, color: C.ink }}>{baseNames[i] || "出発駅"}</div>
                        <div style={{ fontFamily: MONO, fontSize: 14, color: C.signal, fontWeight: 800, textAlign: "center", marginBottom: 2 }}>
                          {r.min}分 〜 {r.max >= 120 ? "上限なし" : `${r.max}分`}
                        </div>
                        <RangeSlider valueMin={r.min} valueMax={r.max} onChange={(lo, hi) => setBaseRange(b, lo, hi)} />
                      </div>
                    );
                  })}
                </div>
              )}
              <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, textAlign: "center", margin: "0" }}>
                ※所要時間は概算です（経路が分からない駅は対象外）
              </p>
            </div>
          )}

          <FieldLabel eyebrow="WHO" title="誰と出かける？" />
          <Row>
            {COMPANIONS.map((c) => (
              <Chip key={c.k} active={companion === c.k}
                onClick={() => setCompanion(companion === c.k ? "" : c.k)}>{c.label}</Chip>
            ))}
          </Row>
          {companion === "kids" && (
            <div style={{ background: "rgba(14,140,129,.08)", border: `1px solid rgba(14,140,129,.28)`, borderRadius: 12, padding: "10px 13px", margin: "-8px 0 18px" }}>
              <p style={{ fontFamily: SANS, fontSize: 12.5, color: C.signalDim, margin: 0, lineHeight: 1.65 }}>
                子どもが遊べる場所だけに絞ります。飲み屋街などは出ません。
              </p>
            </div>
          )}
          {companion === "lover" && (
            <div style={{ background: "rgba(14,140,129,.08)", border: `1px solid rgba(14,140,129,.28)`, borderRadius: 12, padding: "10px 13px", margin: "-8px 0 18px" }}>
              <p style={{ fontFamily: SANS, fontSize: 12.5, color: C.signalDim, margin: 0, lineHeight: 1.65 }}>
                デート向きの街が当たりやすくなります（候補は減りません）。
              </p>
            </div>
          )}
          {companion !== "kids" && companion !== "lover" && <div style={{ height: 18 }} />}

          <FieldLabel eyebrow="MAIN" title="今日のメインは？" />
          <div style={{ display: "grid", gap: 8, marginBottom: 10 }}>
            {MAIN_GROUPS.map((g) => {
              const v = mainWish[g.k] || "";
              const set = (nv) => {
                if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); }
                setMainWish((cur) => { const n = { ...cur }; if (nv) n[g.k] = nv; else delete n[g.k]; return n; });
              };
              const Seg = ({ val, children }) => (
                <button onClick={() => set(val)} style={{
                  flex: 1, padding: "9px 4px", cursor: "pointer",
                  border: "none", borderLeft: `1px solid ${C.line}`,
                  background: v === val ? (val === "must" ? C.signal : "rgba(14,140,129,.16)") : "transparent",
                  color: v === val ? (val === "must" ? "#fff" : C.signalDim) : C.muted,
                  fontFamily: SANS, fontSize: 12, fontWeight: 700, whiteSpace: "nowrap",
                }}>{children}</button>
              );
              return (
                <div key={g.k} style={{
                  border: `1.5px solid ${v ? C.signal : C.line}`, borderRadius: 12,
                  background: C.paperCard, overflow: "hidden",
                }}>
                  <div style={{ padding: "9px 12px 7px", fontFamily: SANS, fontSize: 14.5, fontWeight: 700, color: C.ink }}>
                    {g.icon} {g.label}
                  </div>
                  <div style={{ display: "flex", borderTop: `1px solid ${C.line}` }}>
                    <Seg val="">どっちでも</Seg>
                    <Seg val="soft">ちょっと</Seg>
                    <Seg val="must">絶対</Seg>
                  </div>
                </div>
              );
            })}
          </div>
          <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, margin: "0 2px 14px", lineHeight: 1.65 }}>
            <b>絶対</b>＝それができる場所だけに絞ります。<b>ちょっと</b>＝絞らずに、当たりやすくします。
          </p>

          <FieldLabel eyebrow="TODAY" title="今日の事情" />
          <Row>
            {SITUATIONS.map(([k, label]) => (
              <Chip key={k} active={!!hardWishes[k]} onClick={() => toggleHardWish(k)}>{label}</Chip>
            ))}
          </Row>
          <div style={{ height: 18 }} />

          <FieldLabel eyebrow="RANGE" title="どんなところまで候補に入れる？" />
          <Row>
            <Chip active={hf.priority === "standard"} onClick={() => setHf({ ...hf, priority: "standard" })}>有名な所だけ</Chip>
            <Chip active={hf.priority === "hidden"} onClick={() => setHf({ ...hf, priority: "hidden" })}>あまり知られてない所も</Chip>
            <Chip active={hf.priority === "adventure"} onClick={() => setHf({ ...hf, priority: "adventure" })}>どんな駅でもOK</Chip>
          </Row>
          <div style={{ background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 12, padding: "11px 13px", margin: "-8px 0 18px" }}>
            <p style={{ fontFamily: SANS, fontSize: 12.5, color: C.ink, margin: 0, lineHeight: 1.65 }}>
              {hf.priority === "standard" ? (
                <>新宿・鎌倉・お台場など、<b>名前を聞けば分かる場所</b>だけ。<br />
                  <span style={{ color: C.muted }}>ハズしにくいので、迷ったらこれ。</span></>
              ) : hf.priority === "hidden" ? (
                <>上の有名どころに加えて、<b>地元では人気の街</b>も入ります。<br />
                  <span style={{ color: C.muted }}>知らない街に出会いたいときに。</span></>
              ) : (
                <>住宅街もふくめた<b>全部の駅</b>から選びます。<br />
                  <span style={{ color: C.muted }}>特に何もない駅も出ます。当たり外れごと楽しみたい人向け。</span></>
              )}
            </p>
          </div>

          <FieldLabel eyebrow="HISTORY" title="前に行った場所は？" />
          <Row>
            <Chip active={hf.history === "all"} onClick={() => setHf({ ...hf, history: "all" })}>行った場所もOK</Chip>
            <Chip active={hf.history === "prefer"} onClick={() => setHf({ ...hf, history: "prefer" })}>行ってない場所を優先</Chip>
            <Chip active={hf.history === "only"} onClick={() => setHf({ ...hf, history: "only" })}>行ってない場所だけ</Chip>
          </Row>
          <div style={{ height: 18 }} />

          {/* 細かい気分19個：慣れた人向けに折りたたみで残す */}
          <button
            onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } setMoodOpen((v) => !v); }}
            style={{
              width: "100%", textAlign: "left", background: C.paperCard, border: `1.5px solid ${C.line}`,
              borderRadius: 12, padding: "13px 15px", cursor: "pointer", display: "flex",
              justifyContent: "space-between", alignItems: "center", marginBottom: moodOpen ? 6 : 0,
            }}
          >
            <span>
              <span style={{ display: "block", fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700 }}>OTHER</span>
              <span style={{ display: "block", fontFamily: SANS, fontSize: 16, fontWeight: 700, color: C.ink, marginTop: 2 }}>
                もっと細かく指定する{hardWishKeyCount > 0 ? `（${hardWishKeyCount}）` : ""}
              </span>
            </span>
            <span style={{ fontFamily: MONO, fontSize: 18, color: C.signal, fontWeight: 700 }}>{moodOpen ? "－" : "＋"}</span>
          </button>
          {moodOpen && (
            <div className="fade">
              <p style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, margin: "4px 0 2px", lineHeight: 1.6 }}>
                <b>タップ</b>＝その条件が<b>しっかり当てはまる</b>駅だけに<b>絞り込みます</b>。<br />
                <b>長押し</b>＝<b style={{ color: C.amber }}>★最優先</b>になり、その条件が<b>いちばん当てはまる</b>駅だけにさらに絞り込みます。
              </p>
              <WishPicker wishes={hardWishes} onToggle={toggleHardWish} onTop={topHardWish} />
            </div>
          )}

          <div style={{ height: 26 }} />


          {/* 候補が少ない/0件のとき、実際に効く緩和策を提案する */}
          {relaxSuggestions.length > 0 && (
            <div className="fade" style={{
              marginTop: 14, background: count === 0 ? "rgba(192,85,62,.06)" : C.paperCard,
              border: `1.5px solid ${count === 0 ? C.danger : C.line}`, borderRadius: 16, padding: "14px 15px",
            }}>
              <div style={{ fontFamily: SANS, fontSize: 14, fontWeight: 800, color: count === 0 ? C.danger : C.ink, marginBottom: 4 }}>
                {count === 0 ? "条件に合う場所がありません" : `候補が${count}件しかありません`}
              </div>
              <p style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, margin: "0 0 12px", lineHeight: 1.6 }}>
                下をタップすると、その条件にゆるめられます。
              </p>
              <div style={{ display: "grid", gap: 8 }}>
                {relaxSuggestions.map((s) => (
                  <button
                    key={s.key}
                    onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } s.apply(); }}
                    style={{
                      width: "100%", textAlign: "left", background: "#fff", border: `1.5px solid ${C.signal}`,
                      borderRadius: 12, padding: "11px 13px", cursor: "pointer", display: "flex",
                      alignItems: "center", justifyContent: "space-between", gap: 10,
                    }}
                  >
                    <span style={{ fontFamily: SANS, fontSize: 14, fontWeight: 700, color: C.ink, flex: 1 }}>
                      {s.label}
                    </span>
                    <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 800, color: C.signal, flex: "0 0 auto" }}>
                      {s.n}件 →
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {count === 0 && relaxSuggestions.length === 0 && (
            <p style={{ fontFamily: SANS, fontSize: 13, color: C.danger, textAlign: "center", marginTop: 12 }}>
              条件に合う場所がありません。条件を少しゆるめてください。
            </p>
          )}
        </Fade>
      )}

      {/* 全件一覧：ランダム10件ではなく、自分で絞り込んで決めるルート。
          絞り/並べ替えは「表示」を変えるだけで、ボタンを押したときに初めて母集団を削る。 */}
      {screen === "listall" && (
        <Fade key="listall">
          <StepHead n="02" title="条件に合う全件"
            sub="絞る・並べ替える・1件ずつ外す、のどれでも削れます。残った中から1件に決めます。" />

          <div style={{
            display: "flex", alignItems: "baseline", justifyContent: "space-between",
            gap: 8, background: C.paperCard, border: `1px solid ${C.line}`,
            borderRadius: 12, padding: "11px 14px", marginBottom: 14,
          }}>
            <span style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft }}>
              のこり <b style={{ fontFamily: MONO, fontSize: 19, color: C.ink }}>{listPool.length}</b> 件
              {listKeep && <span style={{ color: C.muted }}>（条件に合うのは {count} 件）</span>}
            </span>
            {listKeep && (
              <button onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } resetList(); }}
                style={{ flex: "0 0 auto", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: SANS, fontSize: 12.5, fontWeight: 700, color: C.signal, textDecoration: "underline", textUnderlineOffset: 2 }}>
                絞り込みを戻す
              </button>
            )}
          </div>

          <FieldLabel eyebrow="FILTER" title="絞る" />
          <input value={listQ} onChange={(e) => setListQ(e.target.value)}
            placeholder="駅名や特徴でさがす（例：公園）"
            style={{ width: "100%", boxSizing: "border-box", padding: "11px 13px", borderRadius: 10, border: `1.5px solid ${C.line}`, background: "#fff", fontFamily: SANS, fontSize: 16, color: C.ink }} />
          <div style={{ height: 10 }} />
          <Row>
            {[["all", "すべて"], ["東京", "東京"], ["神奈川", "神奈川"], ["埼玉", "埼玉"], ["千葉", "千葉"]].map(([k, label]) => (
              <Chip key={k} active={listArea === k} onClick={() => setListArea(k)}>{label}</Chip>
            ))}
          </Row>
          <button
            onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.minus(); } keepFiltered(); }}
            disabled={!listFiltered}
            style={{
              width: "100%", marginTop: 10, borderRadius: 12, cursor: listFiltered ? "pointer" : "not-allowed",
              background: listFiltered ? "#fff" : C.paperCard,
              border: `1.5px solid ${listFiltered ? C.signal : C.line}`,
              color: listFiltered ? C.ink : C.muted,
              padding: "11px 13px", fontFamily: SANS, fontSize: 14, fontWeight: 700, textAlign: "left",
              display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8,
            }}>
            <span>✂ この絞りに合う分だけ残す</span>
            <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 800, color: listFiltered ? C.signal : C.muted, flex: "0 0 auto" }}>
              {listPool.length} → {listView.length} 件
            </span>
          </button>
          <div style={{ height: 20 }} />

          <FieldLabel eyebrow="SORT" title="並べ替える" />
          <Row>
            {[["time", "近い順"], ["far", "遠い順"], ["iconic", "王道順"], ["main", "メインの強さ順"], ["name", "駅名順"]].map(([k, label]) => (
              <Chip key={k} active={listSort === k} onClick={() => setListSort(k)}>{label}</Chip>
            ))}
          </Row>
          <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, margin: "8px 2px 0", lineHeight: 1.6 }}>
            並べたあと、各行の <b>「ここから下を捨てる」</b> でその行より下をまとめて外せます。
            1件ずつなら各行の <b>「嫌だ」</b>、まとめてなら下の <b>「表示中をぜんぶ外す」</b> が使えます。
          </p>
          <div style={{ height: 18 }} />

          <FieldLabel eyebrow="LIST" title={`${listView.length} 件`} />
          {listView.length > 0 && (
            <>
              {/* 一括操作。件数が多いときに1件ずつ押さなくて済むように。 */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                <Chip active={false} onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.minus(); } ngAllShown(); }}>
                  表示中をぜんぶ外す
                </Chip>
                {listNgShown > 0 && (
                  <Chip active={false} onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.plus(); } unNgAllShown(); }}>
                    ぜんぶ戻す
                  </Chip>
                )}
                <span style={{ flex: 1 }} />
                <Chip active={!listCompact} onClick={() => setListCompact((v) => !v)}>
                  {listCompact ? "カード表示にする" : "1行表示にする"}
                </Chip>
              </div>
              <ShareRow n={listReady.length}
                onImage={() => shareListImage(listReady)}
                onText={() => shareListTextOnly(listReady)} />
              <div style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                gap: 8, flexWrap: "wrap",
                fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, marginBottom: 10,
              }}>
                <span>
                  のこす <b style={{ fontFamily: MONO, fontSize: 16, color: listReady.length ? C.signal : C.danger }}>{listReady.length}</b> 件
                  {listNgShown > 0 && <span style={{ color: C.muted }}>（{listNgShown} 件を外しています）</span>}
                </span>
                {listNgShown > 0 && (
                  <button onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.minus(); } dropNg(); }}
                    style={{ flex: "0 0 auto", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: SANS, fontSize: 12.5, fontWeight: 700, color: C.signal, textDecoration: "underline", textUnderlineOffset: 2 }}>
                    外した分を捨てる
                  </button>
                )}
              </div>
            </>
          )}
          {listView.length === 0 ? (
            <div style={{ border: `2px dashed ${C.line}`, borderRadius: 16, padding: 20, background: C.paperCard, textAlign: "center" }}>
              <p style={{ fontFamily: SANS, fontSize: 14.5, color: C.inkSoft, margin: "0 0 14px", lineHeight: 1.7 }}>
                {count === 0
                  ? "条件に合う駅がありません。条件を少しゆるめてください。"
                  : listPool.length === 0
                    ? "全部捨ててしまいました。「絞り込みを戻す」で元に戻せます。"
                    : "この絞りに合う駅がありません。検索語やエリアを変えてください。"}
              </p>
              {count === 0
                ? <Btn onClick={() => setScreen("step1")}>条件を見直す</Btn>
                : listPool.length === 0
                  ? <Btn onClick={resetList}>絞り込みを戻す</Btn>
                  : <Btn kind="ghost" onClick={() => { setListQ(""); setListArea("all"); }}>絞りをクリア</Btn>}
            </div>
          ) : (
            // minmax(0,1fr) にしないと、中身の最小幅で列が広がり画面からはみ出す
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: listCompact ? 7 : 12 }}>
              {listView.map((st, i) => (
                <div key={st.id}>
                  {listCompact ? (
                    <CompactRow
                      st={st} index={i}
                      timeText={hf.timeOn ? timeSummary(st) : null}
                      ng={listNgSet.has(st.id)}
                      onToggleNg={() => toggleListNg(st.id)}
                    />
                  ) : (
                    <StationCard
                      st={st} index={i}
                      timeText={hf.timeOn ? timeSummary(st) : null}
                      hops={maxHops(st)}
                      times={bases.filter(Boolean).length > 1 ? stTimes(st) : null}
                      excludedMark={listNgSet.has(st.id)}
                      onToggleExclude={() => toggleListNg(st.id)}
                    />
                  )}
                  {i < listView.length - 1 && (
                    <button
                      onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.minus(); } cutBelow(i); }}
                      style={{
                        width: "100%", marginTop: listCompact ? 4 : 6, background: "none", border: `1px dashed ${C.line}`,
                        borderRadius: 10, padding: listCompact ? "4px 10px" : "7px 10px", cursor: "pointer",
                        fontFamily: SANS, fontSize: listCompact ? 11 : 12, fontWeight: 700, color: C.muted,
                      }}>
                      ✂ ここから下を捨てる（{listView.length - i - 1} 件）
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Fade>
      )}

      {/* 駅を選んで決める：条件を使わず、自分たちで並べた駅から1件に絞るモード */}
      {screen === "custom" && (
        <Fade key="custom">
          <StepHead n="01" title="駅を選んで決める"
            sub="行きたい駅をいくつか挙げてください。そのあと「ここは嫌だ」で削って、最後の1件をルーレットで決めます。" />
          <CustomPicker stations={stations} selectedIds={customIds} onToggle={toggleCustom} />
          {/* このモードは出発駅を選ぶ画面を通らない。カードに出る所要時間が
              どこからのものか分からないと誤解するので明記する。 */}
          <p style={{
            fontFamily: SANS, fontSize: 11.5, lineHeight: 1.6, color: C.muted,
            background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 10,
            padding: "8px 11px", margin: "12px 0 0",
          }}>
            カードに出る所要時間は <b style={{ color: C.inkSoft }}>{baseNames.filter(Boolean).join("・") || "出発駅"}</b> からの目安です。
            変えたいときは、ホームの「はじめる」から出発駅を設定してください。
          </p>
          <div style={{ height: 18 }} />
          <FieldLabel eyebrow="PICKED" title={`えらんだ ${customList.length} 件`} />
          {customList.length === 0 ? (
            <div style={{ border: `2px dashed ${C.line}`, borderRadius: 16, padding: 20, background: C.paperCard, textAlign: "center" }}>
              <p style={{ fontFamily: SANS, fontSize: 14.5, color: C.inkSoft, margin: 0, lineHeight: 1.7 }}>
                上の検索から駅を足してください。<br />2駅以上えらぶと、次に進めます。
              </p>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              {customList.map((st, i) => (
                <StationCard
                  key={st.id} st={st} index={i}
                  timeText={timeSummary(st)}
                  hops={maxHops(st)}
                  times={bases.filter(Boolean).length > 1 ? stTimes(st) : null}
                  excludedMark={false}
                  onToggleExclude={() => toggleCustom(st.id)}
                  excludeLabel="このリストから外す"
                />
              ))}
            </div>
          )}
        </Fade>
      )}

      {screen === "pick10" && (() => {
        const remaining = shown.filter((s) => !excluded.includes(s.id)).length;
        if (drawing && shown.length > 0) {
          return (
            <Fade key="draw">
              <StepHead n="02" title="今日の候補" sub="条件に合う駅の中から、ランダムで10件を引きます。" />
              <DrawTen
                poolNames={candidates.slice(0, 60).map((s) => s.name)}
                total={count} count={shown.length}
                onTick={() => { if (typeof window !== "undefined" && window.Sfx) window.Sfx.tick(); }}
                onDone={() => {
                  setDrawing(false);
                  if (typeof window !== "undefined" && window.Sfx) window.Sfx.win();
                }}
              />
            </Fade>
          );
        }
        return (
        <Fade key="pick10">
          <StepHead n={pickSource === "custom" ? "02" : "03"}
            title={pickSource === "custom" ? "えらんだ駅" : pickSource === "list" ? "絞った候補" : "今日の候補"}
            sub={pickSource === "random"
              ? "気が乗らない所は「ここは嫌だ」で外せます。ピンとこなければ「引き直す」で別の10件に。「決める」でルーレットが回ります。"
              : "気が乗らない所は「ここは嫌だ」で外せます。のこった中から「決める」でルーレットが回ります。"} />
          {shown.length === 0 ? (
            <div style={{ border: `2px dashed ${C.line}`, borderRadius: 16, padding: 20, background: C.paperCard, textAlign: "center" }}>
              <p style={{ fontFamily: SANS, fontSize: 15, color: C.inkSoft, margin: "0 0 14px" }}>
                候補がありません。条件をゆるめてください。
              </p>
              <Btn onClick={() => setScreen(PICK_BACK[pickSource] || "step1")}>
                {pickSource === "custom" ? "駅をえらび直す" : pickSource === "list" ? "一覧に戻る" : "条件を見直す"}
              </Btn>
            </div>
          ) : (
            <>
              <div style={{
                display: "flex", alignItems: "baseline", justifyContent: "space-between",
                gap: 8, marginBottom: 8,
              }}>
                <span style={{ fontFamily: SANS, fontSize: 12.5, color: C.inkSoft }}>
                  {pickSource === "random" ? (
                    <>条件に合う <b style={{ fontFamily: MONO, color: C.ink }}>{count}</b> 件から引いた <b style={{ fontFamily: MONO, color: C.signal }}>{shown.length}</b> 件</>
                  ) : pickSource === "list" ? (
                    <>自分で絞った <b style={{ fontFamily: MONO, color: C.signal }}>{shown.length}</b> 件</>
                  ) : (
                    <>自分でえらんだ <b style={{ fontFamily: MONO, color: C.signal }}>{shown.length}</b> 件</>
                  )}
                </span>
                <span style={{ fontFamily: MONO, fontSize: 12, color: C.muted, whiteSpace: "nowrap" }}>のこり {remaining} 件</span>
              </div>
              <ShareRow n={remaining}
                onImage={() => shareListImage(shown.filter((x) => !excluded.includes(x.id)))}
                onText={() => shareListTextOnly(shown.filter((x) => !excluded.includes(x.id)))} />
              {/* 行ってから気づく「無いもの」を先に伝えるための凡例 */}
              <div style={{
                fontFamily: SANS, fontSize: 11.5, lineHeight: 1.6, color: C.muted,
                background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 10,
                padding: "8px 11px", marginBottom: 12,
              }}>
                各カードの <b style={{ color: C.signalDim }}>🍽 ごはん / 🍺 飲み / 🛍 買い物 / ☔ 雨</b> は、その街でそれができるかの目安です。
                <b>✕ は期待できない</b>という意味なので、行ってから困りそうならここで外してください。
              </div>
              <div style={{ display: "grid", gap: 12 }}>
                {shown.map((st, i) => (
                  <div key={st.id} className="deal" style={{ animationDelay: `${Math.min(i, 9) * 70}ms` }}>
                    <StationCard
                      st={st} index={i}
                      timeText={hf.timeOn ? timeSummary(st) : null}
                      hops={maxHops(st)}
                      times={bases.filter(Boolean).length > 1 ? stTimes(st) : null}
                      excludedMark={excluded.includes(st.id)}
                      onToggleExclude={() => toggleExclude(st)}
                    />
                  </div>
                ))}
              </div>
              {remaining === 0 && (
                <p style={{ fontFamily: SANS, fontSize: 13, color: C.danger, textAlign: "center", marginTop: 12 }}>
                  全部外しています。どれか戻すか、条件を足して選び直してください。
                </p>
              )}
            </>
          )}
        </Fade>
        );
      })()}

      {screen === "reveal" && (
        <Reveal names={revealNames} targetName={revealTarget} onDone={() => setScreen("final")} />
      )}

      {screen === "final" && chosen && (
        <Fade key="final">
          <div className="reveal">
            <Ticket
              st={chosen}
              timeText={maxTime(chosen) != null ? timeSummary(chosen) : null}
              wishes={fromShare ? {} : shownWishes}
              hops={fromShare ? null : maxHops(chosen)}
            />
          </div>
          {bases.filter(Boolean).length > 1 && (
            <div style={{ background: C.paperCard, border: `1px solid ${C.line}`, borderRadius: 14, padding: "12px 14px", marginTop: 12 }}>
              <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: 2, color: C.signal, fontWeight: 700, marginBottom: 6 }}>各出発駅からの所要時間</div>
              <div style={{ display: "grid", gap: 6 }}>
                {stTimes(chosen).map((r, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", fontFamily: SANS, fontSize: 14 }}>
                    <span style={{ color: C.ink, fontWeight: 700 }}>{r.name}</span>
                    <span style={{ fontFamily: MONO, color: r.t == null ? C.muted : C.signalDim, fontWeight: 700 }}>{r.t == null ? "経路なし" : `約${r.t}分`}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, textAlign: "center", margin: "10px 6px 0", lineHeight: 1.6 }}>
            ※所要時間は概算です（乗換・待ち時間は含みません）。実際の経路・所要時間・営業状況はご自身でお確かめください。
          </p>
          {(
            <a
              href={chosen.hotpepperUrl || "https://www.hotpepper.jp"}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => { if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } }}
              style={{
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                width: "100%", boxSizing: "border-box", padding: "14px 16px", borderRadius: 14,
                marginTop: 16, background: "#fff", border: `1.5px solid ${C.amber}`, color: C.amber,
                fontFamily: SANS, fontSize: 15.5, fontWeight: 800, textDecoration: "none",
                boxShadow: `0 3px 0 ${C.amber}55`,
              }}
            >
              🍽 この駅でグルメを探す（ホットペッパー）
            </a>
          )}
          <a
            href={mapUrl(chosen, MAP_APPS.find((m) => m.k === mapKey))}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => { if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } }}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              width: "100%", boxSizing: "border-box", padding: "14px 16px", borderRadius: 14,
              marginTop: 10, background: "#fff", border: `1.5px solid ${C.signal}`, color: C.signalDim,
              fontFamily: SANS, fontSize: 15.5, fontWeight: 800, textDecoration: "none",
              boxShadow: `0 3px 0 ${C.signal}55`,
            }}
          >
            🗺 地図でこの駅を見る
          </a>
          <div style={{ height: 22 }} />
          <VisitControl
            station={chosen}
            recorded={lastRecordedId === chosen.id}
            requireAccount={requireAccount}
            onRecorded={() => { recordVisit(chosen); setLastRecordedId(chosen.id); }}
          />
          <div style={{ height: 12 }} />
          <Btn kind="dark" onClick={shareResult}>
            📤 この結果{missionList && missionList.length ? "＋ミッション" : ""}を友だちにシェア
          </Btn>
          <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, textAlign: "center", margin: "8px 6px 0", lineHeight: 1.6 }}>
            リンクを開くと、同じ駅{missionList && missionList.length ? "とミッション" : ""}の結果画面が表示されます。
          </p>
          <div style={{ height: 22 }} />
          <MissionBox n={missionN} onN={setMissionN} list={missionList} onGenerate={setMissionList} />
          {!fromShare && (
            <>
              <div style={{ height: 16 }} />
              <Btn kind="ghost" onClick={decideOne}>🎲 同じ10件からもう一度決める</Btn>
            </>
          )}
          <div style={{ height: 16 }} />
          {fromShare ? (
            <Btn kind="ghost" onClick={startOwnConditions}>🔧 自分でも条件を選んで決める →</Btn>
          ) : (
            <Btn kind="ghost" onClick={goHome}>🏠 ホームに戻る</Btn>
          )}
        </Fade>
      )}

      {screen === "manage" && (
        <Manage
          stations={stations}
          onChange={persist}
          chosenHistory={chosenHistory}
          lastRecordedId={lastRecordedId}
          onClearRecorded={() => setLastRecordedId(null)}
          accountId={accountId}
          requireAccount={requireAccount}
          onOpenAuth={() => { pendingAction.current = null; setAuthOpen(true); }}
          onSignOut={signOut}
        />
      )}

      {screen === "stats" && <StatsScreen />}

      {/* 画面下に固定の操作バー（もどる / 次に進む） */}
      {bar && <ActionBar {...bar} onBack={navTo} />}

      {/* STEP1でボードが見えなくなったら、上部に小さな件数バッジを固定表示 */}
      {screen === "step1" && !boardVisible && (
        <div style={{
          position: "fixed", top: 10, left: "50%", transform: "translateX(-50%)", zIndex: 45,
          background: C.ink, color: "#fff", borderRadius: 999, padding: "8px 18px",
          display: "flex", alignItems: "baseline", gap: 7, boxShadow: "0 6px 20px -6px rgba(23,38,58,.6)",
        }}>
          <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: 2, color: C.signalBright, fontWeight: 700 }}>候補</span>
          <span style={{ fontFamily: MONO, fontSize: 20, fontWeight: 800, color: count === 0 ? C.amber : "#fff", fontVariantNumeric: "tabular-nums" }}>{count}</span>
          <span style={{ fontFamily: SANS, fontSize: 12, color: "#B9C3CE", fontWeight: 600 }}>件</span>
        </div>
      )}

      {/* 共有時のフィードバック（コピー時など） */}
      {shareToast && (
        <div style={{
          position: "fixed", left: "50%", bottom: 28, transform: "translateX(-50%)",
          background: C.ink, color: "#fff", fontFamily: SANS, fontSize: 13.5, fontWeight: 700,
          padding: "12px 18px", borderRadius: 999, zIndex: 90, maxWidth: "90vw", textAlign: "center",
          boxShadow: "0 8px 24px -8px rgba(23,38,58,.6)",
        }}>
          {shareToast}
        </div>
      )}
    </Shell>
  );
}

/* ============================================================
   Supabase 訪問履歴（クラウド保存・匿名認証）
   window.SupaHistory は supabase-client.js が定義。
   未設定/接続不可でもアプリ本体は通常動作（graceful degradation）。
   ============================================================ */
function VisitControl({ station, onRecorded, recorded, requireAccount }) {
  const [enabled, setEnabled] = useState(false);
  const [count, setCount] = useState(null); // null=不明/読み込み中
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");

  // すでに（この結果で）ココイク済みなら二重で+1できないようにする
  const done = !!recorded;

  // 駅が切り替わったら、その駅の訪問回数を取り直す
  useEffect(() => {
    let alive = true;
    setCount(null); setToast("");
    (async () => {
      const SH = typeof window !== "undefined" ? window.SupaHistory : null;
      if (!SH) { if (alive) setEnabled(false); return; }
      let ok = false;
      try { ok = await SH.ready(); } catch (e) { ok = false; }
      if (!alive) return;
      setEnabled(ok);
      if (ok) {
        try { const c = await SH.getVisitCount(station.id); if (alive) setCount(c); }
        catch (e) { if (alive) setCount(null); }
      }
    })();
    return () => { alive = false; };
  }, [station.id]);

  // ログインして user_id が変わると回数も変わるので取り直す
  useEffect(() => {
    let alive = true;
    (async () => {
      const SH = typeof window !== "undefined" ? window.SupaHistory : null;
      if (!SH || !enabled) return;
      try { const c = await SH.getVisitCount(station.id); if (alive) setCount(c); } catch (e) { /* 表示はそのまま */ }
    })();
    return () => { alive = false; };
  }, [enabled]);

  // 先にログイン（または「あとで」）を済ませてから書き込む。
  // 逆にすると、ログイン前の匿名アカウントに記録が入ってしまい、
  // ログインした途端その記録が見えなくなる。
  const onGo = () => {
    if (saving || done) return;    // 連打・二重登録を防止
    requireAccount(async () => {
      setSaving(true); setToast("");
      const SH = typeof window !== "undefined" ? window.SupaHistory : null;
      let ok = false;
      try { ok = !!SH && (await SH.ready()); } catch (e) { ok = false; }
      setEnabled(ok);
      try {
        if (ok) {
          await SH.addVisit(station.id);
          try { setCount(await SH.getVisitCount(station.id)); }
          catch (e) { setCount((c) => (c == null ? 1 : c + 1)); }
          if (onRecorded) onRecorded();
          if (typeof window !== "undefined" && window.Sfx) window.Sfx.win();
          setToast("ココイク！ 記録しました（＋1）");
        } else {
          if (onRecorded) onRecorded();  // ローカルのみ更新
          setToast("この端末内にのみ記録しました（＋1・クラウド未接続）");
        }
      } catch (e) {
        setToast("記録に失敗しました。もう一度お試しください。");
      } finally {
        setSaving(false);
      }
    });
  };

  return (
    <div>
      {enabled && (
        <div style={{ fontFamily: MONO, fontSize: 12, color: C.signal, fontWeight: 700, textAlign: "center", marginBottom: 8 }}>
          行った回数：{count == null ? "…" : count}回
        </div>
      )}
      <Btn kind="primary" onClick={onGo} disabled={saving || done}>
        {done ? "ココイク済み ✓" : (saving ? "記録中…" : "ここへ行く（ココイク）")}
      </Btn>
      {toast && (
        <p style={{ fontFamily: SANS, fontSize: 13, fontWeight: 700, textAlign: "center", marginTop: 10, color: toast.indexOf("失敗") >= 0 ? C.danger : C.signal }}>
          {toast}
        </p>
      )}
      {done && (
        <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, textAlign: "center", marginTop: 8 }}>
          この駅は＋1済みです。回数の増減は「ココイッタ」で調整できます。
        </p>
      )}
      {!enabled && !done && (
        <p style={{ fontFamily: SANS, fontSize: 11.5, color: C.muted, textAlign: "center", marginTop: 8 }}>
          クラウド保存は未設定のため、この端末内にのみ記録します
        </p>
      )}
    </div>
  );
}

/* ココイッタの1行。editable のときだけ ＋1/−1 を表示（増減はアニメで見せる）。
   onEdit を渡すと、行全体をタップで編集（登録＝検索）画面へ遷移できる */
function VisitRow({ st, onAdd, onRemove, recorded, rank, editable, onEdit }) {
  const [pop, setPop] = useState(null); // "＋1" / "−1"
  const prev = useRef(st.visitCount);
  useEffect(() => {
    if (st.visitCount !== prev.current) {
      setPop(st.visitCount > prev.current ? "＋1" : "−1");
      prev.current = st.visitCount;
      const t = setTimeout(() => setPop(null), 700);
      return () => clearTimeout(t);
    }
  }, [st.visitCount]);
  const up = pop === "＋1";
  return (
    <div
      onClick={onEdit ? () => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } onEdit(st); } : undefined}
      style={{ background: C.paperCard, border: `1px solid ${recorded ? C.signal : C.line}`, borderRadius: 14, padding: "12px 14px", cursor: onEdit ? "pointer" : "default" }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        {rank != null && <div style={{ fontFamily: MONO, fontSize: 12, color: C.muted, fontWeight: 700, minWidth: 22 }}>#{rank}</div>}
        <div style={{ fontFamily: SANS, fontSize: 18, fontWeight: 800, color: C.ink }}>{st.name}</div>
        <div style={{ fontFamily: MONO, fontSize: 11, color: C.muted }}>{st.area}</div>
        {onEdit && <div style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 12, color: C.signal, fontWeight: 700 }}>編集 ›</div>}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 4, position: "relative" }}>
        <span style={{ fontFamily: MONO, fontSize: 12, color: C.muted }}>行った回数：</span>
        <span key={st.visitCount} className={pop ? "countpop" : ""} style={{ fontFamily: MONO, fontSize: 22, fontWeight: 800, color: C.signal, fontVariantNumeric: "tabular-nums", minWidth: 20, textAlign: "center", display: "inline-block" }}>
          {st.visitCount}
        </span>
        <span style={{ fontFamily: MONO, fontSize: 12, color: C.muted }}>回</span>
        {pop && (
          <span className="floatpop" style={{ position: "absolute", left: 70, top: -8, fontFamily: MONO, fontSize: 16, fontWeight: 800, color: up ? C.signalBright : C.danger, pointerEvents: "none" }}>
            {pop}
          </span>
        )}
        {st.lastVisit && <span style={{ fontFamily: MONO, fontSize: 11, color: C.muted, marginLeft: 6 }}>（最終 {st.lastVisit}）</span>}
      </div>
      {editable && recorded && (
        <div style={{ fontFamily: SANS, fontSize: 11.5, color: C.signal, fontWeight: 700, marginTop: 6 }}>
          先ほどのココイクで＋1済み（重複登録を防止中）
        </div>
      )}
      {editable && (
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <SmallBtn onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.plus(); } onAdd(st); }} disabled={recorded}>＋1</SmallBtn>
          <SmallBtn danger onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.minus(); } onRemove(st); }} disabled={st.visitCount <= 0}>−1</SmallBtn>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   レイアウト部品
   ============================================================ */
function Shell({ children, hasBar, noMotion }) {
  return (
    <div className={noMotion ? "nomotion" : undefined} style={{
      minHeight: "100vh", background: C.paper,
      padding: hasBar ? "22px 16px calc(96px + env(safe-area-inset-bottom, 0px))" : "22px 16px 48px",
    }}>
      <div style={{ maxWidth: 440, margin: "0 auto" }}>{children}</div>
    </div>
  );
}
/* 「この候補を友だちに送る」ボタン。画像が一番伝わるので画像を主役にし、
   画像が送れない相手のために文字でも送れるようにする。 */
function ShareRow({ n, onImage, onText }) {
  if (!n) return null;
  const base = {
    borderRadius: 11, padding: "10px 12px", cursor: "pointer",
    fontFamily: SANS, fontSize: 13.5, fontWeight: 800, whiteSpace: "nowrap",
  };
  const tap = () => { if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } };
  return (
    <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
      <button onClick={() => { tap(); onImage(); }}
        style={{ ...base, flex: 1, minWidth: 0, background: C.paperCard, border: `1.5px solid ${C.signal}`, color: C.signalDim, overflow: "hidden", textOverflow: "ellipsis" }}>
        🖼 この{n}件を画像で送る
      </button>
      <button onClick={() => { tap(); onText(); }}
        style={{ ...base, flex: "0 0 auto", background: C.paperCard, border: `1.5px solid ${C.line}`, color: C.inkSoft }}>
        ✉️ 文字で
      </button>
    </div>
  );
}

function Row({ children }) {
  return <div style={{ display: "flex", flexWrap: "wrap", gap: 9, marginBottom: 18 }}>{children}</div>;
}
function Fade({ children }) {
  return <div className="fade">{children}</div>;
}
function StepHead({ n, title, sub }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span style={{ fontFamily: MONO, fontSize: 13, color: C.signal, fontWeight: 700, letterSpacing: 2 }}>STEP {n}</span>
      </div>
      <h2 style={{ fontFamily: SANS, fontSize: 26, fontWeight: 900, color: C.ink, margin: "4px 0 4px" }}>{title}</h2>
      {sub && <p style={{ fontFamily: SANS, fontSize: 14, color: C.inkSoft, margin: 0 }}>{sub}</p>}
    </div>
  );
}
function SoundToggle() {
  const [on, setOn] = useState(typeof window !== "undefined" && window.Sfx ? window.Sfx.enabled : true);
  return (
    <button
      aria-label={on ? "音オン" : "音オフ"}
      onClick={() => {
        if (typeof window !== "undefined" && window.Sfx) {
          window.Sfx.unlock();
          const v = window.Sfx.toggle();
          setOn(v);
          if (v) window.Sfx.tap();
        } else { setOn(!on); }
      }}
      style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, lineHeight: 1, padding: "4px 4px" }}
    >
      {on ? "🔊" : "🔇"}
    </button>
  );
}
const miniLink = {
  background: "none", border: `1px solid ${C.line}`, borderRadius: 999, padding: "7px 14px",
  fontFamily: SANS, fontSize: 13, color: C.inkSoft, cursor: "pointer", fontWeight: 600,
};

/* ホームアイコン（常時表示） */
function HomeIconBtn({ onClick }) {
  return (
    <button
      aria-label="ホームへ"
      onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } onClick(); }}
      style={{
        width: 40, height: 40, borderRadius: 12, border: `1.5px solid ${C.line}`,
        background: C.paperCard, cursor: "pointer", display: "flex", alignItems: "center",
        justifyContent: "center", padding: 0,
      }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.signal} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 11.5 12 4l9 7.5" /><path d="M5 10v9h5v-5h4v5h5v-9" />
      </svg>
    </button>
  );
}

/* シェアアイコン（アプリを共有） */
function ShareIconBtn({ onClick }) {
  return (
    <button
      aria-label="アプリをシェア"
      onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } onClick(); }}
      style={{
        width: 40, height: 40, borderRadius: 12, border: `1.5px solid ${C.line}`,
        background: C.paperCard, cursor: "pointer", display: "flex", alignItems: "center",
        justifyContent: "center", padding: 0,
      }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.signal} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="5" r="2.6" /><circle cx="6" cy="12" r="2.6" /><circle cx="18" cy="19" r="2.6" />
        <path d="M8.3 10.7 15.7 6.3" /><path d="M8.3 13.3 15.7 17.7" />
      </svg>
    </button>
  );
}

/* 隠しURL：#stats で集計画面を開く（変更したい場合はこの文字列を差し替え） */
const STATS_HASH = "stats";

/* パンくずリスト（途中の項目をタップでその画面へ戻れる） */
const CRUMBS = {
  home: [["ホーム", "home"]],
  askbase: [["ホーム", "home"], ["出発駅", "askbase"]],
  step1: [["ホーム", "home"], ["条件", "step1"]],
  listall: [["ホーム", "home"], ["条件", "step1"], ["全件", "listall"]],
  custom: [["ホーム", "home"], ["駅を選ぶ", "custom"]],
  pick10: [["ホーム", "home"], ["条件", "step1"], ["候補", "pick10"]],
  reveal: [["ホーム", "home"], ["条件", "step1"], ["候補", "pick10"], ["結果", "final"]],
  final: [["ホーム", "home"], ["条件", "step1"], ["候補", "pick10"], ["結果", "final"]],
  manage: [["ホーム", "home"], ["ココイッタ", "manage"]],
  stats: [["ホーム", "home"], ["統計", "stats"]],
};
// 「1件に絞る」画面に入ってきたルート別のパンくず。出どころへ戻せるようにする。
const PICK_CRUMBS = {
  random: [["ホーム", "home"], ["条件", "step1"], ["候補", "pick10"]],
  list: [["ホーム", "home"], ["条件", "step1"], ["全件", "listall"], ["候補", "pick10"]],
  custom: [["ホーム", "home"], ["駅を選ぶ", "custom"], ["候補", "pick10"]],
};
// 「もどる」の行き先。パンくずの1つ手前と同じ考え方。
const BACK_TO = {
  askbase: "home",
  step1: "home",
  listall: "step1",
  custom: "home",
  pick10: "step1",
  final: "pick10",
  manage: "home",
  stats: "home",
};
// 「1件に絞る」画面からの戻り先は、入ってきたルートによって変わる。
const PICK_BACK = { random: "step1", list: "listall", custom: "custom" };

/* 画面下に固定する操作バー。
   ・左が「もどる」。1つ前の状態へ。今までは画面を最後まで
     スクロールしないと戻れず、迷子になる人が多かった。
   ・右が「次に進む」。こちらも下までスクロールしないと押せなかった。
   この2つを常に見える位置に置く。抽選中とホームでは出さない。 */
function ActionBar({ backTo, backLabel, onBack, subLabel, onSub, ctaLabel, ctaDisabled, onCta, ctaKind }) {
  if (!backTo && !ctaLabel) return null;
  const tap = () => { if (typeof window !== "undefined" && window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } };
  const styles = { primary: { bg: C.signal, sh: C.signalDim }, dark: { bg: C.ink, sh: "#0d1826" } }[ctaKind || "primary"];
  return (
    <div style={{
      position: "fixed", left: 0, right: 0, zIndex: 44,
      bottom: 0, padding: "10px 16px calc(10px + env(safe-area-inset-bottom, 0px))",
      background: "rgba(240,237,228,.92)", backdropFilter: "blur(8px)",
      borderTop: `1px solid ${C.line}`,
      display: "flex", alignItems: "center", gap: 10,
    }}>
      <div className="actionbar" style={{ maxWidth: 440, margin: "0 auto", width: "100%", display: "flex", alignItems: "center", gap: 10 }}>
        {backTo && (
          <button
            onClick={() => { tap(); onBack(backTo); }} aria-label={backLabel}
            style={{
              flex: "0 0 auto", display: "flex", alignItems: "center", gap: 5,
              background: C.paperCard, color: C.ink, border: `1.5px solid ${C.line}`,
              borderRadius: 12, padding: subLabel ? "13px 12px 13px 10px" : "13px 15px 13px 12px", cursor: "pointer",
              fontFamily: SANS, fontSize: subLabel ? 13.5 : 15, fontWeight: 700, whiteSpace: "nowrap",
            }}
          ><span style={{ fontSize: 17, lineHeight: 1 }}>←</span>{backLabel}</button>
        )}
        {subLabel && (
          <button
            onClick={() => { tap(); onSub(); }}
            style={{
              flex: "0 0 auto", background: C.paperCard, color: C.ink,
              border: `1.5px solid ${C.line}`, borderRadius: 12,
              padding: "13px 11px", cursor: "pointer",
              fontFamily: SANS, fontSize: 13.5, fontWeight: 700, whiteSpace: "nowrap",
            }}
          >{subLabel}</button>
        )}
        {ctaLabel && (
          <button
            onClick={() => { if (ctaDisabled) return; tap(); onCta(); }} disabled={ctaDisabled}
            style={{
              flex: 1, minWidth: 0, padding: "14px 10px", borderRadius: 12,
              background: styles.bg, color: "#fff", border: "none",
              cursor: ctaDisabled ? "not-allowed" : "pointer", opacity: ctaDisabled ? 0.45 : 1,
              fontFamily: SANS, fontSize: 16, fontWeight: 700,
              boxShadow: ctaDisabled ? "none" : `0 3px 0 ${styles.sh}`,
              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}
          >{ctaLabel}</button>
        )}
      </div>
    </div>
  );
}

function Breadcrumb({ screen, onNav, fromShare, pickSource }) {
  // 共有結果を見ている人には、共有者の「条件」「候補」を見せない（ホーム › 結果 のみ）
  const items = (fromShare && (screen === "final" || screen === "reveal"))
    ? [["ホーム", "home"], ["結果", "final"]]
    : (screen === "pick10" ? (PICK_CRUMBS[pickSource] || CRUMBS.pick10)
      : screen === "final" || screen === "reveal"
        ? [...(PICK_CRUMBS[pickSource] || CRUMBS.pick10), ["結果", "final"]]
        : (CRUMBS[screen] || [["ホーム", "home"]]));
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, marginTop: 10, fontFamily: MONO, fontSize: 11.5 }}>
      {items.map(([label, target], i) => {
        const last = i === items.length - 1;
        return (
          <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            {i > 0 && <span style={{ color: C.muted }}>›</span>}
            {last ? (
              <span style={{ color: C.ink, fontWeight: 800 }}>{label}</span>
            ) : (
              <button
                onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } onNav(target); }}
                style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: MONO, fontSize: 11.5, color: C.signal, fontWeight: 700, textDecoration: "underline", textUnderlineOffset: 2 }}
              >{label}</button>
            )}
          </span>
        );
      })}
    </div>
  );
}

/* メニュー項目（アイコン・タイトル・1文説明） */
function MenuItem({ icon, title, desc, onClick }) {
  return (
    <button
      onClick={() => { if (window.Sfx) { window.Sfx.unlock(); window.Sfx.tap(); } onClick(); }}
      style={{
        width: "100%", textAlign: "left", background: C.paperCard, border: `1px solid ${C.line}`,
        borderRadius: 14, padding: "14px 16px", cursor: "pointer", display: "flex", gap: 12, alignItems: "center",
      }}
    >
      <span style={{ fontSize: 24, lineHeight: 1, flex: "0 0 auto" }}>{icon}</span>
      <span style={{ flex: 1 }}>
        <span style={{ display: "block", fontFamily: SANS, fontSize: 16, fontWeight: 800, color: C.ink }}>{title}</span>
        <span style={{ display: "block", fontFamily: SANS, fontSize: 12.5, color: C.inkSoft, marginTop: 2 }}>{desc}</span>
      </span>
      <span style={{ fontFamily: MONO, fontSize: 16, color: C.muted }}>›</span>
    </button>
  );
}

/* ============================================================
   駅管理
   ============================================================ */
/* 「駅を選んで決める」モードの駅えらび。
   条件で絞らず全1515駅から探せる。すでに選んだ駅は押すと外れる。 */
function CustomPicker({ stations, selectedIds, onToggle }) {
  const [q, setQ] = useState("");
  const matches = useMemo(() => {
    const query = q.trim();
    if (!query) return [];
    return stations.filter((s) => s.name.includes(query) || (s.dateFeature || "").includes(query)).slice(0, 12);
  }, [stations, q]);
  return (
    <div>
      <FieldLabel eyebrow="SEARCH" title="駅をさがして足す" />
      <input value={q} onChange={(e) => setQ(e.target.value)}
        placeholder="駅名や特徴でさがす（例：吉祥寺、水族館）"
        style={{ width: "100%", boxSizing: "border-box", padding: "11px 13px", borderRadius: 10, border: `1.5px solid ${C.line}`, background: "#fff", fontFamily: SANS, fontSize: 16, color: C.ink }} />
      <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
        {matches.map((s) => {
          const on = selectedIds.includes(s.id);
          return (
            <button key={s.id}
              onClick={() => { if (window.Sfx) { window.Sfx.unlock(); if (on) window.Sfx.minus(); else window.Sfx.plus(); } onToggle(s.id); }}
              style={{
                textAlign: "left", background: on ? C.signal : "#fff",
                border: `1.5px solid ${on ? C.signal : C.line}`, borderRadius: 10,
                padding: "10px 12px", cursor: "pointer", fontFamily: SANS, fontSize: 15,
                color: on ? "#fff" : C.ink, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8,
              }}>
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {s.name}
                <span style={{ color: on ? "rgba(255,255,255,.7)" : C.muted, fontFamily: MONO, fontSize: 12, marginLeft: 6 }}>{s.area}</span>
              </span>
              <span style={{ flex: "0 0 auto", fontFamily: SANS, fontSize: 13, fontWeight: 800 }}>{on ? "えらんだ ✓" : "＋ 足す"}</span>
            </button>
          );
        })}
        {q.trim() && matches.length === 0 && (
          <div style={{ fontFamily: SANS, fontSize: 13, color: C.muted, padding: "6px 2px" }}>見つかりません</div>
        )}
      </div>
    </div>
  );
}

function BasePicker({ stations, baseId, onPick, index, alwaysOpen }) {
  const cur = stations.find((s) => s.id === baseId);
  const [open, setOpen] = useState(!baseId); // 未選択なら最初から検索を開く
  const [q, setQ] = useState("");
  const matches = useMemo(() => {
    const query = q.trim();
    if (!query) return [];
    return stations.filter((s) => s.name.includes(query)).slice(0, 8);
  }, [stations, q]);
  if (!open && !alwaysOpen) {
    return (
      <button onClick={() => setOpen(true)} style={{
        width: "100%", textAlign: "left", background: C.paperCard, border: `1.5px solid ${cur ? C.line : C.signal}`,
        borderRadius: 12, padding: "12px 14px", cursor: "pointer", fontFamily: SANS,
        display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8,
      }}>
        <span style={{ fontSize: 16, fontWeight: 700, color: cur ? C.ink : C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {index != null && <span style={{ fontFamily: MONO, fontSize: 12, color: C.signal, marginRight: 6 }}>{index}.</span>}
          {cur ? cur.name : "駅を選ぶ"}
        </span>
        <span style={{ fontFamily: MONO, fontSize: 12, color: C.signal, fontWeight: 700, flex: "0 0 auto" }}>{cur ? "変更" : "選ぶ"}</span>
      </button>
    );
  }
  return (
    <div style={{ background: C.paperCard, border: `1.5px solid ${C.signal}`, borderRadius: 12, padding: 12 }}>
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="出発駅をさがす（例：横浜）"
        style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${C.line}`, background: "#fff", fontFamily: SANS, fontSize: 16, color: C.ink }} />
      <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
        {matches.map((s) => (
          <button key={s.id} onClick={() => { onPick(s.id); setOpen(false); setQ(""); }}
            style={{ textAlign: "left", background: "#fff", border: `1px solid ${C.line}`, borderRadius: 8, padding: "9px 12px", cursor: "pointer", fontFamily: SANS, fontSize: 15, color: C.ink }}>
            {s.name} <span style={{ color: C.muted, fontFamily: MONO, fontSize: 12 }}>{s.area}</span>
          </button>
        ))}
        {q.trim() && matches.length === 0 && (
          <div style={{ fontFamily: SANS, fontSize: 13, color: C.muted, padding: "6px 2px" }}>見つかりません</div>
        )}
      </div>
      {!alwaysOpen && (
        <button onClick={() => { setOpen(false); setQ(""); }} style={{ marginTop: 8, background: "none", border: "none", color: C.muted, fontFamily: SANS, fontSize: 13, cursor: "pointer" }}>閉じる</button>
      )}
    </div>
  );
}

function Manage({ stations, onChange, chosenHistory, lastRecordedId, onClearRecorded,
                 accountId, requireAccount, onOpenAuth, onSignOut }) {
  const [regOpen, setRegOpen] = useState(false); // 登録モーダルの開閉
  const [regQ, setRegQ] = useState("");         // 登録モーダルの検索
  const [q, setQ] = useState("");               // 一覧内の検索
  const [area, setArea] = useState("all");      // フィルタ（エリア）
  const [sort, setSort] = useState("count");    // 並び替え
  const today = new Date().toISOString().slice(0, 10);

  // ＋1：ローカル即時更新＋Supabaseへ1レコード追加
  const addOne = (st) => requireAccount(() => addOneNow(st));
  const addOneNow = async (st) => {
    onChange((cur) => cur.map((x) => (x.id === st.id
      ? { ...x, visited: true, visitCount: (x.visitCount || 0) + 1, lastVisit: today } : x)));
    const SH = typeof window !== "undefined" ? window.SupaHistory : null;
    if (SH) { try { if (await SH.ready()) await SH.addVisit(st.id); } catch (e) { /* ローカルのみ */ } }
  };
  // −1：ローカルを1減らし、Supabaseの最新1件を削除
  const removeOne = async (st) => {
    onChange((cur) => cur.map((x) => {
      if (x.id !== st.id) return x;
      const n = Math.max(0, (x.visitCount || 0) - 1);
      return { ...x, visitCount: n, visited: n > 0, lastVisit: n > 0 ? x.lastVisit : null };
    }));
    if (lastRecordedId === st.id && onClearRecorded) onClearRecorded(); // 取り消したら重複ガード解除
    const SH = typeof window !== "undefined" ? window.SupaHistory : null;
    if (SH) { try { if (await SH.ready()) await SH.removeOneVisit(st.id); } catch (e) { /* ローカルのみ */ } }
  };

  // 登録モーダルの候補：検索文字があれば全駅から、無ければ「直前に選ばれた駅（履歴すべて）」
  const regResults = useMemo(() => {
    const query = regQ.trim();
    if (query) return stations.filter((s) => s.name.includes(query)).slice(0, 60);
    const hist = chosenHistory || [];
    return hist.map((c) => stations.find((s) => s.id === c.id) || c);
  }, [stations, regQ, chosenHistory]);

  // ココイッタ一覧（行った駅）：検索・フィルタ・ソート
  const visitedList = useMemo(() => {
    let arr = stations.filter((s) => s.visited);
    const query = q.trim();
    if (query) arr = arr.filter((s) => s.name.includes(query));
    if (area !== "all") arr = arr.filter((s) => s.area === area);
    arr = arr.slice();
    if (sort === "count") arr.sort((a, b) => b.visitCount - a.visitCount || (a.name < b.name ? -1 : 1));
    else if (sort === "recent") arr.sort((a, b) => String(b.lastVisit || "").localeCompare(String(a.lastVisit || "")));
    else arr.sort((a, b) => (a.name < b.name ? -1 : 1));
    return arr.slice(0, 300);
  }, [stations, q, area, sort]);

  const inputStyle = { width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 12, border: `1.5px solid ${C.line}`, background: "#fff", fontFamily: SANS, fontSize: 16, color: C.ink };

  // 登録・編集モーダルを開く（query を渡すとその駅を検索した状態で開く）
  const openReg = (query = "") => { setRegOpen(true); setRegQ(query); };

  return (
    <Fade key="manage">
      <StepHead n="—" title="ココイッタ（行った場所の記録）" sub="実際に行った場所がたまっていきます。回数が多い順にならび、一覧をタップすると回数を編集できます。" />

      <AccountNotice accountId={accountId} onOpen={onOpenAuth} onSignOut={onSignOut} />

      {/* ココイッタ登録ボタン → 駅を検索する状態でモーダルを開く */}
      <Btn kind="primary" onClick={() => openReg("")}>
        ＋ ココイッタを登録
      </Btn>

      {/* 登録モーダル：画面いっぱい。ここでだけ ＋1/−1 ができる。
          画面の入れ物(.fade)の中に置くと、アニメーションの影響でその要素が
          position:fixed の基準になり、画面いっぱいに広がらず下部バーにも
          隠れてしまう。body 直下に出して確実に最前面にする。 */}
      {regOpen && ReactDOM.createPortal((
        <div style={{ position: "fixed", inset: 0, background: C.paper, zIndex: 60, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 16px 12px", borderBottom: `1px solid ${C.line}` }}>
            <div style={{ fontFamily: SANS, fontSize: 19, fontWeight: 800, color: C.ink }}>ココイッタを登録・編集</div>
            <button onClick={() => setRegOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: SANS, fontSize: 15, fontWeight: 700, color: C.muted }}>とじる ✕</button>
          </div>
          <div style={{ padding: "12px 16px 6px" }}>
            <input autoFocus value={regQ} onChange={(e) => setRegQ(e.target.value)} placeholder="駅名でさがす（例：横浜）" style={inputStyle} />
            <div style={{ fontFamily: MONO, fontSize: 12, color: C.muted, margin: "10px 2px 2px" }}>
              {regQ.trim() ? `「${regQ.trim()}」の検索結果（＋1／−1で回数を調整）` : (regResults.length ? "直前に選ばれた駅（新しい順）" : "駅名で検索するか、まず「ドコイク？」で駅を決めると、ここに出ます")}
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto", WebkitOverflowScrolling: "touch", padding: "8px 16px 28px" }}>
            <div style={{ display: "grid", gap: 10 }}>
              {regResults.length === 0 && (
                <p style={{ fontFamily: SANS, fontSize: 13.5, color: C.inkSoft, textAlign: "center", padding: "16px 6px" }}>
                  {regQ.trim() ? "見つかりませんでした。" : "直前に選ばれた駅はありません。"}
                </p>
              )}
              {regResults.map((st) => (
                <VisitRow key={st.id} st={st} onAdd={addOne} onRemove={removeOne} recorded={lastRecordedId === st.id} editable />
              ))}
            </div>
          </div>
        </div>
      ), document.body)}

      <div style={{ height: 18 }} />

      {/* 一覧（閲覧専用）：検索・エリアフィルタ・並び替え。増減は登録から */}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="記録した駅から検索" style={inputStyle} />
      <div style={{ height: 12 }} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <Chip active={area === "all"} onClick={() => setArea("all")}>すべて</Chip>
        <Chip active={area === "東京"} onClick={() => setArea("東京")}>東京</Chip>
        <Chip active={area === "神奈川"} onClick={() => setArea("神奈川")}>神奈川</Chip>
        <Chip active={area === "埼玉"} onClick={() => setArea("埼玉")}>埼玉</Chip>
        <Chip active={area === "千葉"} onClick={() => setArea("千葉")}>千葉</Chip>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        <Chip active={sort === "count"} onClick={() => setSort("count")}>回数が多い順</Chip>
        <Chip active={sort === "recent"} onClick={() => setSort("recent")}>最近行った順</Chip>
        <Chip active={sort === "name"} onClick={() => setSort("name")}>駅名順</Chip>
      </div>

      <div style={{ display: "grid", gap: 10 }}>
        {visitedList.length === 0 && (
          <p style={{ fontFamily: SANS, fontSize: 14, color: C.inkSoft, textAlign: "center", padding: "20px 6px", lineHeight: 1.6 }}>
            まだ記録がありません。「＋ ココイッタを登録」か、結果画面の「ココイク」で記録できます。
          </p>
        )}
        {visitedList.map((st, i) => (
          <VisitRow key={st.id} st={st} rank={sort === "count" ? i + 1 : null} onEdit={(s) => openReg(s.name)} />
        ))}
      </div>
    </Fade>
  );
}
function SmallBtn({ children, onClick, danger, disabled }) {
  return (
    <button onClick={onClick} disabled={disabled} style={{
      flex: 1, padding: "9px", borderRadius: 10, cursor: disabled ? "not-allowed" : "pointer",
      border: `1px solid ${danger ? C.danger : C.line}`, background: danger ? "rgba(192,85,62,.06)" : C.paper,
      color: danger ? C.danger : C.ink, fontFamily: SANS, fontSize: 13, fontWeight: 700,
      opacity: disabled ? 0.4 : 1,
    }}>{children}</button>
  );
}
function TextField({ label, value, onChange, type = "text" }) {
  return (
    <label style={{ display: "block", marginBottom: 10 }}>
      <span style={{ fontFamily: SANS, fontSize: 13, color: C.inkSoft, fontWeight: 600 }}>{label}</span>
      <input
        type={type} value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: "100%", boxSizing: "border-box", marginTop: 5, padding: "11px 12px", borderRadius: 10,
          border: `1.5px solid ${C.line}`, background: "#fff", fontFamily: SANS, fontSize: 16, color: C.ink,
        }}
      />
    </label>
  );
}
// zIndex は「ココイッタ登録」の全画面モーダル(60)より上にする。
// 下にすると、登録画面から＋1したときのログイン用シートが裏に隠れ、
// 押しても何も起きないように見える。
const modalWrap = {
  position: "fixed", inset: 0, background: "rgba(23,38,58,.5)", display: "flex",
  alignItems: "flex-end", justifyContent: "center", zIndex: 70, padding: 12,
};
const modalCard = {
  background: C.paper, borderRadius: 20, padding: 20, width: "100%", maxWidth: 440,
  maxHeight: "88vh", overflowY: "auto", boxShadow: "0 -10px 40px rgba(0,0,0,.25)",
};

// デプロイごとに変わる番号。ブラウザが古いファイルを使い回さないよう、
// 取得URLに付ける。index.html に GitHub Actions が埋め込む。
// ホーム画面に追加したアプリは独自のキャッシュを持っていて、
// 付けないと更新しても古いまま動き続けることがある。
const BUILD_Q = (typeof window !== "undefined" && window.__BUILD__) ? ("?v=" + window.__BUILD__) : "";

/* エントリポイント：外部 JSON を読み込んでから描画 */
async function boot() {
  try {
    const [stationsData, routeData] = await Promise.all([
      fetch("data/stations.json" + BUILD_Q).then((r) => r.json()),
      fetch("data/routing.json" + BUILD_Q).then((r) => r.json()),
    ]);
    // 経路探索しやすい形に展開する（駅 → [[相手, 分, 路線], ...]）
    // 区間は「駅のペア × 系統」ごとに時間を持つ（快速の速い時間を各駅停車から
    // 使えてしまわないように、同じペアでも系統ごとに別の区間にしてある）
    const G = {};
    for (const [u, v, w, L] of routeData.edges) {
      (G[u] || (G[u] = [])).push([v, w, L]);
      (G[v] || (G[v] = [])).push([u, w, L]);
    }
    ROUTE = { transferMinutes: routeData.transferMinutes, lines: routeData.lines,
              source: routeData.source, G, SL: routeData.stationLines };
    DEFAULT_STATIONS = stationsData.map((s) => ({
      id: s.id,
      name: s.name,
      area: s.area,
      pr: s.searchPriority,
      dateFeature: s.dateFeature,
      scores: s.scores,
      hotpepperUrl: (s.hotpepperUrl && String(s.hotpepperUrl).indexOf("http") === 0) ? s.hotpepperUrl : "https://www.hotpepper.jp",
      visited: false,
      lastVisit: null,
      visitCount: 0,
    }));
  } catch (e) {
    document.getElementById("root").textContent =
      "データの読み込みに失敗しました（data/stations.json / data/routing.json）。";
    throw e;
  }
  ReactDOM.createRoot(document.getElementById("root")).render(
    React.createElement(React.StrictMode, null, React.createElement(App))
  );
}
boot();
