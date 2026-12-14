"""本機播放：影片擁有者禁止嵌入（YouTube 嵌入播放器回報 101／150）時的備援。

下載影片（1080p 以內，和投影片畫面共用這個檔案）與聲音，用 PyAV 不重新編碼地合併成一個 mp4（不需要安裝 ffmpeg），
讓網頁用 <video> 播放；字幕、跳句等功能照常使用。檔案存在 cache/<id>/local/video.mp4，只供個人學習使用。
"""
import heapq
from pathlib import Path
from typing import Callable

from tubetran.services import ytdl

# 影像優先 H.264 的 mp4（所有 WebView 都能播）；聲音優先 m4a（AAC）
VIDEO_FORMAT = (
    "bestvideo[height<=1080][vcodec^=avc1][ext=mp4]"
    "/bestvideo[height<=1080][ext=mp4]"
    "/bestvideo[height<=1080]"
)
AUDIO_FORMAT = "bestaudio[ext=m4a]/bestaudio"
# 合併失敗時的退路：影像與聲音在同一個檔案的串流（通常只有 360p，但一定能播）
PROGRESSIVE_FORMAT = "best[height<=1080][ext=mp4]/best[ext=mp4]/best[height<=1080]"

FINAL = "video.mp4"


def final_path(out_dir: Path) -> Path:
    return out_dir / FINAL


def _packets(container, stream):
    for pkt in container.demux(stream):
        if pkt.dts is None:  # demux 結尾的空封包
            continue
        yield float(pkt.dts * pkt.time_base), pkt.stream.index, pkt


def remux(video: Path, audio: Path, out: Path) -> None:
    """把只有影像的檔案和只有聲音的檔案合成一個 mp4（不重新編碼），兩邊的封包依時間交錯，並把索引放在檔案開頭。"""
    import av

    tmp = out.with_name(out.name + ".tmp")
    try:
        with av.open(str(video)) as v, av.open(str(audio)) as a, \
                av.open(str(tmp), "w", format="mp4", options={"movflags": "+faststart"}) as o:
            vin, ain = v.streams.video[0], a.streams.audio[0]
            vout, aout = o.add_stream_from_template(vin), o.add_stream_from_template(ain)
            tagged = heapq.merge(
                ((t, 0, i, p) for i, (t, _, p) in enumerate(_packets(v, vin))),
                ((t, 1, i, p) for i, (t, _, p) in enumerate(_packets(a, ain))),
                key=lambda x: (x[0], x[1], x[2]),
            )
            for _, which, _, pkt in tagged:
                pkt.stream = vout if which == 0 else aout
                o.mux(pkt)
        tmp.replace(out)
    finally:
        tmp.unlink(missing_ok=True)


def download_local(
    video_id: str,
    out_dir: Path,
    check: Callable[[], None] | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> Path:
    """下載並產生 out_dir/video.mp4；已經有就直接回傳。進度 0～1（影像約佔 90%，聲音 10%）。"""
    out_dir.mkdir(parents=True, exist_ok=True)
    final = final_path(out_dir)
    if final.exists():
        return final

    def scaled(lo: float, hi: float):
        return (lambda p: on_progress(lo + (hi - lo) * p)) if on_progress else None

    try:
        v = ytdl.download_media(video_id, out_dir, "lv", VIDEO_FORMAT, check, scaled(0.0, 0.9))
        a = ytdl.download_media(video_id, out_dir, "la", AUDIO_FORMAT, check, scaled(0.9, 1.0))
        if not v or not a:
            raise RuntimeError("影片下載失敗")
        remux(v, a, final)
    except Exception:  # noqa: BLE001 - 合併不成功就退回單一檔案的串流
        if check:
            check()  # 如果是被取消，這裡會丟出取消的例外，不要再退回去重新下載
        final.unlink(missing_ok=True)
        p = ytdl.download_media(video_id, out_dir, "lp", PROGRESSIVE_FORMAT, check, on_progress)
        if not p:
            raise RuntimeError("影片下載失敗")
        if p.suffix.lower() != ".mp4":
            raise RuntimeError(f"下載到的格式（{p.suffix}）無法在這裡播放")
        p.replace(final)
    finally:
        for stem in ("lv", "la", "lp"):
            for f in out_dir.glob(f"{stem}.*"):
                f.unlink(missing_ok=True)
    return final
