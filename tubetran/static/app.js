const $ = (id) => document.getElementById(id);
let player, segs = [], current = -1, mode = "both", videoId = null, runId = 0, partialShown = false;
let lastJob = null;

// 載入 YouTube IFrame API
const tag = document.createElement("script");
tag.src = "https://www.youtube.com/iframe_api";
document.head.appendChild(tag);
const apiReady = new Promise((r) => (window.onYouTubeIframeAPIReady = r));

// 狀態列：src 可以是字串，或「回傳字串的函式」（切換語系時會重新呼叫以重新翻譯）
let statusSrc = "", statusErr = false;
function renderStatus() {
  $("status").textContent = typeof statusSrc === "function" ? statusSrc() : statusSrc;
  $("status").className = statusErr ? "err" : "";
}
function setStatus(src, err = false) { statusSrc = src; statusErr = err; renderStatus(); }

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const viaLabel = (v) => ({ manual: t("via_manual"), auto: t("via_auto"), whisper: t("via_whisper") }[v] || "");
const stageLabel = (s) => (I18N["zh-TW"]["stage_" + s] ? t("stage_" + s) : s);

// ── 捲軸寬度 ──
// 捲動區出現捲軸時，內容區會變窄；窄螢幕時頂欄的網址列要和內容區（播放區）的右緣對齊，所以把捲軸寬度量出來
// 放在 CSS 變數 --sbw（沒有捲軸或是覆蓋式捲軸就是 0）。內容區的寬度會隨捲軸出現／消失而變，ResizeObserver 會通知。
{
  const ps = document.querySelector(".page-scroll");
  const syncScrollbarWidth = () =>
    document.documentElement.style.setProperty("--sbw", `${ps.offsetWidth - ps.clientWidth}px`);
  syncScrollbarWidth();
  if (window.ResizeObserver) new ResizeObserver(syncScrollbarWidth).observe(ps);
}

// ── 網址列右緣對齊播放器右緣（寬版面）──
// 寬版面時頂欄的網址列靠右，右緣要和下方播放器（.col-main）的右緣在同一條線上。播放器的位置會隨視窗寬度、
// 內容區 1500px 的上限與捲軸變動，純 CSS 算不出來，所以量出來：先把網址列的右邊距歸零量出它能延伸到的右緣，
// 再補上「到播放器右緣」差的那一段。窄版面（網址列換到第二行）由 CSS 的 --sbw 處理，這裡把行內樣式清掉。
{
  const form = $("form"), main = document.querySelector(".col-main");
  const wide = matchMedia("(min-width: 961px)");
  // 「…」設定鈕：右緣對齊右側影片清單（.col-side）的右緣。窄版面（單欄）時 .col-side 就是整個內容區，同樣適用
  const side = document.querySelector(".col-side"), ctrls = document.querySelector(".hdr-ctrls");
  const alignCtrls = () => {
    ctrls.style.marginRight = "0px";
    const gap = ctrls.getBoundingClientRect().right - side.getBoundingClientRect().right;
    ctrls.style.marginRight = gap > 0 ? `${gap}px` : "";
  };
  const alignForm = () => {
    form.style.marginRight = "";
    // macOS 透明標題列：頁首左內距取「紅黃綠按鈕的讓位」與「播放器左緣」較大者（--main-left，見 style.css 的 .mac-unified .topbar），
    // 視窗夠寬時網址列左緣對齊播放器；不夠寬就保留讓位，不會蓋到紅黃綠按鈕
    document.documentElement.style.setProperty("--main-left", `${main.getBoundingClientRect().left}px`);
    alignCtrls(); // 要先排好設定鈕，網址列才能依它量出右緣
    if (!wide.matches) return;
    form.style.marginRight = "0px";
    const gap = form.getBoundingClientRect().right - main.getBoundingClientRect().right;
    form.style.marginRight = gap > 0 ? `${gap}px` : "";
  };
  alignForm();
  wide.addEventListener("change", alignForm);
  if (window.ResizeObserver) {
    new ResizeObserver(alignForm).observe(document.querySelector(".page-scroll"));
    new ResizeObserver(alignForm).observe(document.querySelector(".topbar"));
  }
  // 桌面版載入後才加上 custom-chrome（視窗按鈕出現、右內距改變）或最大化：頂欄大小不變，ResizeObserver 不會通知
  new MutationObserver(alignForm).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("load", alignForm);
}

// ── 主題 ──
// 三種模式：auto（預設，跟隨系統）／light／dark。auto 時不設定 data-theme，交給 CSS 的 prefers-color-scheme
const root = document.documentElement;
const darkMQ = matchMedia("(prefers-color-scheme: dark)");
function getTheme() {
  try { const v = localStorage.getItem("theme"); return v === "light" || v === "dark" ? v : "auto"; }
  catch (_) { return "auto"; }
}
// 分頁圖示（icon）依「實際生效的主題」切換淺色／深色版
function updateFavicon() {
  const th = getTheme(), dark = th === "dark" || (th === "auto" && darkMQ.matches);
  $("favicon").href = `/static/logo/${dark ? "tubetran-dark-icon.svg" : "tubetran-light-icon.svg"}`;
}
function setTheme(v) {
  if (v === "auto") root.removeAttribute("data-theme"); else root.dataset.theme = v;
  try { v === "auto" ? localStorage.removeItem("theme") : localStorage.setItem("theme", v); } catch (_) {}
  updateFavicon();
  paintCtrls();
}
darkMQ.addEventListener("change", updateFavicon);

// 設定面板「介面」頁次的分段選擇鈕：依目前的主題與語系標示選中的項目
function paintCtrls() {
  for (const [id, cur] of [["seg-theme", getTheme()], ["seg-lang", getLangPref()]])
    for (const b of $(id).querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.v === cur));
}
$("seg-theme").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) setTheme(b.dataset.v);
});

// ── 語系 ──
// auto（預設）跟隨瀏覽器語言：中文 → 繁體中文，其他 → English。切換時一併替換對應語系的標誌圖（由 CSS 依 data-lang 處理）
function onLangChange() {
  applyStaticI18n();
  paintCtrls();
  paintMode();
  renderStatus();
  if (segs.length) renderList();
  libKey = ""; // 強制重畫影片庫，讓文字換成新語系
  renderLibrary();
  if (lastJob && !$("progress").hidden) showProgress(lastJob);
  window.repaintSource?.();
  window.repaintSettings?.();
  window.repaintDesktop?.();
  window.glossaryLang?.();
}
$("seg-lang").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.dataset.v === getLangPref()) return;
  setLangPref(b.dataset.v);
  onLangChange();
});

// ── 字幕顯示 ──
// 翻譯進行中時，尚未翻好的句子沒有 trans：先顯示原文，譯文處標示「翻譯中…」
// m：顯示模式。「無」（練聽力）只影響影片上的字幕；下方的字幕清單照樣顯示雙語，方便事後對照
const listMode = () => (mode === "none" ? "both" : mode);
// i：字幕清單裡的第幾則（>= 0 時，搜尋命中的地方會標示出來；影片上的字幕不標）
function lines(s, m = listMode(), i = -1) {
  const h = (f, text) => (i >= 0 ? searchHtml(i, f, text) : esc(text));
  const o = `<div>${h("o", s.text)}</div>`;
  const has = s.trans != null;
  if (has && s.trans === s.text && m === "both") return o; // 原文本來就是繁體中文（不需翻譯）：雙語模式不重複顯示同一句
  const tr = has ? `<div class="t">${h("t", s.trans)}</div>` : `<div class="t pending">${t("pending_tr")}</div>`;
  if (m === "none") return "";
  if (m === "orig") return o;
  if (m === "trans") return has ? tr : `<div class="pending">${h("o", s.text)}</div>`;
  return o + tr;
}

// ── 書籤 ──
// 每個書籤是 { t: 那一則字幕的開始秒數, name }，存在這支影片的快取資料夾（bookmarks.json）。以時間定位：
// 重新處理後句子會變，書籤仍對到「開始時間最接近、不晚於它」的那一句。
// 清單每一行左側有書籤圖示鈕（和工具列的書籤鈕同一個圖示；滑過才浮現，空心），按下後在該行展開名稱輸入框；
// 已有書籤的行固定顯示實心書籤圖示與名稱，可再編輯或刪除。
// 工具列的書籤鈕只在這支影片有書籤時出現，展開後列出全部書籤，點一個跳到對應的字幕。
let bookmarks = [], bmFor = null, bmEditing = -1, bmDraft = "", bmFocus = false, bmSeq = 0, bmQueue = Promise.resolve();
const BM_MAX_NAME = 40;
const BM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/></svg>';
// 複製連結鈕：兩個圖示都放著，用 .done 切換（複製成功後短暫顯示打勾）
const BM_LINK_ICON = '<svg class="i-link" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg>' +
  '<svg class="i-ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const bmNorm = (s) => s.replace(/\s+/g, " ").trim().slice(0, BM_MAX_NAME).trim();
const bmSegIndex = (b) => Math.max(0, lastStarted(b.t + 0.01));

// 第幾則字幕 → 它的書籤（兩個書籤落在同一則時，後面的為準）
function bookmarkMap() {
  const m = new Map();
  if (segs.length) for (const b of bookmarks) m.set(bmSegIndex(b), b);
  return m;
}

function rowHtml(s, i, b) {
  const label = b ? t("bm_edit", { name: b.name }) : t("bm_add");
  const btn = `<button type="button" class="bm-btn${b ? " on" : ""}" title="${esc(label)}" aria-label="${esc(label)}">${BM_ICON}</button>`;
  const tag = b ? ` <span class="bm-name">${esc(b.name)}</span>` : "";
  const edit = bmEditing === i ? `<form class="bm-edit">
      <input class="bm-input" maxlength="${BM_MAX_NAME}" autocomplete="off" value="${esc(bmDraft)}" placeholder="${esc(t("bm_ph"))}" aria-label="${esc(t("bm_ph"))}">
      <button type="submit" class="bm-ok" title="${esc(t("bm_ok"))}" aria-label="${esc(t("bm_ok"))}">✓</button>
      <button type="button" class="bm-cancel" title="${esc(t("bm_cancel"))}" aria-label="${esc(t("bm_cancel"))}">✕</button>
      ${b ? `<button type="button" class="bm-del">${esc(t("bm_del"))}</button>` : ""}
    </form>` : "";
  return `<div class="row${b ? " bm" : ""}" data-i="${i}">${btn}<small>${fmt(s.start)}${tag}</small>${edit}${lines(s, listMode(), i)}</div>`;
}

function startBookmarkEdit(i) {
  bmEditing = i; bmFocus = true;
  bmDraft = bookmarkMap().get(i)?.name || "";
  renderList();
}

function stopBookmarkEdit() {
  const had = bmEditing >= 0;
  bmEditing = -1; bmDraft = "";
  if (had) renderList();
}

// 儲存：先樂觀更新畫面，再依序送到後端（避免快速連續操作時舊結果蓋掉新結果）；失敗就改回伺服器上的版本
function setBookmarks(next) {
  const id = videoId;
  if (!id) return;
  const my = ++bmSeq;
  bookmarks = next; bmEditing = -1; bmDraft = "";
  renderBookmarks();
  bmQueue = bmQueue.then(async () => {
    try {
      const res = await fetch(`/api/library/${id}/bookmarks`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookmarks: next }),
      });
      if (!res.ok) throw new Error((await res.json()).detail);
      const saved = (await res.json()).bookmarks;
      if (id === videoId && my === bmSeq && JSON.stringify(saved) !== JSON.stringify(bookmarks)) {
        bookmarks = saved; renderBookmarks(); // 以後端整理過的結果為準（去重、截斷）
      }
    } catch (err) {
      setStatus(() => serverMsg(err.message), true);
      if (id === videoId) loadBookmarks(id);
    }
  });
}

function saveBookmark(i, raw) {
  const name = bmNorm(raw), old = bookmarkMap().get(i);
  if (!name || !segs[i]) { stopBookmarkEdit(); return; } // 沒有名稱：不加入（已有的維持原樣）
  const next = bookmarks.filter((x) => x !== old);
  next.push({ t: segs[i].start, name });
  setBookmarks(next.sort((a, b) => a.t - b.t));
}

function deleteBookmark(i) {
  const old = bookmarkMap().get(i);
  if (old) setBookmarks(bookmarks.filter((x) => x !== old)); else stopBookmarkEdit();
}

async function loadBookmarks(id) {
  try {
    const res = await fetch(`/api/library/${id}/bookmarks`);
    if (!res.ok) return;
    const data = await res.json();
    if (id !== videoId) return; // 已經換到別支影片
    bookmarks = data.bookmarks || [];
  } catch (_) { return; }
  renderBookmarks();
}

// 書籤有變動：更新工具列的書籤鈕與書籤清單，並重畫字幕清單上的標示
function renderBookmarks() {
  $("bm-wrap").hidden = $("sbm").hidden = !bookmarks.length;
  if (!bookmarks.length) { setBmOpen(false); setFsBm(false); } else {
    if (!$("bm-panel").hidden) fillBmPanel();
    if (!$("fs-bm").hidden) fillFsBm();
  }
  if (segs.length) renderList();
}

function fillBmPanel() {
  $("bm-panel").innerHTML = bookmarks.map((b, k) =>
    `<div class="bm-row"><button type="button" class="bm-item" data-k="${k}"><span class="bm-time">${fmt(b.t)}</span><span class="bm-label">${esc(b.name)}</span></button>` +
    `<button type="button" class="bm-link" data-k="${k}" title="${esc(t("bm_link"))}" aria-label="${esc(t("bm_link"))}">${BM_LINK_ICON}</button>` +
    `<button type="button" class="bm-x" data-k="${k}" title="${esc(t("bm_del"))}" aria-label="${esc(t("bm_del"))}">✕</button></div>`
  ).join("");
}

// ── 全螢幕的書籤清單（Alt+B 或最上排的書籤鈕）──
// 全螢幕時工具列看不到，所以在播放區裡另放一份清單，只能選取跳轉（刪除要回到視窗模式，避免誤刪）。
// 開啟時鍵盤焦點交給清單：↑ ↓ 選、Enter 跳轉；焦點離開 YouTube 的 iframe，所以 ↑ ↓ 不會動到 YouTube 的音量。
// 關閉：再按 Alt+B、再點書籤鈕、或選一個書籤跳轉。關閉時焦點還給播放器。視窗模式按 Alt+B 則是開關工具列的書籤清單。
// 故意不處理 Esc：Esc 是瀏覽器層直接「退出全螢幕」，網頁擋不住（試過 Keyboard Lock、退出後再接回備援全螢幕，
// 在桌面版的 WebView2 都會把全螢幕弄亂），所以 Esc 維持原本的行為：退出全螢幕（清單跟著收起）。
const inFullscreen = () => !!(document.fullscreenElement || pseudoFs);
function fillFsBm() {
  $("fs-bm").innerHTML = bookmarks.map((b, k) =>
    `<button type="button" class="fbm-item" data-k="${k}"><span class="bm-time">${fmt(b.t)}</span><span class="bm-label">${esc(b.name)}</span></button>`
  ).join("");
}
// 從網址欄送出後，要把焦點交給播放器。播放器是之後才載入／建立的（iframe 載入會把焦點弄丟），
// 所以先記著「還想要焦點」，在送出、載入完、播放器就緒、狀態改變時都再試一次；使用者點了別處就放棄。
// 用程式把焦點交給 iframe 沒有用：YouTube 的快捷鍵要焦點在播放器內部的元素上（只有使用者真的點過影片才有）。
// 所以焦點留在我們的頁面上（body），並讓 pageKeys 開啟：視窗模式也由我們用播放器 API 處理播放器快捷鍵（同全螢幕）。
// 使用者點了頁面別處（pointerdown）就恢復原樣；點影片則焦點進 iframe，由 YouTube 原生處理。
let wantPlayerFocus = false, pageKeys = false;
function tryFocusPlayer() {
  if (!wantPlayerFocus) return;
  pageKeys = true;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
}
document.addEventListener("pointerdown", () => { wantPlayerFocus = false; pageKeys = false; }, true);
function focusPlayerFrame() {
  if (inFullscreen()) { document.activeElement?.blur?.(); return; } // 全螢幕：焦點留在頁面上，由 playerKeyAction 處理播放器快捷鍵
  const frame = !slideMode && player?.getIframe?.();
  if (frame) { frame.focus(); try { frame.contentWindow.focus(); } catch (_) {} } else document.activeElement?.blur?.();
}
function setFsBm(open) {
  const panel = $("fs-bm");
  open = open && bookmarks.length > 0;
  const hadFocus = panel.contains(document.activeElement) || document.activeElement === $("sbm");
  panel.hidden = !open;
  $("stage").classList.toggle("bm-open", open);
  $("sbm").setAttribute("aria-expanded", String(open));
  if (open) {
    fillFsBm();
    const pos = player?.getCurrentTime?.() ?? 0;                       // 從「目前播放位置之前最近的書籤」開始選
    let k = 0;
    bookmarks.forEach((b, j) => { if (b.t <= pos) k = j; });
    const el = panel.children[k];
    el?.focus(); el?.scrollIntoView?.({ block: "nearest" });
  } else if (hadFocus) focusPlayerFrame();
}
function toggleBookmarkMenu() {
  if (!bookmarks.length) return;
  if (inFullscreen()) setFsBm($("fs-bm").hidden);
  else setBmOpen($("bm-panel").hidden);
}
$("sbm").addEventListener("click", () => setFsBm($("fs-bm").hidden));
$("fs-bm").addEventListener("click", (e) => {
  const item = e.target.closest(".fbm-item");
  if (item && bookmarks[+item.dataset.k]) gotoBookmark(bookmarks[+item.dataset.k]);
});
$("fs-bm").addEventListener("keydown", (e) => {
  const items = [...$("fs-bm").querySelectorAll(".fbm-item")], i = items.indexOf(document.activeElement);
  if (e.altKey || e.ctrlKey || e.metaKey || !items.length) return;
  const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
  if (to == null) return;
  e.preventDefault();
  items[to].focus();
});
document.addEventListener("fullscreenchange", () => setFsBm(false)); // 進出全螢幕：收起清單（避免留在視窗模式的畫面上）

function setBmOpen(open) {
  open = open && bookmarks.length > 0;
  $("bm-panel").hidden = !open;
  $("bm-toggle").setAttribute("aria-pressed", String(open));
  $("bm-toggle").setAttribute("aria-expanded", String(open));
  if (open) fillBmPanel();
}

// 跳到書籤對應的字幕：影片跳過去（投影片模式則換到那一張），清單展開並捲到那一行
function gotoBookmark(b) {
  if (!segs.length) return;
  const i = bmSegIndex(b);
  if (player?.seekTo) {
    if (slideMode) gotoSlide(i); else player.seekTo(segs[i].start, true);
    follow = true; // 播放位置就是書籤那一則：清單接著跟隨播放
  } else follow = false;
  if (!$("transcript").open) { searchOpening = true; $("transcript").open = true; }
  const row = document.querySelector(`#list .row[data-i="${i}"]`), box = $("list");
  if (row) {
    autoScrollUntil = Date.now() + 1500;
    box.scrollTo({ top: row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2, behavior: "smooth" });
  }
  syncFollowButton();
  setBmOpen(false);
  setFsBm(false);
}

function renderList() {
  const box = $("list"), top = box.scrollTop; // 部分字幕持續更新時，保留清單的捲動位置
  const draft = box.querySelector(".bm-input"); // 正在輸入書籤名稱時清單重畫：保留已輸入的字與焦點
  const hadFocus = !!draft && document.activeElement === draft;
  if (draft) bmDraft = draft.value;
  computeHits();
  const bm = bookmarkMap();
  box.innerHTML = segs.map((s, i) => rowHtml(s, i, bm.get(i))).join("");
  showSearchCount();
  box.scrollTop = top;
  if (bmEditing >= 0) {
    const input = box.querySelector(".bm-input");
    if (input && (bmFocus || hadFocus)) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    bmFocus = false;
  }
  const n = segs.filter((s) => s.trans != null).length;
  $("transcript-title").textContent = n < segs.length
    ? t("tx_title_partial", { n, total: segs.length }) : t("tx_title", { total: segs.length });
  current = -1;
  listCur = -1; // 清單重畫過：重新標示目前這句
  $("overlay").innerHTML = "";
  tick(); // 立刻補回目前這一句，避免更新時字幕閃一下
  if (videoId) {
    $("dl-srt").href = Source.url(`/api/subtitles/${videoId}.srt?mode=${listMode()}`);
    $("dl-vtt").href = Source.url(`/api/subtitles/${videoId}.vtt?mode=${listMode()}`);
  }
}

$("list").addEventListener("click", (e) => {
  const row = e.target.closest(".row");
  if (row && e.target.closest(".bm-btn")) { // 左側的書籤鈕：展開名稱輸入框，不跳播
    const i = +row.dataset.i;
    if (bmEditing === i) stopBookmarkEdit(); else startBookmarkEdit(i);
    return;
  }
  if (row && e.target.closest(".bm-edit")) { // 名稱輸入框裡的按鈕（確定由 submit 處理）：不跳播
    if (e.target.closest(".bm-cancel")) stopBookmarkEdit();
    else if (e.target.closest(".bm-del")) deleteBookmark(+row.dataset.i);
    return;
  }
  if (row && player && slideMode) { gotoSlide(+row.dataset.i); return; } // 投影片模式：跳到那一則，畫面停住
  if (row && player) {
    player.seekTo(segs[+row.dataset.i].start, true);
    follow = true; // 點了某一句：跳過去並恢復跟隨（那一句就在畫面上，不需要捲動）
    syncFollowButton();
  }
});

$("list").addEventListener("submit", (e) => {
  const form = e.target.closest(".bm-edit");
  if (!form) return;
  e.preventDefault();
  saveBookmark(+form.closest(".row").dataset.i, form.querySelector(".bm-input").value);
});
$("list").addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.isComposing || e.keyCode === 229 || !e.target.closest?.(".bm-edit")) return;
  e.preventDefault();
  const i = bmEditing;
  stopBookmarkEdit();
  document.querySelector(`#list .row[data-i="${i}"] .bm-btn`)?.focus();
});

// 複製 YouTube 網址加上書籤的秒數（copyText、timeLink 在 ctxmenu.js，和右鍵選單的複製連結同一套）
async function copyBookmarkLink(btn) {
  const b = bookmarks[+btn.dataset.k];
  if (!b || !videoId) return;
  const ok = await copyText(timeLink(videoId, b.t));
  if (!btn.isConnected) return;
  btn.focus(); // 退回 execCommand 複製時焦點會跑掉，放回來 Esc 才能收起清單
  if (!ok) return;
  btn.classList.add("done");
  clearTimeout(btn._doneTimer);
  btn._doneTimer = setTimeout(() => btn.classList.remove("done"), 1500);
}

// 工具列的書籤鈕與書籤清單
$("bm-toggle").addEventListener("click", () => setBmOpen($("bm-panel").hidden));
$("bm-panel").addEventListener("click", (e) => {
  const del = e.target.closest(".bm-x");
  if (del) { // 滑過項目才浮現的刪除鈕：刪掉這個書籤，清單維持展開（最後一個刪掉時書籤鈕會消失）
    e.stopPropagation(); // 重畫後按到的鈕已不在畫面上，不然下面「按別處就收起」會誤判成按到清單外
    setBookmarks(bookmarks.filter((_, k) => k !== +del.dataset.k));
    return;
  }
  const link = e.target.closest(".bm-link");
  if (link) { copyBookmarkLink(link); return; } // 複製連結：不跳播，清單維持展開
  const item = e.target.closest(".bm-item");
  if (item && bookmarks[+item.dataset.k]) gotoBookmark(bookmarks[+item.dataset.k]);
});
document.addEventListener("click", (e) => { // 按到書籤清單以外的地方就收起來
  if (!$("bm-panel").hidden && !e.target.closest("#bm-wrap")) setBmOpen(false);
});
$("bm-wrap").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("bm-panel").hidden) { e.preventDefault(); setBmOpen(false); $("bm-toggle").focus(); }
});

// 字幕模式記在這台電腦上（下次開啟沿用）；工具列的選項、全螢幕的浮動按鈕、快捷鍵 C 都走 setMode
const MODE_KEY = "tubetran.subMode";
function paintMode() {
  document.querySelectorAll("input[name=mode]").forEach((r) => { r.checked = r.value === mode; });
  const sm = $("sm");
  if (sm) {
    const label = t("mode_" + mode);
    sm.textContent = label;
    sm.title = sm.ariaLabel = t("sm_tip", { mode: label });
  }
}
function setMode(m) {
  mode = m;
  paintMode();
  renderList();
  showOverlay();
  try { localStorage.setItem(MODE_KEY, mode); } catch (_) {}
}
try { mode = parseCaptionMode(localStorage.getItem(MODE_KEY)); } catch (_) {}
document.querySelectorAll("input[name=mode]").forEach((r) =>
  r.addEventListener("change", () => setMode(r.value))
);
paintMode();
function cycleMode() { if (segs.length) { setMode(nextCaptionMode(mode)); flashMode(); } }
// 切換時在畫面上短暫顯示目前模式（「無」尤其需要，否則會以為字幕壞了）
let flashTimer = 0;
function flashMode() { flashText(t("sm_flash", { mode: t("mode_" + mode) })); }
function flashText(text) {
  const f = $("sm-flash");
  f.textContent = text;
  f.classList.add("on");
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => f.classList.remove("on"), 1200);
}
$("sm").addEventListener("click", () => { cycleMode(); setTimeout(focusPlayer, 0); });

// ── 字幕清單跟著播放位置：標示正在播放的那一句，並捲到它 ──
// listCur：清單上標示的那一句＝「最近開始的一句」（兩句之間的空檔也維持標示，不會時有時無）。
// follow：自動捲動中。使用者自己捲動瀏覽時暫停（否則每換一句就被拉回去），出現「回到目前字幕」；
//         點那個按鈕、點任一句跳播、展開清單、或自己捲回目前這句，就恢復跟隨。
let listCur = -1, follow = true, autoScrollUntil = 0;

function lastStarted(pos) {
  let lo = 0, hi = segs.length - 1, ans = -1;
  while (lo <= hi) { // segs 依開始時間排序：二分搜尋最後一個 start <= pos 的
    const mid = (lo + hi) >> 1;
    if (segs[mid].start <= pos) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

const curRow = () => (listCur >= 0 ? document.querySelector(`.row[data-i="${listCur}"]`) : null);

function rowInView(row) {
  const box = $("list");
  return row.offsetTop >= box.scrollTop && row.offsetTop + row.offsetHeight <= box.scrollTop + box.clientHeight;
}

// 捲到目前這句（放在清單中間）。只捲清單本身，不捲動整個頁面
function scrollToCurrent(smooth = true) {
  const row = curRow();
  if (!row || !$("transcript").open) return;
  const box = $("list");
  // 接下來的 scroll 事件是我們自己造成的，不算使用者捲動：到捲動結束（scrollend）或最多 1.5 秒為止
  autoScrollUntil = Date.now() + 1500;
  box.scrollTo({ top: row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2, behavior: smooth ? "smooth" : "auto" });
}

function syncFollowButton() {
  const row = curRow();
  $("follow").hidden = follow || !row || !$("transcript").open;
}

function markListRow() {
  document.querySelector(".row.on")?.classList.remove("on");
  curRow()?.classList.add("on");
  if (follow) scrollToCurrent();
  syncFollowButton();
}

function setFollow(on, smooth = true) {
  follow = on;
  if (on) scrollToCurrent(smooth);
  syncFollowButton();
}

$("list").addEventListener("scrollend", () => { autoScrollUntil = 0; });
// 使用者動手（滾輪、觸控、按住捲軸、鍵盤）：立刻算是使用者捲動，即使自動捲動還沒結束
for (const ev of ["wheel", "touchstart", "pointerdown", "keydown"]) {
  $("list").addEventListener(ev, () => { autoScrollUntil = 0; }, { passive: true });
}
$("list").addEventListener("scroll", () => {
  if (Date.now() < autoScrollUntil) return; // 自動捲動中（平滑捲動要一點時間）
  const row = curRow();
  if (!row) return; // 還沒開始播第一句：沒有要跟隨的對象
  follow = rowInView(row); // 使用者捲離目前這句就暫停跟隨；自己捲回來就恢復
  syncFollowButton();
});
$("follow").addEventListener("click", () => setFollow(true));
// 展開清單時立刻跳到目前這句（不要停在開頭）。搜尋跳到命中項目時展開的除外：要停在命中的那一行
let searchOpening = false;
$("transcript").addEventListener("toggle", () => {
  if (searchOpening) { searchOpening = false; syncFollowButton(); return; }
  if ($("transcript").open) setFollow(true, false); else syncFollowButton();
});

// ── 搜尋字幕：搜尋字幕清單上顯示的文字（原文、譯文），命中的地方反白；上一個／下一個跳到該行 ──
// 比對邏輯在 search.js。srch.hits：每個命中屬於第幾則字幕（依清單順序）；srch.ranges：「則＋欄位」→ 命中範圍與編號起點
const srch = { built: null, hits: [], ranges: new Map(), cur: -1 };
const SEARCH_OPTS = { ci: "search-ci", word: "search-word", re: "search-re", seek: "search-seek" };
try { // 選項記在這台電腦上（下次開啟沿用）
  const saved = JSON.parse(localStorage.getItem("search-opts") || "{}");
  for (const [k, id] of Object.entries(SEARCH_OPTS)) if (typeof saved[k] === "boolean") $(id).checked = saved[k];
} catch (_) {}

// 清單上看得到的欄位才搜尋：o＝原文、t＝譯文（「譯文」模式中尚未翻好的句子顯示原文）
function searchFields(s, m = listMode()) {
  if (m === "orig") return [["o", s.text]];
  if (m === "trans") return [s.trans != null ? ["t", s.trans] : ["o", s.text]];
  return s.trans != null && s.trans !== s.text ? [["o", s.text], ["t", s.trans]] : [["o", s.text]]; // 譯文與原文相同時清單只顯示一次
}

function computeHits() {
  srch.built = $("search-panel").hidden ? null : SubSearch.buildSearch($("search-q").value, {
    ignoreCase: $("search-ci").checked, wholeWord: $("search-word").checked, regex: $("search-re").checked,
  });
  srch.hits = []; srch.ranges = new Map();
  const re = srch.built?.re;
  if (re) segs.forEach((s, i) => searchFields(s).forEach(([f, text]) => {
    const r = SubSearch.findRanges(text, re);
    if (!r.length) return;
    srch.ranges.set(i + f, { base: srch.hits.length, r });
    r.forEach(() => srch.hits.push(i));
  }));
  if (srch.cur >= srch.hits.length) srch.cur = srch.hits.length - 1;
}

function searchHtml(i, f, text) {
  const e = srch.ranges.get(i + f);
  if (!e) return esc(text);
  return SubSearch.highlight(text, e.r, esc, (k) => ` data-m="${e.base + k}"${e.base + k === srch.cur ? ' class="cur"' : ""}`);
}

function showSearchCount() {
  const el = $("search-count"), q = $("search-q");
  const bad = !!srch.built?.error;
  q.classList.toggle("bad", bad);
  q.title = bad ? srch.built.error : "";
  el.textContent = !srch.built ? "" : bad ? t("search_bad")
    : !srch.hits.length ? t("search_none") : `${srch.cur >= 0 ? srch.cur + 1 : "–"} / ${srch.hits.length}`;
  $("search-prev").disabled = $("search-next").disabled = !srch.hits.length;
}

// 跳到第 k 個命中：反白成「目前」、清單捲到那一行；seek 時影片也跳到那一則字幕
function gotoHit(k, seek = $("search-seek").checked) {
  const n = srch.hits.length;
  if (!n) return;
  srch.cur = ((k % n) + n) % n;
  document.querySelector("#list mark.cur")?.classList.remove("cur");
  const mark = document.querySelector(`#list mark[data-m="${srch.cur}"]`);
  mark?.classList.add("cur");
  showSearchCount();
  const i = srch.hits[srch.cur];
  if (seek && player?.seekTo) {
    if (slideMode) gotoSlide(i); else player.seekTo(segs[i].start, true);
    follow = true; // 播放位置就是命中的那一則：清單接著跟隨播放
  } else follow = false;   // 只是看看：清單停在命中的那一行，出現「回到目前字幕」
  if (!$("transcript").open) { searchOpening = true; $("transcript").open = true; }
  const row = mark?.closest(".row"), box = $("list");
  if (row) {
    autoScrollUntil = Date.now() + 1500;
    box.scrollTo({ top: row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2, behavior: "smooth" });
  }
  syncFollowButton();
}

// 搜尋字串或選項改了：重新比對，跳到目前播放位置之後的第一個命中（只捲清單，不動影片）
let searchTimer = 0;
function runSearch() {
  clearTimeout(searchTimer); searchTimer = 0;
  srch.cur = -1;
  renderList();
  if (!srch.hits.length) return;
  const from = Math.max(0, listCur);
  const k = srch.hits.findIndex((i) => i >= from);
  gotoHit(k < 0 ? 0 : k, false);
}
function setSearchOpen(open) {
  $("search-panel").hidden = !open;
  $("search-toggle").setAttribute("aria-pressed", String(open));
  if (open) { $("search-q").focus(); $("search-q").select(); }
  if (segs.length) runSearch(); // 關閉時清掉反白
}
$("search-toggle").addEventListener("click", () => setSearchOpen($("search-panel").hidden));
$("search-q").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 200); });
$("search-q").addEventListener("keydown", (e) => {
  if (e.isComposing || e.keyCode === 229) return; // 輸入法選字中
  if (e.key === "Enter") {
    e.preventDefault();
    if (searchTimer) runSearch(); // 還沒比對完就按 Enter：先比對
    gotoHit(srch.cur + (e.shiftKey ? -1 : 1));
  } else if (e.key === "Escape") {
    e.preventDefault();
    setSearchOpen(false);
    $("search-toggle").focus();
  }
});
$("search-prev").addEventListener("click", () => gotoHit(srch.cur - 1));
$("search-next").addEventListener("click", () => gotoHit(srch.cur + 1));
for (const [k, id] of Object.entries(SEARCH_OPTS)) {
  $(id).addEventListener("change", () => {
    try {
      const o = {};
      for (const [kk, ii] of Object.entries(SEARCH_OPTS)) o[kk] = $(ii).checked;
      localStorage.setItem("search-opts", JSON.stringify(o));
    } catch (_) {}
    if (k !== "seek") runSearch();
  });
}

function tick() {
  if (!player || !player.getCurrentTime || !segs.length) return;
  const pos = player.getCurrentTime();
  const li = lastStarted(pos);
  if (li !== listCur) { listCur = li; markListRow(); }
  const i = segs.findIndex((s) => pos >= s.start && pos < s.end);
  if (i === current) return;
  current = i;
  showOverlay();
}
setInterval(tick, 200);

// 影片上的字幕：太長時由 splitLines（linebreak.js）決定換行位置，各行長度接近、盡量斷在標點後，
// 不會變成「第一行很長、第二行只有一兩個字」。寬度用 canvas 依實際字型量。
const measureCtx = document.createElement("canvas").getContext("2d");
function showOverlay() {
  const box = $("overlay");
  box.innerHTML = current >= 0 && segs[current] ? lines(segs[current], mode) : ""; // 模式「無」：影片上不顯示
  for (const d of box.children) {
    const cs = getComputedStyle(d);
    const max = (box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) * 0.97;
    measureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const parts = splitLines(d.textContent, max, (s) => measureCtx.measureText(s).width);
    if (parts.length > 1) d.innerHTML = parts.map(esc).join("<br>");
  }
}
// 播放區大小改變（縮放視窗、全螢幕）時，依新的寬度重新折行
let overlayW = 0;
if (window.ResizeObserver) new ResizeObserver(() => {
  const w = $("overlay").clientWidth;
  if (w !== overlayW) { overlayW = w; showOverlay(); }
}).observe($("overlay"));

// ── 全螢幕：讓「播放器＋字幕層」整個容器全螢幕（YouTube 原生全螢幕只會全螢幕 iframe）──
// 有些環境（macOS 的 WKWebView）沒有元素全螢幕功能，requestFullscreen 不存在或被拒絕；
// 桌面版這時改成「播放區用 CSS 鋪滿頁面（pseudo-fs）＋整個視窗全螢幕」。
let pseudoFs = false;
function setPseudoFs(on) {
  pseudoFs = on;
  $("stage").classList.toggle("pseudo-fs", on);
  try { window.pywebview?.api?.set_fullscreen(on); } catch (_) {}
  document.dispatchEvent(new Event("fullscreenchange"));
}
// ── 自製確認對話框：樣式跟著應用程式（取代系統與瀏覽器內建的 confirm）──
// 回傳 Promise<boolean>（按「確定」的那顆是 true；Esc、點背景、按另一顆都是 false）。預設焦點在取消，免得手滑按 Enter 就放棄了東西。
// 對話框開著時，頁面其他快捷鍵（F、空白鍵…）不作用；同時只會有一個，重複要求共用同一個結果。
let modalPromise = null;
function appConfirm(message, { ok, cancel } = {}) {
  if (modalPromise) return modalPromise;
  modalPromise = (async () => {
    // 全螢幕時只看得到播放區，對話框在它外面：先退出全螢幕
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (_) {}
    if (pseudoFs) setPseudoFs(false);
    return new Promise((resolve) => {
      const m = $("modal"), okB = $("modal-ok"), noB = $("modal-cancel"), prev = document.activeElement;
      $("modal-msg").textContent = message;
      // 按鈕標籤含助憶鍵標記（&X，見 menu.js）：字母加底線；按該字母或 Alt+字母等於按下那顆鈕。
      // 兩顆鈕字母相同（不應該發生）時，取消優先：寧可誤取消，也不要誤刪。
      const okKey = Mnemonic.paint(okB, ok || t("modal_ok"));
      const noKey = Mnemonic.paint(noB, cancel || t("modal_cancel"));
      m.hidden = false;
      noB.focus();
      const onKey = (e) => {
        e.stopImmediatePropagation();
        if (e.key === "Escape") { e.preventDefault(); done(false); }
        else if (e.key === "Tab") { e.preventDefault(); (document.activeElement === noB ? okB : noB).focus(); }
        else if (!e.shiftKey || e.altKey) { // 輸入法組字中不算（isMnemonicKey 會排除）
          const k = Mnemonic.isMnemonicKey(e);
          if (k && k === noKey) { e.preventDefault(); done(false); }
          else if (k && k === okKey) { e.preventDefault(); done(true); }
        }
      };
      const done = (v) => {
        m.hidden = true;
        removeEventListener("keydown", onKey, true);
        okB.onclick = noB.onclick = m.onclick = null;
        try { prev?.focus?.(); } catch (_) {}
        modalPromise = null;
        resolve(v);
      };
      addEventListener("keydown", onKey, true);
      okB.onclick = () => done(true);
      noB.onclick = () => done(false);
      m.onclick = (e) => { if (e.target === m) done(false); };
    });
  })();
  return modalPromise;
}
// 桌面版在使用者用系統方式退出視窗全螢幕時呼叫（視窗已經退出了，只需收回播放區的鋪滿樣式）
window.__tubetranExitFs = () => {
  if (!pseudoFs) return;
  pseudoFs = false;
  $("stage").classList.remove("pseudo-fs");
  document.dispatchEvent(new Event("fullscreenchange"));
};
function toggleFullscreen() {
  const stage = $("stage");
  const canPseudo = typeof window.pywebview?.api?.set_fullscreen === "function";
  if (document.fullscreenElement) document.exitFullscreen();
  else if (pseudoFs) setPseudoFs(false);
  else if (stage.requestFullscreen) {
    const r = stage.requestFullscreen();
    if (r?.catch) r.catch(() => { if (canPseudo) setPseudoFs(true); });
  } else if (canPseudo) setPseudoFs(true);
}
// 按了全螢幕鈕後焦點會留在鈕上，Space 會變成「再按一次那顆鈕」、← → 也沒有作用，要處理焦點。
// 視窗模式：把焦點交還給播放器（YouTube 的快捷鍵有效）。投影片模式不交給播放器（← → 是我們自己的上一則／下一則），只讓鈕失去焦點。
// 全螢幕：焦點留在頁面上（不是 iframe），由下面的 playerKeyAction 處理播放器快捷鍵（原因見 fsbutton.js）。
function focusPlayer() {
  const btn = [$("fs"), $("sm"), $("sbm"), $("sp")].find((b) => b === document.activeElement);
  if (!btn) return; // 使用者已經點了別的地方，不要搶焦點
  const frame = !slideMode && !inFullscreen() && player?.getIframe?.();
  if (!frame) { btn.blur(); return; }
  frame.focus();
  try { frame.contentWindow.focus(); } catch (_) {}
}
$("fs").addEventListener("click", () => { toggleFullscreen(); setTimeout(focusPlayer, 0); });
// 進出全螢幕會重新排版，完成後再處理焦點。進入全螢幕時，焦點若在頁面上的某個按鈕或輸入框（用 F 鍵進入時可能是這樣），
// 全螢幕裡看不到它們，Space 不能留在上面；放掉，讓焦點回到頁面本身。焦點已經在 iframe（使用者點過影片）就不動。
document.addEventListener("fullscreenchange", () => {
  if (!inFullscreen()) { setTimeout(focusPlayer, 0); return; }
  setTimeout(() => {
    const a = document.activeElement;
    if (a && a !== document.body && a.tagName !== "IFRAME" && $("fs-bm").hidden) a.blur();
  }, 0);
});
// 桌面版（pywebview）：網頁全螢幕只會填滿視窗內容，要同步讓整個視窗全螢幕。瀏覽器裡沒有這個橋接，什麼都不會做
document.addEventListener("fullscreenchange", () => {
  if (!pseudoFs) { try { window.pywebview?.api?.set_fullscreen(!!document.fullscreenElement); } catch (_) {} }
});
document.addEventListener("keydown", (e) => {
  if (fsHotkey(e, document.activeElement?.tagName)) toggleFullscreen();
  if (captionHotkey(e) && segs.length) { e.preventDefault(); cycleMode(); } // Alt+C：雙語 → 原文 → 譯文 → 無
  if (bookmarkHotkey(e) && bookmarks.length) { e.preventDefault(); toggleBookmarkMenu(); } // Alt+B：書籤清單
  // 全螢幕、焦點在頁面本身（不是按鈕、清單、輸入框，也不是 iframe）：自己處理 YouTube 的播放器快捷鍵
  const a = document.activeElement;
  if ((inFullscreen() || pageKeys || player?.controlsVisible) && !slideMode && (!a || a === document.body) && player?.getPlayerState) {
    const act = playerKeyAction(e);
    if (act) { e.preventDefault(); doPlayerKey(act); }
  }
});
function doPlayerKey(act) {
  if (act.toggle) { if (player.getPlayerState() === 1) player.pauseVideo(); else player.playVideo(); }
  else if (act.mute) { if (player.isMuted()) player.unMute(); else player.mute(); }
  else if (act.seek) player.seekTo(Math.max(0, player.getCurrentTime() + act.seek), true);
  else if (act.volume) player.setVolume(Math.min(100, Math.max(0, player.getVolume() + act.volume)));
}

// ── 字幕高低位置：播放時按 Alt+↑ / Alt+↓ 調整，記在這台電腦上 ──
// 字幕可能擋住 YouTube 的進度條；進度條在視窗與全螢幕的高度不一樣，所以兩種畫面各記一個位置（subpos.js）。
// 沒調整過就用 CSS 預設位置。位置是「字幕底邊離播放區底部幾像素」，用 CSS 變數 --sub-bottom 套用。
const SUBPOS_KEY = "tubetran.subPos";
let subPos = { win: null, fs: null };
try { subPos = SubPos.parseStored(localStorage.getItem(SUBPOS_KEY)); } catch (_) {}
const subMode = () => (document.fullscreenElement || pseudoFs ? "fs" : "win");
// 自訂字幕位置是選項（全螢幕最上排的「字幕位置」鈕，預設關）：關閉時字幕自動跟著 YouTube 控制列走（控制列出現時在進度條上方、收起時貼近下緣，見 style.css 的 #overlay）；
// 開啟時才套用手動調整的位置，Alt+↑／↓ 才有作用。關閉時已記下的位置保留，下次開啟還在。
const SUBPOS_ON_KEY = "tubetran.subPosOn";
let customSubPos = false;
try { customSubPos = localStorage.getItem(SUBPOS_ON_KEY) === "1"; } catch (_) {}
function applySubPos() {
  const v = customSubPos ? subPos[subMode()] : null;
  if (v == null) $("stage").style.removeProperty("--sub-bottom"); else $("stage").style.setProperty("--sub-bottom", `${v}px`);
}
function moveSub(dir) {
  const ov = $("overlay"), key = subMode();
  const cur = subPos[key] ?? (parseFloat(getComputedStyle(ov).bottom) || 0); // 還沒調整過：從目前（預設）的位置開始
  subPos[key] = SubPos.moveBottom(cur, dir, $("stage").clientHeight);
  applySubPos();
  try { localStorage.setItem(SUBPOS_KEY, JSON.stringify(subPos)); } catch (_) {}
}
applySubPos();
function paintSubPosBtn() { for (const id of ["sp", "sp-bar"]) $(id).setAttribute("aria-pressed", String(customSubPos)); } // 工具列與全螢幕最上排是同一個開關
paintSubPosBtn();
for (const id of ["sp", "sp-bar"]) $(id).addEventListener("click", () => {
  customSubPos = !customSubPos;
  try { localStorage.setItem(SUBPOS_ON_KEY, customSubPos ? "1" : "0"); } catch (_) {}
  applySubPos(); paintSubPosBtn();
  flashText(t(customSubPos ? "sp_on" : "sp_off"));
  setTimeout(focusPlayer, 0);
});
document.addEventListener("fullscreenchange", applySubPos); // 進出全螢幕：換成另一個畫面記的位置
document.addEventListener("keydown", (e) => {
  if (!customSubPos) return;                 // 選項沒開：不攔截，Alt+↑／↓ 不作用
  const dir = SubPos.subKey(e, document.activeElement);
  if (!dir || !segs.length) return; // 還沒有字幕：不攔截，照常捲動頁面
  e.preventDefault();               // 不要讓瀏覽器再做它自己的事
  moveSub(dir);
});
// 桌面版：點過影片後鍵盤焦點在 YouTube 的 iframe 裡，網頁收不到按鍵（跨網域 iframe 的限制），上面的 keydown 不會觸發。
// 這時改由 Python 讀 F 鍵的狀態（只在我們的視窗在最前面時才會回報按下）。瀏覽器做不到，點過影片後要先點一下影片外面。
{
  let prev = false, busy = false;
  setInterval(async () => {
    if (busy || document.activeElement?.tagName !== "IFRAME" || typeof window.pywebview?.api?.fullscreen_key_down !== "function") { prev = false; return; }
    busy = true;
    try {
      const down = await window.pywebview.api.fullscreen_key_down();
      if (down && !prev) toggleFullscreen();                        // 只在「剛按下」的那一刻切換，按住不放不會一直切換
      prev = down;
    } catch (_) { prev = false; } finally { busy = false; }
  }, 60);
}
// 桌面版：焦點在 YouTube 的 iframe 時，Alt+C（切換字幕模式）、Alt+B（書籤清單）同樣由 Python 回報，做法同上
// 焦點剛進入 iframe 的第一次讀取只記錄、不觸發：例如在書籤清單按 Alt+B 關閉時，焦點立刻還給播放器，
// 這時 Alt+B 還按著，不能把它當成新的一次按下（否則清單會被馬上重新打開）。
function pollIframeKey(apiName, onPress) {
  let prev = false, busy = false, seen = false;
  setInterval(async () => {
    if (document.activeElement?.tagName !== "IFRAME" || typeof window.pywebview?.api?.[apiName] !== "function") { prev = false; seen = false; return; }
    if (busy) return;
    busy = true;
    try {
      const down = await window.pywebview.api[apiName]();
      if (down && !prev && seen) onPress();
      prev = down; seen = true;
    } catch (_) { prev = false; seen = false; } finally { busy = false; }
  }, 60);
}
pollIframeKey("caption_key_down", cycleMode);
pollIframeKey("bookmark_key_down", () => toggleBookmarkMenu());
// 桌面版：焦點在 YouTube 的 iframe 時，Alt+↑ / Alt+↓ 同樣由 Python 回報（理由同上，只回報這兩個組合）。
// 用 Alt 組合鍵是為了不和 YouTube 的音量快捷鍵（單純的 ↑ ↓）衝突。
{
  const rep = { dir: 0, since: 0, last: 0 };
  let busy = false;
  setInterval(async () => {
    if (!customSubPos || busy || document.activeElement?.tagName !== "IFRAME" || typeof window.pywebview?.api?.subtitle_key !== "function") { rep.dir = 0; return; }
    busy = true;
    try {
      const dir = segs.length ? await window.pywebview.api.subtitle_key() : 0;
      if (dir && SubPos.repeatStep(rep, dir, performance.now())) moveSub(dir);
      if (!dir) rep.dir = 0;
    } catch (_) { rep.dir = 0; } finally { busy = false; }
  }, 60);
}
// ── 全螢幕鈕的顯示／隱藏（邏輯在 fsbutton.js）──
// 跟著 YouTube 控制列：桌面版直接看控制列右下角的「YouTube」字樣在不在（從螢幕截取那一小塊，算白色像素比例），
// 它和控制列一起出現、一起淡出，所以不必猜時間。偵測不到時（瀏覽器、字幕蓋住那塊區域、截取失敗）才退回用時間估計：
// 桌面版讀系統游標位置判斷滑鼠有沒有動，瀏覽器則「滑鼠在播放區裡就一直顯示」。
{
  const stage = $("stage");
  const fsBtn = $("fs");
  const st = { inside: false, lastActivity: 0, leftAt: -1e9, overButton: false };
  const api = () => window.pywebview?.api;
  let tracking = false, lastCursor = null, cursorBusy = false;
  let logo = { prev: null, value: null, at: -1e9 }, logoBusy = false;
  const activity = () => { st.lastActivity = performance.now(); };
  stage.addEventListener("mousemove", activity);                 // 滑鼠在我們自己的元素上移動（例如那顆鈕）
  document.addEventListener("fullscreenchange", () => { activity(); st.leftAt = performance.now(); }); // 進出全螢幕時先顯示一下
  document.addEventListener("keydown", activity);                // 按鍵（空白鍵、方向鍵…）YouTube 也會叫出控制列
  window.tubetranActivity = activity;                            // 播放狀態改變時也算（見 onStateChange）

  // YouTube 字樣的位置（CSS 像素，量過 6 種播放器大小、視窗化與全螢幕都一樣）：
  // 右緣離播放區右邊 59～60、垂直中心離底部 36～37、約 80x16。多取一點邊：右緣 57、寬 86、高 22。
  function logoRegion() {
    const r = stage.getBoundingClientRect();
    const right = r.right - 57, cy = r.bottom - 37;
    return { left: right - 86, top: cy - 11, width: 86, height: 22 };
  }
  // 我們自己的字幕若蓋住那塊區域，截到的是字幕不是 YouTube 的字樣，這時不能用偵測結果
  function subtitleCoversLogo(reg) {
    for (const d of document.querySelectorAll("#overlay div")) {
      const b = d.getBoundingClientRect();
      if (b.width && b.height && b.left < reg.left + reg.width && b.right > reg.left && b.top < reg.top + reg.height && b.bottom > reg.top) return true;
    }
    return false;
  }

  async function pollCursor() {
    if (cursorBusy) return;
    cursorBusy = true;
    try {
      const p = await api().cursor_pos();
      tracking = Array.isArray(p);
      if (tracking && (!lastCursor || p[0] !== lastCursor[0] || p[1] !== lastCursor[1])) activity();
      if (tracking) lastCursor = p;
    } catch (_) { tracking = false; } finally { cursorBusy = false; }
  }
  async function pollLogo(reg) {
    if (logoBusy) return;
    logoBusy = true;
    try {
      const f = await api().logo_fraction(reg.left, reg.top, reg.width, reg.height, window.devicePixelRatio || 1);
      logo = { prev: logo.value, value: typeof f === "number" ? f : null, at: performance.now() };
    } catch (_) { logo = { prev: null, value: null, at: -1e9 }; } finally { logoBusy = false; }
  }

  // hiddenAt：依字樣判斷「控制列收起」的時間。收起後字幕降回下緣，常會蓋住字樣區域而讀不到；這時若退回用時間估計，
  //   估計值可能說「還在顯示」→ 字幕抬高 → 讀到字樣不在 → 又收起……字幕就上下彈跳。所以被蓋住時，
  //   只有在 hiddenAt 之後滑鼠真的又動過（YouTube 會因此叫出控制列），才算顯示。
  // pausedMiss：暫停中（state 2，YouTube 一定顯示控制列）卻一直讀不到字樣的起始時間。超過 LOGO_TRUST_MS 就判定偵測失準
  //   （例如 YouTube 又改了介面），改用時間估計，直到再讀到字樣為止，免得全螢幕鈕在控制列出現時也不出來。
  const LOGO_TRUST_MS = 2500;
  const BROWSER_HIDE_MS = 5200; // 純瀏覽器版全螢幕：沒有操作後多久收起（比 YouTube 自己的 4 秒長，因為網頁看不到滑鼠在影片上的動作）
  let hiddenAt = -1e9, pausedMiss = 0, logoBroken = false, tickN = 0;
  setInterval(() => {
    const now = performance.now();
    tickN++;
    const inside = stage.matches(":hover");
    if (inside && !st.inside) st.lastActivity = now;
    if (!inside && st.inside) st.leftAt = now;
    st.inside = inside;
    st.overButton = fsBtn.matches(":hover") || $("sm").matches(":hover") || $("sbm").matches(":hover") || $("sp").matches(":hover");
    const hasVideo = $("empty").hidden;                         // 已經有影片（沒有影片時舞台上只有「貼上網址」的提示）
    if (inside && typeof api()?.cursor_pos === "function") pollCursor(); else lastCursor = null;
    const state = player?.getPlayerState?.();                    // player 是本檔案最上面用 let 宣告的，不在 window 上
    const paused = !(state === 1 || state === 3);                // 1 = 播放中、3 = 緩衝中；其餘（暫停、結束、尚未開始）都視為暫停
    // 桌面版：看 YouTube 字樣在不在（讀的是我們視窗自己的內容，不受其他視窗遮擋）。每次約十幾毫秒，所以只在需要時讀：
    // 滑鼠在播放區裡、剛移出不久，或暫停中（控制列一直顯示，降低頻率）。其餘時候（播放中、滑鼠在外面）控制列本來就會收起
    const reg = logoRegion();
    const covered = subtitleCoversLogo(reg);
    const want = inside || now - st.leftAt < FS_HIDE_MS + 1000 || (paused && tickN % 4 === 0);
    if (hasVideo && want && !covered && !player?.controlsVisible && typeof api()?.logo_fraction === "function") pollLogo(reg); // 統一控制列沒有 YouTube 字樣可讀
    const logoFresh = hasVideo && !covered && now - logo.at < 700;
    const reading = logoFresh ? fsLogoReading(logo.value, logo.prev) : null;   // 防抖：單次異常值不算
    const seen = reading != null && reading >= FS_LOGO_MIN && reading <= FS_LOGO_MAX;
    if (seen) { logoBroken = false; pausedMiss = 0; }
    else if (reading != null && state === 2) {
      pausedMiss ||= now;
      if (now - pausedMiss > LOGO_TRUST_MS) logoBroken = true;
    } else pausedMiss = 0;
    let show;
    if (reading != null && !logoBroken) show = fsShouldShow(st, now, paused, tracking, reading);
    else if (covered && !logoBroken) {
      // 被我們的字幕蓋住：收起之後滑鼠沒動過就維持收起（見上面 hiddenAt 的說明）
      const moved = { ...st, lastActivity: st.lastActivity > hiddenAt ? st.lastActivity : -1e9, leftAt: st.leftAt > hiddenAt ? st.leftAt : -1e9 };
      show = fsShouldShow(moved, now, paused, tracking, null);
    } else show = fsShouldShow(st, now, paused, tracking, null);
    // 純瀏覽器（沒有桌面版的游標與字樣偵測）：滑鼠在 iframe 上動時網頁收不到事件，「在裡面就一直顯示」會讓字幕與按鈕一直停在原地。
    // 改成：暫停中、滑鼠在按鈕上、或最近有已知的操作（我們自己的元素、按鍵、播放狀態改變、進出全螢幕）不久內才顯示，否則一起收起。
    // 收起後要叫回來：按任意鍵、暫停，或把滑鼠移到右下角全螢幕鈕的位置
    // 只在全螢幕時這樣處理；視窗內維持原本行為（滑鼠在播放區裡就一直顯示）
    const inFs = !!document.fullscreenElement || stage.classList.contains("pseudo-fs");
    const browserOnly = inFs && reading == null && !tracking && typeof api()?.cursor_pos !== "function";
    if (browserOnly) show = st.overButton || paused || now - st.lastActivity < BROWSER_HIDE_MS;
    if (player?.controlsVisible) show = player.controlsVisible(); // 統一控制列（本機播放或 YouTube）：控制列是自己的，不用猜 YouTube 的
    const was = stage.classList.contains("active");
    if (was && !show) hiddenAt = now;
    // 投影片模式沒有 YouTube 控制列可以跟：全螢幕鈕一直顯示
    stage.classList.toggle("active", slideMode || show);
  }, 150);
}

// ── YouTube 播放器 ──
// 一律關閉 YouTube 原字幕：這個程式就是用我們自己的字幕取代它（unloadModule 為非官方文件做法，失敗時忽略）
function applyNativeCaptions() {
  if (!player || !player.unloadModule) return;
  try { player.unloadModule("captions"); } catch (_) {}
}

// cue：只載入、停在 start 的畫面，不自動播放（啟動時載入上次的影片用）；沒有播放器時建立的播放器本來就不會自動播放
async function loadVideo(id, start = 0, cue = false) {
  playerStart = start;
  setEmbedBlocked(false);
  await loadLocalStatus(id);                       // 已經下載過本機播放檔：直接用，不必先碰一次 YouTube 的錯誤畫面
  if (!localUsable(id)) await apiReady;
  if (id !== videoId) return;                      // 等待期間使用者已經換了影片
  $("empty").hidden = true;
  $("stage").classList.remove("no-video");
  if (localUsable(id)) createPlayer(id, start);
  else if (player && !player.isLocal) (cue ? player.cueVideoById : player.loadVideoById).call(player, { videoId: id, startSeconds: start });
  else createPlayer(id, start);
}

// ── 禁止嵌入的影片：YouTube 嵌入播放器回報 101／150 時，蓋上我們自己的提示，讓使用者下載到本機用 <video> 播放（LocalPlayer）──
let local = { video_id: null, status: "none", progress: 0, bytes: 0 }, localPoll = null, embedBlocked = null, playerStart = 0;
const localUsable = (id) => local.video_id === id && local.status === "done";

function setEmbedBlocked(on) {
  embedBlocked = on ? videoId : null;
  $("embed-blocked").hidden = !on;
  if (on) { $("eb-yt").href = ytUrl(videoId); renderEmbedStatus(); }
}

function renderEmbedStatus() {
  const mine = local.video_id === videoId, st = $("eb-status");
  const running = mine && local.status === "running";
  $("eb-local").disabled = running;
  st.className = mine && local.status === "error" ? "err" : "";
  st.title = "";
  if (running) st.textContent = t("eb_downloading", { pct: Math.round((local.progress || 0) * 100) });
  else if (mine && local.status === "error") { st.textContent = t(local.unsupported ? "eb_unsupported" : "eb_error"); st.title = local.error || ""; }
  else st.textContent = "";
}

function applyLocal(s) {
  if (s.video_id !== videoId) return;
  const was = localUsable(videoId);
  local = s;
  renderEmbedStatus();
  $("local-delete").hidden = s.status !== "done";
  clearTimeout(localPoll);
  if (s.status === "running") localPoll = setTimeout(() => pollLocal(s.video_id), 1000);
  else if (s.status === "done" && !was && embedBlocked === videoId) switchToLocal(); // 下載好了：接著上次的位置改用本機播放
}

async function pollLocal(id, method = "GET") {
  if (id !== videoId) return;
  try {
    const res = await fetch(`/api/local/${id}`, { method });
    if (res.ok) { applyLocal(await res.json()); return; }
    // 404／405：那一端沒有這個功能（遠端伺服器還是舊版）；其他錯誤照實顯示
    const old = res.status === 404 || res.status === 405;
    let detail = `HTTP ${res.status}`;
    try { detail = (await res.json()).detail || detail; } catch (_) {}
    applyLocal({ video_id: id, status: "error", progress: 0, bytes: 0, error: String(detail), unsupported: old });
  } catch (_) {
    if (method === "POST") applyLocal({ video_id: id, status: "error", progress: 0, bytes: 0, error: "connection failed" });
    else localPoll = setTimeout(() => pollLocal(id), 3000); // 暫時連不上：稍後再試
  }
}

async function loadLocalStatus(id) {
  try {
    const res = await fetch(`/api/local/${id}`);
    if (res.ok && id === videoId) applyLocal(await res.json());
  } catch (_) {}
}

function switchToLocal() {
  const pos = player?.isLocal ? player.getCurrentTime() : playerStart;
  setEmbedBlocked(false);
  createPlayer(videoId, pos);
}

$("eb-local").addEventListener("click", () => { if (videoId) pollLocal(videoId, "POST"); });

$("local-delete").addEventListener("click", async () => {
  const id = videoId;
  if (!id) return;
  const v = library.find((x) => x.video_id === id);
  const mb = local.bytes ? Math.max(1, Math.round(local.bytes / 1e6)) : "?";
  if (!(await appConfirm(t("confirm_local_delete", { name: v ? (v.title_trans || v.title) : id, mb }), { ok: t("modal_delete") }))) return;
  const pos = player?.isLocal ? player.getCurrentTime() : playerStart;
  try { if (player?.isLocal) { player.destroy(); player = null; } } catch (_) {}  // 先放掉檔案才刪得掉
  clearTimeout(localPoll);
  const res = await fetch(`/api/local/${id}`, { method: "DELETE" });
  if (!res.ok) { const detail = (await res.json()).detail; setStatus(() => serverMsg(detail), true); return; }
  if (id !== videoId) return;
  local = { video_id: id, status: "none", progress: 0, bytes: 0 };
  $("local-delete").hidden = true;
  setStatus(() => t("local_deleted"));
  playerStart = pos;
  await apiReady;
  if (id === videoId && !player) createPlayer(id, pos); // 改回 YouTube 播放器；還是禁止嵌入的話會再出現提示
});

// ── 統一控制列：設定裡開啟時，YouTube 播放器也用我們的控制列（localplayer.js 的 PlayerBar），和本機播放一樣 ──
const UNIFIED_KEY = "tubetran.unifiedControls";
function getUnifiedControls() { try { return localStorage.getItem(UNIFIED_KEY) === "1"; } catch (_) { return false; } }
window.getUnifiedControls = getUnifiedControls;
window.setUnifiedControls = (on) => {
  try { localStorage.setItem(UNIFIED_KEY, on ? "1" : "0"); } catch (_) {}
  // 立即生效：YouTube 播放器的控制介面只能在建立時決定，所以用同一個位置重建（停在原來的位置，不自動播放）
  if (!videoId || !player || player.isLocal || slideMode || embedBlocked) return;
  const pos = player.getCurrentTime?.() || playerStart;
  try { player.destroy(); } catch (_) {}
  player = null;
  createPlayer(videoId, pos);
};

function attachUnifiedBar(p) {
  const bar = new PlayerBar(p, { stage: $("stage"), clickTarget: $("yt-shield"), onFullscreen: toggleFullscreen });
  p.controlsVisible = () => bar.controlsVisible();
  p.getIframe = () => null; // 焦點不要進 iframe（進去之後頁面收不到鍵盤）：app.js 看到 null 就讓按鈕失去焦點
  const destroy = p.destroy.bind(p);
  p.destroy = () => { bar.destroy(); destroy(); };
}

// 播放器狀態改變（YouTube 與本機播放器共用）
function onPlayerState(e) {
  window.tubetranActivity?.();
  tryFocusPlayer();
  if (e.data === PS.PLAYING || e.data === PS.CUED) wantPlayerFocus = false; // 影片已經出來了，不用再試
  // 字幕模組會在開始播放時才載入，因此每次開始播放都再套用一次（投影片模式也要，否則原字幕會出現）
  if (e.data === PS.PLAYING) applyNativeCaptions();
  // 停在某一格：投影片模式下任何原因開始播放（seekTo 在尚未播放時會自動開始）都立刻停住；
  // 剛退出投影片模式時也一樣，要等真的開始播放（第一格畫面出來了）才暫停，太早暫停畫面會是黑的
  if (e.data === PS.PLAYING && (slideMode || holdFrame)) {
    player.pauseVideo();
    if (holdFrame && !slideMode) player.unMute(); // 退出投影片模式：畫面停好之後才恢復聲音
    holdFrame = false;
    return;
  }
  if (e.data === PS.PAUSED) saveProgress();
  if (e.data === PS.ENDED) saveProgress(true); // 看完了，下次從頭開始
}

// 建立播放器。YouTube 的控制介面（controls）只能在建立時決定，所以進出投影片模式時要在同一個時間點重建。
// 這支影片已經下載到本機時改用本機播放器（LocalPlayer，同樣的方法與狀態碼）。
function createPlayer(id, start, onReady) {
  const useLocal = localUsable(id);
  if (player && (player.isLocal || useLocal)) { try { player.destroy(); } catch (_) {} player = null; } // 本機的 <video> 不拆掉會繼續出聲
  // YT.Player 會把 #player 換成 iframe；destroy() 之後不一定留下原本的 div，所以每次都放一個新的
  const holder = document.createElement("div");
  holder.id = "player";
  const old = $("player");
  if (old) old.replaceWith(holder);
  else $("empty").after(holder); // destroy() 沒留下任何元素：放回原本的位置（截圖與字幕層的下面）
  if (useLocal) {
    player = new LocalPlayer("player", {
      src: Source.url(`/api/local/${id}/video.mp4?v=${local.bytes}`),
      start,
      onFullscreen: toggleFullscreen,
      onReady: () => { onReady?.(); tryFocusPlayer(); },
      onStateChange: onPlayerState,
      onError: () => { // 檔案播不出來（損毀或格式不支援）：刪掉它，回到提示畫面
        if (id !== videoId) return;
        try { player?.destroy(); } catch (_) {}
        player = null;
        fetch(`/api/local/${id}`, { method: "DELETE" }).catch(() => {});
        local = { video_id: id, status: "error", progress: 0, bytes: 0, error: "playback failed" };
        $("local-delete").hidden = true;
        setEmbedBlocked(true);
      },
    });
    return;
  }
  const unified = getUnifiedControls() && !slideMode; // 統一控制列：關掉 YouTube 自己的，改用我們的（投影片模式本來就沒有）
  player = new YT.Player("player", {
    videoId: id,
    playerVars: {
      rel: 0, cc_load_policy: 0, fs: 0, start: Math.floor(start),
      // 投影片模式（或統一控制列）：不顯示 YouTube 的控制列、不接受鍵盤、不顯示資訊卡
      ...(slideMode || unified ? { controls: 0, disablekb: 1, iv_load_policy: 3 } : {}),
    },
    events: {
      onReady: () => {
        if (unified) attachUnifiedBar(player);
        applyNativeCaptions(); onReady?.(); tryFocusPlayer();
      },
      onStateChange: onPlayerState,
      // 101／150（新版也可能回 152、153…）：影片擁有者禁止在其他網站播放。
      // 錯誤碼會隨 YouTube 改版，所以除了參數錯誤(2)、HTML5 播放錯誤(5)、找不到／私人(100)以外，一律當成禁止嵌入
      onError: (e) => {
        if (id !== videoId) return;
        console.warn("YouTube player error", e.data);
        if (![2, 5, 100].includes(e.data)) setEmbedBlocked(true);
      },
    },
  });
}

// ── 投影片模式：沒有 YouTube 控制介面；左右箭頭（或 ← →、PageUp／PageDown）跳到上一則／下一則字幕的開始時間，
// 畫面停在那一格。靜音，免得跳格時漏出一點聲音。字幕照常疊在畫面上 ──
let slideMode = false, slideIdx = -1, holdFrame = false;

// 跳到第 i 則字幕：稍微超過開始時間一點，才不會落在上一則的結尾
function gotoSlide(i) {
  if (!player?.seekTo || !segs.length) return;
  slideIdx = Math.max(0, Math.min(segs.length - 1, i));
  const s = segs[slideIdx];
  player.seekTo(Math.min(s.start + 0.05, (s.start + s.end) / 2), true); // 播放器仍跟著跳：字幕依它的時間顯示
  if (player.getPlayerState?.() === PS.PLAYING) player.pauseVideo();
  syncSlideUi();
}

function syncSlideUi() {
  $("slide-count").textContent = segs.length ? `${slideIdx + 1} / ${segs.length}` : "";
  $("slide-prev").disabled = slideIdx <= 0;
  $("slide-next").disabled = slideIdx >= segs.length - 1;
  showSlideImage();
}

// ── 投影片的畫面：YouTube 嵌入播放器的播放鈕、標題列等介面關不掉（暫停、播放中都有；試過截圖蓋上也不行），
// 所以第一次進入投影片模式時，請後端下載影片（1080p 優先）並在每則字幕的時間點擷取一張圖，用它蓋住播放器。
// 擷取是依字幕順序進行的，已經好的先用；還沒好的那幾則暫時看得到 YouTube 的介面。 ──
let slides = { video_id: null, status: "none", ready: 0, total: 0, stamp: 0 }, slidePoll = null;

const slideUrl = (i) => Source.url(`/api/slides/${videoId}/${i}.jpg?v=${slides.stamp || "p"}`);
const slideReady = (i) => slides.video_id === videoId && i >= 0 && i < (slides.status === "done" ? slides.total : slides.ready);

function showSlideImage() {
  const img = $("slide-img");
  if (!slideMode || !slideReady(slideIdx)) { img.hidden = true; return; }
  const url = slideUrl(slideIdx);
  if (img.getAttribute("src") !== url) img.src = url;
  img.hidden = false;
  for (const j of [slideIdx + 1, slideIdx - 1]) if (slideReady(j)) new Image().src = slideUrl(j); // 預先載入前後兩張：切換是即時的
}

function renderSlidePrep() {
  const box = $("slide-prep");
  const s = slides;
  box.hidden = !slideMode || s.video_id !== videoId || !(s.status === "running" || s.status === "error");
  if (box.hidden) return;
  if (s.status === "error") { box.textContent = t("slides_error"); box.title = s.error || ""; return; }
  box.title = "";
  box.textContent = s.stage === "extracting"
    ? t("slides_extracting", { n: s.ready, total: s.total })
    : t("slides_downloading", { pct: Math.round((s.progress || 0) * 100) });
}

function applySlides(s) {
  slides = s;
  renderSlidePrep();
  showSlideImage();
  // 這支影片有投影片畫面（擷取好了，或正在擷取）才出現「刪除投影片」
  $("slide-delete").hidden = !(s.video_id === videoId && (s.status === "done" || s.status === "running"));
  clearTimeout(slidePoll);
  if (s.status === "running" && slideMode) slidePoll = setTimeout(() => pollSlides(s.video_id), 1000);
}

async function pollSlides(id, method = "GET") {
  if (!slideMode || id !== videoId) return;
  try {
    const res = await fetch(`/api/slides/${id}`, { method });
    if (!res.ok || id !== videoId) return;
    applySlides(await res.json());
  } catch (_) { slidePoll = setTimeout(() => pollSlides(id), 3000); } // 暫時連不上：稍後再試
}

// 載入影片時查一下有沒有投影片畫面（只查，不會開始準備），決定要不要顯示「刪除投影片」
async function loadSlideStatus(id) {
  try {
    const res = await fetch(`/api/slides/${id}`);
    if (res.ok && id === videoId) applySlides(await res.json());
  } catch (_) {}
}

$("slide-delete").addEventListener("click", async () => {
  const id = videoId;
  if (!id) return;
  const v = library.find((x) => x.video_id === id);
  const mb = slides.bytes ? Math.max(1, Math.round(slides.bytes / 1e6)) : "?";
  if (!(await appConfirm(t("confirm_slide_delete", { name: v ? (v.title_trans || v.title) : id, mb }), { ok: t("modal_delete") }))) return;
  clearTimeout(slidePoll);
  const res = await fetch(`/api/slides/${id}`, { method: "DELETE" });
  if (!res.ok) { const detail = (await res.json()).detail; setStatus(() => serverMsg(detail), true); return; }
  if (id !== videoId) return;
  applySlides({ video_id: id, status: "none", ready: 0, total: slides.total, stamp: 0 }); // 畫面拿掉；投影片模式改回 YouTube 播放器
  setStatus(() => t("slide_deleted"));
});

// 進入投影片模式（或換了影片）時呼叫：已經準備好就直接用；沒有的話開始準備（已在處理就接著等）
function ensureSlides() {
  if (!slideMode || !videoId) return;
  if (slides.video_id === videoId && slides.status === "done") { showSlideImage(); return; }
  pollSlides(videoId, "POST");
}

function setSlideMode(on) {
  if (on === slideMode || !videoId) return;
  const t = player?.getCurrentTime?.() || 0;
  slideMode = on;
  $("stage").classList.toggle("slides", on);
  $("slide-toggle").setAttribute("aria-pressed", String(on));
  if (on) { slideIdx = Math.max(0, lastStarted(t)); ensureSlides(); } // 從目前這則開始；第一次會開始準備畫面
  else { clearTimeout(slidePoll); $("slide-img").hidden = true; renderSlidePrep(); }
  saveProgress();
  try { player?.destroy(); } catch (_) {}
  createPlayer(videoId, t, () => {
    if (player.isLocal) { if (on) gotoSlide(slideIdx); return; } // 本機播放器：暫停著 seek 就看得到那一格，不用靜音也不用等
    player.mute(); // 為了載入那一格畫面會短暫播放一下：先靜音
    if (on) gotoSlide(slideIdx);
    else { holdFrame = true; player.seekTo(t, true); } // 退出後停在原來的位置（開始播放時暫停並恢復聲音）
  });
}

$("slide-toggle").addEventListener("click", () => setSlideMode(!slideMode));
$("slide-prev").addEventListener("click", () => gotoSlide(slideIdx - 1));
$("slide-next").addEventListener("click", () => gotoSlide(slideIdx + 1));
document.addEventListener("keydown", (e) => {
  if (!slideMode || e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
  const step = { ArrowLeft: -1, PageUp: -1, ArrowRight: 1, PageDown: 1 }[e.key]; // 簡報遙控器送的通常是 PageUp／PageDown
  if (!step) return;
  e.preventDefault();
  gotoSlide(slideIdx + step);
});

// ── 播放進度：記錄在後端（cache/<id>/progress.json），下次開啟時接著看 ──
const resumeOf = (pos, dur) => (pos < 5 || (dur && pos > dur - 10) ? 0 : pos);

function saveProgress(ended = false) {
  // 只在確實播放過（播放中／暫停）且字幕已載入時記錄，避免用 0 覆蓋掉舊進度
  if (!player || !videoId || !segs.length || !player.getPlayerState) return;
  const st = player.getPlayerState();
  if (!ended && st !== PS.PLAYING && st !== PS.PAUSED) return;
  const id = videoId, dur = player.getDuration?.() || 0;
  const pos = ended ? 0 : player.getCurrentTime();
  fetch(`/api/progress/${id}`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ position: pos, duration: dur }),
    keepalive: true, // 關閉頁面時也能送出
  }).catch(() => {});
  const v = library.find((x) => x.video_id === id);
  if (v) { v.position = resumeOf(pos, dur); v.duration = dur; paintResume(v); }
}
setInterval(() => { if (player?.getPlayerState?.() === 1) saveProgress(); }, 5000);
addEventListener("pagehide", () => saveProgress());
document.addEventListener("visibilitychange", () => { if (document.hidden) saveProgress(); });

// ── 處理流程 ──
const STEP_OF = {
  queued: "subs", fetching_subtitles: "subs",
  downloading_audio: "stt", downloading_model: "stt", loading_model: "stt", preparing_audio: "stt",
  transcribing: "stt", translating: "trans",
};
const STEP_ORDER = ["subs", "stt", "trans"];
// 語音辨識要好一陣子：在進度條下方列出它的各個階段，讓使用者知道現在在做什麼。
// 「下載模型」只在模型還沒下載過時才會經過，所以有經過才列出來
const STT_STAGES = ["downloading_audio", "downloading_model", "loading_model", "preparing_audio", "transcribing"];
const STT_PCT = new Set(["downloading_audio", "downloading_model", "transcribing"]); // 有百分比的階段
let sttSeen = new Set();

function renderSttStages(j) {
  const box = $("stt-stages");
  const cur = STT_STAGES.indexOf(j.stage);
  if (cur >= 0) sttSeen.add(j.stage);
  box.hidden = !sttSeen.size; // 有字幕的影片不會經過這些階段
  if (box.hidden) return;
  const pct = Math.round((j.progress || 0) * 100);
  box.innerHTML = STT_STAGES
    .filter((s) => s !== "downloading_model" || sttSeen.has(s))
    .map((s) => {
      const i = STT_STAGES.indexOf(s);
      const state = cur < 0 || i < cur ? "done" : i === cur ? "active" : ""; // cur < 0：已經在翻譯，全部完成
      const extra = state === "active" && STT_PCT.has(s) && pct > 0 ? ` <b>${pct}%</b>` : "";
      return `<li class="${state}">${esc(t("sub_" + s))}${extra}</li>`;
    }).join("");
}

// 明顯的進度卡片：步驟、進度條、百分比；影片上也有提示（全螢幕時看得到）
function showProgress(j) {
  lastJob = j;
  const step = STEP_OF[j.stage] || "subs";
  const sttLi = document.querySelector('.steps [data-step="stt"]');
  if (step === "stt") sttLi.hidden = false; // 只有無字幕時才顯示「語音辨識」步驟
  const order = STEP_ORDER.indexOf(step);
  document.querySelectorAll(".steps li").forEach((li) => {
    const i = STEP_ORDER.indexOf(li.dataset.step);
    li.className = i < order ? "done" : i === order ? "active" : "";
  });

  const pct = Math.round((j.progress || 0) * 100);
  const determinate = (STT_PCT.has(j.stage) || j.stage === "translating") && pct > 0;
  let label = stageLabel(j.stage);
  if (j.stage === "translating") {
    label = j.total ? t("lbl_translating_n", { done: j.done, total: j.total }) : t("lbl_translating");
  } else if (STEP_OF[j.stage] === "stt") label = t("lbl_" + j.stage);
  else if (j.stage === "fetching_subtitles") label = t("lbl_fetching");
  renderSttStages(j);

  $("phint").textContent = partialShown ? t("hint_partial") : t("hint_wait");
  $("progress").hidden = false;
  $("progress").querySelector(".pbar").classList.toggle("indet", !determinate);
  $("progress").querySelector(".pbar").setAttribute("aria-valuenow", determinate ? pct : "");
  $("pfill").style.width = determinate ? `${pct}%` : "";
  $("plabel").textContent = label;
  $("ppct").textContent = determinate ? `${pct}%` : "";
  $("busy").hidden = false;
  $("busy-text").textContent = j.stage === "translating"
    ? (determinate ? t("busy_tr_pct", { pct }) : t("busy_tr")) : label;
}

function hideProgress() {
  lastJob = null;
  $("progress").hidden = true;
  $("busy").hidden = true;
  document.querySelector('.steps [data-step="stt"]').hidden = true;
  sttSeen = new Set();
  $("stt-stages").hidden = true;
}

// ── 影片標題（播放器下方）：有譯名時譯名為主、原標題為輔，與右側影片清單一致 ──
let curTitle = { title: "", trans: "" };
const libTrans = (id) => library.find((v) => v.video_id === id)?.title_trans || "";

const ytUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

// 外部連結（YouTube、GitHub）：桌面版的 WebView 不一定會把 target="_blank" 交給系統瀏覽器，
// 所以有桌面橋接時改由後端開啟；瀏覽器模式則維持一般的新分頁。
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-ext]");
  const api = window.pywebview && window.pywebview.api;
  if (!a || !api || !api.open_external) return;
  e.preventDefault();
  api.open_external(a.href);
});

function setTitle(title, trans) {
  curTitle = { title: title || "", trans: trans || "" };
  const el = $("vtitle");
  el.hidden = !title;
  if (!title) return;
  $("vt-yt").href = ytUrl(videoId);
  const both = trans && trans !== title;
  el.querySelector(".vt-main").textContent = both ? trans : title;
  const orig = el.querySelector(".vt-orig");
  orig.textContent = both ? title : "";
  orig.hidden = !both;
}

// 標題是在整支影片翻完時才翻譯的（或由舊快取背景補翻）：影片庫更新後若已有譯名，就補上
function syncTitleFromLibrary() {
  if (!videoId || !curTitle.title || curTitle.trans) return;
  const tt = libTrans(videoId);
  if (tt && tt !== curTitle.title) setTitle(curTitle.title, tt);
}

// 套用字幕資料（可能是翻譯到一半的部分字幕）
function applySubs(data) {
  setTitle(data.title, data.title_trans || libTrans(videoId));
  segs = data.segments;
  if (bmFor !== videoId) { bmFor = videoId; bookmarks = []; bmEditing = -1; loadBookmarks(videoId); } // 每支影片只載入一次
  $("bar").hidden = false;
  $("transcript").hidden = false; // 預設維持收合
  $("dl-srt").hidden = $("dl-vtt").hidden = $("export-current").hidden = !data.complete; // 下載、匯出需等翻譯完成
  window.glossarySync?.(data); // 術語表鈕也要等翻譯完成才出現
  renderVTags();
  renderList();
  if (slideMode) { // 換了影片（或字幕更新了）：停在目前位置的那一則
    if (slideIdx < 0) gotoSlide(Math.max(0, lastStarted(player?.getCurrentTime?.() || 0)));
    else syncSlideUi();
    if (data.complete) ensureSlides(); // 畫面要等字幕完成（時間點才固定）才能擷取
  } else if (data.complete && slides.video_id !== videoId) loadSlideStatus(videoId);
}

// 翻譯進行中：取得「已翻好的部分」就先讓使用者用，其餘由後端背景繼續翻
async function showPartial(id, my) {
  const res = await fetch(`/api/subtitles/${id}`);
  if (!res.ok || my !== runId) return;
  const data = await res.json();
  if (my !== runId || !data.segments?.length || data.complete) return;
  partialShown = true;
  applySubs(data);
  const info = { n: data.translated, total: data.segments.length };
  setStatus(() => t("status_partial", info));
}

async function pollJob(id, my) {
  let lastDone = -1;
  for (;;) {
    if (my !== runId) return false; // 使用者已切換到別支影片
    const j = await (await fetch(`/api/jobs/${id}`)).json();
    // 等回應的這段時間使用者可能已經移除／切換影片（resetView 已把進度卡藏起來）：不要再把它顯示回來，否則會永遠卡在畫面上
    if (my !== runId) return false;
    if (j.status === "error") throw new Error(j.error);
    if (j.status === "done") { hideProgress(); return true; }
    showProgress(j);
    // 每翻完一批就更新一次可用的字幕
    if (j.stage === "translating" && j.done > 0 && j.done !== lastDone) {
      lastDone = j.done;
      await showPartial(id, my);
    }
    await new Promise((r) => setTimeout(r, 700));
  }
}

function resetView() {
  cancelNotice = null; // 換影片或重設畫面：「已要求取消」的訊息不再是目前的狀態
  segs = []; videoId = null; current = -1; listCur = -1; follow = true; partialShown = false;
  slideIdx = -1; srch.cur = -1; // 搜尋字串與面板保留，換到下一支影片照樣搜尋
  bookmarks = []; bmFor = null; bmEditing = -1; bmDraft = ""; bmSeq++; setBmOpen(false); setFsBm(false); $("bm-wrap").hidden = $("sbm").hidden = true;
  if (slideMode) {
    // 換影片（或刪除、重新處理目前這支）：退出投影片模式。投影片模式的播放器沒有控制列、而且靜音，
    // 直接拆掉；接著載入的影片會建立一個正常的播放器（有控制列、有聲音）。
    // 不走 setSlideMode(false)：它會先替舊影片重建一次播放器，馬上又被換掉。
    slideMode = false;
    $("stage").classList.remove("slides");
    $("slide-toggle").setAttribute("aria-pressed", "false");
    try { player?.destroy(); } catch (_) {}
    player = null;
  }
  slides = { video_id: null, status: "none", ready: 0, total: 0, stamp: 0 };
  clearTimeout(slidePoll);
  local = { video_id: null, status: "none", progress: 0, bytes: 0 }; clearTimeout(localPoll);
  setEmbedBlocked(false); $("local-delete").hidden = true;
  $("slide-delete").hidden = true; $("slide-img").hidden = true;
  $("follow").hidden = true; $("retry").hidden = true;
  setTitle("", "");
  $("list").innerHTML = ""; $("overlay").innerHTML = "";
  $("bar").hidden = true; $("transcript").hidden = true;
  $("transcript").open = false;
  window.glossaryReset?.();
  hideProgress();
  renderLibrary();
}

// ── 啟動時載入上次看的影片 ──
// 記下最後開啟的影片 ID（只存在這台電腦的 localStorage），下次啟動時若它還在影片庫、也已處理完成，就直接載入並停在
// 上次的播放位置（不自動播放）。可以在設定面板關閉；預設開啟。
const RESUME_LAST_KEY = "tubetran.resumeLast";
// 上次看的影片依來源分開記：本機沿用原本的鍵，遠端伺服器各自一個
const lastKey = () => "tubetran.lastVideo" + (Source.id ? "." + Source.id : "");
window.getResumeLast = () => { try { return resumeLastEnabled(localStorage.getItem(RESUME_LAST_KEY)); } catch (_) { return true; } };
window.setResumeLast = (on) => { try { localStorage.setItem(RESUME_LAST_KEY, on ? "1" : "0"); } catch (_) {} };
// force：切換影片來源時用，不受「啟動時載入上次的影片」開關限制（那個開關只管啟動）
function openLastVideo(force = false) {
  if (videoId || (!force && (runId || !window.getResumeLast()))) return; // 使用者已經自己開了影片，或關閉了這個功能
  let id = null;
  try { id = localStorage.getItem(lastKey()); } catch (_) {}
  // 切換來源時，剛才看的可能是翻譯到一半的影片：也要接回去（啟動時則只載入已完成的）
  const keep = force && library.some((v) => v.video_id === id && (v.status === "done" || v.status === "running"));
  id = keep ? id : pickResumeVideo(id, library);
  if (id) openUrl(id, { cue: true });
}

async function openUrl(url, opts = {}) {
  if (window.glossaryConfirmLeave && !(await window.glossaryConfirmLeave())) return; // 術語表有未儲存的修改：問過才切換
  saveProgress(); // 切換前先記下目前這支的進度（此時 segs／videoId 仍是舊影片）
  const my = ++runId;
  resetView();
  let resumeAt = 0;
  try {
    setStatus(() => t("status_processing"));
    const res = await fetch("/api/process", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) throw new Error((await res.json()).detail);
    const info = await res.json();
    const id = info.video_id;
    resumeAt = info.position || 0;
    videoId = id;
    try { localStorage.setItem(lastKey(), id); } catch (_) {}
    renderLibrary();
    loadVideo(id, resumeAt, !!opts.cue).then(() => { if (my === runId) tryFocusPlayer(); });
    loadLibrary(); // 處理中的影片會立刻出現在右側清單
    // 之前翻到一半（或正在背景翻譯）的影片：先載入已翻好的部分，馬上就能用
    if (info.status !== "done") await showPartial(id, my);
    if (!(await pollJob(id, my))) return;
    const data = await (await fetch(`/api/subtitles/${id}`)).json();
    if (my !== runId) return;
    applySubs(data);
    const total = data.segments.length;
    const ranJob = info.status !== "done"; // 這次是新跑完的：若自動檢查有修正，提示使用者
    setStatus(() => {
      const fixed = ranJob && data.review ? reviewSummary(data.review) : "";
      return t("status_done", { via: viaLabel(data.via), total }) +
        (resumeAt ? t(opts.cue ? "resume_cued" : "resume_note", { time: fmt(resumeAt) }) : "") +
        (fixed ? t("auto_checked", { summary: fixed }) : "");
    });
    loadLibrary();
  } catch (err) {
    if (my === runId) {
      hideProgress(); setStatus(() => serverMsg(err.message), true);
      // 影片已開始處理才失敗（例如翻譯失敗、網路錯誤）：提供重試，從檢查點接著做
      if (videoId) { retryId = videoId; $("retry").hidden = false; }
      loadLibrary(); // 影片庫的卡片也標成失敗
    }
    if (/ANTHROPIC_API_KEY/.test(err.message)) window.openSettings?.(true); // 沒有金鑰：直接請使用者輸入
  }
}

let retryId = null;
$("retry").addEventListener("click", () => { if (retryId) openUrl(retryId); });

$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  wantPlayerFocus = true; // 焦點交給播放器（快捷鍵有效），不要留在輸入欄位
  tryFocusPlayer();
  openUrl($("url").value);
});

// 點進網址欄：全選，方便直接貼上新網址（已經在欄位裡時再點一下，才是移動游標）
let urlJustFocused = false;
$("url").addEventListener("focus", () => { $("url").select(); urlJustFocused = true; });
$("url").addEventListener("mouseup", (e) => { if (urlJustFocused) e.preventDefault(); urlJustFocused = false; });
$("url").addEventListener("blur", () => { urlJustFocused = false; });

// ── 影片庫（已快取的影片，含翻譯進行中／中斷的） ──
// cancelNotice：剛取消的「目前這支」影片的 ID。取消要等背景任務做完目前這一步才會真的結束，這段時間畫面下方顯示「已要求取消…」；
// 影片庫裡那一項消失（取消完成）時，要把訊息換成「已取消」，不然會一直像是還在取消。
let library = [], libRetry = 0, libTimer, libKey = "", cancelNotice = null, libError = "";
async function loadLibrary() {
  clearTimeout(libTimer);
  const src = Source.id; // 等回應時使用者可能已經切換來源：舊來源的結果不要蓋掉新的
  let fetched = true;
  libError = "";
  try {
    const res = await fetch("/api/library");
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || res.statusText);
    if (src !== Source.id) return;
    library = data;
  } catch (err) {
    if (src !== Source.id) return;
    library = []; fetched = false;
    if (src) libError = t("lib_remote_err", { name: Source.label(Source.remote || {}), err: serverMsg(err.message) });
  }
  if (fetched && cancelNotice && !library.some((v) => v.video_id === cancelNotice)) {
    cancelNotice = null;
    setStatus(() => t("status_cancelled"));
  }
  renderLibrary();
  const busy = library.some((v) => v.status === "running");
  const needTitle = library.some((v) => v.status === "done" && v.title_trans === null);
  if (busy) libTimer = setTimeout(loadLibrary, 2000); // 背景任務進行中：持續更新進度
  else if (needTitle && libRetry++ < 5) libTimer = setTimeout(loadLibrary, 4000); // 等舊快取的譯名補翻
  else {
    if (!needTitle) libRetry = 0;
    // 等背景補抓上架日期：查不到的後端會改回空字串，所以一定會停；遠端是舊版時沒有這個欄位（undefined），不等
    if (library.some((v) => v.upload_date === null)) libTimer = setTimeout(loadLibrary, 8000);
  }
}

// ── 搜尋與標籤篩選 ──
// libQuery：搜尋文字（比對原標題、譯名、標籤）；libTags：選取中的標籤（忽略大小寫，需同時符合）
// libUntagged：「無標籤」（只列出沒有任何標籤的影片），和一般標籤互斥——有標籤的影片不可能同時是無標籤
let libQuery = "", editingId = null, focusEditor = false, libUntagged = false;
const libTags = new Set();
const tagKey = (s) => s.toLowerCase();
const hasTag = (v, key) => (v.tags || []).some((x) => tagKey(x) === key);
const isUntagged = (v) => !(v.tags || []).length;

function toggleTagFilter(k) {
  libUntagged = false;
  libTags.has(k) ? libTags.delete(k) : libTags.add(k);
}

function filteredLibrary() {
  const q = libQuery.trim().toLowerCase();
  return library.filter((v) => {
    if (libUntagged && !isUntagged(v)) return false;
    for (const k of libTags) if (!hasTag(v, k)) return false;
    if (!q) return true;
    return [v.title, v.title_trans, ...(v.tags || [])].some((s) => (s || "").toLowerCase().includes(q));
  });
}

// 所有標籤與使用次數（同名不分大小寫，顯示第一次看到的寫法），次數多的在前
function allTags() {
  const m = new Map();
  for (const v of library) for (const tag of v.tags || []) {
    const k = tagKey(tag), cur = m.get(k);
    if (cur) cur.count++; else m.set(k, { label: tag, count: 1 });
  }
  return [...m].map(([key, o]) => ({ key, ...o }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function renderTagFilter(tags) {
  for (const k of [...libTags]) if (!tags.some((x) => x.key === k)) libTags.delete(k); // 標籤已不存在就取消選取
  const untagged = library.filter(isUntagged).length;
  // 「無標籤」固定排在最前面（即使還沒有任何標籤、或數量是 0 也有）；選了就照實篩選，沒有符合的影片時清單就是空的，
  // 不自動取消選取（否則點了沒反應）。要回到全部：再點一次，或按「清除篩選」
  const chips = [
    `<button type="button" class="tagchip untagged${libUntagged ? " on" : ""}" data-untagged aria-pressed="${libUntagged}" title="${esc(t("tag_untagged_title"))}">${esc(t("tag_untagged"))} <small>${untagged}</small></button>`,
    ...tags.map((x) =>
      `<button type="button" class="tagchip${libTags.has(x.key) ? " on" : ""}" data-tag="${esc(x.key)}" aria-pressed="${libTags.has(x.key)}" title="${esc(t("tag_filter_title", { tag: x.label }))}">${esc(x.label)} <small>${x.count}</small></button>`),
  ];
  const html = chips.join("");
  const box = $("tag-filter");
  if (box.dataset.html !== html) { box.dataset.html = html; box.innerHTML = html; }
  // 「清除篩選」在標籤列右側，固定不動（不在會捲動的標籤區裡）：有任何篩選條件時才出現
  $("tag-clear").hidden = !(libTags.size || libUntagged || libQuery.trim());
  syncTagToggle();
  $("tag-suggest").innerHTML = tags.map((x) => `<option value="${esc(x.label)}">`).join("");
}

// 標籤列平時收成一行：一行放不下的標籤先隱藏（.fold），最後面接一個「更多 +N」；點了展開全部，
// 展開後最後面是「收合」。展開與否只是顯示偏好，記在瀏覽器（讀寫失敗就當收合）。
let tagsOpen = false;
try { tagsOpen = localStorage.getItem("tubetran.tagsOpen") === "1"; } catch (_) {}
function syncTagToggle() {
  const box = $("tag-filter"), bar = $("tag-bar");
  bar.classList.toggle("open", tagsOpen);
  // 內容、寬度、展開狀態、語言都沒變就不重算（影片庫每 2 秒更新一次，不要每次都動到按鈕）
  const sig = [box.dataset.html, tagsOpen, $("tag-clear").hidden, bar.clientWidth, effLang()].join("|");
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  if (!tagsOpen) box.scrollTop = 0; // 展開時捲動過再收合：收合的那一行不能停在捲動後的位置（展開時則保留捲動位置）
  const chips = [...box.querySelectorAll(".tagchip:not(.more)")];
  box.querySelector(".more")?.remove();
  for (const c of chips) c.classList.remove("fold");
  if (!chips.length || box.scrollHeight <= 24) return; // 一行放得下：不需要按鈕（收合時 scrollHeight 仍是完整高度）

  const more = document.createElement("button");
  more.type = "button";
  more.className = "tagchip more";
  more.dataset.tagmore = "";
  more.setAttribute("aria-expanded", String(tagsOpen));
  more.title = t(tagsOpen ? "tag_less_title" : "tag_more_title");
  box.appendChild(more);
  if (tagsOpen) { more.textContent = t("tag_less"); return; }

  // 收合：先收起掉到第二行以後的標籤，再從最後面一個一個收起，直到「更多 +N」也放得進第一行
  const top = chips[0].getBoundingClientRect().top;
  const onFirstRow = (el) => Math.abs(el.getBoundingClientRect().top - top) < 4;
  let visible = chips.filter(onFirstRow).length;
  chips.forEach((c, i) => c.classList.toggle("fold", i >= visible));
  for (;;) {
    more.textContent = t("tag_more", { n: chips.length - visible });
    if (visible <= 1 || onFirstRow(more)) break;
    chips[--visible].classList.add("fold");
  }
}
// 側欄寬度改變（視窗縮放、換成窄版面）時，一行能放的標籤數跟著變
if (window.ResizeObserver) new ResizeObserver(syncTagToggle).observe($("tag-bar"));
$("tag-clear").addEventListener("click", () => {
  libTags.clear(); libUntagged = false; libQuery = ""; $("lib-search").value = ""; renderLibrary();
});

function renderLibrary() {
  $("lib-tools").hidden = $("lib-search").hidden = $("lib-export").hidden = !library.length; // 空的時只留「匯入」
  if (!library.length) {
    libKey = "";
    $("tag-filter").dataset.html = ""; $("tag-filter").innerHTML = "";
    $("library").innerHTML = libError
      ? `<div class="lib-empty err">${esc(libError)}</div>`
      : `<div class="lib-empty">${t("lib_empty")}</div>`;
    $("lib-export-view").hidden = true;
    renderVTags();
    return;
  }
  renderTagFilter(allTags());
  syncExportView();
  const shown = filteredLibrary();
  // 只有清單結構改變時才整個重畫（避免縮圖閃爍、失去 hover／焦點）；進度只做局部更新
  const key = JSON.stringify([
    videoId, editingId, [...libTags], libUntagged, // 選取中的標籤也要算：卡片上標籤的「選取」樣式會跟著變
    shown.map((v) => [v.video_id, v.status, v.stage === "cancelling", v.title, v.title_trans, v.tags, v.upload_date]),
  ]);
  if (key !== libKey) {
    libKey = key;
    // 重畫前記下標籤輸入框的內容與焦點，避免背景進度更新時打到一半的字消失
    const ae = document.activeElement;
    const keep = ae?.classList?.contains("tag-input") ? { value: ae.value, id: ae.closest(".item")?.dataset.id } : null;
    $("library").innerHTML = shown.length
      ? libraryHtml(shown)
      : `<div class="lib-empty">${t("lib_no_match")}</div>`;
    if (editingId) {
      const inp = document.querySelector(`.item[data-id="${editingId}"] .tag-input`);
      if (inp) {
        if (keep && keep.id === editingId) inp.value = keep.value;
        if (focusEditor || keep) inp.focus();
      }
      focusEditor = false;
    }
  }
  shown.forEach((v) => { paintResume(v); paintStatus(v); });
  syncTitleFromLibrary();
  renderVTags();
}

// 標籤列：點標籤可篩選；「＋ 標籤」進入編輯。編輯中改顯示可移除的標籤與輸入框
// 標籤編輯區的內容（可移除的標籤＋輸入框＋✓）：影片卡片與播放器下方共用
function tagEditorInner(v) {
  return `${(v.tags || []).map((x) => `<span class="tagchip mine">${esc(x)}<button type="button" data-tagdel="${esc(x)}" title="${esc(t("tag_remove", { tag: x }))}" aria-label="${esc(t("tag_remove", { tag: x }))}">×</button></span>`).join("")}
      <input class="tag-input" list="tag-suggest" maxlength="20" autocomplete="off" placeholder="${esc(t("tag_input_ph"))}" aria-label="${esc(t("tag_input_ph"))}">
      <button type="button" class="tagchip on" data-tagdone title="${esc(t("tag_done"))}" aria-label="${esc(t("tag_done"))}">✓</button>`;
}

// 播放器下方：目前這支影片的標籤，常駐可編輯。輸入中的字與焦點在重畫時保留
let vtKey = "", vtFocus = false;
function renderVTags() {
  const box = $("vtags"), v = videoId && library.find((x) => x.video_id === videoId);
  if (!v) { box.hidden = true; vtKey = ""; return; }
  box.hidden = false;
  const key = JSON.stringify([v.video_id, v.tags, effLang()]);
  if (key === vtKey) return;
  vtKey = key;
  const ae = document.activeElement;
  const keep = box.contains(ae) && ae.classList.contains("tag-input") ? ae.value : null;
  box.innerHTML = tagEditorInner(v);
  const inp = box.querySelector(".tag-input");
  if (keep !== null) inp.value = keep;
  if (keep !== null || vtFocus) inp.focus();
  vtFocus = false;
}

// 輸入框裡的字加入標籤；回傳有沒有字（✓ 用來判斷是「加入」還是「完成」）
function commitTagInput(inp) {
  const val = inp.value;
  if (!val.trim()) return false;
  inp.value = ""; // 先清空：addTag 會同步重畫，重畫時會保留輸入框目前的內容
  const id = inp.closest(".item")?.dataset.id || videoId;
  if (inp.closest("#vtags")) vtFocus = true; else focusEditor = true;
  addTag(id, val);
  return true;
}

function tagsHtml(v) {
  const tags = v.tags || [];
  if (v.video_id === editingId) {
    return `<div class="tag-editor">${tagEditorInner(v)}</div>`;
  }
  return `<div class="tags">
    ${tags.map((x) => `<button type="button" class="tagchip${libTags.has(tagKey(x)) ? " on" : ""}" data-tag="${esc(tagKey(x))}">${esc(x)}</button>`).join("")}
    <button type="button" class="tagchip add" data-tagedit="${v.video_id}" title="${esc(t("tag_add_title"))}">${esc(t("tag_add"))}</button>
  </div>`;
}

// 儲存標籤：先樂觀更新畫面，再送到後端；請求依序送出，避免快速連續操作時舊結果蓋掉新結果
let tagQueue = Promise.resolve();
function saveTags(id, tags) {
  const cur = () => library.find((x) => x.video_id === id);
  const v = cur();
  if (!v) return;
  const prev = v.tags || [];
  v.tags = tags;
  renderLibrary();
  tagQueue = tagQueue.then(async () => {
    try {
      const res = await fetch(`/api/library/${id}/tags`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tags }),
      });
      if (!res.ok) throw new Error((await res.json()).detail);
      const saved = (await res.json()).tags;
      if (cur()) cur().tags = saved; // 以後端整理過的結果為準（去重、截斷）
    } catch (err) {
      if (cur()) cur().tags = prev;
      setStatus(() => serverMsg(err.message), true);
    }
    renderLibrary();
  });
}

function addTag(id, raw) {
  const v = library.find((x) => x.video_id === id);
  const tag = raw.replace(/\s+/g, " ").trim().slice(0, 20);
  if (!v || !tag) return;
  if (hasTag(v, tagKey(tag))) return;
  saveTags(id, [...(v.tags || []), tag]);
}

// YouTube 的上架日期（後端給 YYYYMMDD）：當成當地日期顯示，不做時區換算，免得差一天
function pubDate(v) {
  const m = /^(\d{4})(\d\d)(\d\d)$/.exec(v.upload_date || "");
  return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString(effLang()) : "";
}

// 卡片的 tooltip：標題（譯名／原標題）與字幕資訊（來源、句數、翻譯日期、看到哪裡）。
// 這些資訊不佔卡片版面，滑過卡片才顯示；看到哪裡由 paintResume 隨播放更新。
function cardTip(v) {
  const names = v.title_trans && v.title_trans !== v.title ? [v.title_trans, v.title] : [v.title];
  const meta = t(v.status === "done" ? "meta" : "meta_undone", { via: viaLabel(v.via), count: v.count, date: new Date(v.mtime * 1000).toLocaleDateString(effLang()) });
  const seen = v.position > 0 ? t("seen", { time: fmt(v.position) }) : "";
  const err = v.status === "error" && v.error ? ["", serverMsg(v.error)] : []; // 滑過卡片可看到失敗原因
  return [...names, meta + seen, ...err].join("\n");
}

// 失敗或中斷的影片：可以重試（從檢查點接著翻，已翻好的句子不會重翻）
const canRetry = (v) => v.status === "error" || v.status === "paused";

function libraryHtml(list) {
  return list.map((v) => `
    <div class="item${v.video_id === videoId ? " active" : ""}${v.status !== "done" ? ` pending ${v.status}` : ""}${v.stage === "cancelling" ? " cancelling" : ""}" data-id="${v.video_id}" role="button" tabindex="0" title="${esc(cardTip(v))}">
      <div class="pfill"><i></i></div>
      <div class="thumb">
        <img loading="lazy" alt="" src="https://i.ytimg.com/vi/${v.video_id}/mqdefault.jpg">
        <div class="resume" hidden><i></i></div>
        ${tagsHtml(v)}
      </div>
      <div class="info">
        ${v.title_trans && v.title_trans !== v.title
          ? `<div class="name">${esc(v.title_trans)}</div><div class="orig">${esc(v.title)}</div>`
          : `<div class="name">${esc(v.title)}</div>`}
        ${pubDate(v) ? `<div class="pub">${esc(t("pub", { date: pubDate(v) }))}</div>` : ""}
        <div class="state" hidden></div>
      </div>
      <a class="yt${v.status === "done" ? " r4" : canRetry(v) ? " r3" : ""}" data-ext target="_blank" rel="noopener noreferrer" href="${ytUrl(v.video_id)}" title="${esc(t("yt_open_tip"))}" aria-label="${esc(t("yt_open"))}">${EXT_ICON}</a>
      ${v.status === "done" ? `<button class="redo" type="button" data-redo="${v.video_id}" title="${esc(t("redo"))}" aria-label="${esc(t("redo"))}">${REDO_ICON}</button>` : ""}
      ${canRetry(v) ? `<button class="redo retry" type="button" data-retry="${v.video_id}" title="${esc(t("retry_tip"))}" aria-label="${esc(t("retry"))}">${REDO_ICON}</button>` : ""}
      <button class="del" type="button" data-del="${v.video_id}" title="${esc(t("del"))}" aria-label="${esc(t("del"))}">✕</button>
    </div>`).join("");
}

// 單色向量圖示（currentColor）：在 YouTube 開啟（外連箭頭）
const EXT_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>`;

// 單色向量圖示（currentColor）：重新處理（循環箭頭）
const REDO_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>`;

// ── 重新處理：丟掉目前的翻譯，重新取得字幕並以整句重新翻譯（會呼叫 Claude，所以先確認） ──
async function reprocessVideo(id) {
  const v = library.find((x) => x.video_id === id);
  const name = v ? (v.title_trans || v.title) : id;
  if (!(await appConfirm(t("confirm_redo", { name }), { ok: t("modal_redo") }))) return;
  try {
    const res = await fetch(`/api/library/${id}/reprocess`, { method: "POST" });
    if (!res.ok) throw new Error((await res.json()).detail);
  } catch (err) {
    setStatus(() => serverMsg(err.message), true);
    if (/ANTHROPIC_API_KEY/.test(err.message)) window.openSettings?.(true);
    return;
  }
  openUrl(id); // 切到這支影片，顯示處理進度；翻好的部分會先出現
}

// ── 字幕檢查：合併重複、修正時序（後端以本機規則處理，不呼叫 Claude） ──
function reviewSummary(r) {
  const parts = [];
  if (r.merged) parts.push(t("rv_merged", { n: r.merged }));
  if (r.retimed) parts.push(t("rv_retimed", { n: r.retimed }));
  if (r.reordered) parts.push(t("rv_reordered", { n: r.reordered }));
  if (r.dropped) parts.push(t("rv_dropped", { n: r.dropped }));
  if (r.repaired) parts.push(t("rv_repaired", { n: r.repaired }));
  return parts.join(t("rv_sep"));
}


// 尚未完成的影片：半透明＋由左向右填滿的進度，讓使用者知道工作還在進行、沒有被丟棄
function paintStatus(v) {
  const el = document.querySelector(`.item[data-id="${v.video_id}"]`);
  if (!el) return;
  const pending = v.status !== "done";
  const pct = Math.round((v.progress || 0) * 100);
  const indet = v.status === "running" && (v.stage !== "translating" || pct === 0);
  el.classList.toggle("indet", indet);
  el.querySelector(".pfill i").style.width = pending && !indet ? `${pct}%` : "";
  const state = el.querySelector(".state");
  state.hidden = !pending;
  if (v.status === "running" && v.stage === "cancelling") {
    state.textContent = t("lib_cancelling");
  } else if (v.status === "running") {
    state.textContent = v.stage === "translating" && pct > 0
      ? t("lib_running_pct", { pct })
      : t("lib_stage", { stage: I18N["zh-TW"]["stage_" + v.stage] ? stageLabel(v.stage) : t("lib_processing") });
  } else if (v.status === "error") {
    state.textContent = t("lib_error", { pct }); // 失敗原因放在卡片的 tooltip（cardTip）
  } else if (pending) {
    state.textContent = t("lib_paused", { pct });
  }
}

// 影片庫項目上的觀看進度條（疊在縮圖上）；「看到哪裡」的文字則更新在卡片的 tooltip 裡
function paintResume(v) {
  const el = document.querySelector(`.item[data-id="${v.video_id}"]`);
  if (!el) return;
  const has = v.position > 0;
  el.title = cardTip(v);
  const bar = el.querySelector(".resume");
  bar.hidden = !(has && v.duration);
  bar.firstElementChild.style.width = `${Math.min(100, (v.position / (v.duration || 1)) * 100)}%`;
}

async function deleteVideo(id) {
  const v = library.find((x) => x.video_id === id);
  const name = v ? (v.title_trans || v.title) : id;
  const running = v?.status === "running";
  if (!(await appConfirm(t(running ? "confirm_cancel" : "confirm_delete", { name }),
    running ? { ok: t("modal_cancel_job"), cancel: t("modal_keep_job") } : { ok: t("modal_delete") }))) return;
  const res = await fetch(`/api/library/${id}`, { method: "DELETE" });
  if (!res.ok) {
    const detail = (await res.json()).detail;
    setStatus(() => serverMsg(detail), true);
    return;
  }
  const cancelling = res.status === 202; // 處理中：後端已要求任務取消，它結束後才會真的清掉
  if (id === videoId) {
    ++runId;
    try { player?.stopVideo(); } catch (_) {}
    resetView();
    $("empty").hidden = false;
    $("stage").classList.add("no-video"); // 播放器會停在剛才的縮圖，要藏起來才看得到提示
    setStatus(() => t(cancelling ? "status_cancelling" : "status_deleted"));
    cancelNotice = cancelling ? id : null; // 取消完成時由 loadLibrary 換成「已取消」（resetView 已經清過，所以要在它之後設定）
  }
  loadLibrary(); // 還有處理中的項目就會持續更新，取消完成後那一項會自己消失
}

// ── 下載檔案（匯出檔、SRT／VTT）──
// 桌面版的 WebView 不允許直接下載，改由桌面版跳出「另存新檔」對話框；瀏覽器則照一般方式下載。
// 回傳 {saved: 路徑}（桌面版）、{downloaded: true}（瀏覽器）、{cancelled: true}，失敗時丟出錯誤。
async function downloadFile(path) {
  path = Source.url(path); // 看的是遠端伺服器時，改走本機後端的代理網址
  const api = window.pywebview?.api;
  if (typeof api?.save_download === "function") {
    const r = await api.save_download(path);
    if (r?.error) throw new Error(r.error);
    return r || { cancelled: true };
  }
  const res = await fetch(path);
  if (!res.ok) throw new Error((await res.json()).detail);
  // 檔名：優先用 filename*（UTF-8，中文檔名），其次 filename
  const disp = res.headers.get("Content-Disposition") || "";
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disp)?.[1];
  const name = (utf8 && decodeURIComponent(utf8.trim())) || /filename="([^"]+)"/.exec(disp)?.[1] || "tubetran.json";
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(await res.blob()), download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return { downloaded: true };
}

// SRT／VTT 下載鈕：桌面版改走「另存新檔」（瀏覽器維持一般的連結下載）
document.addEventListener("click", async (e) => {
  const a = e.target.closest("a[data-dl]");
  if (!a || typeof window.pywebview?.api?.save_download !== "function") return;
  e.preventDefault();
  try {
    const r = await downloadFile(a.getAttribute("href"));
    if (r.saved) setStatus(() => t("dl_saved", { path: r.saved }));
  } catch (err) { setStatus(() => serverMsg(err.message), true); }
});

// 匯出（只匯出已翻譯完成的），打包成一個 .json 檔：
// 影片庫上方的「匯出全部」＝所有影片；播放器下方工具列的「匯出」＝目前播放的這支（翻譯完成才出現）
const doneIds = () => library.filter((v) => v.status === "done").map((v) => v.video_id);
$("lib-export").addEventListener("click", () => exportVideos(null));
$("export-current").addEventListener("click", () => { if (videoId) exportVideos([videoId]); });
// 目前篩選（標籤／無標籤／搜尋）結果裡已翻譯完成的影片；沒套用篩選時按鈕不出現
const filterActive = () => !!(libTags.size || libUntagged || libQuery.trim());
const viewIds = () => filteredLibrary().filter((v) => v.status === "done").map((v) => v.video_id);
$("lib-export-view").addEventListener("click", () => { const ids = viewIds(); if (ids.length) exportVideos(ids); });
function syncExportView() {
  const btn = $("lib-export-view"), n = viewIds().length;
  btn.hidden = !library.length || !filterActive() || !n;
  btn.title = t("lib_export_view_tip", { n });
  btn.setAttribute("aria-label", t("lib_export_view", { n }));
}

async function exportVideos(ids) {
  const n = ids ? ids.length : doneIds().length;
  setStatus(() => t("io_exporting"));
  try {
    const r = await downloadFile(ids ? `/api/export?ids=${ids.join(",")}` : "/api/export"); // 不指定 ids：全部
    if (r.saved) setStatus(() => t("io_exported", { n, path: r.saved }));
    else if (r.cancelled) setStatus(() => t("io_cancelled"));
    else setStatus(() => t("io_downloaded", { n })); // 瀏覽器：存到瀏覽器的下載資料夾
  } catch (err) { setStatus(() => serverMsg(err.message), true); }
}

// 匯入：選一個或多個匯出檔；已經有的影片略過、不覆蓋
$("lib-import").addEventListener("click", () => $("lib-import-file").click());
$("lib-import-file").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  e.target.value = ""; // 同一個檔案再選一次也要觸發
  if (!files.length) return;
  setStatus(() => t("io_importing"));
  const total = { imported: 0, skipped: 0, invalid: 0 }, bad = [];
  for (const f of files) {
    let bundle;
    try { bundle = JSON.parse(await f.text()); } catch (_) { bad.push(f.name); continue; }
    const res = await fetch("/api/import", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bundle),
    });
    if (!res.ok) { bad.push(f.name); continue; }
    const r = await res.json();
    total.imported += r.imported.length; total.skipped += r.skipped.length; total.invalid += r.invalid;
  }
  setStatus(() => {
    let msg = total.imported ? t("io_imported", { n: total.imported }) : t("io_nothing");
    if (total.skipped) msg += t("io_skipped", { n: total.skipped });
    if (total.invalid) msg += t("io_invalid", { n: total.invalid });
    return msg + bad.map((name) => "　·　" + t("io_bad_file", { name })).join("");
  }, !total.imported && (bad.length > 0 || total.invalid > 0));
  loadLibrary();
});

// 篩選列：點標籤切換（可複選）、清除篩選、搜尋
$("tag-filter").addEventListener("click", (e) => {
  if (e.target.closest("[data-tagmore]")) {
    tagsOpen = !tagsOpen;
    try { localStorage.setItem("tubetran.tagsOpen", tagsOpen ? "1" : "0"); } catch (_) {}
    syncTagToggle();
    return;
  }
  if (e.target.closest("[data-untagged]")) { libUntagged = !libUntagged; libTags.clear(); renderLibrary(); return; }
  const chip = e.target.closest("[data-tag]");
  if (!chip) return;
  toggleTagFilter(chip.dataset.tag);
  renderLibrary();
});
$("lib-search").addEventListener("input", (e) => { libQuery = e.target.value; renderLibrary(); });

$("library").addEventListener("click", (e) => {
  // 標籤相關的點擊都不應該開啟影片
  const tag = e.target.closest("[data-tag]");
  if (tag) { e.stopPropagation(); toggleTagFilter(tag.dataset.tag); renderLibrary(); return; }
  const edit = e.target.closest("[data-tagedit]");
  if (edit) { e.stopPropagation(); editingId = edit.dataset.tagedit; focusEditor = true; renderLibrary(); return; }
  const tdel = e.target.closest("[data-tagdel]");
  if (tdel) {
    e.stopPropagation();
    const id = tdel.closest(".item").dataset.id, v = library.find((x) => x.video_id === id);
    if (v) { focusEditor = true; saveTags(id, (v.tags || []).filter((x) => x !== tdel.dataset.tagdel)); }
    return;
  }
  const done = e.target.closest("[data-tagdone]");
  if (done) {
    e.stopPropagation();
    // 輸入框有字：把它加入標籤並繼續編輯；沒有字才結束編輯
    if (!commitTagInput(done.parentElement.querySelector(".tag-input"))) { editingId = null; renderLibrary(); }
    return;
  }
  if (e.target.closest(".tag-editor")) return;
  if (e.target.closest("[data-ext]")) return; // 外部連結：只開 YouTube，不要同時開啟影片（開啟動作由上面的全域處理）
  const del =e.target.closest("[data-del]");
  if (del) { e.stopPropagation(); deleteVideo(del.dataset.del); return; }
  const redo = e.target.closest("[data-redo]");
  if (redo) { e.stopPropagation(); reprocessVideo(redo.dataset.redo); return; }
  const retry = e.target.closest("[data-retry]");
  if (retry) { e.stopPropagation(); openUrl(retry.dataset.retry); return; } // 重新開啟就會從檢查點接著翻
  const item = e.target.closest(".item");
  if (!item) return;
  // 點目前這支：失敗過的話就重試，否則不用重新載入
  if (item.dataset.id !== videoId || canRetry(library.find((v) => v.video_id === videoId) || {})) openUrl(item.dataset.id);
});
// 標籤輸入框的鍵盤與選單處理：影片卡片與播放器下方共用
function tagInputKey(e) {
  if (!e.target.classList.contains("tag-input")) return false;
  if (e.isComposing || e.keyCode === 229) return true; // 輸入法選字中（例如注音按 Enter 確認），不要當成新增
  const inVt = !!e.target.closest("#vtags");
  const id = e.target.closest(".item")?.dataset.id || videoId, v = library.find((x) => x.video_id === id);
  if (e.key === "Enter" || e.key === ",") {
    e.preventDefault();
    commitTagInput(e.target);
  } else if (e.key === "Backspace" && !e.target.value && v?.tags?.length) {
    if (inVt) vtFocus = true; else focusEditor = true;
    saveTags(id, v.tags.slice(0, -1)); // 輸入框是空的時按 Backspace：移除最後一個標籤
  } else if (e.key === "Escape") {
    if (inVt) e.target.blur(); else { editingId = null; renderLibrary(); }
  }
  return true;
}
// 從建議清單（datalist）點選既有標籤：直接加入。這種輸入事件不是打字（inputType 為空或 insertReplacementText）
function tagInputPick(e) {
  if (!e.target.classList.contains("tag-input")) return;
  if (e.inputType && e.inputType !== "insertReplacementText") return;
  const val = e.target.value.trim().toLowerCase();
  if (val && allTags().some((x) => tagKey(x.label) === val)) commitTagInput(e.target);
}
$("vtags").addEventListener("keydown", tagInputKey);
$("vtags").addEventListener("input", tagInputPick);
$("library").addEventListener("input", tagInputPick);
$("vtags").addEventListener("click", (e) => {
  const tdel = e.target.closest("[data-tagdel]");
  if (tdel) {
    const v = library.find((x) => x.video_id === videoId);
    if (v) { vtFocus = true; saveTags(videoId, (v.tags || []).filter((x) => x !== tdel.dataset.tagdel)); }
    return;
  }
  // ✓：輸入框有字就加入；沒有字就只是把焦點收起來
  if (e.target.closest("[data-tagdone]")) {
    const inp = $("vtags").querySelector(".tag-input");
    if (!commitTagInput(inp)) inp.blur();
  }
});
$("library").addEventListener("keydown", (e) => {
  if (tagInputKey(e)) return;
  if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("item")) {
    e.preventDefault();
    if (e.target.dataset.id !== videoId) openUrl(e.target.dataset.id);
  }
});

// 切換影片來源（本機／遠端伺服器）：收掉目前這支（進度記回原本的來源），換成新來源的影片庫
// 原本那個來源看到哪一支，已經由 openUrl 記在它自己的 lastKey（連同 saveProgress 存的位置）；
// 換過去之後就載入新來源上次看的那一支，停在上次的位置（不自動播放）。
window.onSourceChange = async () => {
  runId++; // 進行中的輪詢作廢
  clearTimeout(libTimer);
  try { player?.stopVideo(); } catch (_) {} // 播放器還是舊來源的影片：停掉並顯示空白提示
  library = []; libError = ""; libKey = "";
  resetView(); // 進度已由 source.js 在換來源之前存好
  $("empty").hidden = false;
  $("stage").classList.add("no-video");
  setStatus(() => "");
  await loadLibrary();
  openLastVideo(true);
};

// 啟動：先取得遠端伺服器清單（確認上次選的來源還在），再載入影片庫；上次選的是遠端卻連不上，就改回本機
async function startup() {
  await Source.init();
  const remote = Source.remote;
  await loadLibrary();
  if (Source.id && libError) {
    Source.useLocal();
    await loadLibrary();
    setStatus(() => t("src_fallback", { name: Source.label(remote) }));
  }
  openLastVideo();
}

applyStaticI18n();
paintCtrls();
startup();
