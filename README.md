# Studio bawaulin

PWA statis (HTML/CSS/JS murni, tanpa build, tanpa server) untuk memantau video promosi bawaulin.cash:
acc/revisi video, melihat jadwal posting Instagram, dan status produksi.

- Aplikasi: https://bobypn01-star.github.io/bawaulin-studio/
- Demo tanpa token (data contoh): https://bobypn01-star.github.io/bawaulin-studio/?demo=1

Data dibaca/ditulis langsung dari browser ke repo **privat** `bobypn01-star/bawaulin-konten`
(`produksi/POSTING.md`, `produksi/STATUS.md`, `produksi/caption/`, video di branch `hasil`) memakai token milikmu.
Token hanya disimpan di HP (localStorage); repo ini tidak berisi token maupun data asli.

## 1. Aktifkan GitHub Pages
Repo ini → **Settings → Pages → Build and deployment → Source: "Deploy from a branch"** → Branch **main**, folder **/ (root)** → **Save**.
Tunggu 1–2 menit, lalu buka tautan di atas.

## 2. Buat token GitHub (sekali saja)
1. Buka https://github.com/settings/personal-access-tokens/new
2. Isi nama (mis. `Studio HP`) dan masa berlaku.
3. **Repository access → Only select repositories → bawaulin-konten**.
4. **Repository permissions → Contents: Read and write** (izin lain biarkan).
5. **Generate token**, salin `github_pat_…`, buka aplikasi → tempel di layar Pengaturan → **Simpan & periksa**.

Tombol **Keluar** di Pengaturan menghapus token dari HP.

## 3. Pasang ke layar utama
- **Android (Chrome):** buka aplikasi → menu ⋮ → **Tambahkan ke layar utama / Instal aplikasi**.
- **iPhone (Safari):** tombol Bagikan → **Tambah ke Layar Utama**.

## Cara kerja
Navigasi bawah: **Hari ini · Produksi · Jadwal · Revisi · Akun**.

| Layar | Isi |
|---|---|
| Hari ini | **Keputusan hari ini** (video perlu acc + rencana perlu dinilai, urut tenggat), **tiket dua slot tayang berikutnya** (IG + TikTok), kartu video: putar, caption, **Acc** / **Revisi** (catatan wajib, draf tersimpan di HP). Setelah Acc: slot tayangnya, "Kirim juga ke TikTok", dan **Urungkan** di pemberitahuan. |
| Produksi | **Rencana sesi berikutnya** lebih dulu, dengan tenggat "Nilai sebelum … · X lagi": **Setujui rencana**, **N konsep lain** (galeri Pilihan 1–5 → "Pakai Pilihan N", atau "Tidak ada yang cocok" + catatan), **Ganti ide**; bisa diurungkan/diubah sampai sesi mulai. Lalu status produksi ringkas. |
| Jadwal | Antrean Instagram dengan stempel slot 11.22 / 19.22 WIB (+ Batalkan acc), bagian TikTok (draf yang perlu kamu posting, antrean, riwayat), Sudah tayang (views, tautan IG, kirim/coba lagi ke TikTok). |
| Revisi | Video ❌ dengan catatannya: **Ubah catatan** atau **Batalkan revisi**; riwayat revisi selesai. |
| Akun | Akun TikTok (mode draf/otomatis), kunci GitHub, panduan, **Tampilan: Gelap / Terang / Ikuti HP**, mode demo. |
| Panel TikTok | `aplikasi_teraudit: false` → **mode draf ringkas**: akun, pratinjau, caption, "Kirim ke draf TikTok" + catatan apa yang dipilih nanti di aplikasi TikTok. `true` → form lengkap sesuai pedoman UX Content Posting API (info kreator, caption ≤ 2200, privasi wajib tanpa bawaan, Komentar/Duet/Stitch, pengungkapan komersial + label, persetujuan Musik/Konten Bermerek). |

Penulisan ke `bawaulin-konten` lewat GitHub Contents API (PUT + sha; bila 409, ambil ulang dan coba sekali lagi).
Commit: "Studio: acc #15", "Studio: batal acc #15", "Studio: revisi #15", "Studio: batal revisi #15",
"Studio: setujui rencana #17", "Studio: tolak rencana #17" (ganti konsep/ide), "Studio: batal nilai rencana #17",
"Studio: TikTok #15", "Studio: batal TikTok #15", "Studio: TikTok tayang #9".
`sw.js` hanya meng-cache cangkang aplikasi (termasuk font), jaringan dulu.

Desain: "papan pos jalur" — lihat `DESIGN.md`, `PRODUCT.md`, dan catatan rombak `docs/REDESIGN.md`.
Huruf Barlow (self-host, lisensi OFL di `fonts/OFL.txt`), ikon SVG, target sentuh ≥ 44 px, kontras AA,
fokus terkunci di sheet/modal, mendukung `prefers-reduced-motion`.
Screenshot sebelum rombak ada di `docs/screenshots/sebelum-v2/` (dan versi lebih lama di `sebelum/`).

## Pengembangan
```sh
python3 -m http.server 8000      # buka http://localhost:8000/?demo=1
node tests/unit.cjs              # uji parser
node tests/e2e.cjs               # uji Playwright (demo + API GitHub tiruan), screenshot ke docs/screenshots/
node tests/kantor.cjs            # uji tab Kantor & Perintah ke Manajer (demo + token tiruan, 390×844 & 360×780)
python3 tools/make_icons.py      # buat ulang ikon
tools/make_demo_media.sh         # buat ulang video demo (ffmpeg)
```

![Hari ini](docs/screenshots/review.png)
