#!/usr/bin/env bash
# Membuat video demo kecil (360x640, 4 detik) + poster .jpg + subtitle .srt untuk mode ?demo=1.
set -euo pipefail
cd "$(dirname "$0")/.."
FONT=$(fc-match -f '%{file}' 'DejaVu Sans:bold')
make() { # tanggal slug judul warna1 warna2
  local dir="demo/hasil/$1" f="demo/hasil/$1/$2"
  mkdir -p "$dir"
  local t; t=$(printf '%s' "$3" | sed "s/'/\\\\'/g; s/:/\\\\:/g")
  ffmpeg -loglevel error -y -f lavfi -i "gradients=s=360x640:c0=$4:c1=$5:x0=0:y0=0:x1=360:y1=640:d=4:speed=0.02,format=yuv420p" \
    -f lavfi -i "sine=frequency=440:duration=4:sample_rate=22050" \
    -vf "drawtext=fontfile=$FONT:text='bawaulin':fontsize=30:fontcolor=white@0.85:x=(w-tw)/2:y=90,drawtext=fontfile=$FONT:text='$t':fontsize=26:fontcolor=white:x=(w-tw)/2:y=(h-th)/2:box=1:boxcolor=black@0.35:boxborderw=14,drawtext=fontfile=$FONT:text='DEMO %{eif\:t+1\:d}':fontsize=22:fontcolor=white@0.8:x=(w-tw)/2:y=h-120" \
    -t 4 -r 24 -c:v libx264 -preset veryslow -crf 34 -pix_fmt yuv420p -c:a aac -b:a 32k -ac 1 -movflags +faststart "$f.mp4"
  ffmpeg -loglevel error -y -ss 1.5 -i "$f.mp4" -frames:v 1 -q:v 6 "$f.jpg"
  printf '1\n00:00:00,300 --> 00:00:02,000\n%s\n\n2\n00:00:02,000 --> 00:00:03,900\nCoba di bawaulin.cash\n' "$3" > "$f.srt"
}
make 2026-12-01 12-liburan-tetap-hemat "Liburan tetap hemat" 0x0ea5e9 0x1e3a8a
make 2026-12-01 13-kas-bareng-teman-kos "Kas bareng teman kos" 0x22c55e 0x14532d
make 2026-12-02 14-rekap-trip-otomatis "Rekap trip otomatis" 0xa855f7 0x3b0764
make 2026-12-03 15-mulai-trip-pertama "Mulai trip pertama" 0xf97316 0x7c2d12
make 2026-12-03 16-undang-teman "Undang teman" 0xfbbf24 0x9a3412
du -sh demo/hasil
