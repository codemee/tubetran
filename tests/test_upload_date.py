"""YouTube 上架日期：處理時存下、舊影片在背景補抓、查不到時不會一直重試。"""
import json
import os
import re

import pytest

from tubetran import config, jobs
from tubetran.services import subtitles

real_backfill = jobs.backfill_dates  # conftest 會換成空函式，這裡留住真的


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(jobs, "DATE_WAIT", 0)
    monkeypatch.setattr(jobs, "_date_pause_until", 0.0)
    jobs._jobs.clear()
    jobs._date_failed.clear()
    jobs._dating.clear()

    class Now:  # 背景執行緒改成當場執行，測試才不必等
        def __init__(self, target, args=(), daemon=None):
            self.go = lambda: target(*args)

        def start(self):
            self.go()

    monkeypatch.setattr(jobs.threading, "Thread", Now)


def _make(tmp_path, vid, mtime=1000):
    (tmp_path / vid).mkdir()
    f = tmp_path / vid / "translated.json"
    f.write_text(json.dumps({"title": vid, "title_trans": "", "segments": []}), encoding="utf-8")
    os.utime(f, (mtime, mtime))
    return f


def _dates():
    return {i["video_id"]: i["upload_date"] for i in jobs.list_library()}


def test_backfill_saves_date_without_touching_the_translation(tmp_path, monkeypatch):
    f = _make(tmp_path, "aaaaaaaaaaa")
    calls = []
    monkeypatch.setattr(subtitles, "fetch_upload_date", lambda vid: calls.append(vid) or "20091025")
    assert _dates() == {"aaaaaaaaaaa": None}
    real_backfill(jobs.list_library())
    assert _dates() == {"aaaaaaaaaaa": "20091025"}
    assert f.stat().st_mtime == 1000  # 影片庫依它排序、顯示翻譯日期
    real_backfill(jobs.list_library())
    assert calls == ["aaaaaaaaaaa"]  # 只查一次


def test_unavailable_video_is_skipped_and_not_retried_right_away(tmp_path, monkeypatch):
    ids = [c * 11 for c in "abcde"]
    for n, vid in enumerate(ids):
        _make(tmp_path, vid, 9000 - n)
    calls = []

    def fetch(vid):
        calls.append(vid)
        if vid != ids[-1]:
            raise RuntimeError("ERROR: [youtube] Private video. Sign in if you've been granted access")
        return "20200102"

    monkeypatch.setattr(subtitles, "fetch_upload_date", fetch)
    real_backfill(jobs.list_library())
    assert _dates() == {**{v: "" for v in ids[:-1]}, ids[-1]: "20200102"}  # 私人影片再多也不會擋住後面的
    real_backfill(jobs.list_library())
    assert calls == ids


def test_stops_after_repeated_failures_then_retries_later(tmp_path, monkeypatch):
    ids = [c * 11 for c in "abcde"]
    for vid in ids:
        _make(tmp_path, vid)
    calls = []

    def offline(vid):
        calls.append(vid)
        raise OSError("no network")

    monkeypatch.setattr(subtitles, "fetch_upload_date", offline)
    real_backfill(jobs.list_library())
    assert len(calls) == jobs.DATE_MAX_FAILS
    assert set(_dates().values()) == {""}  # 不是 None：前端才不會一直等
    now = jobs.time.time()
    monkeypatch.setattr(jobs.time, "time", lambda: now + jobs.DATE_RETRY_AFTER + 1)
    assert set(_dates().values()) == {None}  # 過一段時間再試


def test_processing_a_new_video_stores_the_date(tmp_path, monkeypatch):
    segs = [{"start": 0.0, "end": 1.0, "text": "line."}]
    monkeypatch.setattr(subtitles, "fetch_subtitles", lambda vid: {
        "title": "t", "lang": "en", "source": "manual", "segments": segs, "duration": 1, "upload_date": "20240229"})
    monkeypatch.setattr(jobs.translate, "make_glossary", lambda *a, **k: {})
    monkeypatch.setattr(jobs.translate, "translate_segments", lambda s, *a, **k: [{**x, "trans": "譯"} for x in s])
    monkeypatch.setattr(jobs.translate, "translate_title", lambda *a, **k: "標題")
    assert jobs.start_job("aaaaaaaaaaa").status == "done"
    assert _dates() == {"aaaaaaaaaaa": "20240229"}
    files = jobs.export_bundle()["videos"][0]["files"]
    assert files["info.json"] == {"upload_date": "20240229"}  # 匯出時一起帶走


def test_bad_info_file_is_ignored(tmp_path):
    _make(tmp_path, "aaaaaaaaaaa")
    p = tmp_path / "aaaaaaaaaaa" / "info.json"
    for text, want in (("[]", None), ("{", None), ('{"upload_date": "<b>"}', ""), ('{"upload_date": ""}', "")):
        p.write_text(text, encoding="utf-8")
        assert _dates() == {"aaaaaaaaaaa": want}, text


def test_library_card_shows_the_date():
    js = (config.STATIC_DIR / "app.js").read_text(encoding="utf-8")
    assert 'class="pub"' in js and "v.tags, v.upload_date]" in js
    i18n = (config.STATIC_DIR / "i18n.js").read_text(encoding="utf-8")
    for key in ("pub", "meta", "meta_undone"):
        assert len(re.findall(rf"\b{key}:", i18n)) == 2, key
