"""產生 macOS 應用程式圖示：圖樣放在蘋果樣板的圓角方塊（squircle）上。

macOS 不會替圖示加圓角底板，內容也要自己留白，圖示才會和系統 App 的大小與風格一致。
squircle 佔 1024px 畫布的 824px。輸出 tubetran-macos.png（1024px）與 packaging/TubeTran.icns。

用法：uv run --with pillow python scripts/export_macos_icon.py
"""
import math
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

YELLOW, BLUE, RED = (255, 201, 40, 255), (22, 70, 160, 255), (217, 35, 50, 255)


def bezier(p0, p1, p2, k=24):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in (i / k for i in range(1, k + 1))]


def draw_art(scale=6):
    """照 tubetran-light-icon.svg 的座標（256x256）畫出對話框圖樣。"""
    img = Image.new("RGBA", (256 * scale, 256 * scale), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pts = [(60, 22), (196, 22)] + bezier((196, 22), (236, 22), (236, 62)) + [(236, 150)] + bezier((236, 150), (236, 190), (196, 190)) + [(116, 190), (88, 232), (88, 190), (60, 190)] + bezier((60, 190), (20, 190), (20, 150)) + [(20, 62)] + bezier((20, 62), (20, 22), (60, 22))
    pts = [(x * scale, y * scale) for x, y in pts]
    d.polygon(pts, fill=YELLOW)
    d.line(pts + pts[:2], fill=BLUE, width=14 * scale, joint="curve")
    for (x0, y0, x1, y1, col) in ((56, 92, 200, 92, BLUE), (84, 120, 172, 120, RED)):
        d.line([(x0 * scale, y0 * scale), (x1 * scale, y1 * scale)], fill=col, width=14 * scale)
        for x in (x0, x1):
            r = 7 * scale
            d.ellipse([x * scale - r, y0 * scale - r, x * scale + r, y0 * scale + r], fill=col)
    return img

ROOT = Path(__file__).resolve().parents[1]
LOGO = ROOT / "tubetran" / "static" / "logo"
OUT = LOGO / "tubetran-macos.png"
ICNS = ROOT / "packaging" / "TubeTran.icns"
S, T, SS = 1024, 824, 4
M = (S - T) // 2

art = draw_art()
art = art.crop(art.getchannel("A").getbbox())
# 超橢圓（n=5）多邊形，超取樣後縮小以取得平滑邊緣
n, N, pts = 5.0, T * SS, []
for i in range(720):
    t = 2 * math.pi * i / 720
    c, s = math.cos(t), math.sin(t)
    x, y = math.copysign(abs(c) ** (2 / n), c), math.copysign(abs(s) ** (2 / n), s)
    pts.append(((x + 1) / 2 * (N - 1), (y + 1) / 2 * (N - 1)))
big = Image.new("L", (N, N), 0)
ImageDraw.Draw(big).polygon(pts, fill=255)
mask = big.resize((T, T), Image.LANCZOS)
top, bot = (250, 252, 254), (214, 224, 234)
bg = Image.new("RGBA", (T, T))
d = ImageDraw.Draw(bg)
for yy in range(T):
    k = yy / (T - 1)
    d.line([(0, yy), (T, yy)], fill=tuple(round(top[i] * (1 - k) + bot[i] * k) for i in range(3)) + (255,))
bg.putalpha(mask)
canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
blk = Image.new("RGBA", (T, T), (0, 0, 0, 0))
blk.putalpha(mask.point(lambda a: a * 70 // 255))
shadow.paste(blk, (M, M + 10), blk)
canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(14)))
canvas.alpha_composite(bg, (M, M))
r = int(T * 0.62) / max(art.size)
art = art.resize((round(art.width * r), round(art.height * r)), Image.LANCZOS)
canvas.alpha_composite(art, ((S - art.width) // 2, (S - art.height) // 2 + 6))
canvas.save(OUT)

with tempfile.TemporaryDirectory() as tmp:
    iconset = Path(tmp) / "t.iconset"
    iconset.mkdir()
    for size in (16, 32, 128, 256, 512):
        canvas.resize((size, size), Image.LANCZOS).save(iconset / f"icon_{size}x{size}.png")
        canvas.resize((size * 2, size * 2), Image.LANCZOS).save(iconset / f"icon_{size}x{size}@2x.png")
    subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(ICNS)], check=True)
print(f"Wrote {OUT} and {ICNS}")
