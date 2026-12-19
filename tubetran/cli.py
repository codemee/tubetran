"""命令列入口：同一個程式、兩種模式。

    tubetran                                  桌面模式：開啟視窗（內部在背景執行緒啟動後端）
    tubetran --server [--host H] [--port P]   伺服器模式：不開視窗，只啟動後端

整個程式是單一程序：桌面模式的後端是這個程序裡的一條執行緒，視窗關閉、程序結束，
後端就一起結束，不會留下孤兒程序。
"""
import argparse
import ctypes
import json
import math
import multiprocessing
import os
import re
import socket
import sys
import threading
import time
from pathlib import Path

import webbrowser

from tubetran import __version__, config, winctl

WINDOW_TITLE = "水管譯工"
# 桌面視窗建立時的標題。真正的標題由網頁依語系決定（英文 TubeTran／中文 水管譯工），載入後用 set_window_title 同步
INITIAL_WINDOW_TITLE = "TubeTran"
# 視窗的最小尺寸（邏輯像素）。要夠小：視窗管理程式（平鋪／貼齊）會直接指定位置與大小，
# 比最小值小的要求會被擋住，結果是「位置對了、大小沒變」。窄到這個程度版面仍可用（頂欄換成兩列、內容單欄）。
# 寬度 400：頂欄第一列要放得下圖示＋設定／語言／主題鈕＋視窗按鈕（約 362px），再窄就會換行、按鈕重疊。
MIN_WINDOW_SIZE = (400, 240)
# 桌面版允許從網頁開啟的外部連結（見 _DesktopApi.open_external）
EXTERNAL_PREFIXES = ("https://www.youtube.com/watch?v=", "https://github.com/codemee/tubetran")
# 桌面版「另存新檔」只接受這些後端網址（見 _DesktopApi.save_download）：匯出檔、SRT／VTT 字幕
DOWNLOAD_PATH = re.compile(r"(/remote/[a-f0-9]{8})?(/api/export(\?ids=[A-Za-z0-9_,-]*)?|/api/subtitles/[A-Za-z0-9_-]{11}\.(srt|vtt)(\?mode=(both|orig|trans))?)")


def download_filename(disposition: str) -> str:
    """從 Content-Disposition 取得檔名：優先用 filename*（UTF-8，中文檔名），其次 filename。"""
    from urllib.parse import unquote

    m = re.search(r"filename\*=UTF-8''([^;]+)", disposition, re.I)
    if m:
        return unquote(m.group(1).strip())
    m = re.search(r'filename="([^"]+)"', disposition)
    return m.group(1) if m else "tubetran-download"


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="tubetran",
        description="水管譯工 (TubeTran)：不加參數開啟桌面視窗；加上 --server 則以伺服器模式執行。",
    )
    p.add_argument("--server", action="store_true",
                   help="伺服器模式：不開視窗，只啟動後端（Ctrl+C 結束）")
    p.add_argument("--host", default="127.0.0.1",
                   help="伺服器模式的監聽位址，預設 127.0.0.1（要讓區網其他裝置連線請用 0.0.0.0）")
    p.add_argument("--port", type=int, default=8000, help="伺服器模式的埠號，預設 8000")
    p.add_argument("--native-titlebar", action="store_true",
                   help="桌面模式使用系統標題列（預設在 Windows 與 Linux 上是無框視窗加自製視窗按鈕）")
    p.add_argument("-V", "--version", action="version", version=f"TubeTran {__version__}")
    p.add_argument("--selftest", action="store_true", help=argparse.SUPPRESS)  # 檢查打包是否完整
    return p


def _setup_streams(cli_use: bool) -> None:
    """打包成視窗程式（沒有主控台）時，sys.stdout／stderr 會是 None，print 與 logging 都會出錯。

    - 有帶參數（命令列用法）：附著到啟動它的終端機，輸出顯示在那裡。
    - 仍然沒有輸出管道（例如雙擊啟動）：改寫到資料資料夾的 tubetran.log。
    """
    if sys.platform == "win32" and cli_use and (sys.stdout is None or sys.stderr is None):
        try:
            if ctypes.windll.kernel32.AttachConsole(-1):  # ATTACH_PARENT_PROCESS
                if sys.stdout is None:
                    sys.stdout = open("CONOUT$", "w", encoding="utf-8", buffering=1)
                if sys.stderr is None:
                    sys.stderr = open("CONOUT$", "w", encoding="utf-8", buffering=1)
        except OSError:
            pass
    if sys.stdout is None or sys.stderr is None:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        log = open(config.DATA_DIR / "tubetran.log", "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stdout or log
        sys.stderr = sys.stderr or log


def selftest() -> int:
    """列出各依賴能否載入，用來確認打包後的執行檔沒有漏東西。"""
    import importlib

    out: dict = {}
    for name in ("fastapi", "uvicorn", "yt_dlp", "yt_dlp_ejs", "anthropic", "faster_whisper",
                 "ctranslate2", "av", "onnxruntime", "webview"):
        try:
            mod = importlib.import_module(name)
            out[name] = getattr(mod, "__version__", "ok")
        except Exception as e:  # noqa: BLE001
            out[name] = f"FAIL: {type(e).__name__}: {e}"
    try:
        from faster_whisper.utils import get_assets_path
        out["whisper_vad_assets"] = sorted(os.listdir(get_assets_path()))
    except Exception as e:  # noqa: BLE001
        out["whisper_vad_assets"] = f"FAIL: {type(e).__name__}: {e}"
    try:  # yt-dlp 解下載驗證用的 JS 腳本是資料檔，PyInstaller 要另外收進來（TubeTran.spec）
        from yt_dlp_ejs.yt.solver import core, lib
        out["ytdl_ejs_scripts"] = "ok" if core() and lib() else "FAIL: 腳本是空的"
    except Exception as e:  # noqa: BLE001
        out["ytdl_ejs_scripts"] = f"FAIL: {type(e).__name__}: {e}"
    if sys.platform == "win32":
        # 只 import webview 看不出 .NET 載入有沒有問題：pywebview 要到開視窗時才載入 pythonnet。
        # 這裡實際載入 pythonnet 與 WinForms 組件（桌面模式一開視窗就會做的事）。
        # 在「帶網路來源標記的副本」上執行 --selftest，就等於驗證下載來的 ZIP 能不能載入 .NET 組件
        # （能不能載入由 TubeTran.exe 旁邊的 TubeTran.exe.config 決定，見 packaging/TubeTran.exe.config）。
        try:
            import clr  # pythonnet：載入 Python.Runtime.dll

            clr.AddReference("System.Windows.Forms")
            out["pythonnet_clr"] = "ok"
        except Exception as e:  # noqa: BLE001
            out["pythonnet_clr"] = f"FAIL: {type(e).__name__}: {e}"
    # 打包版必須讀得到版本（TubeTran.spec 要帶上套件的 metadata）；讀不到代表設定漏了
    out["version"] = f"FAIL: 打包版讀不到版本號（{__version__}）" if config.FROZEN and __version__ == "dev" else __version__
    out.update(
        frozen=config.FROZEN,
        data_dir=str(config.DATA_DIR),
        static_index_found=(config.STATIC_DIR / "index.html").exists(),
    )
    text = json.dumps(out, ensure_ascii=False, indent=2)
    print(text)
    # 視窗程式（打包後的 exe）沒有主控台時看不到輸出（例如 CI）；環境變數指定檔案時，同時寫一份到那裡
    target = os.environ.get("TUBETRAN_SELFTEST_OUT")
    if target:
        Path(target).write_text(text, encoding="utf-8")
    return 1 if any(str(v).startswith("FAIL") for v in out.values()) else 0


def run_server(host: str, port: int) -> int:
    import uvicorn

    from tubetran.main import app

    print(f"{WINDOW_TITLE} 伺服器模式：http://{host}:{port}/  （Ctrl+C 結束）", flush=True)
    uvicorn.run(app, host=host, port=port, log_level="info")
    return 0


# 桌面模式優先使用固定埠：localStorage（主題、語言設定）是依「來源 = 協定＋主機＋埠號」區分的，
# 每次都換埠號，設定就會在下次啟動時消失。只有這個埠被占用（例如開了第二個視窗）才退回隨機埠。
DESKTOP_PORT = 47321


def _pick_port() -> int:
    for candidate in (DESKTOP_PORT, 0):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", candidate))
            except OSError:
                continue
            return s.getsockname()[1]
    raise RuntimeError("找不到可用的埠號")


class _BackgroundServer:
    """在背景執行緒執行 uvicorn（桌面模式用）。"""

    def __init__(self, port: int):
        import uvicorn

        from tubetran.main import app

        self.server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="info"))
        self.thread = threading.Thread(target=self.server.run, name="backend", daemon=True)

    def start(self, timeout: float = 90) -> bool:
        self.thread.start()
        end = time.time() + timeout
        while time.time() < end:
            if self.server.started:
                return True
            if not self.thread.is_alive():  # 啟動失敗（例如埠號被占用）
                return False
            time.sleep(0.05)
        return False

    def stop(self) -> None:
        self.server.should_exit = True
        self.thread.join(timeout=10)


def read_clipboard_text() -> str:
    """讀系統剪貼簿的文字（桌面版右鍵選單的「貼上」用）。
    網頁的 navigator.clipboard.readText() 會跳權限詢問，所以由 Python 直接讀；讀不到就回傳空字串。"""
    try:
        if sys.platform == "win32":
            from ctypes import wintypes

            u32, k32 = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")
            u32.GetClipboardData.restype = wintypes.HANDLE
            u32.GetClipboardData.argtypes = [wintypes.UINT]
            k32.GlobalLock.restype = ctypes.c_void_p
            k32.GlobalLock.argtypes = [wintypes.HANDLE]
            k32.GlobalUnlock.argtypes = [wintypes.HANDLE]
            for _ in range(10):  # 剪貼簿可能正被別的程式占用，稍等再試
                if u32.OpenClipboard(None):
                    break
                time.sleep(0.02)
            else:
                return ""
            try:
                h = u32.GetClipboardData(13)  # CF_UNICODETEXT
                if not h:
                    return ""
                p = k32.GlobalLock(h)
                if not p:
                    return ""
                try:
                    return ctypes.wstring_at(p)
                finally:
                    k32.GlobalUnlock(h)
            finally:
                u32.CloseClipboard()
        import shutil
        import subprocess

        cmds = [["pbpaste"]] if sys.platform == "darwin" else [
            ["wl-paste", "--no-newline"], ["xclip", "-selection", "clipboard", "-o"], ["xsel", "--clipboard", "--output"]]
        for cmd in cmds:
            if shutil.which(cmd[0]):
                r = subprocess.run(cmd, capture_output=True, timeout=3)
                if r.returncode == 0:
                    return r.stdout.decode("utf-8", "replace")
    except Exception:  # noqa: BLE001
        pass
    return ""


class _DesktopApi:
    """提供給網頁呼叫的橋接（window.pywebview.api）。

    網頁的 element.requestFullscreen() 在 pywebview 裡只會讓「網頁內容」填滿視窗，
    視窗的標題列與邊框仍在；所以網頁進入／離開全螢幕時，要同步讓整個視窗全螢幕。
    注意：pywebview 會掃描 js_api 物件的公開屬性，所以內部狀態一律用底線開頭。
    """

    def __init__(self, custom_chrome: bool = False, mac_unified: bool = False):
        self._window = None
        # mac_unified：macOS 保留系統的紅黃綠按鈕，但標題列透明、網頁內容延伸到最上緣，讓工具列就是標題列
        self._mac_unified = mac_unified
        self._fullscreen = False
        # custom_chrome：視窗沒有系統標題列與邊框，由網頁自己畫視窗按鈕、處理拖曳與邊緣縮放
        self._custom = custom_chrome
        self._maximized = False
        self._max_rect = None      # 最大化鈕在視窗客戶區裡的位置（實體像素），網頁回報
        self._max_state = 0        # 滑鼠在最大化鈕上的狀態：0 無、1 懸停、2 按下
        self._max_pushing = False
        self._resize = None
        self._moving = False
        self._move_origin = None
        self._port = 0  # 本機後端的埠號（save_download 向它取得要下載的內容）
        self._title = INITIAL_WINDOW_TITLE  # 目前的視窗標題（_hwnd 取不到控制代碼時用來找視窗）
        self._unsaved = ""       # 網頁回報的「有未儲存的修改」提示文字（空字串＝沒有）；關閉視窗時用它決定要不要先問
        self._close_confirmed = False  # 網頁自己的關閉鈕已經問過了（window_close），關閉事件不要再問第二次
        self._asking = False     # 正在請網頁顯示「放棄未儲存的修改？」（避免連按 Alt+F4 時重複去問）

    def set_window_title(self, title):
        """網頁依語系切換標題時同步到桌面視窗：pywebview 不會自己跟著 document.title 走，
        否則英文語系下視窗標題仍是中文。"""
        title = str(title).strip()
        if self._window is None or not title or len(title) > 100:
            return False
        self._window.set_title(title)
        self._title = title
        return True

    def clipboard_text(self):
        """系統剪貼簿的文字（不經過瀏覽器的剪貼簿權限）。"""
        return read_clipboard_text()

    def open_external(self, url):
        """用系統預設瀏覽器開啟連結。WebView 裡的 target="_blank" 不一定會開外部瀏覽器，所以由這裡處理。
        只允許 YouTube 與本專案的 GitHub 網址，避免網頁內容藉此開啟任意程式或網址。"""
        url = str(url)
        if url.startswith(EXTERNAL_PREFIXES):
            return bool(webbrowser.open(url))
        return False

    def save_download(self, path):
        """桌面版的下載：WebView 預設不允許下載檔案（pywebview 的 ALLOW_DOWNLOADS 關閉），
        所以由這裡向自己的後端取得內容，跳出「另存新檔」對話框讓使用者選位置後寫入。
        只接受本程式的匯出與字幕下載網址。回傳 {"saved": 路徑}、{"cancelled": True} 或 {"error": 訊息}。"""
        import urllib.error
        import urllib.request

        path = str(path)
        if self._window is None or not self._port or not DOWNLOAD_PATH.fullmatch(path):
            return {"error": "不支援的下載"}
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{self._port}{path}", timeout=60) as resp:
                body = resp.read()
                disp = resp.headers.get("Content-Disposition", "")
        except urllib.error.HTTPError as e:
            try:
                return {"error": json.loads(e.read()).get("detail", str(e))}
            except ValueError:
                return {"error": str(e)}
        except OSError as e:
            return {"error": str(e)}
        name = download_filename(disp)
        import webview

        chosen = self._window.create_file_dialog(webview.FileDialog.SAVE, save_filename=name)
        if not chosen:
            return {"cancelled": True}
        target = Path(chosen if isinstance(chosen, str) else chosen[0])
        try:
            target.write_bytes(body)
        except OSError as e:
            return {"error": f"無法寫入檔案：{e}"}
        return {"saved": str(target)}

    def set_fullscreen(self, on):
        on = bool(on)
        if self._window is not None and on != self._fullscreen:
            self._window.toggle_fullscreen()
            self._fullscreen = on
            self._apply_resizable_frame()  # WinForms 重設邊框樣式時可能把我們加的 WS_THICKFRAME 洗掉
            self._place_max_overlay()      # 全螢幕時收起最大化鈕上的覆蓋層，離開時放回去

    def _apply_resizable_frame(self):
        """讓無框視窗仍具有 WS_THICKFRAME（但不畫出邊框）。視窗管理程式（FancyZones 等）靠它判斷
        視窗能不能縮放；沒有的話只會移動位置、不改大小。"""
        if not self._custom or self._window is None:
            return
        try:
            hwnd = self._hwnd()
            if hwnd:
                # Windows 11：保留原生邊框，最大化鈕上才叫得出貼齊版面（見 docs/zh-TW/windows-snap-layouts.md）
                winctl.install_resizable_frame(hwnd, keep_native_frame=winctl.snap_layouts_supported())
        except Exception as e:  # noqa: BLE001 — 失敗只是少了「被排版程式縮放」的功能，不能讓程式掛掉
            print(f"無法設定視窗的可調整大小樣式：{e}", file=sys.stderr)

    def _on_shown(self):
        self._apply_resizable_frame()
        if self._mac_unified:
            self._apply_mac_unified_titlebar()

    def _apply_mac_unified_titlebar(self):
        try:
            from AppKit import NSWindowStyleMaskFullSizeContentView, NSWindowTitleHidden
            from PyObjCTools import AppHelper
        except ImportError as e:
            self._mac_unified = False
            print(f"無法設定 macOS 透明標題列：{e}", file=sys.stderr)
            return

        def apply():  # NSWindow 只能在主執行緒修改，而 shown 事件在背景執行緒觸發
            try:
                win = self._window.native  # pywebview 的 native 本身就是 NSWindow（WindowHost）
                win.setStyleMask_(win.styleMask() | NSWindowStyleMaskFullSizeContentView)
                win.setTitlebarAppearsTransparent_(True)
                win.setTitleVisibility_(NSWindowTitleHidden)
                # pywebview 在非無框模式會把標題列檢視塗成 windowBackgroundColor（那條灰色），改回透明才看得到下面的網頁
                from AppKit import NSColor, NSNotificationCenter
                win.contentView().superview().subviews().lastObject().setBackgroundColor_(NSColor.clearColor())
                self._install_mac_toolbar(win)
                nc = NSNotificationCenter.defaultCenter()
                for name in ("NSWindowDidEnterFullScreenNotification", "NSWindowDidExitFullScreenNotification"):
                    nc.addObserverForName_object_queue_usingBlock_(name, win, None, lambda _n: self._sync_mac_fullscreen(win))
            except Exception as e:  # noqa: BLE001 — 失敗就維持原本的系統標題列外觀
                print(f"無法設定 macOS 透明標題列：{e}", file=sys.stderr)
        AppHelper.callAfter(apply)

    def _install_mac_toolbar(self, win):
        """裝一個空的 NSToolbar（unifiedCompact）：讓 AppKit 自己把紅黃綠按鈕排在列高 MAC_TOOLBAR_HEIGHT 的中央。
        不要手動改 standardWindowButton 的 frame。實際的工具仍是網頁畫的。主執行緒呼叫。"""
        from AppKit import NSToolbar
        toolbar = NSToolbar.alloc().initWithIdentifier_("tubetran-titlebar")
        toolbar.setShowsBaselineSeparator_(False)
        win.setToolbar_(toolbar)
        win.setToolbarStyle_(3)  # NSWindowToolbarStyleUnified（較高的標題列）；4 是 UnifiedCompact（較矮），2 是 Preference（按鈕會落到工具列下緣）

    def _sync_mac_fullscreen(self, win):
        """原生全螢幕：隱藏空 NSToolbar（Tahoe 會自動隱藏而遮住網頁工具列），並通知網頁收掉左側讓位。"""
        fs = bool(win.styleMask() & (1 << 14))
        toolbar = win.toolbar()
        if toolbar is not None and toolbar.isVisible() == fs:
            toolbar.setVisible_(not fs)
        js = f"document.documentElement.classList.toggle('mac-fs', {'true' if fs else 'false'})"
        # evaluate_js 會等網頁回應，不能卡在主執行緒
        threading.Thread(target=lambda: self._window.evaluate_js(js), daemon=True).start()

    def _on_restored(self):
        """macOS：使用者用系統方式（綠色按鈕、選單、Ctrl+⌘+F）退出視窗全螢幕時，網頁和 pywebview 都不知道，
        播放區會停在鋪滿的狀態。這裡把旗標對齊實際狀態，並通知網頁收回全螢幕樣式。"""
        if sys.platform != "darwin" or not self._fullscreen or self._window is None:
            return
        self._fullscreen = False
        try:
            from webview.platforms.cocoa import BrowserView
            view = BrowserView.instances.get(self._window.uid)
            if view is not None:
                view.is_fullscreen = False  # 否則下次 toggle_fullscreen 會以為還在全螢幕而做反向動作
        except Exception as e:  # noqa: BLE001
            print(f"無法同步全螢幕狀態：{e}", file=sys.stderr)
        try:
            self._window.evaluate_js("window.__tubetranExitFs && window.__tubetranExitFs()")
        except Exception:  # noqa: BLE001 — 頁面不在了就算了
            pass

    # ── 自製視窗按鈕（只有無框視窗才會用到）──
    def _hwnd(self):
        if sys.platform != "win32":  # 其他系統沒有 HWND：最大化與縮放改走 pywebview 的視窗 API（見 _portable_*）
            return None
        try:
            return int(self._window.native.Handle.ToInt64())
        except Exception:  # noqa: BLE001 — 取不到就用標題找
            return winctl.find_window(self._title)

    def _sync_maximized(self):
        """Windows 的最大化一律是系統的最大化（按鈕、Win+↑、拖到螢幕上緣貼齊、貼齊版面、FancyZones 等），用 IsZoomed 查。
        不再自己把視窗鋪滿工作區：保留原生邊框之後，鋪滿的視窗左右下會多出邊框的空隙。"""
        if not self._custom:
            return
        hwnd = self._hwnd()
        if not hwnd:
            return
        self._maximized = winctl.is_zoomed(hwnd)

    def set_max_button(self, left, top, width, height, dpr):
        """網頁回報自製最大化鈕在頁面裡的位置（CSS 像素）；寬或高為 0 表示按鈕不在畫面上。
        Windows 11 要在那個位置蓋一個透明的子視窗，才叫得出貼齊版面（WebView2 把滑鼠擋在頂層視窗之外）。
        回傳覆蓋層是否生效。"""
        if not self._custom or not winctl.snap_layouts_supported() or self._window is None:
            return False
        try:
            left, top, width, height, dpr = (float(v) for v in (left, top, width, height, dpr))
        except (TypeError, ValueError):
            return False
        if not all(map(math.isfinite, (left, top, width, height, dpr))) or not 0.5 <= dpr <= 8 or not 0 <= width <= 400 or not 0 <= height <= 200:
            return False
        if width < 1 or height < 1:
            self._max_rect = None
        else:
            self._max_rect = (round(left * dpr), round(top * dpr), max(1, round(width * dpr)), max(1, round(height * dpr)))
        return self._place_max_overlay()

    def _place_max_overlay(self):
        """把覆蓋層擺到最後一次回報的位置（全螢幕時藏起來）。覆蓋層要在 UI 執行緒建立與操作，所以轉過去執行。"""
        if self._window is None or sys.platform != "win32" or not winctl.snap_layouts_supported():
            return False
        hwnd = self._hwnd()
        if not hwnd:
            return False
        rect = None if self._fullscreen else self._max_rect  # 全螢幕時收起覆蓋層

        def run():
            try:
                winctl.place_max_button_overlay(hwnd, rect, self._push_max_state)
            except Exception as e:  # noqa: BLE001 — 少了貼齊版面選單而已；最大化鈕本身仍可用
                print(f"無法放置最大化鈕的覆蓋層：{e}", file=sys.stderr)

        try:
            from System import Func, Type

            self._window.native.Invoke(Func[Type](run))
        except Exception as e:  # noqa: BLE001
            print(f"無法切到 UI 執行緒：{e}", file=sys.stderr)
            return False
        return True

    def _push_max_state(self, state):
        """覆蓋層（UI 執行緒）回報滑鼠在最大化鈕上的狀態：交給背景執行緒通知網頁（UI 執行緒上 evaluate_js 會死鎖），
        只推最新的狀態，轉換很快時不會亂序。"""
        self._max_state = state
        if self._max_pushing:
            return
        self._max_pushing = True

        def worker():
            sent = None
            try:
                while sent != self._max_state:
                    sent = self._max_state
                    self._window.evaluate_js(f"window.__maxButtonState && window.__maxButtonState({int(sent)})")
            except Exception:  # noqa: BLE001 — 頁面不在了就算了
                pass
            finally:
                self._max_pushing = False

        threading.Thread(target=worker, name="max-button-state", daemon=True).start()

    def cursor_pos(self):
        """系統游標位置 [x, y]（網頁用它判斷滑鼠有沒有在 YouTube 的 iframe 裡移動）；不支援的系統回 None。"""
        if sys.platform == "darwin":
            try:
                from AppKit import NSEvent  # pywebview 在 macOS 本來就依賴 pyobjc
                p = NSEvent.mouseLocation()
                return [float(p.x), float(p.y)]
            except Exception:  # noqa: BLE001 — 讀不到就退回「在播放區內一直顯示」
                return None
        if sys.platform != "win32":
            return None
        try:
            return list(winctl.cursor_pos())
        except OSError:
            return None

    def fullscreen_key_down(self):
        """F 鍵現在是不是被按住。點過影片後鍵盤焦點在 YouTube 的 iframe 裡，網頁收不到按鍵（跨網域 iframe 的限制），
        所以桌面版改由這裡讀按鍵狀態。為了不變成監看鍵盤：只回報「F」一個鍵、只回傳是／否；
        而且只有我們的視窗在最前面、且沒有同時按著 Ctrl／Alt／Win 時才可能是 True。
        YouTube 自己的 F（它的全螢幕）已被我們關閉，所以不衝突；YouTube 的其他快捷鍵不受影響。"""
        if sys.platform != "win32" or self._window is None:
            return False
        try:
            hwnd = self._hwnd()
            if not hwnd or winctl.foreground_window() != hwnd:
                return False
            if any(winctl.key_down(vk) for vk in (0x11, 0x12, 0x5B, 0x5C)):  # Ctrl、Alt、左右 Win
                return False
            return winctl.key_down(0x46)                                      # F
        except OSError:
            return False

    def _alt_key_down(self, vk):
        """Alt+指定字母鍵現在是不是被按住。理由與限制同 fullscreen_key_down：只回報這個組合、只回傳是／否，
        只有我們的視窗在最前面、按著 Alt、且沒有同時按著 Ctrl／Shift／Win 時才可能是 True。"""
        if sys.platform != "win32" or self._window is None:
            return False
        try:
            hwnd = self._hwnd()
            if not hwnd or winctl.foreground_window() != hwnd:
                return False
            if not winctl.key_down(0x12) or any(winctl.key_down(k) for k in (0x10, 0x11, 0x5B, 0x5C)):  # 要按著 Alt；Shift、Ctrl、Win 不行
                return False
            return winctl.key_down(vk)
        except OSError:
            return False

    def caption_key_down(self):
        """Alt+C（切換字幕模式）。用 Alt 組合鍵是為了不和 YouTube 自己的 C（開關字幕）衝突。"""
        return self._alt_key_down(0x43)

    def bookmark_key_down(self):
        """Alt+B（全螢幕帶出書籤清單）。"""
        return self._alt_key_down(0x42)

    def subtitle_key(self):
        """Alt+↑ / Alt+↓ 現在是不是被按住：1＝Alt+↑、-1＝Alt+↓、0＝都沒有（或同時按著兩個方向）。用來調整字幕的高低位置。
        用 Alt 組合鍵是為了不和 YouTube 的音量快捷鍵（單純的 ↑ ↓）衝突。
        理由與限制同 fullscreen_key_down：焦點在 YouTube 的 iframe 裡時網頁收不到按鍵，所以桌面版改由這裡讀按鍵狀態；
        只回報這兩個組合、只回傳方向；只有我們的視窗在最前面、按著 Alt、且沒有同時按著 Ctrl／Shift／Win 時才可能不是 0。"""
        if sys.platform != "win32" or self._window is None:
            return 0
        try:
            hwnd = self._hwnd()
            if not hwnd or winctl.foreground_window() != hwnd:
                return 0
            if not winctl.key_down(0x12) or any(winctl.key_down(vk) for vk in (0x10, 0x11, 0x5B, 0x5C)):  # 要按著 Alt；Shift、Ctrl、左右 Win 不行
                return 0
            return int(winctl.key_down(0x26)) - int(winctl.key_down(0x28))          # ↑ 是 1、↓ 是 -1、同時按是 0
        except OSError:
            return 0

    def logo_fraction(self, left, top, width, height, dpr=1.0):
        """視窗內一小塊區域（客戶區的 CSS 像素）裡「白色像素」的比例；網頁用它判斷 YouTube 控制列右下角的
        「YouTube」字樣在不在（那個字樣永遠是白色，且和控制列一起出現／消失）。網頁讀不到跨網域 iframe 的像素，
        所以由桌面版讀取：用 PrintWindow 讀「視窗自己的內容」，不是從螢幕截取——以前從螢幕截取，那一小塊被
        別的視窗、通知、輸入法視窗蓋住時就讀到別的東西，判斷錯誤，字幕還會跟著上下彈跳。
        範圍必須完全在我們自己的視窗內且不大；只回傳一個比例，不回傳任何畫面內容。
        視窗最小化、不支援的系統、參數不合理時回 None。"""
        if sys.platform != "win32" or self._window is None:
            return None
        try:
            left, top, width, height, dpr = (float(v) for v in (left, top, width, height, dpr))
        except (TypeError, ValueError):
            return None
        if not (0 < width <= 400 and 0 < height <= 200 and 0.5 <= dpr <= 8) or not all(map(math.isfinite, (left, top))):
            return None
        hwnd = self._hwnd()
        if not hwnd or winctl.is_iconic(hwnd):
            return None
        ox, oy = winctl.client_origin(hwnd)
        wx, wy, ww, wh = winctl.get_rect(hwnd)
        x, y, w, h = ox + round(left * dpr), oy + round(top * dpr), max(1, round(width * dpr)), max(1, round(height * dpr))
        if x < wx or y < wy or x + w > wx + ww or y + h > wy + wh:  # 只能看自己的視窗
            return None
        try:
            return winctl.window_white_fraction(hwnd, x - wx, y - wy, w, h)  # 換成相對於視窗左上角
        except OSError:
            return None

    def window_state(self):
        self._sync_maximized()
        state = {"custom": self._custom, "maximized": self._maximized}
        if self._mac_unified:  # 只有 macOS 透明標題列才多這個欄位，其他情況的回傳內容不變
            state["mac_unified"] = True
        return state

    def window_mac_zoom(self):
        """macOS 透明標題列：雙擊頁首空白處＝系統的「縮放」（跟點綠色按鈕、雙擊原生標題列一樣，最大化／還原）。"""
        if not self._mac_unified or self._window is None:
            return
        try:
            from PyObjCTools import AppHelper
            win = self._window.native
            AppHelper.callAfter(lambda: win.zoom_(None))  # NSWindow 只能在主執行緒操作
        except Exception as e:  # noqa: BLE001
            print(f"無法縮放視窗：{e}", file=sys.stderr)

    def window_minimize(self):
        if self._custom and self._window is not None:
            self._window.minimize()

    def window_toggle_maximize(self):
        """最大化／還原。Windows 用系統的最大化（工作區範圍，不蓋住工作列，還原時回到原本的位置與大小）。"""
        self._sync_maximized()
        hwnd = self._hwnd() if self._custom else None
        if self._custom and sys.platform != "win32" and self._window is not None:
            # Linux 無框視窗：交給視窗管理員最大化／還原（旗標只記我們自己的操作，外部改變同步不到）
            try:
                (self._window.restore if self._maximized else self._window.maximize)()
                self._maximized = not self._maximized
            except Exception as e:  # noqa: BLE001 — 後端不支援就維持原狀
                print(f"無法切換最大化：{e}", file=sys.stderr)
        elif hwnd:
            if winctl.is_zoomed(hwnd):  # 用系統的還原（回到最大化之前的位置與大小）
                winctl.restore(hwnd)
                self._maximized = False
            else:
                winctl.maximize(hwnd)
                self._maximized = True
        return self.window_state()

    def window_move_begin(self):
        """頁首拖曳（由 pywebview 在頁面裡一步步搬動視窗）開始：廣播「視窗開始被移動」。
        FancyZones 靠這個事件才會顯示區域、在放開時把視窗吸進去（Shift 拖曳）。"""
        if sys.platform != "win32":  # 其他系統：記下起點，之後由 window_move_to 搬動（pywebview 的拖曳區域在 Qt 上無效）
            if self._custom and not self._maximized and not self._fullscreen and self._window is not None:
                if not self._system_move():  # 優先交給視窗管理員搬（Wayland 唯一可行的方式）；不行才自己 move
                    self._move_origin = (getattr(self._window, "x", 0), getattr(self._window, "y", 0))
            return
        hwnd = self._hwnd() if self._custom and not self._maximized and not self._fullscreen else None
        if hwnd and not self._moving:
            self._moving = True
            winctl.notify_move_size(hwnd, True)

    def _system_move(self):
        """Qt 的 QWindow.startSystemMove：Wayland 不讓應用程式自己 move 視窗，要請合成器搬；X11 也支援。
        必須在 GUI 執行緒、按鍵還按著時呼叫（js_api 在別的執行緒，所以用排入佇列的方式轉過去）。"""
        try:
            from qtpy import QtCore
            native = self._window.native
            handle = native.windowHandle()
            if handle is None or not hasattr(handle, "startSystemMove"):
                return False

            class _Mover(QtCore.QObject):
                @QtCore.Slot()
                def go(self):
                    handle.startSystemMove()

            mover = _Mover()
            mover.moveToThread(native.thread())
            self._mover = mover  # 佇列執行前不能被回收
            QtCore.QMetaObject.invokeMethod(mover, "go", QtCore.Qt.ConnectionType.QueuedConnection)  # PyQt6 成功也回傳 None
            return True
        except Exception as e:  # noqa: BLE001 — 不是 Qt 後端或取不到視窗：退回自己 move
            print(f"startSystemMove 不可用：{e}", file=sys.stderr)
            return False

    def window_move_to(self, dx, dy):
        """非 Windows 的無框視窗拖曳：dx、dy 是游標自按下以來的位移（邏輯像素），視窗從 window_move_begin 的位置跟著移。"""
        origin = getattr(self, "_move_origin", None)
        if origin is None or sys.platform == "win32" or self._window is None:
            return
        self._window.move(int(origin[0] + float(dx)), int(origin[1] + float(dy)))

    def window_move_end(self):
        """拖曳結束：廣播「視窗結束被移動」，FancyZones 此時才會把視窗吸進區域並套用區域的大小。"""
        self._move_origin = None
        if self._moving:
            self._moving = False
            hwnd = self._hwnd()
            if hwnd:
                winctl.notify_move_size(hwnd, False)

    def set_unsaved(self, message):
        """網頁回報：目前有沒有未儲存的修改（術語表）。有的話 message 是要顯示給使用者的確認文字（已依介面語言翻譯），沒有就傳空字串。
        用 Alt+F4、工作列關閉視窗這類不經過網頁關閉鈕的方式關閉時，網頁收不到任何通知，所以改由網頁事先告訴這裡，
        關閉事件（_on_closing）再依它決定要不要先問。"""
        message = str(message or "").strip()
        self._unsaved = message[:300]
        return True

    def _on_closing(self):
        """視窗要關閉時（pywebview 的 closing 事件，在 UI 執行緒同步執行；回傳 False 就取消關閉）。
        術語表有未儲存的修改時：先取消這次關閉，改請網頁用自製對話框問（外觀和應用程式一致）；使用者確定放棄，網頁再呼叫
        window_close 真的關閉。網頁自己的關閉鈕（window_close）已經問過，不再問第二次。
        不能在這裡直接 evaluate_js（事件在 UI 執行緒上，會死鎖），所以另開執行緒去問。
        只在 Windows 啟用：其他平台沒有驗證過，那裡仍由網頁的關閉鈕與瀏覽器的離開確認處理。"""
        if self._close_confirmed or not self._unsaved or sys.platform != "win32" or self._window is None:
            return None
        if not self._asking:
            self._asking = True
            threading.Thread(target=self._ask_close, name="ask-close", daemon=True).start()
        return False

    def _ask_close(self):
        """請網頁顯示「放棄未儲存的修改？」對話框。視窗最小化時（從工作列關閉）先還原，使用者才看得到。
        網頁問不了（腳本出錯、頁面壞了）就退回系統的確認框；連它都出錯就放行關閉，不能讓程式關不掉。"""
        try:
            hwnd = self._hwnd()
            if hwnd and winctl.is_iconic(hwnd):
                self._window.restore()
            shown = self._window.evaluate_js("(window.askLeaveThenClose ? (window.askLeaveThenClose(), true) : false)")
            if shown is not True:
                raise RuntimeError("網頁沒有回應")
        except Exception:  # noqa: BLE001
            try:
                ok = bool(self._window.create_confirmation_dialog(self._title, self._unsaved))
            except Exception:  # noqa: BLE001
                ok = True
            if ok:
                self.window_close()
        finally:
            self._asking = False

    def window_close(self):
        if self._window is not None:
            self._close_confirmed = True  # 網頁已經確認過了（有未儲存的修改時 desktop.js 會先問）
            self._window.destroy()

    # ── 邊緣縮放：頁面在 pointerdown 時 begin，移動時回報位移（實體像素），放開時 end ──
    def resize_begin(self, edge, dpr=1.0):
        self._sync_maximized()
        if sys.platform != "win32":
            if self._custom and not self._maximized and self._window is not None and edge in winctl.EDGES:
                w = self._window
                self._resize = {"rect": (w.x, w.y, w.width, w.height), "dpr": max(0.5, min(float(dpr), 8.0)), "seq": 0}
            return
        hwnd = self._hwnd() if self._custom and not self._maximized else None
        if hwnd and edge in winctl.EDGES:
            self._resize = {"hwnd": hwnd, "rect": winctl.get_rect(hwnd), "dpr": max(0.5, min(float(dpr), 8.0)), "seq": 0}

    def resize_to(self, edge, dx, dy, seq):
        rs = self._resize
        if not rs or edge not in winctl.EDGES or int(seq) <= rs["seq"]:  # 橋接的呼叫可能亂序，舊的直接丟掉
            return
        rs["seq"] = int(seq)
        if sys.platform != "win32":
            # 網頁回報的是實體像素；pywebview 在 Linux 用邏輯像素，所以除回縮放比例
            k = rs["dpr"]
            x, y, w, h = winctl.resized_rect(rs["rect"], edge, round(dx / k), round(dy / k), *MIN_WINDOW_SIZE)
            from webview.window import FixPoint

            # 拖左／上邊時，右／下邊要固定不動
            fix = (FixPoint.EAST if "w" in edge else FixPoint.WEST) | (FixPoint.SOUTH if "n" in edge else FixPoint.NORTH)
            self._window.resize(w, h, fix)
            return
        min_w, min_h = (int(v * rs["dpr"]) for v in MIN_WINDOW_SIZE)
        winctl.set_rect(rs["hwnd"], *winctl.resized_rect(rs["rect"], edge, dx, dy, min_w, min_h))

    def resize_end(self):
        self._resize = None


def _error_window(webview, message: str) -> int:
    import html

    body = (
        "<body style='font:15px system-ui,\"Microsoft JhengHei\",sans-serif;padding:28px'>"
        f"<h2>{WINDOW_TITLE} / TubeTran</h2><p style='white-space:pre-wrap'>{html.escape(message)}</p></body>"
    )
    webview.create_window(WINDOW_TITLE, html=body, width=680, height=340)
    webview.start()
    return 1


def _set_app_user_model_id() -> None:
    """讓 Windows 把這個程式當成獨立的應用程式，而不是歸在 python.exe 底下，
    工作列才會顯示我們自己的圖示（開發模式尤其需要）。"""
    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("io.github.codemee.tubetran")
        except (OSError, AttributeError):
            pass


def _enable_per_monitor_dpi(user32=None, shcore=None) -> bool:
    """宣告成「每螢幕 DPI 感知（PerMonitorV2）」，必須在建立任何視窗之前呼叫。

    pywebview 啟動時只會宣告成「系統 DPI 感知」（SetProcessDPIAware，只認主螢幕的縮放）。多螢幕、縮放比例不同
    （例如 100%／125%／200%）時，系統會替這種視窗再做一次縮放，而每螢幕感知的視窗管理程式（PowerToys、
    mvapp 等）是用實體像素指定位置與大小，兩邊疊加就算錯：位置對、大小不對。
    先宣告成每螢幕感知，pywebview 之後的 SetProcessDPIAware 呼叫就會被忽略，視窗的位置與大小都是實體像素。
    回傳是否設定成功（已經被設定過、或系統太舊，都回 False，不影響執行）。"""
    if sys.platform != "win32" and user32 is None:
        return False
    try:
        user32 = user32 or ctypes.windll.user32
        if user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):  # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
            return True
        shcore = shcore or ctypes.windll.shcore
        return shcore.SetProcessDpiAwareness(2) == 0                    # PROCESS_PER_MONITOR_DPI_AWARE（Windows 8.1）
    except (OSError, AttributeError):
        return False


def _desktop_failure_text(exc: BaseException, folder: str, log: str) -> str:
    return (
        "水管譯工無法開啟桌面視窗。\n\n"
        f"錯誤：{type(exc).__name__}: {exc}\n\n"
        "最常見的原因：ZIP 是從網路下載的，Windows 把裡面的檔案標記成「來自網際網路」而封鎖了。處理方式：\n"
        "1. 對 ZIP 檔按右鍵 →「內容」→ 勾選「解除封鎖」→ 確定，再重新解壓縮；或\n"
        f"2. 在 PowerShell 執行：Get-ChildItem \"{folder}\" -Recurse | Unblock-File\n\n"
        "也可以先改用瀏覽器模式：TubeTran.exe --server，再用瀏覽器開啟 http://127.0.0.1:8000/\n\n"
        f"詳細記錄：{log}\n\n"
        "TubeTran could not open its desktop window. Most often the downloaded ZIP is marked as blocked by Windows: "
        "right-click the ZIP → Properties → Unblock, then extract it again (or run Unblock-File on the folder). "
        "You can also run TubeTran.exe --server and use a browser."
    )


def _report_desktop_failure(exc: BaseException) -> int:
    """打包版（沒有主控台）桌面視窗起不來時，用對話框說明，而不是一長串追蹤訊息。"""
    import traceback

    traceback.print_exception(exc, file=sys.stderr)  # 完整追蹤寫進記錄檔
    folder = str(Path(sys.executable).parent)
    text = _desktop_failure_text(exc, folder, str(config.DATA_DIR / "tubetran.log"))
    try:
        ctypes.windll.user32.MessageBoxW(None, text, WINDOW_TITLE, 0x10)  # MB_ICONERROR
    except (OSError, AttributeError):
        print(text, file=sys.stderr)
    return 1


LINUX_BACKEND_HINT = (
    "Linux 的桌面視窗需要 GTK 或 Qt 後端，建議用 Qt（不需系統套件）：\n"
    "  uv tool install --python 3.12 \"tubetran[desktop-qt]\"\n"
    "  或在專案內 uv sync --extra desktop-qt，再 uv run tubetran\n"
    "  （GTK 則要系統安裝 PyGObject 與 WebKit2GTK，例如 Debian／Ubuntu：sudo apt install libgirepository1.0-dev libcairo2-dev pkg-config python3-dev gir1.2-webkit2-4.1，再 uv pip install pygobject）\n"
    "若 Qt 視窗開不起來，依錯誤訊息補裝系統的 xcb 函式庫（例如 libxcb-cursor0）。\n"
    "只想用瀏覽器的話可改用：tubetran --server\n"
    "Linux desktop mode needs a GTK or Qt backend. Easiest: install the Qt extra (tubetran[desktop-qt]) or use --server."
)


MAC_TOOLBAR_HEIGHT = 52  # macOS 透明標題列模式：工具列列高，要等於 style.css 的 .mac-unified .topbar 高度（unified 樣式的標題列實測 52）


def run_desktop(native_titlebar: bool = False) -> int:
    try:
        import webview
    except ImportError:
        extra = "desktop-qt" if sys.platform.startswith("linux") else "desktop"
        print("桌面模式需要 pywebview。安裝時加上 " + extra + " 額外套件：\n"
              f"  uv tool install --python 3.12 \"tubetran[{extra}]\"（從原始碼資料夾則是 uv tool install --python 3.12 \".[{extra}]\"）\n"
              f"  或在專案內 uv sync --extra {extra}，之後 uv run tubetran（或一次性：uv run --extra {extra} tubetran）\n"
              "只想用瀏覽器的話可改用：tubetran --server", file=sys.stderr)
        return 1
    _enable_per_monitor_dpi()
    _set_app_user_model_id()

    # 沒有 API 金鑰也照常開啟：網頁會自動打開設定面板請使用者輸入
    port = _pick_port()
    backend = _BackgroundServer(port)
    if not backend.start():
        return _error_window(webview, f"後端啟動失敗，詳細原因請看記錄檔：\n{config.DATA_DIR / 'tubetran.log'}")
    try:
        # 無框視窗（自製標題列與視窗按鈕）：Windows 完整支援；Linux 用 pywebview 的視窗 API 實作（移動由 pywebview 的
        # 拖曳區域處理，Wayland 不允許應用程式自己移動視窗時只能靠 --native-titlebar）。macOS 維持系統標題列
        custom = (sys.platform == "win32" or sys.platform.startswith("linux")) and not native_titlebar
        api = _DesktopApi(custom_chrome=custom, mac_unified=sys.platform == "darwin" and not native_titlebar)
        api._port = port
        # easy_drag=False：預設的「頁面任何地方按住都能拖動視窗」會吃掉選取文字、拖曳進度條等操作，
        # 改成只有 .pywebview-drag-region（頁首的空白處）能拖；DIRECT_TARGET_ONLY 讓裡面的輸入框與按鈕不觸發拖曳
        webview.settings["DRAG_REGION_DIRECT_TARGET_ONLY"] = True
        api._window = webview.create_window(
            INITIAL_WINDOW_TITLE, f"http://127.0.0.1:{port}/", width=1280, height=860,
            min_size=MIN_WINDOW_SIZE, js_api=api, frameless=custom, easy_drag=False,
        )
        api._window.events.shown += api._on_shown
        api._window.events.restored += api._on_restored
        api._window.events.closing += api._on_closing
        # private_mode=False + storage_path：保留 localStorage（主題、語言設定）與 cookie
        # icon：視窗標題列／工作列的圖示。沒指定時 Windows 會用 python.exe 的圖示（開發模式）
        webview.start(
            localization=_mac_menu_localization() if sys.platform == "darwin" else {},
            private_mode=False,
            storage_path=str(config.DATA_DIR / "webview"),
            # 打包後的 macOS App：Dock 圖示交給 App 套件的 .icns，執行前後都一樣；
            # 執行時用 pywebview 的 icon 覆蓋，Dock 圖示會變大小，也和系統 App 不一致。
            # 從原始碼執行（沒有 .app）時才用有圓角底板與留白的 tubetran-macos.png
            icon=None if (sys.platform == "darwin" and config.FROZEN) else str(
                config.STATIC_DIR / "logo" / ("tubetran-macos.png" if sys.platform == "darwin" else "tubetran.ico")),
        )
    except Exception as e:  # noqa: BLE001
        if sys.platform.startswith("linux"):
            print(f"\n{LINUX_BACKEND_HINT}\n", file=sys.stderr)  # 最常見：沒有 GTK／Qt 後端
        if not config.FROZEN:
            raise  # 從原始碼執行時直接看完整的追蹤訊息
        return _report_desktop_failure(e)
    finally:
        backend.stop()
    return 0


def _mac_menu_localization() -> dict[str, str]:
    """macOS 應用程式選單（關於、隱藏、結束…）：pywebview 預設是英文，系統語言是中文時換成繁體中文。"""
    try:
        from AppKit import NSLocale
        lang = str(NSLocale.preferredLanguages()[0])
    except Exception:  # noqa: BLE001
        return {}
    if not lang.startswith("zh"):
        return {}
    return {
        "cocoa.menu.about": "關於", "cocoa.menu.services": "服務", "cocoa.menu.view": "顯示方式",
        "cocoa.menu.edit": "編輯", "cocoa.menu.hide": "隱藏", "cocoa.menu.hideOthers": "隱藏其他",
        "cocoa.menu.showAll": "全部顯示", "cocoa.menu.quit": "結束", "cocoa.menu.fullscreen": "進入全螢幕",
        "cocoa.menu.cut": "剪下", "cocoa.menu.copy": "拷貝", "cocoa.menu.paste": "貼上",
        "cocoa.menu.selectAll": "全選",
    }


def main(argv: list[str] | None = None) -> int:
    multiprocessing.freeze_support()
    argv = sys.argv[1:] if argv is None else argv
    _setup_streams(cli_use=bool(argv))
    args = build_parser().parse_args(argv)
    if args.selftest:
        return selftest()
    if args.server:
        return run_server(args.host, args.port)
    code = run_desktop(native_titlebar=args.native_titlebar)
    if sys.platform.startswith("linux"):
        # Qt WebEngine 在直譯器收尾時可能卡死（視窗關了、後端也停了，終端機卻回不到 shell），資料都已寫完，直接結束行程
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(code)
    return code
