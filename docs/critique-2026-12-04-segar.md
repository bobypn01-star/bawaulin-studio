---
target: Studio bawaulin index.html (demo), sesudah rombak
method: critique independen oleh penilai terpisah (sub-agen yang tidak ikut membangun), rubrik Impeccable, uji langsung Playwright 390×844 & 360×780 + screenshot
scores: { "lama": 23, "putaran_1": 29, "putaran_2": 31 }
max_score: 40
timestamp: 2026-12-04
---
# Critique segar — 2026-12-04

Penilai terpisah tidak membaca catatan penilaian diri pembangun (`critique-2026-12-03-sesudah.md`, 32/40)
dan menilai sendiri. Angka resmi yang dipakai adalah angka independen ini.

## Putaran 1: 29/40
Penilai menemukan 10 masalah, termasuk satu P1 baru: setelah memilih konsep pengganti, kartu rencana masih
menampilkan konsep lama. Ketiga P1 dari critique lama (F1, F2, F3 tanggal 3 Des) dinyatakan sudah tidak ada.

| ID | P | Temuan | Status |
|---|---|---|---|
| F1 | P1 | Kartu rencana tetap menampilkan konsep lama setelah "Pakai Pilihan N" | ✅ Kartu menampilkan konsep terpilih (judul, deskripsi, gaya, suara, adegan, gambar); konsep awal dilipat |
| F2 | P2 | Draf TikTok yang menunggu diposting tidak ada di Keputusan hari ini | ✅ Baris "TikTok #N · Posting dari draf TikTok" |
| F3 | P2 | "Coba lagi" aktif di samping pesan "coba lagi besok" | ✅ Gagal karena batas harian hari ini → "Coba lagi besok" nonaktif; pesan lama tidak lagi menyuruh besok |
| F4 | P2 | Kartu alternatif hanya judul; detail tertimbun di bawah gambar besar | ✅ Deskripsi 3 baris di kartu; detail teks dulu, gambar kecil terakhir |
| F5 | P2 | Jadwal mengulang item yang sama di Instagram dan TikTok | ✅ Bagian TikTok hanya item yang belum tampil di antrean IG |
| F6 | P3 | Toast menutupi tombol di dekat kartu | ✅ Toast di atas, di bawah topbar |
| F7 | P3 | Tanpa kunci, tombol Hubungkan TikTok tetap aktif | ✅ Disembunyikan sampai kunci tersimpan |
| F8 | P3 | "Besok · 1 hari lagi" | ✅ Jam sampai 48 jam ("Besok · 25 jam lagi") |
| F9 | P3 | "Views", "ALTERNATIF A1", "revisi selesai: …" mentah | ✅ "ditonton", gambar demo "PILIHAN N" (`tools/make_demo_rencana.py`), "Yang diperbaiki: …" |
| F10 | P3 | Huruf kapital tanggal relatif di tengah kalimat | ✅ huruf kecil ("Kamu ganti hari ini 10.00 WIB", "Sesi besok 01.05 WIB") |

## Putaran 2: 31/40
Penilai memeriksa langsung dan menyatakan kesepuluh perbaikan berfungsi. F3 hanya bisa diperiksa dari kode, karena data
demo tidak memuat kasus itu; sejak itu e2e mengujinya dengan data suntikan.

| # | Heuristik | Skor |
|---|---|---|
| 1 | Visibilitas status sistem | 3 |
| 2 | Cocok dengan dunia nyata | 3 |
| 3 | Kendali & kebebasan | 4 |
| 4 | Konsistensi | 3 |
| 5 | Pencegahan galat | 3 |
| 6 | Mengenali, bukan mengingat | 3 |
| 7 | Fleksibilitas & efisiensi | 3 |
| 8 | Estetika & minimalis | 3 |
| 9 | Pemulihan galat | 3 |
| 10 | Bantuan | 3 |
| | **Total** | **31/40** |

Temuan sisa putaran 2, semuanya sudah diperbaiki setelah penilaian. Perbaikan ini belum dinilai ulang oleh penilai.

| ID | P | Temuan | Perbaikan |
|---|---|---|---|
| R1 | P2 | Draf TikTok yang sudah lewat waktu tampil terakhir, tersembunyi di balik "Tampilkan 2 lagi" | Tampil paling atas dengan tenggat amber "Sekarang · draf sejak kemarin" |
| R2 | P3 | Kartu alternatif ±470 px, sulit membandingkan 5 konsep | Gambar 16:10; seluruh sheet muat satu layar 390×844 |
| R3 | P3 | Jadwal ±2.145 px | Tautan IG jadi tombol ikon, 2 tayang terbaru tampil, sisanya "Tayang sebelumnya (N)" → 1.854 px |

Detektor Impeccable: 0 temuan di kelima tab (390×844 dan 360×780). Uji e2e lulus tanpa error konsol.
