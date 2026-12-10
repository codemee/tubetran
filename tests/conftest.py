import keyring
import keyring.backend
import pytest

from tubetran import config


class MemoryKeyring(keyring.backend.KeyringBackend):
    priority = 1

    def __init__(self):
        self.store = {}

    def get_password(self, service, username):
        return self.store.get((service, username))

    def set_password(self, service, username, password):
        self.store[(service, username)] = password

    def delete_password(self, service, username):
        self.store.pop((service, username), None)


@pytest.fixture(autouse=True)
def memory_keyring(monkeypatch):
    """測試絕不碰真正的系統憑證儲存區；也重設 config 對金鑰的記憶體快取。"""
    backend = MemoryKeyring()
    keyring.set_keyring(backend)
    monkeypatch.setattr(config, "_STORED_KEY", {"loaded": False, "key": ""})
    yield backend
