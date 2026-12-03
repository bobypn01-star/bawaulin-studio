"""Membuat ikon PWA Studio bawaulin (gunung oranye di latar gelap).
Jalankan: python3 tools/make_icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "icons"
BG, ORANGE, YELLOW = (11, 11, 13), (249, 115, 22), (251, 191, 36)


def draw(size: int) -> Image.Image:
    s = 4  # supersampling
    S = size * s
    im = Image.new("RGB", (S, S), BG)
    d = ImageDraw.Draw(im)
    u = S / 100  # satuan: 1% sisi (isi tetap dalam zona aman maskable 80%)
    d.ellipse([62 * u, 22 * u, 76 * u, 36 * u], fill=YELLOW)  # matahari
    d.polygon([(16 * u, 74 * u), (42 * u, 32 * u), (68 * u, 74 * u)], fill=ORANGE)  # gunung besar
    d.polygon([(48 * u, 74 * u), (64 * u, 48 * u), (84 * u, 74 * u)], fill=(194, 65, 12))  # gunung kecil
    d.polygon([(42 * u, 32 * u), (35.5 * u, 42.5 * u), (39 * u, 41 * u), (42 * u, 44 * u),
               (45 * u, 41 * u), (48.5 * u, 42.5 * u)], fill=(255, 237, 213))  # salju
    d.rounded_rectangle([16 * u, 77 * u, 84 * u, 81 * u], radius=2 * u, fill=YELLOW)  # garis dasar
    return im.resize((size, size), Image.LANCZOS)


OUT.mkdir(exist_ok=True)
for n, name in [(192, "icon-192.png"), (512, "icon-512.png"), (180, "apple-touch-icon.png"), (32, "favicon-32.png")]:
    draw(n).save(OUT / name, optimize=True)
    print("ditulis", OUT / name)
