"""本機播放：影片禁止嵌入時下載到本機、合併影像與聲音、背景任務與 API。"""
import time

import av
import numpy as np
import pytest
from fastapi.testclient import TestClient

from tubetran import config, jobs
from tubetran.main import app
from tubetran.services import localvideo
from tests.test_slides import make_video

VID = "abcdefghijk"


def make_audio(path, seconds=3, rate=44100):
    with av.open(str(path), "w") as c:
        s = c.add_stream("aac", rate=rate)
        s.layout = "mono"
        n = 1024
        for i in range(seconds * rate // n):
            f = av.AudioFrame.from_ndarray(np.zeros((1, n), dtype=np.float32), format="fltp", layout="mono")
            f.sample_rate = rate
            f.pts = i * n
            for p in s.encode(f):
                c.mux(p)
        for p in s.encode():
            c.mux(p)
    return path


def test_remux_combines_video_and_audio_into_one_mp4(tmp_path):
    out = tmp_path / "video.mp4"
    localvideo.remux(make_video(tmp_path / "v.mp4"), make_audio(tmp_path / "a.m4a"), out)
    with av.open(str(out)) as c:
        assert len(c.streams.video) == 1 and len(c.streams.audio) == 1
        assert 2.5 < float(c.duration) / av.time_base < 3.5
        assert sum(1 for _ in c.decode(video=0)) > 20
    assert not list(tmp_path.glob("*.tmp"))


def test_download_merges_and_removes_the_parts(tmp_path, monkeypatch):
    def fake(video_id, out_dir, stem, fmt, check=None, on_progress=None):
        p = (make_video if stem == "lv" else make_audio)(out_dir / f"{stem}.{'mp4' if stem == 'lv' else 'm4a'}")
        on_progress and on_progress(1.0)
        return p

    monkeypatch.setattr(localvideo.ytdl, "download_media", fake)
    seen = []
    p = localvideo.download_local(VID, tmp_path / "local", None, seen.append)
    assert p.name == "video.mp4" and p.stat().st_size > 0
    assert sorted(x.name for x in (tmp_path / "local").iterdir()) == ["video.mp4"]
    assert seen[-1] == pytest.approx(1.0)
    assert localvideo.download_local(VID, tmp_path / "local") == p  # 已經有就直接用


def test_download_falls_back_to_a_single_file_stream(tmp_path, monkeypatch):
    def fake(video_id, out_dir, stem, fmt, check=None, on_progress=None):
        if stem != "lp":
            raise RuntimeError("沒有分開的串流")
        return make_video(out_dir / "lp.mp4")

    monkeypatch.setattr(localvideo.ytdl, "download_media", fake)
    p = localvideo.download_local(VID, tmp_path / "local")
    assert p.name == "video.mp4" and sorted(x.name for x in p.parent.iterdir()) == ["video.mp4"]


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy")
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(jobs, "_local_jobs", {})
    return TestClient(app)


def wait_done(client, status="done"):
    for _ in range(100):
        s = client.get(f"/api/local/{VID}").json()
        if s["status"] == status:
            return s
        time.sleep(0.05)
    raise AssertionError(s)


def test_api_downloads_serves_with_range_and_deletes(client, tmp_path, monkeypatch):
    def fake(vid, out, check=None, on_progress=None):
        out.mkdir(parents=True, exist_ok=True)
        return make_video(out / "video.mp4")

    monkeypatch.setattr(jobs.localvideo, "download_local", fake)
    assert client.get(f"/api/local/{VID}").json()["status"] == "none"
    assert client.get(f"/api/local/{VID}/video.mp4").status_code == 404
    assert client.post(f"/api/local/{VID}").status_code == 200
    s = wait_done(client)
    assert s["bytes"] > 0
    r = client.get(f"/api/local/{VID}/video.mp4", headers={"Range": "bytes=0-99"})
    assert r.status_code == 206 and len(r.content) == 100 and r.headers["content-type"] == "video/mp4"
    assert client.delete(f"/api/local/{VID}").json() == {"deleted": True}
    assert client.get(f"/api/local/{VID}").json()["status"] == "none"


def test_failure_is_reported_and_leaves_nothing(client, tmp_path, monkeypatch):
    def broken(vid, out, check=None, on_progress=None):
        out.mkdir(parents=True, exist_ok=True)
        (out / "lv.part").write_bytes(b"x")
        raise RuntimeError("影片下載失敗")

    monkeypatch.setattr(jobs.localvideo, "download_local", broken)
    client.post(f"/api/local/{VID}")
    s = wait_done(client, "error")
    assert "影片下載失敗" in s["error"]
    assert not (tmp_path / VID / "local").exists()


def test_invalid_id_is_rejected(client):
    assert client.get("/api/local/bad").status_code in (400, 404)
    assert client.post("/api/local/bad!id").status_code in (400, 404)
