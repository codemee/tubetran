// 助憶鍵（Access Key）與自製右鍵選單的共用元件。比 app.js 先載入；各處要顯示什麼選單，見 ctxmenu.js。
//
// 助憶鍵寫法：標籤裡用 &X 標示。顯示時 X 會加底線；中文習慣寫成「刪除(&D)」→ 刪除(D)，英文則是「&Delete」→ Delete。
// 對話框、選單開著時按該字母（或 Alt+字母）就等於按下那個項目。同一個對話框／選單裡的字母不能重複。
const Mnemonic = (() => {
  const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // 回傳 { html, text, key }：html 已跳脫並把助憶字母包上 <u>；text 是去掉標記的純文字；key 是小寫字母（沒有標示就是空字串）
  function parse(label) {
    const s = String(label ?? ""), m = /&([A-Za-z0-9])/.exec(s);
    if (!m) return { html: escHtml(s), text: s, key: "" };
    const before = s.slice(0, m.index), after = s.slice(m.index + 2);
    return { html: `${escHtml(before)}<u>${m[1]}</u>${escHtml(after)}`, text: before + m[1] + after, key: m[1].toLowerCase() };
  }

  // 把標籤畫到按鈕上，並記下助憶鍵（data-mn）；aria-keyshortcuts 讓讀報軟體念得出來
  function paint(el, label) {
    const p = parse(label);
    el.innerHTML = p.html;
    el.setAttribute("aria-label", p.text);
    if (p.key) { el.dataset.mn = p.key; el.setAttribute("aria-keyshortcuts", `Alt+${p.key.toUpperCase()}`); }
    else { delete el.dataset.mn; el.removeAttribute("aria-keyshortcuts"); }
    return p.key;
  }

  // 鍵盤事件對應到哪個字母。Alt 在 macOS 會變成別的符號（Option+D = ∂），所以優先看實體按鍵（code）
  function keyOf(e) {
    const m = /^Key([A-Z])$/.exec(e.code || "") || /^Digit([0-9])$/.exec(e.code || "");
    if (m) return m[1].toLowerCase();
    return e.key && e.key.length === 1 ? e.key.toLowerCase() : "";
  }

  // 這個鍵盤事件是不是在按助憶鍵：不帶修飾鍵的字母，或 Alt+字母。輸入法組字中（isComposing／keyCode 229）一律不算
  function isMnemonicKey(e) {
    if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey) return "";
    return keyOf(e);
  }

  return { parse, paint, keyOf, isMnemonicKey };
})();

// 自製右鍵選單：外觀跟著主題；可用鍵盤（↑ ↓ Home End、Enter／Space、→ 開子選單、← Esc 收起、助憶鍵字母）。
// items：每項 { label, run, disabled, danger, checked, sub }；"-" 是分隔線；label 可含助憶鍵標記。
// 選單開著時，頁面其他快捷鍵不作用（和 appConfirm 一樣）。
const CtxMenu = (() => {
  let stack = [];        // 開著的各層：{ el, opener }（opener：打開這一層子選單的項目）
  let restoreFocus = null;

  const isOpen = () => stack.length > 0;
  const items = (lv) => [...lv.el.querySelectorAll(".ctx-item")];
  const enabled = (lv) => items(lv).filter((b) => !b.disabled);

  function close(restore = true) {
    if (!stack.length) return;
    for (const lv of stack) lv.el.remove();
    stack = [];
    removeEventListener("keydown", onKey, true);
    removeEventListener("pointerdown", onPointer, true);
    removeEventListener("wheel", onDismiss, true);
    removeEventListener("blur", onDismiss);
    removeEventListener("resize", onDismiss);
    document.removeEventListener("fullscreenchange", onDismiss);
    const f = restoreFocus; restoreFocus = null;
    if (restore) { try { if (f && f.isConnected) f.focus({ preventScroll: true }); } catch (_) {} }
  }
  const onDismiss = () => close(false);
  function onPointer(e) { if (!stack.some((lv) => lv.el.contains(e.target))) close(false); }

  function closeFrom(depth) { // 只收起第 depth 層以後的子選單
    while (stack.length > depth) stack.pop().el.remove();
  }

  function build(list) {
    const el = document.createElement("div");
    el.className = "ctx";
    el.setAttribute("role", "menu");
    for (const it of list) {
      if (it === "-") { const hr = document.createElement("div"); hr.className = "ctx-sep"; hr.setAttribute("role", "separator"); el.appendChild(hr); continue; }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ctx-item" + (it.danger ? " danger" : "");
      // checked：有這個欄位就是可勾選的項目；radio: true 是單選（顯示 ●），否則是開關（顯示 ✓）
      b.setAttribute("role", it.checked == null ? "menuitem" : it.radio ? "menuitemradio" : "menuitemcheckbox");
      if (it.checked != null) b.setAttribute("aria-checked", String(!!it.checked));
      if (it.sub) b.setAttribute("aria-haspopup", "menu");
      b.disabled = !!it.disabled;
      b.tabIndex = -1;
      const p = Mnemonic.parse(it.label);
      b.dataset.mn = p.key;
      b.innerHTML = `<span class="ctx-chk" aria-hidden="true">${it.checked ? (it.radio ? "●" : "✓") : ""}</span><span class="ctx-label">${p.html}</span>` +
        (it.sub ? `<span class="ctx-arrow" aria-hidden="true">▸</span>` : "");
      b._it = it;
      el.appendChild(b);
    }
    return el;
  }

  // 放到畫面上並避免超出視窗；回傳 el
  function place(el, x, y, anchor) {
    const host = document.fullscreenElement || document.body; // 真正的全螢幕只看得到播放區：選單要放在裡面
    host.appendChild(el);
    const w = el.offsetWidth, h = el.offsetHeight, vw = innerWidth, vh = innerHeight, pad = 4;
    let left = x, top = y;
    if (anchor) { // 子選單：貼在項目右邊，放不下就改貼左邊
      left = anchor.right - 2; top = anchor.top - 5;
      if (left + w > vw - pad) left = anchor.left - w + 2;
    } else if (left + w > vw - pad) left = x - w;
    if (top + h > vh - pad) top = anchor ? vh - h - pad : y - h;
    el.style.left = `${Math.max(pad, left)}px`;
    el.style.top = `${Math.max(pad, top)}px`;
    return el;
  }

  function openSub(b, focusFirst) {
    const depth = stack.findIndex((lv) => lv.el.contains(b)) + 1;
    if (stack[depth]?.opener === b) { if (focusFirst) enabled(stack[depth])[0]?.focus(); return; }
    closeFrom(depth);
    const el = place(build(b._it.sub), 0, 0, b.getBoundingClientRect());
    stack.push({ el, opener: b });
    b.classList.add("open");
    if (focusFirst) enabled(stack[depth])[0]?.focus();
  }

  function activate(b) {
    if (!b || b.disabled) return;
    if (b._it.sub) { openSub(b, true); return; }
    const run = b._it.run;
    close(true);                    // 先收起並還原焦點：run 可能開啟對話框，它會記下當時的焦點
    try { run?.(); } catch (err) { console.error(err); }
  }

  function onKey(e) {
    if (e.isComposing || e.keyCode === 229) return;
    const cur = stack[stack.length - 1], act = document.activeElement;
    const inCur = cur.el.contains(act), list = enabled(cur);
    const move = (to) => { e.preventDefault(); list[to]?.focus(); };
    const idx = list.indexOf(act);
    let handled = true;
    switch (e.key) {
      case "ArrowDown": move(idx < 0 ? 0 : (idx + 1) % list.length); break;
      case "ArrowUp": move(idx < 0 ? list.length - 1 : (idx - 1 + list.length) % list.length); break;
      case "Home": move(0); break;
      case "End": move(list.length - 1); break;
      case "ArrowRight": if (act?._it?.sub) { e.preventDefault(); openSub(act, true); } break;
      case "ArrowLeft":
        if (stack.length > 1) { e.preventDefault(); const op = cur.opener; closeFrom(stack.length - 1); op?.classList.remove("open"); op?.focus(); }
        break;
      case "Escape": e.preventDefault(); close(true); break;
      case "Tab": e.preventDefault(); close(true); break;
      case "Enter": case " ": if (inCur && act.classList.contains("ctx-item")) { e.preventDefault(); activate(act); } break;
      default: handled = false;
    }
    if (!handled && !e.altKey) {
      const k = Mnemonic.isMnemonicKey(e);
      if (k) {
        const hits = list.filter((b) => b.dataset.mn === k);
        if (hits.length) { // 只有一項：直接執行；同一字母有多項：在它們之間輪流移動焦點
          e.preventDefault();
          if (hits.length === 1) activate(hits[0]);
          else hits[(hits.indexOf(act) + 1) % hits.length].focus();
        }
      }
    } else if (!handled && e.altKey && !e.ctrlKey && !e.metaKey) { // Alt+字母也算
      const k = Mnemonic.keyOf(e), hits = list.filter((b) => b.dataset.mn === k);
      if (hits.length === 1) { e.preventDefault(); activate(hits[0]); }
    }
    e.stopImmediatePropagation(); // 選單開著：不讓頁面其他快捷鍵（F、空白鍵…）動作
  }

  // x、y：視窗座標（clientX／clientY）。focus：從鍵盤開啟時先選第一項
  function show(list, x, y, { focus = false } = {}) {
    close(false);
    restoreFocus = document.activeElement;
    const el = place(build(list), x, y);
    stack = [{ el, opener: null }];
    addEventListener("keydown", onKey, true);
    addEventListener("pointerdown", onPointer, true);
    addEventListener("wheel", onDismiss, { capture: true, passive: true });
    addEventListener("blur", onDismiss);
    addEventListener("resize", onDismiss);
    document.addEventListener("fullscreenchange", onDismiss);
    el.addEventListener("click", (e) => { const b = e.target.closest(".ctx-item"); if (b) activate(b); });
    el.addEventListener("pointerover", (e) => { // 滑到項目就取得焦點；滑到有子選單的項目就展開，滑到別的項目就收起子選單
      const b = e.target.closest(".ctx-item");
      if (!b || b.disabled) return;
      b.focus({ preventScroll: true });
      const depth = stack.findIndex((lv) => lv.el.contains(b)) + 1;
      if (b._it.sub) openSub(b, false); else closeFrom(depth);
    });
    // 讓選單本身可以接收鍵盤：沒有指定要選第一項時，焦點放在選單容器上（↓ 會從第一項開始）
    el.tabIndex = -1;
    if (focus) enabled(stack[0])[0]?.focus(); else el.focus({ preventScroll: true });
    return el;
  }

  return { show, close, isOpen };
})();
