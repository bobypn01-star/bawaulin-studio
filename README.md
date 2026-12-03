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
Navigasi bawah: **Review · Produksi · Jadwal · Revisi · Akun**.

| Layar | Isi |
|---|---|
| Review (beranda) | Kartu video ⏳: poster besar, putar (video baru diunduh saat diketuk), caption, **Acc** / **Revisi** (catatan wajib). Setelah di-acc, kartu menampilkan tombol **Posting ke TikTok**. |
| Produksi | Kartu **Status produksi** (sesi berikutnya Sen–Jum 01.05 & 06.05 WIB, antrean, terakhir selesai, gagal/dipindah) dan **Rencana berikutnya** dari `produksi/rencana.json`: Setujui / Tolak (ganti konsep → pilih satu dari galeri `alternatif` atau "Tidak ada yang cocok" + catatan; ganti ide), `sesi` boleh "YYYY-MM-DD HH.MM" atau ISO, bisa dibatalkan selama belum dibuat (commit "Studio: setujui rencana #17" / "Studio: tolak rencana #17"). |
| Jadwal | Antrean Instagram ✅ dengan perkiraan slot 11.22 & 19.22 WIB (+ Batalkan acc, status TikTok), bagian TikTok (diminta + riwayat), daftar sudah tayang (tautan IG, views, status TikTok). |
| Revisi | Video ❌ beserta catatannya; riwayat "revisi selesai". |
| Akun | Kartu Akun TikTok (Hubungkan / ganti lewat Composio), token GitHub (simpan/keluar), panduan token, mode demo. |
| Panel TikTok | Lembar bawah sesuai pedoman UX Content Posting API: akun kreator, caption bisa diedit (maks. 2200), privasi wajib tanpa default, Komentar/Duet/Stitch, pengungkapan konten komersial, teks persetujuan. Menambah entri `"diminta"` ke `produksi/tiktok-antrean.json` (commit "Studio: TikTok #15"). Selama aplikasi belum lolos audit (`aplikasi_teraudit: false`) tombolnya "Kirim ke draf TikTok"; entri berstatus `"draf"` menampilkan Salin caption · Buka TikTok · Sudah saya posting (→ `"tayang"`, commit "Studio: TikTok tayang #31"). |

Acc/revisi mengubah satu baris `POSTING.md` lewat GitHub API (commit "Studio: acc #15" / "Studio: revisi #15");
bila berkas berubah bersamaan (409), aplikasi mengambil ulang dan mencoba sekali lagi.
Tarik layar ke bawah atau ketuk ikon muat ulang. `sw.js` hanya meng-cache cangkang aplikasi (termasuk font).

Desain: gaya Dark Mode (OLED) dengan warna merek, font Plus Jakarta Sans (self-host, lisensi OFL di `fonts/OFL.txt`),
ikon SVG bergaya Lucide, target sentuh ≥ 44 px, kontras AA, mendukung `prefers-reduced-motion`.
Screenshot sebelum rombak ada di `docs/screenshots/sebelum/`.

## Pengembangan
```sh
python3 -m http.server 8000      # buka http://localhost:8000/?demo=1
node tests/unit.cjs              # uji parser
node tests/e2e.cjs               # uji Playwright (demo + API GitHub tiruan), screenshot ke docs/screenshots/
python3 tools/make_icons.py      # buat ulang ikon
tools/make_demo_media.sh         # buat ulang video demo (ffmpeg)
```

![Review](docs/screenshots/review.png)
