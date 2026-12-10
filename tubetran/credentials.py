"""把 API 金鑰存進作業系統的憑證儲存區（Windows 認證管理員／macOS 鑰匙圈／Linux Secret Service），不放在設定檔。"""
from __future__ import annotations

SERVICE = "TubeTran"
ACCOUNT = "anthropic-api-key"


def load_key() -> str | None:
    try:
        import keyring

        return keyring.get_password(SERVICE, ACCOUNT) or None
    except Exception:  # noqa: BLE001 — 沒有可用的後端（例如無桌面的 Linux）
        return None


def save_key(key: str) -> bool:
    """存好回 True；沒有可用的憑證儲存區回 False（呼叫端要改走備援）。"""
    try:
        import keyring

        keyring.set_password(SERVICE, ACCOUNT, key)
        return True
    except Exception:  # noqa: BLE001
        return False


def delete_key() -> None:
    try:
        import keyring

        keyring.delete_password(SERVICE, ACCOUNT)
    except Exception:  # noqa: BLE001 — 本來就沒存／沒有後端
        pass
