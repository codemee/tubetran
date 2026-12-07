# The main toolbar as the title bar (macOS transparent title bar)

🌐 [繁體中文](https://github.com/codemee/tubetran/blob/main/docs/zh-TW/macos-titlebar.md) ｜ English ｜ [Back to the README](https://github.com/codemee/tubetran/blob/main/README.en.md)

In the desktop app the page header (`<header class="topbar">`: URL box, Load button, settings button) doubles as the window's title bar. On Windows and Linux the window is frameless and the header draws the window buttons itself, so it is the title bar by construction (see ["The custom maximize button and Windows 11 Snap Layouts"](https://github.com/codemee/tubetran/blob/main/docs/en/windows-snap-layouts.md)). This page explains how **macOS** gets the same result: it keeps the system traffic-light buttons but makes the title bar transparent and extends the page up to the top edge of the window.

Starting with `--native-titlebar` turns this off and keeps the system title bar above the page.

## Result

| Item | Status |
|---|---|
| Header and title bar merged; traffic lights and header controls vertically centered | macOS |
| Traffic lights are the new large buttons | Packaged app only (see "Button size" below) |
| Header stays on one row when the window is narrow | macOS mode, all widths |
| Native fullscreen: left inset removed, header not covered | macOS |
| Double-click empty header space to zoom the window (maximize/restore) | macOS |
| When the window is wide enough the URL box's left edge lines up with the player, keeping a minimum gap from the traffic lights | macOS |

## Overview

| Layer | What it does | Where |
|---|---|---|
| AppKit | Transparent title bar, hidden title text, content extends under it, an empty `NSToolbar` | `_apply_mac_unified_titlebar` and `_install_mac_toolbar` in `tubetran/cli.py` |
| Page | Adds the `mac-unified` and `titlebar-toolbar` classes, makes the header a drag region (`setDragRegion`) and zooms on double-click (`onTopbarDblClick`) | `tubetran/static/desktop.js` |
| Styles | Header height, left inset, control sizes; the no-wrap rules are shared with Windows/Linux | the `.mac-unified` and `.titlebar-toolbar` blocks in `tubetran/static/style.css` |
| Packaging | Restores the executable's SDK version so the large buttons are drawn | `packaging/TubeTran.spec` |

### 1. AppKit setup

pywebview's window object on macOS (`window.native`) already *is* the `NSWindow` (`WindowHost`); there is no `.window()` to call. After the window is shown (the `shown` event):

1. `styleMask |= NSWindowStyleMaskFullSizeContentView` — the page extends under the title bar.
2. `setTitlebarAppearsTransparent_(True)` and `setTitleVisibility_(NSWindowTitleHidden)` — transparent bar, no title text.
3. Reset the `windowBackgroundColor` that pywebview paints onto the title-bar view to clear (`contentView().superview().subviews().lastObject().setBackgroundColor_(clearColor)`). In non-frameless mode pywebview fills the title bar with the window color; that is the gray strip above the header.
4. Install an empty `NSToolbar` with `toolbarStyle` **`3` (unified)**. The empty toolbar only makes AppKit lay out the traffic lights; the real toolbar is still drawn by the page.

**This must run on the main thread.** The `shown` event fires on a background thread, and touching `NSWindow` there raises `NSInternalInconsistencyException: NSWindow geometry should only be modified on the main thread!`. The work is handed back with `PyObjCTools.AppHelper.callAfter`.

### 2. Don't move the traffic lights by hand

The first prototype enlarged the title-bar container and set each `standardWindowButton` frame by hand, re-applying on resize and on entering/leaving fullscreen. Don't: the system puts the buttons back at various moments, and you end up chasing it with notifications.

An empty `NSToolbar` lets AppKit decide both the title-bar height and the button positions, so the buttons come out centered on their own.

### 3. Title-bar height: the `toolbarStyle` difference

| `toolbarStyle` | Title-bar height (measured) | Notes |
|---|---|---|
| `4` unifiedCompact | 38 | Short; controls feel cramped |
| `3` unified | **52** | Used. Close to the title bar of ordinary macOS windows (e.g. Terminal) |
| `2` preference | — | The traffic lights land at the bottom of the toolbar; don't use |

The height is measured as `window height − contentLayoutRect height`. The page header must match it, and the value lives in two places that have to change together:

- `MAC_TOOLBAR_HEIGHT = 52` in `tubetran/cli.py`
- `.mac-unified .topbar { height: 52px }` in `tubetran/static/style.css`

### 4. Header layout

In `mac-unified` mode (`tubetran/static/style.css`):

- The header is a fixed 52px with `flex-wrap: nowrap` (the single-row rules live in `.titlebar-toolbar`, shared with the frameless Windows/Linux window). It used to wrap below 960px, dropping the URL box to a second row, but the title bar height is fixed and a wrapped row gets clipped; now it stays on one row, the URL box shrinks, and the buttons on the right keep their space.
- Left padding is `max(102px, --main-left)`: 102px clears the traffic lights (the buttons take about 76px, plus about 26px of space, similar to the gap in ordinary macOS window toolbars); `--main-left` is the distance from the window's left edge to the player's (`.col-main`) left edge, measured by `alignForm` in `app.js`. When the window is wide enough the URL box's left edge lines up with the player; otherwise it keeps at least 102px, so it never covers the traffic lights. For the same reason the URL box has no maximum width (both edges line up with the player). Native fullscreen has no traffic lights, so the `mac-fs` class lowers the minimum to 14px.
- The app icon at the top left (`.brand`) is hidden; the traffic lights already occupy that spot.
- The URL box, Load button and settings button are 34px tall, leaving 9px above and below in the 52px header; the form uses `align-items: center`.

**A CSS specificity trap:** the existing `#form .btn.primary` and `.btn.icon` rules set 38px heights. They tie in specificity with the obvious `.mac-unified #form .btn` and come later in the file, so they override it — the Load button filled the whole row and the input hugged the top edge. The selectors therefore have to be more specific, such as `.mac-unified #form .btn.primary` and `.mac-unified .hdr-ctrls .btn.ctrl-btn`.

### 5. Fullscreen

On entering or leaving native fullscreen (`NSWindowDidEnterFullScreenNotification` / `NSWindowDidExitFullScreenNotification`), `_sync_mac_fullscreen`:

- Detects fullscreen with `styleMask & (1 << 14)`.
- Hides the empty `NSToolbar` while fullscreen (macOS Tahoe auto-hides it, which would cover the page header) and restores it afterwards.
- Toggles the `mac-fs` class with `evaluate_js` to drop the left inset. `evaluate_js` waits for the page, so it runs on a background thread rather than blocking the main thread the notification arrives on.

### 6. Dragging the window

The page covers the whole title bar, which blocks the system's drag area, so the pywebview drag region is used instead: in `mac-unified` mode `desktop.js` adds the `pywebview-drag-region` class to the header via `setDragRegion(true)`. `DRAG_REGION_DIRECT_TARGET_ONLY = True` (already set in `cli.py`) keeps the inputs and buttons inside from starting a drag, so only the header's empty space moves the window.

**Double-click to zoom:** a `dblclick` on empty header space, handled by `onTopbarDblClick` in `desktop.js` (shared with Windows/Linux, which run their own maximize instead), calls the backend's `window_mac_zoom`, which runs `NSWindow.zoom_` on the main thread — the same system "zoom" as clicking the green button or double-clicking a native title bar, so it toggles between maximized and restored. pywebview's dragging is built from `mousedown`/`mousemove` in the page, so it doesn't swallow `dblclick`. Double-clicking the input or buttons doesn't trigger it.

## Button size: running from source always gives the old small buttons

The traffic lights are drawn by the system, but **when the executable was built against an old macOS SDK, macOS 26 draws the old small buttons**, and changing `toolbarStyle` doesn't help. What decides it is the SDK of the executable that actually launches, not the Python or Qt version:

```sh
xcrun vtool -show-build .venv/bin/python
xcrun vtool -show-build packaging/dist/TubeTran.app/Contents/MacOS/TubeTran
```

- uv-managed Python (python-build-standalone) is built against a fixed old SDK; `.venv/bin/python` in this project measures **15.0**. So `uv run tubetran` from source always shows the old small buttons — **that is expected**, not a bug.
- When PyInstaller builds the executable it rewrites its SDK to Python's. `packaging/TubeTran.spec` therefore, after `EXE` and before `COLLECT`, restores the bootloader's SDK and re-signs when that SDK is ≥ 26. The packaged `TubeTran` measures **SDK 26.2**, and the buttons are large.
- This uses PyInstaller's internal `PyInstaller.utils.osx`, so re-check it whenever PyInstaller is upgraded. The project excludes tkinter, which is what makes this safe.
- The SDK version and the minimum deployment version (`minos`) are separate things; this approach doesn't touch `minos`.

After packaging, check:

```sh
xcrun vtool -show-build packaging/dist/TubeTran.app/Contents/MacOS/TubeTran   # sdk should be >= 26
codesign --verify --deep --strict packaging/dist/TubeTran.app                  # signature should verify
```

## A related change: language and theme moved into the settings panel

The title bar has to make room for the traffic lights and the URL box, so the right side shouldn't be crowded. The header now keeps a single "…" settings button, and the old three-state language and theme buttons moved into a new "Interface" tab of the settings panel (on every platform):

- Tab order: General, Interface, Shortcuts.
- The Interface tab uses segmented controls (`role="radiogroup"`): language (globe / 中 / EN) and theme (half-filled circle / sun / moon). The icons are the original SVGs; the text became tooltips (`title` and `aria-label`). A click applies immediately and is stored only on this computer in `localStorage`; there is no need to press Save.
- The "…" button's right edge must line up with the right edge of the library list (`.col-side`) below. That position changes with the window width, the content area's 1500px cap and the scrollbar, which plain CSS can't compute, so `alignCtrls` in `app.js` measures it and adds an inline `margin-right`, the same way `alignForm` aligns the URL box with the player's right edge. In the Windows/Linux frameless mode the window buttons occupy the right edge; the measured difference isn't positive there, so no alignment is forced.

## Verification

macOS-native behavior can only be checked by hand on the packaged `.app`:

- The traffic lights are the large buttons and sit on the same horizontal center line as the URL box and settings button; they stay put after enlarging and shrinking the window.
- The header stays on one row at very narrow widths.
- Entering and leaving native fullscreen doesn't cover the header or leave extra space on the left.
- Press-and-drag on empty header space moves the window and double-click maximizes/restores; the inputs and buttons still click normally without starting a drag or a zoom.
- Slowly narrowing the window never brings the URL box closer to the traffic lights than the minimum gap; once the player's left edge is past that minimum, the URL box lines up with it.
- The "…" button's right edge lines up with the library list's right edge, including when a scrollbar appears.

## Known limitations

- The 102px inset to the left of the traffic lights is a fixed value; AppKit isn't asked for the buttons' actual extent.

## References

- [`NSWindow.ToolbarStyle`](https://developer.apple.com/documentation/appkit/nswindow/toolbarstyle-swift.enum)
- codemee's [picview](https://github.com/codemee/picview/blob/main/docs/windows-titlebar.md) (Qt; the same empty-`NSToolbar` approach and SDK restore step)
- Code: [`tubetran/cli.py`](https://github.com/codemee/tubetran/blob/main/tubetran/cli.py), [`tubetran/static/desktop.js`](https://github.com/codemee/tubetran/blob/main/tubetran/static/desktop.js), [`tubetran/static/style.css`](https://github.com/codemee/tubetran/blob/main/tubetran/static/style.css), [`packaging/TubeTran.spec`](https://github.com/codemee/tubetran/blob/main/packaging/TubeTran.spec)
