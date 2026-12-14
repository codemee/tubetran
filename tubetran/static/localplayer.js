// 統一的控制列與本機播放器。
//
// PlayerBar：index.html 裡的 #lp-bar（播放／暫停、進度、時間、音量、全螢幕）。只依賴播放器的這幾個方法
//   （getPlayerState、getCurrentTime、getDuration、seekTo、playVideo、pauseVideo、isMuted、mute、unMute、getVolume、setVolume），
//   所以 YouTube 播放器（設定裡開啟「統一控制列」時，app.js 把 YouTube 自己的控制介面關掉）和本機播放器（下面的 LocalPlayer）都能用。
//   點一下畫面暫停／繼續，連點兩下全螢幕；播放中滑鼠不動一陣子就收起。
// LocalPlayer：影片禁止嵌入時，改用下載好的 mp4（<video>）播放。方法與狀態碼和 YT.Player 相同（只實作 app.js 用到的），
//   app.js 其他地方不用分辨是哪一種播放器。不用 <video> 內建的控制列：它的全螢幕只會讓影片填滿，我們疊上去的字幕就不見了。
const PS = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 }; // 同 YT.PlayerState

const LP_HIDE_MS = 3000; // 播放中滑鼠不動這麼久，控制列就收起

class PlayerBar {
  // opts：{ stage, clickTarget（點一下暫停／繼續的元素）, onFullscreen }
  constructor(player, opts) {
    const $ = (id) => document.getElementById(id), sig = { signal: (this._ac = new AbortController()).signal };
    this.player = player;
    this.stage = opts.stage;
    this._lastMove = performance.now();
    this._overBar = false;
    this._dragging = false;
    const b = (this.el = {
      root: $("lp-bar"), play: $("lp-play"), seek: $("lp-seek"), time: $("lp-time"), mute: $("lp-mute"), vol: $("lp-vol"), fs: $("lp-fs"),
    });
    this.stage.classList.add("unified");
    const toggle = () => (this._paused() ? player.playVideo() : player.pauseVideo());
    const toggleMute = () => (player.isMuted() ? player.unMute() : player.mute());
    b.play.addEventListener("click", () => { toggle(); b.play.blur(); this.sync(); }, sig);
    b.mute.addEventListener("click", () => { toggleMute(); b.mute.blur(); this.sync(); }, sig);
    b.fs.addEventListener("click", () => { opts.onFullscreen?.(); b.fs.blur(); }, sig);
    b.seek.addEventListener("pointerdown", () => { this._dragging = true; }, sig);
    addEventListener("pointerup", () => { this._dragging = false; }, sig);
    b.seek.addEventListener("input", () => {
      const d = player.getDuration();
      if (d) player.seekTo((b.seek.value / 1000) * d, true);
      this.sync(true);
    }, sig);
    b.seek.addEventListener("change", () => b.seek.blur(), sig); // 不要留著焦點：方向鍵、空白鍵要交還給頁面的播放器快捷鍵
    b.vol.addEventListener("input", () => { player.unMute(); player.setVolume(+b.vol.value); this.sync(); }, sig);
    b.vol.addEventListener("change", () => b.vol.blur(), sig);
    b.root.addEventListener("pointerenter", () => { this._overBar = true; }, sig);
    b.root.addEventListener("pointerleave", () => { this._overBar = false; }, sig);
    const moved = () => { this._lastMove = performance.now(); };
    this.stage.addEventListener("pointermove", moved, sig);
    this.stage.addEventListener("pointerdown", moved, sig);
    addEventListener("keydown", moved, sig);
    // 單擊暫停／繼續；連點兩下全螢幕（單擊的切換會被第二下抵銷，維持原本狀態）
    opts.clickTarget?.addEventListener("click", toggle, sig);
    opts.clickTarget?.addEventListener("dblclick", () => opts.onFullscreen?.(), sig);
    // YouTube 播放器沒有 timeupdate 事件，統一定時同步（本機播放器另外在事件發生時也會立刻同步）
    this._timer = setInterval(() => this.sync(), 250);
    this.sync();
  }

  _paused() {
    const s = this.player.getPlayerState();
    return s !== PS.PLAYING && s !== PS.BUFFERING;
  }

  sync(fromSeek = false) {
    const p = this.player, b = this.el;
    if (typeof p.getCurrentTime !== "function") return; // YouTube 播放器還沒準備好
    try {
      const dur = p.getDuration() || 0, cur = p.getCurrentTime() || 0;
      if (fromSeek || !this._dragging) b.seek.value = dur ? Math.round((cur / dur) * 1000) : 0;
      b.seek.style.setProperty("--pct", `${b.seek.value / 10}%`);
      const f = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
      b.time.textContent = `${f(cur)} / ${f(dur)}`;
      const paused = this._paused(), muted = p.isMuted() || p.getVolume() === 0;
      b.root.classList.toggle("paused", paused);
      b.root.classList.toggle("muted", muted);
      b.vol.value = muted ? 0 : p.getVolume();
      b.vol.style.setProperty("--pct", `${b.vol.value}%`);
      b.play.setAttribute("aria-label", t(paused ? "lp_play" : "lp_pause"));
    } catch (_) {}
  }

  // 要不要顯示（app.js 的計時器依它切換播放區的 .active）：暫停中、滑鼠在控制列上、拖曳中、或最近有動靜
  controlsVisible() {
    return this._paused() || this._overBar || this._dragging || performance.now() - this._lastMove < LP_HIDE_MS;
  }

  destroy() {
    this._ac.abort();
    clearInterval(this._timer);
    this.stage.classList.remove("unified");
  }
}

class LocalPlayer {
  isLocal = true;

  // holderId：要被換掉的佔位元素；opts：{ src, start, onReady, onStateChange, onError, onFullscreen }
  constructor(holderId, opts) {
    const v = (this.video = document.createElement("video"));
    v.id = holderId;
    v.src = opts.src;
    v.controls = false;
    v.preload = "auto";
    v.playsInline = true;
    v.disablePictureInPicture = true;
    v.addEventListener("contextmenu", (e) => e.preventDefault());
    this._started = false;
    this._ready = false;
    const fire = () => opts.onStateChange?.({ data: this.getPlayerState() });
    const sync = () => this._bar?.sync();
    v.addEventListener("loadedmetadata", () => {
      if (opts.start > 0) v.currentTime = Math.min(opts.start, Math.max(0, (v.duration || 0) - 0.5));
      this._ready = true;
      sync();
      opts.onReady?.({ target: this });
      fire();
    });
    v.addEventListener("playing", () => { this._started = true; sync(); fire(); });
    v.addEventListener("pause", () => { sync(); if (!v.ended) fire(); });
    v.addEventListener("ended", () => { sync(); fire(); });
    v.addEventListener("waiting", () => { if (this._started && !v.paused) fire(); });
    v.addEventListener("timeupdate", sync);
    v.addEventListener("volumechange", sync);
    v.addEventListener("error", () => opts.onError?.({ data: v.error?.code ?? 0 }));
    document.getElementById(holderId).replaceWith(v);
    this.stage = v.parentElement;
    this.stage.classList.add("local-player");
    this._bar = new PlayerBar(this, { stage: this.stage, clickTarget: v, onFullscreen: opts.onFullscreen });
  }

  controlsVisible() { return this._bar.controlsVisible(); }

  getPlayerState() {
    const v = this.video;
    if (!this._ready) return PS.UNSTARTED;
    if (v.ended) return PS.ENDED;
    if (!v.paused) return v.readyState < 3 ? PS.BUFFERING : PS.PLAYING;
    return this._started ? PS.PAUSED : PS.CUED;
  }
  getCurrentTime() { return this.video.currentTime || 0; }
  getDuration() { return Number.isFinite(this.video.duration) ? this.video.duration : 0; }
  seekTo(t) { this.video.currentTime = Math.max(0, t); }
  playVideo() { this.video.play().catch(() => {}); }
  pauseVideo() { this.video.pause(); }
  stopVideo() { this.video.pause(); }
  mute() { this.video.muted = true; }
  unMute() { this.video.muted = false; }
  isMuted() { return this.video.muted; }
  setVolume(p) { this.video.volume = Math.min(1, Math.max(0, p / 100)); }
  getVolume() { return Math.round(this.video.volume * 100); }
  getIframe() { return null; } // <video> 沒有焦點：app.js 看到 null 就讓按鈕失去焦點，Space、方向鍵由頁面處理

  destroy() {
    this._bar.destroy(); // 控制列與播放區上的事件、計時器
    this.stage?.classList.remove("local-player");
    const v = this.video;
    v.pause();
    v.removeAttribute("src");
    v.load(); // 放掉檔案（刪除本機影片時 Windows 才不會因為檔案被占用而失敗）
    v.remove();
  }
}
