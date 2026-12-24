// 右鍵選單：決定在哪些地方、顯示什麼項目。選單元件本身（外觀、鍵盤、助憶鍵）在 menu.js。
// 項目都直接呼叫 app.js 裡既有的函式（和畫面上的按鈕同一條路），不另寫一份邏輯。依賴 app.js 的全域變數與函式。
//
// 範圍：影片庫的卡片、字幕清單的每一列、播放區。
// 播放區的限制：YouTube 的播放器是跨網域的 iframe，它收到的右鍵不會傳到我們的頁面，所以只有這些情況能顯示我們的選單：
//   本機播放、投影片模式、設定裡開了「統一控制列」（有透明層擋在 iframe 上）。一般的 YouTube 播放器仍是 YouTube 自己的選單。
(function () {
  // 複製文字：先用剪貼簿 API；不行（沒有權限或非安全環境）就退回 execCommand
  async function copyText(text) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {
      const ta = Object.assign(document.createElement("textarea"), { value: text });
      ta.style.cssText = "position:fixed;left:-9999px;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand("copy"); } catch (_) {}
      ta.remove();
    }
    // 全螢幕時看不到狀態列：改用播放區的短暫提示
    const msg = t(ok ? "ctx_copied" : "ctx_copy_failed");
    if (inFullscreen()) flashText(msg); else setStatus(() => t(ok ? "ctx_copied" : "ctx_copy_failed"), !ok);
    return ok;
  }

  // 外部連結：交給 app.js 的全域 click 處理（桌面版由系統瀏覽器開啟，瀏覽器則開新分頁）
  function openExternal(url) {
    const a = Object.assign(document.createElement("a"), { href: url, target: "_blank", rel: "noopener noreferrer" });
    a.dataset.ext = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const timeLink = (id, sec) => `${ytUrl(id)}&t=${Math.max(0, Math.floor(sec))}s`;
  Object.assign(window, { copyText, timeLink }); // app.js 的書籤清單也用

  // ── 影片庫的卡片 ──
  function cardMenu(id) {
    const v = library.find((x) => x.video_id === id);
    if (!v) return null;
    const running = v.status === "running", done = v.status === "done";
    const L = [
      { label: t("ctx_open"), run: () => openUrl(id), disabled: id === videoId && !canRetry(v) },
      { label: t("ctx_yt"), run: () => openExternal(ytUrl(id)) },
      { label: t("ctx_copy_link"), run: () => copyText(ytUrl(id)) },
      "-",
    ];
    if (done) L.push({ label: t("ctx_reprocess"), run: () => reprocessVideo(id) });
    if (canRetry(v)) L.push({ label: t("ctx_again"), run: () => openUrl(id) }); // 重新開啟就會從檢查點接著翻
    L.push({ label: t("ctx_edit_tags"), run: () => { editingId = id; focusEditor = true; renderLibrary(); } });
    if (done) L.push({ label: t("ctx_export_one"), run: () => exportVideos([id]) });
    L.push("-", { label: t(running ? "ctx_cancel_job" : "ctx_delete"), danger: true, run: () => deleteVideo(id) });
    return L;
  }

  // ── 字幕清單的一列 ──
  function playFrom(i) { // 和點一下那一列相同
    if (!segs[i]) return;
    if (slideMode) { gotoSlide(i); return; }
    player.seekTo(segs[i].start, true);
    follow = true;
    syncFollowButton();
  }
  function rowMenu(i) {
    const s = segs[i];
    if (!s) return null;
    const both = s.trans != null && s.trans !== s.text; // 原文本來就是繁體中文時沒有「譯文」可複製
    const b = bookmarkMap().get(i);
    const L = [];
    if (player) L.push({ label: t("ctx_row_play"), run: () => playFrom(i) }, "-");
    L.push({ label: t("ctx_copy_orig"), run: () => copyText(s.text) });
    if (both) {
      L.push({ label: t("ctx_copy_trans"), run: () => copyText(s.trans) });
      L.push({ label: t("ctx_copy_both"), run: () => copyText(`${s.text}\n${s.trans}`) });
    }
    L.push({ label: t("ctx_copy_time_link"), run: () => copyText(timeLink(videoId, s.start)) }, "-");
    if (b) {
      L.push({ label: t("ctx_mark_edit"), run: () => startBookmarkEdit(i) });
      L.push({ label: t("ctx_mark_del"), danger: true, run: () => deleteBookmark(i) });
    } else L.push({ label: t("ctx_mark_add"), run: () => startBookmarkEdit(i) });
    return L;
  }

  // ── 播放區 ──
  function stageMenu() {
    const L = [];
    if (!slideMode && typeof player.getPlayerState === "function") {
      const playing = player.getPlayerState() === PS.PLAYING;
      L.push({ label: t(playing ? "ctx_pause" : "ctx_play"), run: () => (playing ? player.pauseVideo() : player.playVideo()) });
    }
    if (segs.length) {
      L.push({
        label: t("ctx_cap_mode"),
        sub: ["both", "orig", "trans", "none"].map((m) => ({
          label: t("ctx_mode_" + m), checked: mode === m, radio: true, run: () => { setMode(m); flashMode(); },
        })),
      });
    }
    if (!$("bar").hidden) {
      L.push({ label: t("ctx_subpos"), checked: customSubPos, run: () => $("sp-bar").click() });
      L.push({ label: t("ctx_slides"), checked: slideMode, run: () => setSlideMode(!slideMode) });
    }
    L.push({ label: t(inFullscreen() ? "ctx_fs_exit" : "ctx_fs"), run: () => toggleFullscreen() }, "-");
    L.push({ label: t("ctx_copy_now_link"), run: () => copyText(timeLink(videoId, player.getCurrentTime?.() || 0)) });
    L.push({ label: t("ctx_yt"), run: () => openExternal(ytUrl(videoId)) });
    return L;
  }

  // ── 輸入框與選取的文字 ──
  // 瀏覽器有自己的系統選單，保留不動；桌面版（pywebview）的 WebView2 在非除錯模式下關掉了系統選單，要自己補上
  const isDesktop = () => !!window.pywebview;
  const TEXT_INPUT = /^(text|search|url|email|tel|password|number)$/i;
  const isTextField = (el) => el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && TEXT_INPUT.test(el.type || "text"));

  function editMenu(field, selText) {
    const editable = field ? !field.readOnly && !field.disabled : false;
    const has = !!selText;
    const run = (fn) => () => { if (field) field.focus(); fn(); };
    const L = [];
    if (editable) L.push({
      label: t("ctx_ed_cut"), disabled: !has,
      run: run(() => { copyText(selText); document.execCommand("delete"); }),
    });
    L.push({ label: t("ctx_ed_copy"), disabled: !has, run: () => copyText(selText) });
    if (editable) L.push({
      label: t("ctx_ed_paste"),
      run: run(async () => {
        let txt = "";
        // 桌面版：由 Python 讀系統剪貼簿，不會跳權限詢問（網頁的 clipboard.readText 會）
        try { txt = await window.pywebview.api.clipboard_text(); } catch (_) { setStatus(() => t("ctx_copy_failed"), true); return; }
        if (!txt) return;
        field.focus();
        if (!document.execCommand("insertText", false, txt)) field.setRangeText(txt, field.selectionStart, field.selectionEnd, "end");
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }),
    });
    if (field) L.push("-", { label: t("ctx_ed_all"), run: run(() => field.select()) });
    return L;
  }

  document.addEventListener("contextmenu", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const field = target.closest("input, textarea, select, [contenteditable='true']");
    if (field) {
      if (!isDesktop() || !isTextField(field)) return; // 瀏覽器：保留系統選單；桌面版：下面自己做（下拉選單、核取方塊等不處理）
      const s = field.selectionStart, en = field.selectionEnd;
      e.preventDefault();
      CtxMenu.show(editMenu(field, s != null && en > s ? field.value.slice(s, en) : ""), e.clientX, e.clientY, { focus: false });
      return;
    }
    if (target.tagName === "VIDEO") e.preventDefault(); // 本機播放器：不提供系統選單的「另存影片」
    const sel = getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim() && sel.containsNode(target, true)) { // 在選取的文字上：複製
      if (!isDesktop()) return; // 瀏覽器：保留系統選單
      e.preventDefault();
      CtxMenu.show(editMenu(null, sel.toString()), e.clientX, e.clientY, { focus: false });
      return;
    }

    let list = null;
    const card = target.closest("#library .item");
    if (card) { if (!target.closest(".tag-editor")) list = cardMenu(card.dataset.id); }
    else if (target.closest("#list .row")) { if (videoId && !target.closest(".bm-edit")) list = rowMenu(+target.closest(".row").dataset.i); }
    else if (target.closest("#stage")) {
      if (videoId && player && !target.closest("#lp-bar, #fs-tools, #fs-bm, #embed-blocked, #slide-prev, #slide-next, #fs, button, a, input")) list = stageMenu();
    }
    if (!list) return;
    e.preventDefault();
    // 鍵盤（Menu 鍵、Shift+F10）開啟時沒有滑鼠位置：改放在目標的左下方，並先選取第一項
    const kb = e.button === 0 && (e.clientX === 0 && e.clientY === 0 || e.pointerType === "" || e.buttons === 0);
    let x = e.clientX, y = e.clientY;
    if (kb) { const r = (card || target).getBoundingClientRect(); x = r.left + 8; y = Math.min(r.bottom, innerHeight - 8) - 4; }
    CtxMenu.show(list, x, y, { focus: kb });
  });
})();
