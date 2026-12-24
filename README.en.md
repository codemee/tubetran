**English** | [繁體中文](https://github.com/codemee/tubetran/blob/main/README.md)

# TubeTran (水管譯工)

Paste a YouTube URL to play the video with bilingual subtitles (original + Traditional Chinese).
One program, two ways to run it: a **desktop app** (just run it) or a **server** (add `--server`).

## Features

- Downloads YouTube captions first (manual captions in the video's own language preferred, then auto-generated; captions in other languages are ignored); when there are none, downloads the audio and transcribes it locally with Whisper.
- Videos whose captions are already Traditional Chinese are not sent to the Claude API (saves time and cost): the original is used as the translation, and bilingual mode and SRT / VTT show each line once. YouTube often labels Traditional captions as plain "Chinese", so the app checks the caption text to tell Traditional from Simplified; Simplified Chinese captions are still translated into Traditional Chinese (Taiwan usage). For videos you translated earlier, press ↻ in the library to reprocess and apply this.
- Translates to Traditional Chinese (Taiwan usage) with the Claude API, including the video title. Subtitles are shown one sentence at a time: auto-caption fragments that break mid-sentence are first regrouped into whole sentences before translation, so translations never drift out of alignment, and terms (such as namespace or cgroup) are translated consistently across the whole video; you can also edit the glossary and retranslate (see "Glossary" below).
- Subtitles are overlaid on the video and stay visible in fullscreen; long subtitles are wrapped into two lines of similar length, breaking after punctuation where possible. Switch between bilingual / original / translation / none (no subtitles, for listening practice) — press Alt+C any time in fullscreen — and download SRT / VTT. YouTube's own captions are always hidden and replaced by ours.
- URL box: a click selects all the text, so you can just paste a new URL; after Enter or "Load", keyboard focus leaves the box and player shortcuts such as Space, arrow keys and M work right away (click elsewhere on the page to go back to normal; in slide mode ← → still mean previous/next subtitle).
- The toolbar below the player (icon buttons; hover to see their names):

  ![Toolbar](https://raw.githubusercontent.com/codemee/tubetran/main/docs/images/toolbar.png)

  | Icon | What it does |
  |---|---|
  | 雙語 / 原文 / 譯文 / 無 (bilingual / original / translation / none) | Subtitle mode; "none" shows no subtitles, for listening practice |
  | Two horizontal lines with up/down arrows | Custom subtitle position (on/off); when off, subtitles follow YouTube's controls automatically (see "Subtitle height" below); the icon turns the main color when on |
  | Presentation board | Slide mode (see the next item); the icon turns to the accent colour while on |
  | Trash can | Delete this video's slide images (saves space); shown only when there are captured images |
  | Magnifier | Search subtitles (see "Search subtitles" below); the icon turns to the accent colour while open |
  | Bookmark | List this video's bookmarks; click one to jump to its subtitle (see "Bookmarks" below); shown only when the video has bookmarks |
  | Download SRT / VTT | Download the subtitle file (following the current subtitle mode; "none" downloads bilingual) |
  | Export arrow | Export this video to import on another computer (shown once translated) |
- Slide mode (the presentation-board icon in the toolbar): the video stays on one subtitle's moment, and you step through subtitles with the ‹ › buttons on either side of the player (or ← →, PageUp / PageDown, so presentation clickers work too); the top left shows "current / total", and audio is muted while stepping. Press the button again to leave, staying where you were.
  - The pictures are captured by TubeTran itself, without YouTube's play button, title bar and other overlays: the first time you enter slide mode for a video, it downloads the video in the background (picture only, 1080p preferred), captures one image just before each subtitle ends (avoiding transitions at the start of a sentence, so the picture is complete), then deletes the video. Progress is shown at the top right; a 10-minute video takes about 30–40 seconds and about 20 MB of images.
  - Images are captured in subtitle order and shown as soon as they are ready; the ones not ready yet still show YouTube's overlays for a moment. Next time slide mode uses them directly, and switching is instant.
  - Reprocessing a video (the sentences change) captures them again; exports do not include these images, so another computer captures them the first time it enters slide mode.
  - When you no longer need them, press the trash-can icon in the toolbar (the confirmation shows how much space they use); slide mode captures them again next time.
- Videos that block embedding: some owners don't allow playback on other sites (YouTube shows "Video unavailable"). TubeTran detects this and shows a notice with two choices:
  | Button | What it does |
  |---|---|
  | Download for local playback | Downloads the video (1080p preferred; shared with slide mode, so it is never downloaded twice) to this computer, then continues from where you were in the built-in player; subtitles, line jumping and slide mode all keep working. Personal study only; the video file is never exported or shared |
  | Open on YouTube | Watch it on YouTube in your browser |
  - A downloaded video plays locally from then on; a "Delete local video" icon appears in the toolbar (the confirmation shows the space used), and you can download it again later.
  - When connected to a remote server, the video is downloaded on that machine. The remote server must also be 0.1.46 or later; older ones lack this feature, and the notice says "This source doesn't support local playback" when you press download.
- Unified controls (Settings → Interface → "Unified controls (experimental)", off by default): YouTube videos use the same control bar as local playback (play / pause, seek, time, volume, fullscreen) and YouTube's own is hidden; click the picture to pause / resume, double-click for fullscreen. YouTube's play button, title bar and other overlays may still appear.
- The subtitle list (below the player, expandable) follows playback: the line being played is highlighted and scrolled to the middle, and clicking any line jumps there. Scrolling through the list yourself pauses following; press "Back to current line" at the bottom right to return to the line being played.
- Search subtitles (the magnifier in the toolbar): find words in the subtitle list; matches are highlighted (the current one darker, with an outline) and the list scrolls to that line.

  ![Search subtitles](https://raw.githubusercontent.com/codemee/tubetran/main/docs/images/search.png)

  | Action | What it does |
  |---|---|
  | Type a word | Searches when you stop typing and goes to the first match after the current playback position (only the list scrolls; the video stays); "match / total" is shown on the right |
  | ⌃ ⌄ or Shift+Enter / Enter | Previous / next match, wrapping around |
  | 不分大小寫 (Ignore case) | On by default |
  | 完整單字 (Whole word) | Match whole English words only (`cat` won't find `catalog`); Chinese has no spaces between words, so it is not affected |
  | 規則表達式 (Regular expression) | Search with a regular expression (e.g. `v\d+`); the box turns red if it is invalid |
  | 影片也跳過去 (Jump the video too) | When on, previous / next also jumps the video to that line (in slide mode, to that slide); when off, only the list scrolls, and "Back to current line" takes you back |
  | Esc / press the magnifier again | Close the search and clear the highlights |

  - Only the text shown in the list is searched: bilingual mode searches both the original and the translation; original or translation mode searches only that one.
  - The options are remembered on this computer; the search text is kept when you switch videos.
- Glossary (the dictionary icon at the right end of the transcript row, shown once translated; the panel opens below the transcript and closes automatically when you expand the transcript): when translating, the terms of the whole video follow the translations in this list; if one looks wrong, change it yourself and retranslate.

  | Action | What it does |
  |---|---|
  | Press the dictionary icon | Opens the glossary panel; each row is "original → translation" |
  | Edit the text, press "Add term", press the ✕ at the end of a row | Change a translation, add a term, remove a term; Enter in the original box moves to the translation box, Enter in the translation box moves to the next row |
  | Search terms | The search box at the top of the panel matches both the original and the translation (ignoring case); rows that don't match are hidden for now, with "matches / total" on the right; Esc clears the search, and a second Esc closes the panel |
  | Save | Only stores your changes, without retranslating |
  | Save and retranslate | Stores them, then translates the whole video's subtitles and title again with this glossary (calls Claude; asks first) |
  | Reset to automatic | Throws this glossary away (including your edits), builds a new one by reading the whole video again, and retranslates (calls Claude; asks first) |
  | Esc / press the dictionary icon again | Closes the panel |

  - A translation identical to the original means "keep it untranslated"; rows with the same original (ignoring case) keep only the last one, and empty rows are not saved.
  - Up to 40 terms, with the original and the translation each up to 60 characters.
  - Retranslating reuses the original captions (nothing is downloaded or transcribed again); tags, bookmarks, playback position and slides are kept.
  - A glossary you have edited is kept when you later reprocess the video with ↻ in the library, and the panel shows "edited by hand".
  - The glossary is saved with the video in the local cache folder, and travels with it when you export / import (including the "edited by hand" mark).
  - While there are unsaved changes, the dictionary icon shows a small dot and the panel's status line says so (still visible after you collapse the panel). If you then switch videos or close the app in any way (the × at the top right, Alt+F4, closing the window from the taskbar), you are asked first: "Keep editing" stays where you are, "Discard changes" leaves; with no changes, or after saving, you are not asked.
  - Opening the glossary collapses the transcript, and the other way round (both sit under the player, so they are never open at the same time).
  - Videos whose original captions are already Traditional Chinese are not translated, so they have no glossary and no dictionary icon.
- Bookmarks: mark important lines and jump back to them with one click.

  | Action | What it does |
  |---|---|
  | Hover a line in the subtitle list | An outlined bookmark icon (the same icon as the toolbar's bookmark button) appears at the left of that line (always faintly visible on touch devices) |
  | Press the bookmark icon | A name box opens under that line; type a name and press Enter or ✓ to add the bookmark, Esc or ✕ to cancel (nothing is added without a name) |
  | A line that already has a bookmark | A filled bookmark icon stays at its left and the name shows next to the time; press the icon to rename it, or press "Delete bookmark" |
  | Bookmark button in the toolbar (next to the magnifier) | Shown only when the video has bookmarks; press it to list them all (in time order), and click one to jump the video to that line (in slide mode, to that slide) with the list scrolled to it; Esc or click elsewhere to close; hover an item and two buttons appear at its right: the link icon copies the YouTube URL starting at the bookmark's time (it briefly turns into a check mark and the list stays open), and ✕ deletes that bookmark (the list stays open; the button disappears after the last one is deleted) |

  - Bookmarks are saved with the video in the local cache folder, separately for each video; they are included when you export / import a video and removed when you delete it.
  - A bookmark is placed by the subtitle's time: if you reprocess a video and the sentences are regrouped, the bookmark lands on the line closest in time.
  - Names are up to 40 characters, one bookmark per subtitle line, up to 200 per video.
- Subtitle height: **automatic** by default, like YouTube's own captions — while the controls (progress bar) are showing, the subtitles sit just above the progress bar; when the controls hide, they drop to the bottom edge of the player. To choose the position yourself, turn on **Custom subtitle position** with the button right of the "Bilingual / Original / Translation / None" options in the toolbar (two horizontal lines with up/down arrows; the toolbar is not visible in fullscreen, so the same button sits in the top row, left of the bookmark and subtitle-mode buttons — both are one switch), then press **Alt+↑** to move the subtitles up and **Alt+↓** to move them down; each press moves them a little, and holding the keys keeps moving. Windowed and fullscreen **each remember their own position**, saved on this computer; press the button again to go back to automatic.
  - Alt is used so the keys don't clash with YouTube's volume shortcut (plain ↑ ↓), which keeps adjusting the volume as usual.
  - In the desktop app (Windows) it also works after you have clicked the video; in browser mode, click somewhere outside the video first so the keys reach the page (same as `F`: YouTube's video frame does not pass key presses to the page).
  - It also works while typing in a text box (URL, search, bookmark name); the exceptions are drop-down lists and inputs with a suggestion list (the tag box), where Alt+↓ opens the list.
- Switch subtitle mode: press **Alt+C** during playback (Alt is used so it doesn't clash with YouTube's own `C` caption toggle, which keeps working as usual) to cycle **Bilingual → Original → Translation → None** (None = no subtitles); the current mode flashes briefly at the top center. In fullscreen there is also a subtitle-mode button in the top row of the player (left of YouTube's volume icon); click it to cycle the same way. It shows and hides together with the fullscreen button. The chosen mode is saved on this computer and kept next time, and the toolbar options stay in sync. It also works while typing in a text box; in the desktop app (Windows) it also works after you have clicked the video, in browser mode click somewhere outside the video first.
- Bookmark list in fullscreen: when the video has bookmarks, press **Alt+B** (or the bookmark button in the top row, left of the subtitle-mode button) to list them over the player. Use **↑ ↓** to choose, **Enter** to jump to that subtitle, press **Alt+B** again to close; the mouse works too. Keyboard focus moves to the list while it is open (so ↑ ↓ don't change YouTube's volume) and goes back to the player after you jump or close it. The fullscreen list only jumps and has no delete button (to avoid accidents; delete bookmarks in windowed mode); in windowed mode, Alt+B opens and closes the toolbar's bookmark list. In the desktop app (Windows) it also works after you have clicked the video; in browser mode, click somewhere outside the video first.
- Fullscreen: use the fullscreen button at the player's bottom right (right of the YouTube wordmark; its icon is two diagonal arrows), or press `F`; clicking the "YouTube" wordmark itself still opens the video on YouTube. Once in fullscreen — whether you entered with `F`, with the mouse, or from wherever the focus was — `Space` / `K` play and pause, `←` `→` seek 5 s, `J` `L` 10 s, `M` mutes, `↑` `↓` change the volume (same as YouTube's shortcuts; in slide mode ← → go to the previous / next line). In the desktop app `F` also works after you have clicked the video (in browser mode, click outside the video first so the page can receive `F`). The fullscreen button shows and hides together with YouTube's own controls: the desktop app detects whether the "YouTube" wordmark at the bottom right of the control bar is visible (it reads the window's own content, so other windows covering it don't matter; if the wordmark can't be detected it falls back to a timing estimate), and subtitles move above the progress bar while the controls are shown; a browser never receives mouse movement over YouTube's player, so in a window the button stays visible while the pointer is over the player, and in fullscreen it uses a timing estimate: the button, the top-row toolbar and the raised subtitles show only while paused, while the pointer is on the fullscreen button, or within 5.2 seconds of a known action (a key press, a playback state change, entering/leaving fullscreen), and hide together otherwise. Press any key, pause, or move the pointer to the fullscreen button at the bottom right to bring them back.
- Translated lines are usable while translation is still running; the rest continues in the background, with a clear progress bar. For videos without captions, the stages of speech recognition are listed under the progress bar (download audio, download the speech model [first time only], load the model, decode audio and detect language, transcribe), with completed stages ticked and the current one showing its percentage.
- A library on the right lists translated, in-progress, interrupted and failed videos; click to watch again (click an interrupted or failed video, or press ↻ on it, to retry from where it stopped), delete the cache if you like (pressing ✕ on a video that is still processing cancels it and cleans up). The last playback position is remembered so you can pick up where you left off. Each item, and the title under the player, has an "Open on YouTube" link for comments and related videos (the desktop app opens it in your default browser).
  - The video's YouTube **publish date** is shown under the title (e.g. "Published 10/25/2009"). For videos processed by older versions it is looked up in the background and appears shortly after; nothing is shown for deleted, private or temporarily unreachable videos. The "translated" date in an item's tooltip is when TubeTran translated it.
- Search and tags in the library: search titles (original and translated) and tags; add tags to any video (the current video's tags sit right under the player, or use the "+ Tag" button on the item; type and press Enter or ✓ to add — ✓ adds when the box has text and only finishes when it is empty, and picking an existing tag from the suggestion list adds it at once), then click tags in the bar above the list to filter. Multiple tags can be selected (a video must have all of them), and filtering combines with search. The bar always starts with "Untagged", which lists only the videos that have no tags yet (it is mutually exclusive with the regular tags); with many tags the bar shows a single row, and "More +N" at its end expands the rest, while "Clear filters" stays fixed on the right.
- Buttons on each library item (shown when you hover over it):

  | Button | What it does |
  |---|---|
  | ↗ Open on YouTube | Go back to YouTube for comments and related videos |
  | ↻ Reprocess | Discard the current translation, fetch captions again and retranslate sentence by sentence (calls Claude again); watch progress and tags are kept. Use it to convert videos translated by older versions to one sentence per subtitle |
  | ✕ Delete | Delete the cache; for a video still being processed, cancel it and clean up |
- Context menus: right-click in the places below (or Tab to a library item and press the Menu key / Shift+F10). The items are the same actions as the on-screen buttons. Text boxes (such as the URL box) have Cut / Copy / Paste / Select all: the browser's own menu in server mode, and TubeTran's own menu in the desktop app (Paste reads the system clipboard directly, so there is no permission prompt).

  | Where | Items |
  |---|---|
  | A library item | Open, Open on YouTube, Copy link, Reprocess, Retry (failed or interrupted videos), Edit tags, Export this video, Delete (Cancel processing while it runs) |
  | A line in the subtitle list | Play from here, Copy original / translation / both, Copy link to this line (YouTube URL with the time), Add / Edit / Remove bookmark |
  | The player area | Play/Pause, Caption mode (bilingual / original / translation / none), Custom caption position, Slide mode, Fullscreen, Copy link at current time, Open on YouTube |

  - The player-area menu appears for local playback, in slide mode, or when "Unified controls" is on in Settings. The regular YouTube player is YouTube's own interface, so right-clicking it shows YouTube's menu (the page can't intercept it).
  - In a menu: ↑ ↓ to choose, Enter to run, → to open a submenu, Esc to close.
- Access keys: the buttons of confirmation dialogs and the items of context menus have one underlined letter, e.g. "<u>D</u>elete" and "<u>C</u>ancel"; pressing that letter (or Alt+letter) is the same as pressing the item. Letters never repeat within one dialog and are the same in the Chinese and English interface; the default focus is still on "Cancel", so Enter can't delete anything by accident. Nothing triggers while an input method is composing.
- Light and dark themes, and Traditional Chinese / English interface. Both are three-state buttons: auto (follow the system, the default) → manual choices.

## How it works

1. Fetch captions with `yt-dlp` (manual captions in the video's language first, then auto-generated).
2. If there are none: download the audio → transcribe locally with `faster-whisper`.
   (The Claude API does not accept audio input, so Whisper handles speech-to-text and Claude only translates.)
3. Regroup caption fragments that break mid-sentence into whole sentences (overly long sentences are split at a comma).
4. Read the whole video once to build a glossary that fixes one translation for each term.
5. Translate in batches to Traditional Chinese with the Claude API; every batch carries the glossary and a few neighbouring sentences for context, and misaligned or blank results are retried automatically. A checkpoint is saved after every batch so an interrupted run resumes where it stopped.
6. After translation, the subtitles are checked automatically and then saved to the cache.

```
Caption fragments (split by speech rhythm)       One sentence per subtitle (translated and shown)
  8:54  carefully sharing a folder across mount    8:52  When Docker says volume mount, that is carefully
  8:56  views. When Docker says memory limit,  ──▶        sharing a folder across mount views.
  8:58  that is a Cgroup. When a container has     8:57  When Docker says memory limit, that is a Cgroup.
```

Results are cached in `cache/<video_id>/` inside the data folder, so the same video is never downloaded or billed twice.

## Two modes

| | Desktop mode (default) | Server mode (`--server`) |
| --- | --- | --- |
| Start | `python -m tubetran` or `TubeTran.exe` | `python -m tubetran --server` or `TubeTran.exe --server` |
| UI | A standalone frameless window (WebView2 on Windows, the system WKWebView on macOS); on Windows and Linux there is no system title bar and the window buttons are drawn at the top right of the header (see below) | No window; open http://127.0.0.1:8000/ in a browser |
| Port | Fixed `47321` (a random port if it is taken); local connections only | `8000` by default; change with `--host` and `--port` |
| Extra requirements | The `desktop` extra (pywebview); WebView2 on Windows | None |
| Quit | Close the window | `Ctrl+C` |

**The desktop window (Windows / Linux / macOS):** there is no system title bar or frame; the header has its own minimize, maximize/restore and close buttons at the top right. Drag an empty part of the header, or the icon at the top left, to move the window; double-click to maximize/restore (maximizing fills the screen's work area and does not cover the taskbar); drag any edge or corner to resize. If you don't want this look, add `--native-titlebar` to use the system title bar instead. Linux has the same frameless look (built on pywebview's window API; still experimental: dragging the header hands the move to the system, so it works on both X11 and Wayland. If you hit problems, add `--native-titlebar`). macOS keeps the system traffic-light buttons, but the title bar is transparent and the header extends to the top edge and serves as the title bar (`--native-titlebar` brings back the system title bar here too); only a single "…" settings button stays at the top right, and language and theme live in the settings panel's "Interface" tab. On macOS, fullscreen makes the player fill the window and puts the whole window into fullscreen; the fullscreen button is hidden by estimating from the cursor position (about 4 seconds after the mouse stops) rather than detecting YouTube's control bar as on Windows; and the `F` shortcut after clicking the video is Windows-only (on macOS click outside the video first, or use the button).

Both modes share the same backend and frontend. In desktop mode the backend is a thread inside the same process, so closing the window ends the process and leaves no orphaned processes behind.

> **Warning:** Server mode has no authentication. If you use `--host 0.0.0.0` to allow LAN access, anyone on the same network can use your Claude API key to run translations. Only do this on a network you trust.

## Remote servers: watch another machine's videos in the same UI

Add another machine (running in server mode) and a drop-down above the video list lets you switch between "This computer" and the remote. 中文：見 [README.md](https://github.com/codemee/tubetran/blob/main/README.md#遠端伺服器在同一個介面看另一台機器的影片)。

| Step | How |
| --- | --- |
| 1. Start the remote | `tubetran --server --host 0.0.0.0 --port 8000` (open the port in its firewall; read the warning above first) |
| 2. Add it locally | Settings → **Servers** tab → press **+** next to the title, enter a name (optional), IP address or hostname, and port → Save. The **−** at the end of a row removes it |
| 3. Switch | Use the drop-down at the top of the video list to pick "This computer" or a remote server |

- **The player when switching:** the current video is stopped and its progress saved, then the last video you watched in the new source is loaded (parked at the last position, no autoplay; this includes videos still being translated).
- **Restart:** the last source and video are remembered; if the last one was a remote that can't be reached, it falls back to this computer and tells you.
- **Everything on a remote runs on the remote:** translation, tags, bookmarks, glossary, slides, subtitle downloads, import/export. When you paste a new URL, the remote downloads and translates it using **its own** API key.
- **Switching during a translation:** the remote keeps translating; switch back to see the progress.
- **Settings are not shared:** the API key and models can only be changed on the machine they belong to.
- **How it works:** your local backend forwards requests to the configured server (the browser never connects directly, so the remote needs no extra setup).

## Setup & run

Requires [uv](https://docs.astral.sh/uv/). Python is limited to 3.12–3.13 (newer versions may lack prebuilt wheels for some dependencies). Developed and tested mainly on Windows 11; it also runs on macOS (a prebuilt app is available for Apple silicon, or run from source / `uv tool install`).

### Download the Windows executable (easiest)

Download `TubeTran-vX.Y.Z-windows-x64.zip` from [Releases](https://github.com/codemee/tubetran/releases), extract it, and run `TubeTran.exe` (desktop mode; add `--server` for server mode). You don't need to install Python. On the first run, enter your Claude API key in the settings panel at the top right.

> The executable is not code-signed, so Windows SmartScreen may warn; choose "More info → Run anyway".
>
> If the desktop window doesn't open and you see an error such as `Failed to resolve Python.Runtime.Loader.Initialize` (versions up to 0.1.1 can do this), Windows has marked the downloaded files as blocked. Right-click the ZIP → Properties → tick "Unblock", then extract it again; or run `Get-ChildItem "TubeTran folder" -Recurse | Unblock-File` in PowerShell. Newer ZIPs ship a `TubeTran.exe.config` next to `TubeTran.exe` that tells .NET to allow loading these files, so no unblocking is needed (keep that file; don't delete it or copy only `TubeTran.exe`). Details: ["Windows packaging and the downloaded-ZIP test"](https://github.com/codemee/tubetran/blob/main/docs/en/windows-packaging.md). Each version's ZIP is built automatically by GitHub Actions and contains the same code as that version on PyPI.

### Download the macOS app (Apple silicon)

Go to [Releases](https://github.com/codemee/tubetran/releases), download `TubeTran-vX.Y.Z-macos-arm64.dmg`, open it, and drag TubeTran into Applications. Only the Apple silicon (M-series) build is provided; there is no Intel build.

> The app is neither signed nor notarized, so macOS blocks it the first time. In Applications, right-click TubeTran → Open, or go to System Settings → Privacy & Security and click "Open Anyway"; or run `xattr -dr com.apple.quarantine /Applications/TubeTran.app`.

### Install from PyPI with `uv tool install`

```powershell
uv tool install --python 3.12 "tubetran[desktop]"   # drop [desktop] if you only need server mode

tubetran --help                      # list all options
tubetran --server                    # server mode: http://127.0.0.1:8000/
tubetran                             # desktop mode (needs [desktop])
```

> **Always add `--python 3.12` (or `3.13`).** `uv tool install` uses whichever Python it finds on your machine by default; if that is a newer version (3.14 or later), `onnxruntime`, which speech recognition needs, has no matching wheels yet and the install fails (`No solution found … onnxruntime … no wheels with a matching Python ABI tag`). With the option, uv downloads the Python it needs.

Install from source or from GitHub:

```powershell
uv tool install --python 3.12 ".[desktop]"           # run in the project folder
uv tool install --python 3.12 "tubetran[desktop] @ git+https://github.com/codemee/tubetran.git"
```

On the first run, enter your Claude API key in the [settings panel](#settings-panel) at the top right of the page (it opens automatically when no key is set); you can also set the `ANTHROPIC_API_KEY` environment variable instead. Upgrade with `uv tool upgrade tubetran` (if installed from a local folder, use `uv tool install --python 3.12 --reinstall ".[desktop]"` after changing code); remove with `uv tool uninstall tubetran`.

### Desktop mode on Linux

| Option | Command |
|---|---|
| Recommended: Qt backend (no system packages) | `uv tool install --python 3.12 "tubetran[desktop-qt]"`; from source: `uv sync --extra desktop-qt`, then `uv run tubetran` |
| GTK backend | Install system packages first (Debian/Ubuntu: `sudo apt install libgirepository1.0-dev libcairo2-dev pkg-config python3-dev gir1.2-webkit2-4.1`), then `uv pip install pygobject` |
| No window | `tubetran --server`, then open http://127.0.0.1:8000/ in a browser |

- `[pywebview] GTK cannot be loaded`: no GTK or Qt backend is available; use `desktop-qt` above.
- Qt window won't open: install the missing system xcb libraries named in the error (e.g. `libxcb-cursor0`).

### Run from source (development)

```powershell
uv sync --extra desktop              # needed for desktop mode; server mode only needs plain `uv sync`

# After starting, enter the API key in the page's settings panel; the ANTHROPIC_API_KEY environment variable works too

uv run python -m tubetran                 # desktop mode
uv run python -m tubetran --server        # server mode: http://127.0.0.1:8000/
uv run python -m tubetran --server --host 0.0.0.0 --port 9000   # allow LAN access (read the warning above first)
uv run python -m tubetran --help          # list all options
```

You do not need to install `ffmpeg` beforehand (speech recognition uses the decoding libraries bundled with PyAV); if `yt-dlp` asks for it for a particular video, install it then (`scoop install ffmpeg`).

## Configuration

### Settings panel

The settings button at the top right (left of the language button) opens a panel where you can change:

- **Claude API key:** only the first and last two characters are shown, with `*` in between; the full key is never sent back to the browser. To replace it, just paste a new one. The program starts fine without a key and opens the panel automatically so you can enter one.
- **Translation model:** the options are the models this key can actually use, queried from Anthropic (a valid key is required).
- **Speech-to-text (STT) model:** the options are the models officially supported by faster-whisper (from its `available_models()`); only used when a video has no captions.
- **Shortcuts tab:** the panel has two tabs, General and Shortcuts; Shortcuts lists every keyboard shortcut (player, subtitles, other) in a fixed-height list that scrolls on its own.
- **Load the last video on startup:** on by default. When you reopen the app it loads the video you watched last, parked at the last playback position; it only starts when you press play. Only videos that are finished and still in the library are loaded this way; in-progress, failed or deleted ones are not (so nothing starts processing, and costing translation fees, without you doing anything). This option is saved on this computer only and takes effect right away, without pressing Save.

The bottom of the panel shows the program version (for example `TubeTran v0.1.9`); click it to open the releases on GitHub. On the command line, `tubetran --version` prints it too.

Pressing "Save" takes effect immediately for jobs started afterwards — no restart needed. The API key goes into the system credential store; the model settings are written to `settings.json` in the data folder.

> **The key lives in the system credential store, not in a config file.** That is Windows Credential Manager (service name `TubeTran`), macOS Keychain, or the Linux Secret Service (GNOME Keyring / KWallet). A plain-text key left in `settings.json` by an older version is moved there automatically at startup and removed from the file. Only if the system has no usable credential store (e.g. Linux without a desktop session) does it fall back to `settings.json` (plain text; restricted to your user on macOS/Linux) — in that case don't share or upload the data folder anywhere.

> **Priority (high → low):** ① operating-system environment variables ② the key in the system credential store (for the models: `settings.json` saved by the settings panel) ③ the legacy `.env` (read-only; the program no longer writes it, kept for compatibility) ④ built-in defaults. If `ANTHROPIC_API_KEY`, `TRANSLATE_MODEL` or `WHISPER_MODEL` is already set as an environment variable before startup, the panel locks that field and says where it comes from (changing it in the panel would have no effect). To change it, edit the environment variable, or remove it and then use the panel.

### Environment variables

These can be set as environment variables (or in the legacy `.env`); for the key and the two models, the settings panel is the usual way.

| Variable | Description | Default |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Claude API key (required) | — |
| `TRANSLATE_MODEL` | Claude model used for translation | `claude-haiku-5-5` |
| `WHISPER_MODEL` | faster-whisper model size | `small` |
| `TRANSLATE_BATCH_SIZE` | Segments per translation batch | `50` |

faster-whisper uses the GPU automatically when CUDA is available; the model is downloaded on first use, and its size depends on the model (from tens of MB to several GB).

### Data folder

`settings.json`, the cache and the desktop app's settings all live in the "data folder", located by (in order):

1. The `TUBETRAN_DATA_DIR` environment variable, if set
2. Development (running from the source folder): the project root
3. Otherwise (`uv tool install`, packaged app): the user data directory — `%LOCALAPPDATA%\TubeTran` on Windows, `~/Library/Application Support/TubeTran` on macOS, `$XDG_DATA_HOME/TubeTran` on Linux (`~/.local/share/TubeTran` if unset)

Contents:

| Item | Description |
| --- | --- |
| `settings.json` | Settings saved by the settings panel: translation model, STT model, remote server list (the API key is in the system credential store; it is stored here only as a fallback when none is available) |
| `.env` | (Optional, legacy) read-only; if present, the lowest-priority source of settings |
| `cache/<video_id>/` | Per-video cache: `subs.json` (subtitles: raw fragments and regrouped sentences), `glossary.json` (glossary), `glossary_edited.json` (present when the glossary was edited by hand), `translated.json` (final result), `trans_partial.json` (translation checkpoint, removed when finished), `progress.json` (playback position), `tags.json` (tags; up to 10, 20 characters each), `info.json` (YouTube publish date), `audio.*` (audio, when there were no captions), `translated.pre-check.json` (backup taken before a manual check), `slides/` (slide-mode images: one JPEG per subtitle) |
| `webview/` | The desktop app's browser data (theme and language settings, cookies); excluded by `.gitignore` |
| `tubetran.log` | Output log when there is no console (for example when launched by double-click) |

Clicking ✕ in the library deletes that video's whole `cache/<video_id>/` folder. If the video is still being processed, ✕ first asks the background job to cancel (it stops after the current step, for example when the current translation batch finishes) and the job removes the cache itself; the card shows "Cancelling…" and then disappears. Claude calls already made are not refunded.

### Moving translated videos to another computer

**Export / import (recommended):** at the top of the library, to the right of the search box, are the "Import" (arrow into a box) and "Export all" (arrow out of a box) icons; hover to see their names. When a tag, "No tags" or search filter is applied, an extra "Export current filter" icon (funnel with arrow) appears, exporting only the fully translated videos in the filtered result.

![Import and Export all at the top of the library](https://raw.githubusercontent.com/codemee/tubetran/main/docs/images/library-io.png)

1. Export on the original computer; it is packed into one `.json` file (the desktop app shows a "Save as" dialog):

   | Icon | Where | Exports | File name |
   |---|---|---|---|
   | Export | The toolbar below the player (shown once translated) | The video being played | `<translated title>.json` (only the first 40 characters if longer) |
   | Export all | Top of the library | Every fully translated video | `tubetran-<date>-<count>.json` |
   | Export current filter | Top of the library (only while a filter is applied) | Fully translated videos in the current filter result | `tubetran-<date>-<count>.json` |

2. Take the file to the other computer and press the "Import" icon at the top of the library to choose it (you can pick several files). The videos appear in the library, with playback position and tags.
3. Videos the other computer already has are skipped, not overwritten. The export contains translations, subtitles, glossary, playback position and tags, but no audio; no API key is needed to watch.

**Or copy the folder directly:** everything about a video lives in its own `cache/<video_id>/` folder (`video_id` is the 11 characters after `v=` in the URL). Copy the whole folder over:

1. On the original computer, find `<data folder>\cache\<video_id>` (for example `%LOCALAPPDATA%\TubeTran\cache\gKDnMEsYOWs`).
2. Copy it into `<data folder>\cache\` on the other computer (create `cache` if it does not exist; the two computers may run different operating systems).
3. Open TubeTran; the video appears in the library on the right (playback position and tags come along).

| File | Needed? | Notes |
| --- | --- | --- |
| `translated.json` | **Required** | The translated subtitles and title |
| `subs.json`, `glossary.json` | Recommended | Used if you later press ↻ Reprocess; without `subs.json` a no-captions video has to download and transcribe the audio again |
| `progress.json`, `tags.json`, `info.json` | Optional | Playback position, tags, YouTube publish date |
| `audio.*` | Not needed | Audio of a no-captions video (can be tens of MB); no longer used once transcribed |

## Packaging (Windows)

```powershell
uv sync --extra desktop
uv run pyinstaller packaging/TubeTran.spec --noconfirm --clean --distpath packaging/dist --workpath packaging/build
```

The result is `packaging/dist/TubeTran/TubeTran.exe` (a folder build; distribute the whole folder). Measured size with local Whisper included: about 266 MB as a folder, about 109 MB compressed, of which the speech-recognition libraries account for roughly 80%. `TubeTran.exe --selftest` checks that every dependency was bundled correctly.

The packaged program runs in desktop mode by default, and `--server` switches to server mode; when started from a terminal, its output is shown in that terminal.

### Packaging (macOS)

On macOS the same spec also produces an app bundle:

```bash
uv sync --extra desktop
uv run pyinstaller packaging/TubeTran.spec --noconfirm --clean --distpath packaging/dist --workpath packaging/build
```

The result is `packaging/dist/TubeTran.app` (about 200 MB); its icon is `packaging/TubeTran.icns`. `TubeTran.app/Contents/MacOS/TubeTran --selftest` checks that every dependency was bundled correctly. For a DMG, put the app and a symlink to `/Applications` in one folder, then run `hdiutil create -volname TubeTran -srcfolder <folder> -format UDZO TubeTran.dmg` (see the `dmg` job in `release.yml` for what CI does).

## Project layout

```
tubetran/
  cli.py            Command-line entry: desktop mode / --server
  winctl.py         Maximize and edge-resize for the frameless desktop window (Windows)
  config.py         Settings and the data folder
  settings.py       Settings panel storage, key masking, model lists
  main.py           FastAPI routes and static files
  jobs.py           Background jobs, cache, library, playback progress
  services/         subtitles, sentences (regroup fragments into sentences), ytdl (shared yt-dlp options and downloads), frames (slide images), transcribe (Whisper), translate (incl. glossary), review (check), export (SRT/VTT)
  static/           Frontend (no build step): index.html, app.js, settings.js, source.js (video source: local / remote), desktop.js, i18n.js, linebreak.js (subtitle wrapping), menu.js (access keys and the context-menu component), ctxmenu.js (what each context menu contains), style.css, logo/
packaging/          PyInstaller configuration and launcher (launch.py)
tests/              pytest
```

## Development & tests

```powershell
uv run uvicorn tubetran.main:app --reload --reload-dir tubetran   # development: reload on code changes
uv run pytest
```

On Windows, when you stop a `--reload` server, end its child processes too (`taskkill /PID <pid> /T /F`); otherwise a stale process can keep holding the port, and your code changes appear not to take effect.

### Releasing a new version

Releasing is fully automatic: after you push a `v*` tag, [GitHub Actions](https://github.com/codemee/tubetran/blob/main/.github/workflows/release.yml) runs the tests, builds the Python package and **publishes it to PyPI**, packages `TubeTran.exe` on Windows and compresses it into a **ZIP**, packages the app on macOS (Apple silicon) into a **DMG**, then creates a GitHub Release with those files attached.

```powershell
# 1. Change `version` in pyproject.toml, update the lock file, write this version's highlights in release-notes/v0.2.0.md (Chinese and English), and commit them together
uv lock
git add release-notes/v0.2.0.md
git commit -am "Version 0.2.0"
# 2. Tag it with "v" + the same version and push (the workflow stops if the tag and the version differ)
git tag v0.2.0
git push origin main v0.2.0
```

**Release notes:** the top of the release is the "Highlights" from `release-notes/<tag>.md` (what this version adds or fixes, in words users understand, Chinese and English side by side), followed only by the changelog link GitHub generates; download and install instructions live in the README and are not repeated in each release. If the file is missing the workflow stops in the first test stage, before anything is published to PyPI.

**Checking the Windows ZIP:** after packaging, `TubeTran.exe.config` is put into the ZIP and `packaging/smoke_window.ps1` imitates "download from GitHub, extract, double-click" on the final ZIP (it marks every file as downloaded from the Internet, then really opens the window), plus a control with the config removed (which must fail). The reason and the method are in ["Windows packaging and the downloaded-ZIP test"](https://github.com/codemee/tubetran/blob/main/docs/en/windows-packaging.md).

**The macOS title bar:** the system traffic lights stay, the title bar is transparent and the header extends to the top edge; an empty `NSToolbar` lets the system lay out the buttons. Running from source (uv's Python) always shows the old small traffic lights; only the packaged app shows the large ones. How it works and the pitfalls: ["The main toolbar as the title bar (macOS transparent title bar)"](https://github.com/codemee/tubetran/blob/main/docs/en/macos-titlebar.md).

**Windows 11 Snap Layouts:** resting the pointer on the custom maximize button opens the Snap Layouts flyout. WebView2 keeps the mouse away from the top-level window, so a transparent child window is placed over the button. See ["The custom maximize button and Windows 11 Snap Layouts"](https://github.com/codemee/tubetran/blob/main/docs/en/windows-snap-layouts.md).

**Dry run:** on GitHub go to Actions → Release → Run workflow; it only tests and builds, and publishes nothing.

**PyPI needs a one-time setup:** at [pypi.org/manage/account/publishing](https://pypi.org/manage/account/publishing/) add a "pending publisher" with PyPI Project name `tubetran`, Owner `codemee`, Repository name `tubetran`, Workflow name `release.yml` and Environment name `pypi` (trusted publishing — no secret to store). Alternatively set a `PYPI_API_TOKEN` secret under GitHub Settings → Secrets. A PyPI version number can't be reused once published, so do a dry run first.

## Notes

- The interface language only affects on-screen text; subtitles and titles are always translated into Traditional Chinese.
- Videos translated by older versions are still one fragment per subtitle and may have misaligned translations; press ↻ Reprocess in the library to switch them to one sentence per subtitle (this calls Claude again).
- Videos without captions must first download the audio and transcribe it locally with Whisper, which is much slower than videos with captions (a 17-minute video takes several minutes on a CPU, and the model is downloaded on first use).
- Translation calls the Claude API and costs money; the cache avoids paying twice, but reprocessing or deleting the cache and watching again translates it again.
- If translation fails, the status line shows why (for example a cut-off reply, missing lines, or a network / API error) with a "Retry" button below it; the library card is also marked as failed, and hovering over it shows the reason. Retrying continues where it stopped; lines already translated are kept (you don't pay for them again).
- YouTube changes often; if downloads fail, update with `uv lock --upgrade-package yt-dlp && uv sync`.
- To download the audio of a video without captions, YouTube requires solving a JavaScript challenge: if deno, node or bun is installed it is used automatically (deno is recommended: `scoop install deno` on Windows, `brew install deno` on macOS). It also works without one, but YouTube occasionally answers "HTTP Error 403: Forbidden"; TubeTran retries 3 times automatically, and if it still fails, try again later. Videos with captions are not affected.
- For personal use only. Respect YouTube's Terms of Service and video copyright.

## License

This project is released under the [GNU General Public License, version 3 or (at your option) any later version (GPL-3.0-or-later)](https://github.com/codemee/tubetran/blob/main/LICENSE). You may freely use, study, modify and distribute it, but when you distribute a modified version (including one packaged as an executable) you must make the source available under the GPL as well.
