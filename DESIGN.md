---
name: Studio bawaulin — papan pos jalur
mode: operate
platform: web
---
# Design

Sumber kebenaran: `css/app.css` (token di `:root`, tema terang di `:root[data-theme="light"]` dan `[data-theme="system"]`).
Kontrak arah: `.impeccable/surfaces/index-html.md`. Konteks produk: `PRODUCT.md`.

## Dunia
Hari kerja konten dibaca seperti papan pos jalur pendakian: pos-pos bertenggat (sesi produksi 01.05/06.05 WIB,
slot tayang 11.22/19.22 WIB). Permukaan Operate: navigasi tab bawah standar, kontrol web standar; dunia hanya
menyumbang huruf, palet, kepadatan, dan satu gerakan khas.

## Warna (gelap bawaan)
| Token | Nilai | Peran |
|---|---|---|
| `--bg` | `#0b110e` | dasar hijau-hutan malam |
| `--surface` / `-2` / `-3` | `#141d18` / `#1b2620` / `#243129` | lapisan kartu, isian, aktif |
| `--line` / `--line-strong` | `#2a3830` / `#3b4c42` | garis pemisah, tepi kontrol |
| `--text` / `-2` / `-3` | `#edf2ee` / `#bccac1` / `#93a399` | teks utama, sekunder, redup (≥ 5.1:1 di semua permukaan) |
| `--orange` | `#f97316` (teks di atasnya `#1b0c02`, 6.8:1) | **hanya** aksi utama & fokus |
| `--orange-text` | `#fb9a52` | tautan, ikon tab aktif |
| `--ok` / `--wait` / `--rev` / `--tt` | `#7fd39c` / `#f2c45a` / `#f4846c` / `#9fd8e6` | acc·tayang / menunggu·tenggat dekat / revisi·gagal·ganti ide / TikTok |
| `--plate` / `--plate-edge` / `--trail` | `#18231d` / `#33443a` / `#4c6255` | tiket slot, garis jalur bertitik |

Tema terang: dasar `#f1f4ef`, permukaan putih, teks `#12201a`, status digelapkan (ok `#1d6b3d`, wait `#845900`, rev `#a8361f`, oranye teks `#a33d08`).
Status selalu ditulis sebagai warna teks + latar tint 10–11% (tanpa garis samping).

## Huruf
- **Barlow** 400/500/600/700 (OFL, `fonts/barlow-*-latin.woff2`): semua teks UI, angka tabular.
- **Barlow Semi Condensed** 700: hanya angka jam (tiket slot, tenggat, stempel slot, nomor pilihan).
- Skala tetap (rem tidak fluid): h1 26, h2 18, h3 16.5–19, isi 15–16, kecil 14, label minimum 12–13 px.

## Komponen
- **Keputusan hari ini** (`.decide .posts .post`): baris tombol ≥ 60 px; penanda pos berbentuk belah ketupat
  (amber = video, oranye = rencana) pada garis jalur bertitik; tenggat di kanan (jam besar + "hari · sisa"), amber < 3 jam.
- **Tiket slot** (`.ticket`): dua kolom, takik setengah lingkaran di kiri/kanan, garis sobek putus-putus, jam besar, judul 2 baris, lencana IG/TikTok.
- **Kartu video** (`.vcard .vtop`): poster 9:16 116 px di kiri (ketuk = modal), kanan: status, judul, `Acc` (oranye) di atas `Revisi` (garis merah); bawah: form revisi, catatan produksi, caption.
- **Baris TikTok** (`.tt-line`): satu bahasa di semua tempat — lencana status + satu aksi.
- **Sheet** (`.sheet`): handle, kepala dengan tombol tutup 44 px, isi bergulir, kaki dengan galat, persetujuan, tombol, petunjuk alasan nonaktif.
- **Tombol**: `.btn-primary` (oranye), `.btn-ghost`, `.btn-quiet` (aksi pembatalan), `.btn-rev` (merah, hanya Revisi/Ganti ide), `.btn-tiktok`. Semua ≥ 44 px.
- **Toast**: di atas tab bar, dengan aksi (Urungkan / Coba lagi) dan tombol tutup; durasi mengikuti panjang teks.

- **Kantor** (`.office`, `js/kantor-office.js`): adegan 2D piksel 160×158 di kanvas (skala bilangan bulat, `image-rendering: pixelated`),
  enam meja tetap + pantry; papan pos jalur di dinding. Bekerja = duduk mengetik & layar hijau; istirahat = di pantry dengan cangkir;
  menunggu-ceo = berdiri dengan balon "!" amber; gagal = layar merah + tanda silang merah. Papan nama meja berupa label HTML dengan
  titik belah ketupat warna status; tombol sentuh transparan ≥ 44 px di atas tiap karakter membuka sheet detail. Di bawahnya daftar teks
  (`.klist .krow`) berisi data yang sama. Warna baju per peran; oranye merek tidak dipakai di adegan.
- **Perintah ke Manajer** (`#cmdForm`): textarea + chip kategori opsional (ketuk lagi untuk melepas) + tombol oranye; riwayat `.cmd-item`
  dengan lencana status (Menunggu Manajer · Diproses · Selesai · Ditolak) dan kotak "Balasan Manajer".

## Gerak
150–240 ms `cubic-bezier(.22,1,.36,1)`: sheet & toast naik, chevron berputar, kartu yang baru di-acc berkilau hijau sekali.
Adegan Kantor: 1 bingkai per ~280 ms, hanya saat tab Kantor terlihat. `prefers-reduced-motion` mematikan semua animasi (adegan digambar diam).

## Aksesibilitas
Fokus `2px solid --orange` offset 2; sheet & modal memakai tumpukan lapisan (fokus pindah, terkunci, kembali);
heading h1 → h2 → h3 berurutan; target sentuh ≥ 44 px (diuji e2e).
