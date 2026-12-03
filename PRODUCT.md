# Product

<!-- impeccable:product-schema 1 -->

> Diisi dari brief pemilik (2026-12-03). Pemilik tidak bisa ditanya selama sesi rombak; jawaban wawancara init
> diberikan oleh "simulated user" berdasarkan brief itu. Fakta yang disimpulkan (bukan dikatakan langsung) diberi tanda *(disimpulkan)*.

## Platform

web

## Users

Satu orang: pemilik bawaulin.cash (aplikasi budgeting trip pendakian dan patungan), orang Indonesia, non-teknis.
Membuka Studio di HP, biasanya saat istirahat kerja, beberapa menit sekali buka. Tugasnya memutuskan, bukan memproduksi:
semua video dibuat oleh sesi produksi AI otomatis.

## Product Purpose

PWA internal untuk mengendalikan mesin konten promosi bawaulin.cash. Tugas inti harian:

1. Menonton video promosi buatan AI lalu **Acc** atau **Revisi** (dengan catatan).
2. Menilai rencana produksi sesi berikutnya: setujui, ganti konsep (pilih dari 5 alternatif), atau ganti ide.
3. Melihat jadwal posting Instagram (slot 11.22 & 19.22 WIB) dan meminta/menyelesaikan posting TikTok
   (masih mode draf sampai aplikasi TikTok lolos audit).
4. Memantau revisi yang menunggu sesi produksi.
5. Mengelola akun TikTok yang terhubung dan token GitHub.

Sukses = dalam satu jeda istirahat (± 5 menit) pemilik tahu apa yang perlu diputuskan hari ini, memutuskannya,
dan yakin keputusannya tersimpan tanpa harus paham file atau Git.

## Positioning

Bukan dasbor media sosial umum: Studio adalah meja keputusan untuk satu jalur produksi tertentu — sesi produksi AI
Sen–Jum 01.05 & 06.05 WIB, dua slot tayang Instagram harian 11.22 & 19.22 WIB, satu video per slot,
dan antrean TikTok yang mengikuti slot yang sama. Tenggat nyata (rencana harus dinilai sebelum sesi mulai;
video harus di-acc sebelum slot) adalah inti produk.

## Operating Context

- HP, satu tangan, cahaya kantor/luar ruang, sesi singkat dan sering terputus.
- Data hidup di repo privat `bobypn01-star/bawaulin-konten`: `produksi/POSTING.md`, `produksi/STATUS.md`,
  `produksi/rencana.json` (+ `alternatif`, `alternatif_dipilih`), `produksi/tiktok-antrean.json`
  (status diminta/draf/tayang/gagal/dibatalkan), `produksi/tiktok-creator.json`, caption di `produksi/caption/`,
  video & poster di branch `hasil`.
- Penulisan lewat GitHub Contents API (PUT + sha, coba ulang sekali bila 409). Token disimpan di HP saja.
- Mode demo `?demo=1` dengan data contoh untuk pratinjau tanpa token.

## Capabilities and Constraints

- Statis: HTML/CSS/JS tanpa build, di GitHub Pages; PWA (manifest + service worker network-first).
- Format data dan cara menulis ke bawaulin-konten tidak boleh berubah.
- Panel TikTok punya dua mode wajib: draf ringkas saat `aplikasi_teraudit=false`; form lengkap sesuai pedoman UX
  Content Posting API saat `aplikasi_teraudit=true`.
- Folder `legal/`, file `tiktok*.txt` di root, dan URL aplikasi tidak boleh disentuh.
- Bahasa UI: Indonesia. Waktu selalu WIB.

## Brand Commitments

- Nama: "Studio bawaulin" (huruf kecil untuk bawaulin).
- Oranye `#f97316` adalah warna merek, dipakai sebagai aksen aksi; bukan pembeda mode aplikasi.
- Gelap sebagai bawaan (tema terang opsional boleh).
- Huruf: bukan Plus Jakarta Sans; huruf profesional berlisensi OFL, di-host sendiri di `fonts/`.
- Ikon SVG, bukan emoji.

## Evidence on Hand

- Data contoh di `demo/` (POSTING.md, STATUS.md, rencana.json dengan alternatif, antrean & kreator TikTok, poster dan video demo).
- Critique 2026-12-03 (`docs/critique-2026-12-03.md`, skor 23/40, 32 temuan).
- Tidak ada testimoni, metrik bisnis, atau klaim lain yang boleh dikarang.

## Product Principles

1. Keputusan dulu, informasi kemudian: yang perlu diputuskan hari ini dan tenggatnya tampil paling atas.
2. Setiap aksi bisa diurungkan di tempat, dan setiap status bilang apa yang terjadi selanjutnya dan kapan.
3. Bahasa pemilik, bukan bahasa mesin: jangan sebut nama berkas, kode HTTP, atau istilah produksi internal di permukaan.
4. Jujur soal batasan TikTok: jangan minta pilihan yang tidak dipakai di mode draf.

## Accessibility & Inclusion

WCAG AA: kontras teks ≥ 4.5:1, target sentuh ≥ 44 px, fokus terkunci & dikembalikan di modal/sheet,
heading berurutan, `prefers-reduced-motion` dihormati, ukuran teks minimal 12 px untuk label.
