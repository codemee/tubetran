// 影片來源：本機，或設定中的遠端伺服器（以 --server 模式執行的其他機器）。
// 選了遠端時，所有 /api/... 請求都改走本機後端的 /remote/<id>/api/...，由本機後端轉送過去
// （設定與模型清單除外，永遠是本機的）。要在最前面載入：它會包裝 window.fetch。
// 依賴 i18n.js 的 t()；app.js 提供 window.onSourceChange(id)。
(function () {
  const KEY = "tubetran.source";
  const LOCAL_ONLY = /^\/api\/(settings|models)(\?|$)/;
  const nativeFetch = window.fetch.bind(window);

  let id = "";
  try { id = localStorage.getItem(KEY) || ""; } catch (_) {}
  if (!/^[a-f0-9]{8}$/.test(id)) id = "";
  let remotes = [];

  // 把 /api/ 開頭的路徑換成目前來源的網址（已經換過、或不是 /api/ 的原樣回傳）
  const url = (p) => (id && p.startsWith("/api/") && !LOCAL_ONLY.test(p) ? `/remote/${id}${p}` : p);
  window.fetch = (input, init) => nativeFetch(typeof input === "string" ? url(input) : input, init);

  const remote = () => remotes.find((r) => r.id === id) || null;
  const label = (r) => r.name || `${r.host}:${r.port}`;

  function paint() {
    const sel = document.getElementById("src-select"), box = document.getElementById("src-box");
    if (!sel) return;
    box.hidden = !remotes.length; // 沒設定遠端伺服器就不出現
    sel.replaceChildren(new Option(t("src_local"), ""), ...remotes.map((r) => new Option(label(r), r.id)));
    sel.value = id;
  }

  function persist() { try { id ? localStorage.setItem(KEY, id) : localStorage.removeItem(KEY); } catch (_) {} }

  // 套用設定裡的遠端清單。目前選的伺服器不在了就退回本機；回傳來源是否因此改變
  function setRemotes(list) {
    remotes = list || [];
    let changed = false;
    if (id && !remote()) { id = ""; persist(); changed = true; }
    paint();
    return changed;
  }

  async function init() {
    try { setRemotes((await (await nativeFetch("/api/settings")).json()).remotes); } catch (_) { setRemotes([]); }
  }

  document.getElementById("src-select")?.addEventListener("change", async (e) => {
    const next = e.target.value;
    if (window.glossaryConfirmLeave && !(await window.glossaryConfirmLeave())) { e.target.value = id; return; } // 術語表有未儲存的修改：問過才切換
    try { window.saveProgress?.(); } catch (_) {} // 目前這支的進度要記回原本的來源，所以先存、再換來源
    id = next;
    persist();
    window.onSourceChange?.(id);
  });

  // 啟動時上次的遠端伺服器連不上：改回本機
  function useLocal() { id = ""; persist(); paint(); }

  window.repaintSource = paint;
  window.Source = {
    get id() { return id; },
    get remote() { return remote(); },
    label, url, init, setRemotes, useLocal,
  };
})();
