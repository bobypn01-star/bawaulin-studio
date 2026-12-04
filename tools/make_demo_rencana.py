#!/usr/bin/env python3
"""Buat ulang gambar pratinjau alternatif demo (demo/produksi/rencana/*-aN.jpg): 270x480, label "PILIHAN N" + judul.
Data contoh untuk mode ?demo=1 saja; judul diambil dari demo/produksi/rencana.json."""
import json, os, subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), '..')
def font(size):
    path = subprocess.run(['fc-match', '-f', '%{file}', 'DejaVu Sans:bold'], capture_output=True, text=True).stdout
    return ImageFont.truetype(path, size)

COLORS = [((22, 101, 52), (5, 46, 22)), ((109, 40, 217), (46, 16, 101)), ((14, 116, 144), (8, 51, 68)),
          ((180, 83, 9), (69, 26, 3)), ((190, 18, 60), (76, 5, 25))]

def wrap(draw, text, f, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        test = (cur + ' ' + w).strip()
        if draw.textlength(test, font=f) <= width: cur = test
        else: lines.append(cur); cur = w
    if cur: lines.append(cur)
    return lines

plans = json.load(open(os.path.join(ROOT, 'demo/produksi/rencana.json')))
for p in plans:
    for i, a in enumerate(p.get('alternatif') or []):
        if not a.get('preview'): continue
        W, H = 270, 480
        c1, c2 = COLORS[i % len(COLORS)]
        im = Image.new('RGB', (W, H))
        d = ImageDraw.Draw(im)
        for y in range(H):
            k = y / H
            d.line([(0, y), (W, y)], fill=tuple(int(c1[j] * (1 - k) + c2[j] * k) for j in range(3)))
        d.text((W / 2, 40), 'PILIHAN %d' % (i + 1), font=font(15), fill=(255, 255, 255), anchor='mm')
        lines = wrap(d, a.get('judul', ''), font(24), W - 40)
        y0 = H / 2 - len(lines) * 16
        for k, ln in enumerate(lines):
            d.text((W / 2, y0 + k * 32), ln, font=font(24), fill=(255, 255, 255), anchor='mm')
        d.rounded_rectangle([60, H - 92, W - 60, H - 52], radius=8, outline=(255, 255, 255), width=2)
        d.text((W / 2, H - 72), 'bawaulin', font=font(16), fill=(255, 255, 255), anchor='mm')
        im.save(os.path.join(ROOT, 'demo/produksi', a['preview']), quality=80)
print('ok')
