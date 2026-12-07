# 主工具列兼任標題列（macOS 透明標題列）

🌐 繁體中文 ｜ [English](https://github.com/codemee/tubetran/blob/main/docs/en/macos-titlebar.md) ｜ [回到 README](https://github.com/codemee/tubetran/blob/main/README.md)

桌面版的頁首（`<header class="topbar">`：網址列、「載入」鈕、設定鈕）同時是視窗的標題列。Windows 與 Linux 本來就是無框視窗，頁首自己畫視窗按鈕，天生就兼任標題列（見[「自繪最大化鈕與 Windows 11 貼齊版面」](https://github.com/codemee/tubetran/blob/main/docs/zh-TW/windows-snap-layouts.md)）。這份文件說明 **macOS** 怎麼做到同樣的效果：保留系統的紅黃綠按鈕，但讓標題列透明，把網頁內容延伸到視窗最上緣。

用 `--native-titlebar` 啟動時不啟用，維持系統標題列在網頁上方。

## 結果

| 項目 | 狀態 |
|---|---|
| 頁首與標題列合而為一，紅黃綠按鈕與頁首控制項垂直置中 | macOS |
| 紅黃綠按鈕是新版大按鈕 | 只有打包後的 App（見下方「按鈕大小」） |
| 視窗縮小時頁首維持單列 | 全平台的 macOS 模式 |
| 原生全螢幕：左側讓位收掉、頁首不被遮住 | macOS |
| 雙擊頁首空白處縮放視窗（最大化／還原） | macOS |
| 視窗夠寬時網址列左緣對齊播放器，且與紅黃綠按鈕保持最小間距 | macOS |

## 做法總覽

| 層 | 做什麼 | 位置 |
|---|---|---|
| AppKit | 標題列透明、隱藏標題文字、內容延伸到標題列下、裝一個空的 `NSToolbar` | `tubetran/cli.py` 的 `_apply_mac_unified_titlebar`、`_install_mac_toolbar` |
| 網頁 | 加上 `mac-unified` 與 `titlebar-toolbar` class，頁首設為拖曳區域（`setDragRegion`），雙擊空白處縮放（`onTopbarDblClick`） | `tubetran/static/desktop.js` |
| 樣式 | 頁首高度、左側讓位、控制項尺寸；窄視窗不換行的規則與 Windows／Linux 共用 | `tubetran/static/style.css` 的 `.mac-unified` 與 `.titlebar-toolbar` 區塊 |
| 打包 | 補回執行檔的 SDK 版本，才會畫大按鈕 | `packaging/TubeTran.spec` |

### 1. AppKit 設定

pywebview 在 macOS 的視窗物件（`window.native`）本身就是 `NSWindow`（`WindowHost`），不必再呼叫 `.window()`。視窗顯示後（`shown` 事件）設定：

1. `styleMask |= NSWindowStyleMaskFullSizeContentView`：網頁內容延伸到標題列下。
2. `setTitlebarAppearsTransparent_(True)`、`setTitleVisibility_(NSWindowTitleHidden)`：標題列透明、不顯示標題文字。
3. 把 pywebview 塗在標題列檢視上的 `windowBackgroundColor` 改成透明（`contentView().superview().subviews().lastObject().setBackgroundColor_(clearColor)`）。pywebview 在非無框模式會把標題列塗成視窗底色，那就是頁首上方多出來的一條灰色。
4. 裝一個空的 `NSToolbar`，`toolbarStyle` 設為 **`3`（unified）**。空工具列只是讓 AppKit 自己排版紅黃綠按鈕；實際的工具列仍是網頁畫的。

**必須在主執行緒執行。** `shown` 事件在背景執行緒觸發，直接改 `NSWindow` 會丟 `NSInternalInconsistencyException: NSWindow geometry should only be modified on the main thread!`，所以用 `PyObjCTools.AppHelper.callAfter` 丟回主執行緒。

### 2. 不要手動改紅黃綠按鈕的位置

最早的試作是把標題列容器拉高，再逐顆設定 `standardWindowButton` 的 `frame`，並在縮放、進出全螢幕時重新套用。這條路不要走：系統會在各種時機把按鈕排回預設位置，要靠一堆通知補救。

改用空的 `NSToolbar`，標題列高度與按鈕位置都由 AppKit 決定，按鈕自然置中。

### 3. 標題列高度：`toolbarStyle` 的差別

| `toolbarStyle` | 標題列高度（實測） | 說明 |
|---|---|---|
| `4` unifiedCompact | 38 | 矮。控制項擠，視覺上偏緊 |
| `3` unified | **52** | 採用。接近一般 macOS 視窗（如終端機）的標題列 |
| `2` preference | — | 紅黃綠按鈕會落到工具列下緣，不要用 |

高度用 `視窗高度 − contentLayoutRect 高度` 量出來。網頁頁首高度必須等於它，寫在兩個地方，要一起改：

- `tubetran/cli.py` 的 `MAC_TOOLBAR_HEIGHT = 52`
- `tubetran/static/style.css` 的 `.mac-unified .topbar { height: 52px }`

### 4. 頁首的版面

`mac-unified` 模式下（`tubetran/static/style.css`）：

- 頁首固定 52px 高，`flex-wrap: nowrap`（這幾條單列規則在 `.titlebar-toolbar`，與 Windows／Linux 的無框視窗共用）。原本 960px 以下會換行、網址列掉到第二排，但標題列高度是固定的，換行會被切掉；改成單列，網址列縮短，讓出空間給右邊的按鈕。
- 左內距是 `max(102px, --main-left)`：102px 讓出紅黃綠按鈕（按鈕約佔 76px，再留約 26px 的間距，和一般 macOS 視窗工具列的距離相近）；`--main-left` 是播放器（`.col-main`）左緣到視窗左緣的距離，由 `app.js` 的 `alignForm` 量出來。視窗夠寬時網址列左緣就對齊播放器，不夠寬時至少留 102px，不會蓋到紅黃綠按鈕；網址列也因此不設寬度上限（左右緣都對齊播放器）。原生全螢幕沒有紅黃綠按鈕，`mac-fs` class 把保底收成 14px。
- 左上角的應用程式圖示（`.brand`）隱藏，紅黃綠按鈕已佔住那個位置。
- 網址列、「載入」鈕與設定鈕高度 34px，在 52px 的頁首裡上下各留 9px，表單 `align-items: center`。

**樣式優先權的陷阱：** 原本的 `#form .btn.primary` 與 `.btn.icon` 分別設了 38px 高，優先權和直覺寫的 `.mac-unified #form .btn` 一樣，又在檔案後面，會蓋掉新規則，結果是「載入」鈕頂滿整列、輸入框貼上緣。所以選擇器要寫成 `.mac-unified #form .btn.primary`、`.mac-unified .hdr-ctrls .btn.ctrl-btn` 這種更具體的形式。

### 5. 全螢幕

進入原生全螢幕（`NSWindowDidEnterFullScreenNotification`／`NSWindowDidExitFullScreenNotification`）時，`_sync_mac_fullscreen`：

- 用 `styleMask & (1 << 14)` 判斷是否全螢幕。
- 全螢幕時隱藏空 `NSToolbar`（macOS Tahoe 會自動隱藏它而遮住網頁頁首），離開後恢復。
- 用 `evaluate_js` 切換 `mac-fs` class，收掉頁首左側的讓位。`evaluate_js` 會等網頁回應，所以放在背景執行緒，不能卡在通知所在的主執行緒。

### 6. 拖曳視窗

網頁內容蓋住整個標題列，系統的標題列拖曳區被擋住，所以改用 pywebview 的拖曳區域：`desktop.js` 在 `mac-unified` 模式用 `setDragRegion(true)` 把頁首的 `pywebview-drag-region` class 加上。`DRAG_REGION_DIRECT_TARGET_ONLY = True`（`cli.py` 已設定）讓裡面的輸入框與按鈕不觸發拖曳，只有頁首的空白處能拖動視窗。

**雙擊縮放：** `desktop.js` 的 `onTopbarDblClick`（Windows／Linux 共用，動作換成自己的最大化）在頁首空白處的 `dblclick` 呼叫後端的 `window_mac_zoom`，它在主執行緒執行 `NSWindow.zoom_`，和點綠色按鈕、雙擊原生標題列是同一個系統「縮放」，最大化與還原都會正常切換。pywebview 的拖曳是網頁用 `mousedown`／`mousemove` 實作的，不會吃掉 `dblclick`。雙擊輸入框或按鈕不會觸發。

## 按鈕大小：從原始碼執行一定是舊版小按鈕

紅黃綠按鈕由系統繪製，但**執行檔以舊版 macOS SDK 建置時，macOS 26 會畫舊版小按鈕**，改 `toolbarStyle` 不會改變。決定因素是實際啟動的執行檔的 SDK，不是 Python 或 Qt 的版本：

```sh
xcrun vtool -show-build .venv/bin/python
xcrun vtool -show-build packaging/dist/TubeTran.app/Contents/MacOS/TubeTran
```

- uv 管理的 Python（python-build-standalone）以固定的舊 SDK 建置，本專案實測 `.venv/bin/python` 是 **15.0**。所以 `uv run tubetran` 從原始碼執行一律是舊版小按鈕，**這是預期結果**，不是 bug。
- PyInstaller 建立執行檔時，會把它的 SDK 改成 Python 的版本。`packaging/TubeTran.spec` 因此在 `EXE` 之後、`COLLECT` 之前，若 bootloader 本身的 SDK ≥ 26，就把它恢復並重新簽章。打包後的 `TubeTran` 實測為 **SDK 26.2**，按鈕就是大的。
- 這一步用到 PyInstaller 內部的 `PyInstaller.utils.osx`，升級 PyInstaller 時要重新檢查。專案已排除 tkinter，才可安全套用。
- SDK 版本與最低部署版本（`minos`）是兩件事，這個做法不改 `minos`。

打包後確認：

```sh
xcrun vtool -show-build packaging/dist/TubeTran.app/Contents/MacOS/TubeTran   # sdk 應 ≥ 26
codesign --verify --deep --strict packaging/dist/TubeTran.app                  # 簽章應通過
```

## 連帶的改動：語言與主題搬進設定面板

標題列要給紅黃綠按鈕與網址列，右邊不宜擠太多按鈕，所以頁首右側只留一顆「…」設定鈕，原本的語言、主題三態按鈕搬進設定面板的「介面」頁次（全平台一致）：

- 頁次順序：一般、介面、快捷鍵。
- 介面頁用分段選擇鈕（`role="radiogroup"`）：語言（地球／中／EN）、主題（半填色圓／太陽／月亮）。圖示沿用原本的 SVG，文字改成 tooltip（`title` 與 `aria-label`）。點了立即生效，只記在這台電腦的 `localStorage`，不需按「儲存」。
- 「…」鈕的右緣要和下方右側影片清單（`.col-side`）的右緣對齊。右緣位置隨視窗寬度、內容區 1500px 上限與捲軸變動，純 CSS 算不出來，所以 `app.js` 的 `alignCtrls` 量測後以行內 `margin-right` 補上；做法和網址列對齊播放器右緣（`alignForm`）相同。Windows／Linux 無框模式右邊被視窗按鈕佔住，量出來的差距不是正數，就不強制對齊。

## 驗證

macOS 原生行為只能在實機上以打包後的 `.app` 手動確認：

- 紅黃綠按鈕是大按鈕，且與網址列、設定鈕在同一條水平中心線；拉大、縮小視窗後不會跑掉。
- 視窗縮到很窄時頁首仍是單列。
- 進出原生全螢幕時，頁首沒有被遮住，左側沒有多餘的空白。
- 在頁首空白處按住可拖動視窗，雙擊可最大化／還原；輸入框與按鈕可正常點擊、不會誤觸拖曳或縮放。
- 慢慢縮窄視窗，網址列與紅黃綠按鈕的間距不會小於最小間距；拉寬到播放器左緣超過保底值後，網址列左緣對齊播放器。
- 「…」鈕右緣與影片清單右緣對齊，捲軸出現時也是。

## 已知限制

- 紅黃綠按鈕左側的讓位（102px）是固定值，沒有向 AppKit 查詢按鈕的實際範圍。

## 參考

- [`NSWindow.ToolbarStyle`](https://developer.apple.com/documentation/appkit/nswindow/toolbarstyle-swift.enum)
- 同為 codemee 的 [picview](https://github.com/codemee/picview/blob/main/docs/windows-titlebar.md)（Qt 版，同樣的空 `NSToolbar` 做法與 SDK 補回步驟）
- 程式：[`tubetran/cli.py`](https://github.com/codemee/tubetran/blob/main/tubetran/cli.py)、[`tubetran/static/desktop.js`](https://github.com/codemee/tubetran/blob/main/tubetran/static/desktop.js)、[`tubetran/static/style.css`](https://github.com/codemee/tubetran/blob/main/tubetran/static/style.css)、[`packaging/TubeTran.spec`](https://github.com/codemee/tubetran/blob/main/packaging/TubeTran.spec)
