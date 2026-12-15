"""遠端伺服器：設定的驗證與儲存、本機後端的代理轉送。"""
import socket
import tempfile
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.testclient import TestClient

from tubetran import config, settings
from tubetran.main import app

R = {"host": "192.168.1.20", "port": 8000}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path / "cache")
    monkeypatch.setattr(config, "ENV_LOCKED", frozenset())
    monkeypatch.setattr(config, "USER_SETTINGS", {})
    monkeypatch.setattr(config, "_LEGACY_ENV", {})
    with TestClient(app) as c:
        yield c


@pytest.fixture
def fake_remote():
    """真的在背景跑一個小伺服器，當作「以 --server 模式執行的另一台機器」。"""
    remote = FastAPI()
    seen = {}

    @remote.get("/api/library")
    def lib():
        return [{"video_id": "abcdefghijk", "status": "done"}]

    @remote.put("/api/library/{vid}/tags")
    def tags(vid: str, body: dict):
        seen["tags"] = (vid, body)
        return body

    @remote.get("/api/missing")
    def missing():
        raise HTTPException(404, "這裡沒有")

    @remote.get("/api/export")
    def export():
        return PlainTextResponse("{}", headers={"Content-Disposition": 'attachment; filename="x.json"'})

    big = bytes(range(256)) * 16384  # 4 MB：模擬遠端的本機播放影片

    @remote.get("/api/local/abcdefghijk/video.mp4")
    def video(request: Request):
        path = Path(tempfile.gettempdir()) / "tubetran-test-video.bin"
        path.write_bytes(big)
        return FileResponse(path, media_type="video/mp4")

    @remote.get("/api/settings")
    def secret():
        return {"leak": True}

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(remote, host="127.0.0.1", port=port, log_level="error"))
    th = threading.Thread(target=server.run, daemon=True)
    th.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield {"host": "127.0.0.1", "port": port, "seen": seen}
    server.should_exit = True
    th.join(5)


def test_normalize_assigns_ids_and_trims():
    out = settings.normalize_remotes([{"name": "  家裡  的機器 ", **R, "port": "8000"}])
    assert out[0]["name"] == "家裡 的機器" and out[0]["port"] == 8000 and len(out[0]["id"]) == 8


def test_normalize_keeps_existing_ids_but_never_duplicates():
    out = settings.normalize_remotes([{"id": "abcdef12", **R}, {"id": "abcdef12", **R}])
    assert out[0]["id"] == "abcdef12" and out[1]["id"] != "abcdef12"


@pytest.mark.parametrize("bad", [
    {"host": "", "port": 8000}, {"host": "a b", "port": 8000}, {"host": "http://x", "port": 8000},
    {"host": "1.2.3.4/evil", "port": 8000}, {"host": "1.2.3.4", "port": 0}, {"host": "1.2.3.4", "port": 70000},
    {"host": "1.2.3.4", "port": "abc"}, {"host": "1.2.3.4"},
])
def test_normalize_rejects_bad_entries(bad):
    with pytest.raises(ValueError):
        settings.normalize_remotes([bad])


def test_put_saves_remotes_and_get_returns_them(client, tmp_path):
    r = client.put("/api/settings", json={"remotes": [{"name": "NAS", **R}]})
    assert r.status_code == 200
    saved = r.json()["remotes"]
    assert saved[0]["host"] == R["host"] and saved[0]["id"]
    assert client.get("/api/settings").json()["remotes"] == saved
    assert "remotes" in (tmp_path / "settings.json").read_text(encoding="utf-8")


def test_put_without_remotes_keeps_them_and_empty_list_clears(client):
    client.put("/api/settings", json={"remotes": [R]})
    client.put("/api/settings", json={"whisper_model": "base"})
    assert len(client.get("/api/settings").json()["remotes"]) == 1
    client.put("/api/settings", json={"remotes": []})
    assert client.get("/api/settings").json()["remotes"] == []


def test_put_rejects_invalid_remote_with_400(client):
    r = client.put("/api/settings", json={"remotes": [{"host": "bad host", "port": 1}]})
    assert r.status_code == 400 and "格式" in r.json()["detail"]


def _add(client, remote) -> str:
    return client.put("/api/settings", json={"remotes": [remote]}).json()["remotes"][0]["id"]


def test_proxy_forwards_get_put_and_errors(client, fake_remote):
    rid = _add(client, fake_remote)
    assert client.get(f"/remote/{rid}/api/library").json()[0]["video_id"] == "abcdefghijk"
    r = client.put(f"/remote/{rid}/api/library/abcdefghijk/tags", json={"tags": ["a"]})
    assert r.json() == {"tags": ["a"]} and fake_remote["seen"]["tags"] == ("abcdefghijk", {"tags": ["a"]})
    r = client.get(f"/remote/{rid}/api/missing")  # 遠端的錯誤狀態與訊息原樣帶回
    assert r.status_code == 404 and r.json()["detail"] == "這裡沒有"
    r = client.get(f"/remote/{rid}/api/export")
    assert "x.json" in r.headers["content-disposition"]


def test_proxy_streams_big_files_and_supports_range(client, fake_remote):
    """遠端的本機播放影片：整個檔案（Range: bytes=0-，<video> 的第一個請求）與片段都要原樣轉送，帶著長度與範圍標頭。"""
    rid = _add(client, fake_remote)
    url = f"/remote/{rid}/api/local/abcdefghijk/video.mp4"
    full = client.get(url, headers={"Range": "bytes=0-"})
    assert full.status_code == 206 and len(full.content) == 4 * 1024 * 1024
    assert full.headers["content-length"] == str(len(full.content)) and full.headers["accept-ranges"] == "bytes"
    part = client.get(url, headers={"Range": "bytes=100-199"})
    assert part.status_code == 206 and part.content == bytes(range(256))[100:200]
    assert part.headers["content-range"] == f"bytes 100-199/{4 * 1024 * 1024}" and part.headers["content-type"] == "video/mp4"


def test_proxy_blocks_settings_and_non_api_paths(client, fake_remote):
    rid = _add(client, fake_remote)
    assert client.get(f"/remote/{rid}/api/settings").status_code == 403
    assert client.get(f"/remote/{rid}/api/models").status_code == 403
    assert client.get(f"/remote/{rid}/static/app.js").status_code == 403


def test_proxy_unknown_id_is_404(client):
    assert client.get("/remote/deadbeef/api/library").status_code == 404


def test_proxy_unreachable_server_gives_502_with_name(client):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]  # 剛釋放的埠，沒有人在聽
    rid = client.put("/api/settings", json={"remotes": [{"name": "壞掉的", "host": "127.0.0.1", "port": port}]}).json()["remotes"][0]["id"]
    r = client.get(f"/remote/{rid}/api/library")
    assert r.status_code == 502 and "壞掉的" in r.json()["detail"]
