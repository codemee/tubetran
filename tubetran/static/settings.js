// 設定面板：API 金鑰（只顯示遮罩後的內容）、翻譯模型、STT 模型。
// 依賴 app.js 的 $、setStatus 與 i18n.js 的 t()、serverMsg()。
(function () {
  const btn = $("settings-btn"), panel = $("settings-panel");
  const keyIn = $("set-key"), tSel = $("set-tmodel"), wSel = $("set-wmodel");
  let masked = "";           // 後端回傳的遮罩字串；輸入框內容沒變就代表「不更換金鑰」
  let state = null;          // 最近一次的 /api/settings
  let models = null;         // 最近一次的 /api/models
  let msg = { key: "", err: false }; // 底部訊息（語系切換時要能重新翻譯）

  const isOpen = () => !panel.hidden;

  function setMsg(key, err = false, params) {
    msg = { key, err, params };
    paintMsg();
  }
  function paintMsg() {
    const el = $("set-msg");
    el.textContent = msg.key ? t(msg.key, msg.params) : "";
    el.className = msg.err ? "err" : "";
  }

  // 「伺服器」分頁底部訊息
  let rmsg = { key: "", err: false };
  function setRMsg(key, err = false, params) { rmsg = { key, err, params }; paintRMsg(); }
  function paintRMsg() {
    const el = $("set-remote-msg");
    el.textContent = rmsg.key ? t(rmsg.key, rmsg.params) : "";
    el.className = rmsg.err ? "err" : "";
  }

  function fillSelect(sel, ids, labels, current) {
    sel.replaceChildren();
    const list = ids.includes(current) || !current ? ids : [current, ...ids];
    for (const id of list) {
      const o = document.createElement("option");
      o.value = id;
      o.textContent = !ids.includes(id) ? t("set_current", { id }) : (labels[id] || id);
      sel.appendChild(o);
    }
    sel.value = current;
  }

  // ── 遠端伺服器：每列一台，按「儲存」才送出 ──
  const remoteBox = $("set-remotes");
  function addRemoteRow(r = {}) {
    const row = document.createElement("div");
    row.className = "remote-row";
    row.dataset.id = r.id || "";
    const input = (cls, val, type, phKey, extra = {}) => {
      const el = Object.assign(document.createElement("input"), { type, className: cls, value: val ?? "", spellcheck: false, autocomplete: "off", ...extra });
      el.dataset.phKey = phKey;
      el.placeholder = t(phKey);
      el.setAttribute("aria-label", t(phKey));
      return el;
    };
    const del = Object.assign(document.createElement("button"), { type: "button", className: "btn icon", textContent: "−" });
    del.dataset.rm = "";
    del.title = t("set_remote_remove");
    del.setAttribute("aria-label", del.title);
    row.append(
      input("r-name", r.name, "text", "set_remote_name_ph", { maxLength: 40 }),
      input("r-host", r.host, "text", "set_remote_host_ph", { maxLength: 253 }),
      input("r-port", r.port ?? 8000, "number", "set_remote_port_ph", { min: 1, max: 65535 }),
      del,
    );
    remoteBox.appendChild(row);
    return row;
  }
  function paintRemotes(list) {
    remoteBox.replaceChildren();
    for (const r of list || []) addRemoteRow(r);
  }
  function collectRemotes() {
    return [...remoteBox.children]
      .map((row) => ({
        id: row.dataset.id || undefined,
        name: row.querySelector(".r-name").value.trim(),
        host: row.querySelector(".r-host").value.trim(),
        port: row.querySelector(".r-port").value.trim(),
      }))
      .filter((r) => r.name || r.host); // 整列空白（按了新增卻沒填）就略過
  }
  $("set-remote-add").addEventListener("click", () => addRemoteRow().querySelector(".r-host").focus());
  remoteBox.addEventListener("click", (e) => { if (e.target.closest("[data-rm]")) e.target.closest(".remote-row").remove(); });

  function paint() {
    if (!state) return;
    for (const el of remoteBox.querySelectorAll("[data-ph-key]")) { // 切換語言：重畫提示文字
      el.placeholder = t(el.dataset.phKey);
      el.setAttribute("aria-label", el.placeholder);
    }
    for (const b of remoteBox.querySelectorAll("[data-rm]")) { b.title = t("set_remote_remove"); b.setAttribute("aria-label", b.title); }
    paintRMsg();
    if (state.version) $("set-ver").textContent = `TubeTran ${/^\d/.test(state.version) ? "v" : ""}${state.version}`;
    const lk = state.locked || {};
    const lockMsg = (name) => t("set_locked", { name });
    keyIn.disabled = !!lk.api_key;
    tSel.disabled = !!lk.translate_model;
    wSel.disabled = !!lk.whisper_model;

    const key = $("set-key-hint");
    key.textContent = lk.api_key ? lockMsg("ANTHROPIC_API_KEY") : (state.has_key ? t("set_key_ok") : t("set_key_missing"));
    key.className = !lk.api_key && !state.has_key ? "warn" : "";
    $("set-wmodel-hint").textContent = lk.whisper_model ? lockMsg("WHISPER_MODEL") : t("set_wmodel_hint");

    // 翻譯模型
    const cur = tSel.value && models ? tSel.value : state.translate_model;
    const tm = models && models.translate;
    const ids = tm ? tm.models.map((m) => m.id) : [];
    const labels = Object.fromEntries((tm ? tm.models : []).map((m) => [m.id, `${m.name}（${m.id}）`]));
    fillSelect(tSel, ids, labels, cur);
    const hint = $("set-tmodel-hint");
    if (lk.translate_model) hint.textContent = lockMsg("TRANSLATE_MODEL");
    else if (!models) hint.textContent = t("set_tmodel_loading");
    else if (tm.error) hint.textContent = t("set_tmodel_" + tm.error);
    else hint.textContent = t("set_tmodel_ok");
    hint.className = !lk.translate_model && models && tm.error ? "warn" : "";

    // STT 模型
    const wcur = wSel.value && models ? wSel.value : state.whisper_model;
    const wids = models ? models.whisper : [];
    fillSelect(wSel, wids, {}, wcur);
    paintMsg();
  }

  async function loadState() {
    state = await (await fetch("/api/settings")).json();
    masked = state.api_key;
    keyIn.value = masked;
    paintRemotes(state.remotes);
    return state;
  }
  async function loadModels() {
    models = null;
    paint();
    try { models = await (await fetch("/api/models")).json(); }
    catch (_) { models = { translate: { models: [], error: "failed" }, whisper: [] }; }
    paint();
  }

  async function open(needKey = false) {
    panel.hidden = false;
    showTab("set"); // 每次開啟都回到一般設定（需要輸入金鑰時也才看得到輸入框）
    setRMsg("");
    btn.setAttribute("aria-expanded", "true");
    setMsg(needKey ? "set_need_key" : "", needKey);
    await loadState();
    paint();
    keyIn.focus();
    keyIn.select();
    await loadModels();
  }
  function close(returnFocus = false) {
    panel.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (returnFocus) btn.focus();
  }
  window.openSettings = open; // app.js：處理影片時發現沒有金鑰，就請使用者輸入

  btn.addEventListener("click", () => (isOpen() ? close() : open()));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) close(true); });
  document.addEventListener("pointerdown", (e) => {
    if (isOpen() && !panel.contains(e.target) && !btn.contains(e.target)) close();
  });
  // 選單點開時，焦點與點擊都還在面板內，不需特別處理；靠鍵盤離開面板（Tab 出去）也收起
  panel.addEventListener("focusout", (e) => {
    if (isOpen() && e.relatedTarget && !panel.contains(e.relatedTarget) && !btn.contains(e.relatedTarget)) close();
  });

  keyIn.addEventListener("focus", () => keyIn.select()); // 點進去整段選取：直接貼上就會取代

  // 啟動時載入上次觀看的影片：記在這台電腦（app.js 的 getResumeLast／setResumeLast），切換就生效，不需按「儲存」
  const resumeBox = $("set-resume");
  resumeBox.checked = window.getResumeLast();
  resumeBox.addEventListener("change", () => window.setResumeLast(resumeBox.checked));

  // 統一控制列：記在這台電腦（app.js 的 getUnifiedControls／setUnifiedControls），切換就生效
  const unifiedBox = $("set-unified");
  unifiedBox.checked = window.getUnifiedControls();
  unifiedBox.addEventListener("change", () => window.setUnifiedControls(unifiedBox.checked));

  $("set-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = { translate_model: tSel.value, whisper_model: wSel.value };
    const typed = keyIn.value.trim();
    const keyChanged = typed !== "" && typed !== masked;
    if (keyChanged) body.api_key = typed;
    setMsg("set_saving");
    try {
      const res = await fetch("/api/settings", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || res.statusText);
      state = data;
      masked = data.api_key;
      keyIn.value = masked; // 立刻換回遮罩，畫面上不留下完整金鑰
      setMsg("set_saved");
      paint();
      if (keyChanged) await loadModels(); // 換了金鑰：用新金鑰重新取得可用的模型清單
    } catch (err) {
      setMsg("set_failed", true, { err: serverMsg(err.message) });
    }
  });

  // 「伺服器」分頁有自己的儲存鈕，只送遠端伺服器清單
  $("set-remote-pane").addEventListener("submit", async (e) => {
    e.preventDefault();
    setRMsg("set_saving");
    try {
      const res = await fetch("/api/settings", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ remotes: collectRemotes() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || res.statusText);
      state = data;
      paintRemotes(data.remotes); // 換成後端整理過的清單（補上新的 id）
      setRMsg("set_saved");
      if (Source.setRemotes(data.remotes)) window.onSourceChange?.(Source.id); // 目前看的伺服器被移除：退回本機
    } catch (err) {
      setRMsg("set_failed", true, { err: serverMsg(err.message) });
    }
  });

  // 快捷鍵一覽（和實際的處理在 fsbutton.js／app.js／subpos.js；新增快捷鍵時也要更新這裡與 i18n 的 sc_*）
  const KEY_GROUPS = [
    ["sc_g_player", [
      [["F"], "sc_fs"], [["Space", "K"], "sc_play"], [["←", "→"], "sc_seek5"], [["J", "L"], "sc_seek10"],
      [["M"], "sc_mute"], [["↑", "↓"], "sc_vol"],
    ]],
    ["sc_g_sub", [
      [["Alt+C"], "sc_cap"], [["Alt+B"], "sc_mark"], [["Alt+↑", "Alt+↓"], "sc_pos"],
      [["←", "→", "PgUp", "PgDn"], "sc_slide"], [["Enter", "Shift+Enter"], "sc_find"],
    ]],
    ["sc_g_other", [[["Esc"], "sc_esc"], [["X", "Alt+X"], "sc_mn"]]],
  ];
  function paintKeys() {
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    $("set-keys").innerHTML = KEY_GROUPS.map(([g, rows]) =>
      `<h3>${esc(t(g))}</h3>` + rows.map(([keys, desc]) =>
        `<div class="krow"><span>${esc(t(desc))}</span><span class="keycaps">${keys.map((k) => `<kbd>${esc(k)}</kbd>`).join("")}</span></div>`).join("")).join("");
  }
  paintKeys();

  // 分頁：一般設定／介面（語言、主題）／快捷鍵
  const TABS = { set: ["tab-set", "set-form"], ui: ["tab-ui", "set-ui-pane"], remote: ["tab-remote", "set-remote-pane"], keys: ["tab-keys", "set-keys-pane"] };
  function showTab(name) {
    for (const [k, [tab, pane]] of Object.entries(TABS)) {
      $(pane).hidden = k !== name;
      $(tab).setAttribute("aria-selected", String(k === name));
    }
  }
  for (const [k, [tab]] of Object.entries(TABS)) $(tab).addEventListener("click", () => showTab(k));

  window.repaintSettings = () => { paint(); paintKeys(); }; // 切換介面語言時重畫動態文字

  // 啟動時檢查：沒有金鑰就直接打開面板
  fetch("/api/settings").then((r) => r.json()).then((s) => { if (!s.has_key) open(true); }).catch(() => {});
})();
