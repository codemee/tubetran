"""可在介面調整的設定：API 金鑰、翻譯模型、語音辨識（STT）模型。

模型存在資料資料夾的 settings.json；API 金鑰存進系統的憑證儲存區（credentials.py），
沒有可用的儲存區時才退回 settings.json。同時更新記憶體中的 config，
所以改完立刻對「之後開始的任務」生效，不必重啟。優先順序見 config.py（環境變數 > 憑證儲存區 > settings.json > 舊式 .env）。
"""
import json
import os
import re

from tubetran import __version__, config, credentials

MAX_STARS = 20
_MODEL_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$")


def mask_key(key: str) -> str:
    """只顯示頭尾各兩碼，中間以 * 取代（星號最多 MAX_STARS 個，避免畫面被一長串星號撐開）。"""
    key = (key or "").strip()
    if not key:
        return ""
    if len(key) <= 4:
        return "*" * len(key)
    return key[:2] + "*" * min(len(key) - 4, MAX_STARS) + key[-2:]


MAX_REMOTES = 20
_REMOTE_ID = re.compile(r"^[a-f0-9]{8}$")
_HOSTNAME = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$")


def normalize_remotes(items) -> list[dict]:
    """整理遠端伺服器清單：每項 {id, name, host, port}。不合法就丟 ValueError（訊息給使用者看）。
    id 由後端產生（沿用既有的），影片庫的代理網址靠它指到伺服器，網址裡不會出現任意主機。"""
    import uuid

    if not isinstance(items, list) or len(items) > MAX_REMOTES:
        raise ValueError(f"遠端伺服器最多 {MAX_REMOTES} 台")
    out, seen = [], set()
    for it in items:
        if not isinstance(it, dict):
            raise ValueError("遠端伺服器的格式不正確")
        host = str(it.get("host") or "").strip()
        if not _HOSTNAME.match(host):
            raise ValueError(f"遠端伺服器的 IP 位址或主機名稱格式不正確：{host or '（空白）'}")
        try:
            port = int(it.get("port"))
        except (TypeError, ValueError):
            raise ValueError(f"遠端伺服器 {host} 的埠號格式不正確") from None
        if not 1 <= port <= 65535:
            raise ValueError(f"遠端伺服器 {host} 的埠號必須在 1–65535 之間")
        name = re.sub(r"\s+", " ", str(it.get("name") or "")).strip()[:40]
        rid = it.get("id")
        if not isinstance(rid, str) or not _REMOTE_ID.match(rid) or rid in seen:
            rid = uuid.uuid4().hex[:8]
        seen.add(rid)
        out.append({"id": rid, "name": name, "host": host, "port": port})
    return out


def remotes() -> list[dict]:
    """目前設定的遠端伺服器（settings.json 被手動改壞的項目直接略過）。"""
    try:
        return normalize_remotes(config.USER_SETTINGS.get("remotes") or [])
    except ValueError:
        return []


def find_remote(rid: str) -> dict | None:
    return next((r for r in remotes() if r["id"] == rid), None)


def whisper_models() -> list[str]:
    """faster-whisper 官方支援的模型名稱（faster_whisper.utils._MODELS，與其 GitHub 原始碼一致）。"""
    from faster_whisper.utils import available_models

    return list(available_models())


def current() -> dict:
    """回給前端的設定：金鑰只回遮罩後的字串，絕不回傳完整金鑰。"""
    key = config.current_api_key()
    return {
        "version": __version__,  # 顯示在設定面板底部
        "has_key": bool(key),
        "api_key": mask_key(key),
        "translate_model": config.TRANSLATE_MODEL,
        "whisper_model": config.WHISPER_MODEL,
        "remotes": remotes(),  # 以伺服器模式執行的其他機器，影片庫可切換過去看
        # 由作業系統環境變數指定的項目：優先於 settings.json，介面只能顯示、不能改
        "locked": {
            "api_key": "ANTHROPIC_API_KEY" in config.ENV_LOCKED,
            "translate_model": "TRANSLATE_MODEL" in config.ENV_LOCKED,
            "whisper_model": "WHISPER_MODEL" in config.ENV_LOCKED,
        },
    }


def validate(api_key: str | None, translate_model: str | None, whisper_model: str | None) -> None:
    """不合法就丟 ValueError（訊息是給使用者看的）。"""
    if api_key is not None and api_key.strip():
        k = api_key.strip()
        if len(k) > 300 or re.search(r"\s", k) or not k.isascii():
            raise ValueError("API 金鑰格式不正確（不能有空白或換行）")
    if translate_model is not None and not _MODEL_ID.match(translate_model.strip()):
        raise ValueError("翻譯模型名稱格式不正確")
    if whisper_model is not None and whisper_model.strip() not in whisper_models():
        raise ValueError("不支援的語音辨識模型")


def _write_file(values: dict) -> None:
    """整份寫入 settings.json：先寫暫存檔再取代，中途失敗也不會留下寫到一半的設定。
    平常不含金鑰；只有沒有憑證儲存區可用時才會退回存明文，所以在支援的系統上限定只有本人可讀寫（0600）。"""
    path = config.DATA_DIR / config.SETTINGS_FILENAME
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(values, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, path)


def update(api_key: str | None, translate_model: str | None, whisper_model: str | None, remotes: list | None = None) -> dict:
    """部分更新：欄位為 None 或空字串（金鑰）表示不變。remotes 給了就整份取代（可以是空清單）。"""
    validate(api_key, translate_model, whisper_model)
    new_remotes = normalize_remotes(remotes) if remotes is not None else None
    locked = config.ENV_LOCKED
    # 環境變數優先：被鎖定的項目若要改成不同的值就拒絕（沿用目前值的就略過，前端會一併送出）
    if "ANTHROPIC_API_KEY" in locked and api_key is not None and api_key.strip():
        raise ValueError("API 金鑰由環境變數 ANTHROPIC_API_KEY 指定，無法在介面修改")
    if "TRANSLATE_MODEL" in locked and translate_model is not None and translate_model.strip() != config.TRANSLATE_MODEL:
        raise ValueError("翻譯模型由環境變數 TRANSLATE_MODEL 指定，無法在介面修改")
    if "WHISPER_MODEL" in locked and whisper_model is not None and whisper_model.strip() != config.WHISPER_MODEL:
        raise ValueError("語音辨識模型由環境變數 WHISPER_MODEL 指定，無法在介面修改")

    # 以記憶體副本為底、再疊上磁碟內容：保留別處手動編輯過的欄位，也不會弄丟尚未寫進檔案的值
    values = {**config.USER_SETTINGS, **config.read_settings_file()}
    new_key = api_key.strip() if api_key is not None and api_key.strip() else None
    old_stored = config.stored_key()
    in_store = False
    if new_key:
        in_store = credentials.save_key(new_key)  # 優先存進系統憑證儲存區；沒有可用的才退回 settings.json
        if in_store:
            values.pop("api_key", None)  # 同時清掉舊版留在檔案裡的明文金鑰
        else:
            values["api_key"] = new_key
    if translate_model is not None and "TRANSLATE_MODEL" not in locked:
        values["translate_model"] = translate_model.strip()
    if whisper_model is not None and "WHISPER_MODEL" not in locked:
        values["whisper_model"] = whisper_model.strip()
    if new_remotes is not None:
        values["remotes"] = new_remotes
    try:
        _write_file(values)
    except OSError:  # 寫入失敗就不更新記憶體，憑證儲存區也還原，狀態維持一致
        if in_store:
            credentials.save_key(old_stored) if old_stored else credentials.delete_key()
        raise
    if in_store:
        config.set_stored_key(new_key)

    config.USER_SETTINGS.clear()
    config.USER_SETTINGS.update(values)
    if "TRANSLATE_MODEL" not in locked and "translate_model" in values:
        config.TRANSLATE_MODEL = values["translate_model"]
    if "WHISPER_MODEL" not in locked and "whisper_model" in values:
        config.WHISPER_MODEL = values["whisper_model"]
    return current()


def migrate_legacy_key() -> None:
    """舊版把金鑰以明文放在 settings.json：啟動時搬進憑證儲存區並從檔案移除。
    沒有可用的憑證儲存區就維持原狀（仍可使用），不會弄丟金鑰。"""
    values = {**config.USER_SETTINGS, **config.read_settings_file()}
    legacy = values.get("api_key")
    if not isinstance(legacy, str) or not legacy.strip():
        return
    if not config.stored_key():
        if not credentials.save_key(legacy.strip()):
            return
        config.set_stored_key(legacy.strip())
    del values["api_key"]  # 憑證儲存區已經有金鑰（原本就有或剛搬進去），檔案裡的明文不再需要
    try:
        _write_file(values)
    except OSError:
        return
    config.USER_SETTINGS.clear()
    config.USER_SETTINGS.update(values)


def translate_models() -> dict:
    """向 Anthropic 查詢「這把金鑰實際可用」的模型清單。

    回傳 {"models": [{"id", "name"}], "error": None | "no_key" | "auth" | "failed"}。
    """
    import anthropic

    key = config.current_api_key()
    if not key:
        return {"models": [], "error": "no_key"}
    try:
        client = anthropic.Anthropic(api_key=key, timeout=15, max_retries=1)
        models = [
            {"id": m.id, "name": getattr(m, "display_name", None) or m.id}
            for m in client.models.list(limit=100)
            if m.id.startswith("claude")
        ]
    except anthropic.AuthenticationError:
        return {"models": [], "error": "auth"}
    except Exception:  # noqa: BLE001 — 網路或服務問題：讓前端顯示通用訊息，不洩漏細節
        return {"models": [], "error": "failed"}
    return {"models": models, "error": None}
