# Rombak Studio bawaulin — 2026-12-03

Skor critique **23 → 31 / 40** menurut penilai independen (`docs/critique-2026-12-04-segar.md`); penilaian diri pembangun 32/40 (`docs/critique-2026-12-03-sesudah.md`).
Detektor Impeccable: 36 temuan → **0** (kelima tab, 390 & 360 px).
Screenshot sebelum: `docs/screenshots/sebelum-v2/` · sesudah: `docs/screenshots/`.

Pemilik tidak bisa ditanya selama sesi; semua keputusan di bawah diambil sendiri berdasarkan brief.

## Alur Impeccable yang dijalankan
1. `init` → `PRODUCT.md` (jawaban wawancara dari brief, sebagai simulated user).
2. new-work (dunia visual pengganti): `concept-seed --scope direction --mode operate` berjalan **degraded**
   (layanan roll tidak terjangkau, tanpa challenger). Arah yang ditetapkan roll = kandidat ke-3 dari daftar:
   **papan pos jalur pendakian**. Kontrak arah di `.impeccable/surfaces/index-html.md`. Tanpa halaman keputusan
   (tidak ada yang bisa menjawab) dan tanpa comp (permukaan Operate = code-led).
3. Bangun → `audit` (kontras token, target sentuh, fokus, detektor) → `polish` → `critique` ulang.
4. Reviewer akhir dan documenter dijalankan dalam konteks yang sama (bukan sub-agen segar) — dicatat jujur di sini.

## Keputusan desain
- **Dunia:** papan pos jalur pendakian di basecamp — hari kerja konten dibaca sebagai pos bertenggat
  (sekarang → sesi produksi 01.05/06.05 → slot 11.22 → slot 19.22). Dasar hijau-hutan sangat gelap, bukan abu netral.
- **Ciri khas (satu, berguna):** kotak **Keputusan hari ini** — video perlu acc + rencana perlu dinilai,
  diurutkan menurut tenggat (video: slot yang akan diisinya; rencana: jam sesi), amber bila < 3 jam,
  ditandai penanda pos di garis jalur bertitik. Didampingi **tiket slot** dua tayang berikutnya (IG + TikTok).
- **Huruf:** Barlow (teks/UI) + Barlow Semi Condensed 700 (angka jam di tiket & tenggat), OFL, self-host di
  `fonts/` hanya subset latin (`fonts/OFL.txt`). Plus Jakarta Sans dihapus. Barlow berakar dari huruf rambu jalan —
  cocok untuk dunia rambu/pos, tabular, sangat terbaca.
- **Warna:** oranye `#f97316` hanya untuk aksi utama (Acc, Setujui, Kirim, Pakai konsep) dan fokus; status memakai
  hijau lumut / amber / merah bata / biru es (TikTok). Merah hanya untuk Revisi dan Ganti ide.
- **Tema:** gelap bawaan; Akun → Tampilan: Gelap / Terang / Ikuti HP (disimpan di HP, diterapkan sebelum render).
- **Tab:** "Review" diganti label **Hari ini** (kunci URL `#review` tetap; tautan lama tetap berfungsi).

## Keputusan data (format tidak berubah)
- POSTING.md, STATUS.md, rencana.json, tiktok-antrean.json, tiktok-creator.json: kolom/kunci sama; PUT + sha + coba ulang 409 tetap.
- "Ganti konsep" (pilih alternatif) tetap ditulis sebagai `status: "ditolak"`, `pilihan_pemilik: "ganti_konsep"`,
  `alternatif_dipilih` — hanya bahasanya di UI yang positif ("Pakai Pilihan 3"). Pesan commit tetap "Studio: tolak rencana #N".
- **Mode draf TikTok** menulis entri dengan kunci dan tipe yang sama: `privacy_level: "SELF_ONLY"` (nilai sah paling aman,
  diabaikan TikTok untuk draf; bila tidak ada di `privacy_level_options`, opsi terakhir) dan izin/pengungkapan `false`.
  Akses baca ke repo pekerja ditolak di sesi ini, jadi dipilih nilai yang pasti sudah diterima pekerja (sama dengan entri lama).
- Commit baru: "Studio: batal revisi #N" (Revisi → ⏳, catatan revisi dikosongkan).
- Catatan revisi yang belum dikirim disimpan di localStorage (`studio-bawaulin-revdraft`), tema di `studio-bawaulin-theme`.
- PWA: `sw.js` versi `studio-v11`, network-first `cache:'no-cache'`, daftar shell memakai font Barlow.

## Pemetaan 32 temuan critique
| ID | Status | Perbaikan |
|---|---|---|
| F1 | ✅ | Baris Sudah tayang punya baris TikTok: Kirim / Coba lagi (gagal) / Batalkan / Selesaikan / Tayang |
| F2 | ✅ | Mode draf: akun, pratinjau, caption, "Kirim ke draf TikTok" + catatan apa yang dipilih nanti; mode teraudit = form lengkap; privasi tak ditampilkan untuk entri draf |
| F3 | ✅ | Kartu rencana: Setujui (oranye) · "5 konsep lain" · Ganti ide (satu-satunya merah); sheet "Pakai Pilihan N" |
| F4 | ✅ | Produksi: rencana di atas, status produksi ringkas di bawah |
| F5 | ✅ | "Nilai sebelum besok 01.05 WIB · 15 jam lagi", amber < 3 jam |
| F6 | ✅ | Toast "Urungkan" setelah Acc/Revisi/rencana/TikTok + "Batalkan acc" di kartu |
| F7 | ✅ | Kartu acc: "Tayang di Instagram besok 11.22 WIB" |
| F8 | ✅ | Toast di atas tab bar, ditutup saat sheet/modal dibuka, durasi mengikuti panjang teks, tombol tutup |
| F9 | ✅ | Revisi: "Ubah catatan" dan "Batalkan revisi" |
| F10 | ✅ | "Batalkan TikTok", "Batalkan acc", "Batalkan revisi", "Batalkan penilaian" |
| F11 | ✅ | Satu baris TikTok ringkas; draf hanya di bagian TikTok; riwayat dilipat |
| F12 | ✅ | Antrean ide: 2 berikutnya berjudul + "+3 ide lagi" |
| F13 | ✅ | Akun: bahasa biasa ("kunci GitHub", "Mode draf"), Composio & izin di "Cara menghubungkan & detail teknis" |
| F14 | ✅ | Galat tanpa nama berkas/teks API mentah, selalu dengan langkah berikutnya; alasan gagal TikTok diterjemahkan |
| F15 | ✅ | 401 → "Buka tab Akun" |
| F16 | ✅ | Track subtitle `default=false` |
| F17 | ✅ | Tumpukan lapisan: fokus pindah, terkunci (Tab), kembali ke pemicu; modal di atas sheet didukung |
| F18 | ✅ | Pilihan terpilih tampil penuh dengan gambar besar + "Perbesar" ke modal |
| F19 | ✅ | Tidak ada galat merah sebelum mencoba kirim; petunjuk abu |
| F20 | ✅ | Baris alasan di bawah tombol nonaktif (TikTok & rencana) |
| F21 | ✅ | Stat tile dihapus |
| F22 | ✅ | Satu pemformat waktu: "Besok 11.22 WIB" / "Kamis, 4 Des 11.22 WIB" |
| F23 | ✅ | Kosakata: Menunggu acc · Acc · Revisi · Tayang; rencana: Perlu dinilai · Disetujui · Konsep/Ide diganti |
| F24 | ✅ | "Pilihan 1–5", "Gaya: …", "Ide:" |
| F25 | ✅ | Tombol "Baca selengkapnya" (aria-expanded) |
| F26 | ✅ | Kartu video ringkas (poster kiri → modal, Acc/Revisi kanan), Keputusan maks. 3 baris + "Tampilkan N lagi": Acc pertama terlihat tanpa gulir di 390×844 & 360×780 (diuji e2e) |
| F27 | ✅ | Label tab 13 px, lencana 12–13 px, teks kecil ≥ 13 px |
| F28 | ✅ | "Buka aplikasi TikTok" → profil akun: Android lewat `intent://…;package=com.zhiliaoapp.musically` dengan cadangan web, iOS lewat tautan universal tiktok.com |
| F29 | ✅ | Dunia "papan pos jalur", Keputusan hari ini + tiket slot, Barlow |
| F30 | ✅ | "Kirim juga ke TikTok" langsung di kartu setelah Acc |
| F31 | ✅ | h1 → h2 (Keputusan, Slot, Video menunggu acc) → h3; diuji otomatis |
| F32 | ✅ | Tidak ada garis samping; catatan berupa latar berwarna penuh |

## Uji
`node tests/unit.cjs` dan `node tests/e2e.cjs` lulus tanpa error konsol: mode demo & token tiruan (409 + coba ulang),
semua tab di 360×780 / 390×844 / 430×900, acc + urungkan, revisi (buat / urungkan / ubah / batalkan),
rencana (setujui + urungkan / Pilihan N / tidak ada yang cocok + catatan / ganti ide / batalkan penilaian),
panel TikTok mode draf (demo) dan mode lengkap (token, kreator teraudit), fokus terkunci & kembali, tema terang.

## Lanjutan
Sesi 2026-12-04 menyelesaikan semua sisa:
- F26 (Acc di atas lipatan)
- F28 (deep link aplikasi TikTok)
- privasi draf bernilai sah (`SELF_ONLY`)
- critique segar oleh penilai terpisah: 29/40, lalu 31/40 setelah 10 temuan diperbaiki
- temuan R1–R3 dari putaran kedua, sudah diperbaiki

Tidak ada pekerjaan wajib yang tersisa. Satu hal bisa diverifikasi pemilik bila ingin: pekerja posting TikTok di bawaulin-konten
(akses baca repo itu ditolak di sesi ini, tetapi nilai yang ditulis Studio sama tipenya dengan entri lama).

### Tahap 3 (2026-12-04): tab Kantor & Perintah ke Manajer
- Tab bar 6 item (Hari ini, Produksi, Jadwal, Revisi, **Kantor**, Akun); label tidak terpotong di 360 px (diuji).
- Tab **Kantor**: adegan kantor 2D piksel (kanvas, tanpa aset luar, terinspirasi mode 2D Hermes3D) dengan meja Manajer, Produser Video,
  Editor Revisi, Perencana Konten, Publisher Sosmed, Desainer UI/UX + pantry. Data `kantor/status.json` (ref main), dimuat ulang tiap
  45 detik saat tab terlihat. Berkas hilang/kosong → keadaan kosong ramah; laporan > 3 jam → peringatan. Lencana tab = jumlah "menunggu kamu".
  Ketuk karyawan (adegan atau daftar) → sheet detail (tugas, tahap, progres, mulai, sesi + "Buka sesi").
- **Perintah ke Manajer**: menambah entri `{id, waktu (+07:00), kategori, isi, status:"baru", balasan:""}` ke `kantor/perintah.json`
  (PUT + sha, coba ulang sekali bila 409; berkas dibuat bila belum ada; JSON rusak → tidak ditimpa). Urungkan di toast hanya selama status
  masih "baru". Pembaca juga menerima `teks` (format backlog lama) sebagai pengganti `isi`. Draf perintah disimpan di HP.
- Demo: `demo/kantor/status.json` (6 karyawan, 4 status) dan `demo/kantor/perintah.json`. sw `studio-v13`.
- Uji: `node tests/kantor.cjs`. `impeccable detect` 0 temuan.

### Tahap 4 (2026-12-04): jam lapor, kesehatan kantor, critique tab Kantor
- Tiap karyawan menampilkan "lapor X menit lalu" (`diperbarui` entri, cadangan `diperbarui` global). Status "bekerja" tanpa laporan > 60 mnt →
  lencana teks + ikon **Mungkin macet** (di daftar dan detail). Format lama tanpa `diperbarui` per entri tetap terbaca.
- Panel **Kesehatan kantor** (`kantor/kesehatan.json`): status + maks 5 temuan (severity sebagai teks, urut terparah). Berkas hilang/rusak → panel tidak tampil, tanpa error.
- Critique tab Kantor (⚠️ DEGRADED: single-context, tanpa sub-agen; `impeccable detect` 0 temuan). Temuan diperbaiki:
  - Tinggi: panel kesehatan di atas daftar mendorong daftar karyawan ke bawah lipatan → panel ditaruh sesudah daftar.
  - Sedang: adegan piksel melebar penuh di desktop → lebar maks 480 px, di tengah.
  - Sedang: penanda macet hanya warna → ditambah teks "Mungkin macet" + ikon peringatan.
  Tidak diperbaiki (rendah): nama meja pantry "Perencana" mengulang papan meja.
- Bug: JSON rusak di status/perintah melempar galat di handler sukses `.then(ok, err)` sehingga tab Kantor macet di kerangka muat selamanya
  (`loading` tak pernah di-reset) → diganti `.then(ok).catch(err)`; diuji di `tests/kantor.cjs` (`rusak`).
- sw `studio-v14`. Demo: `status.json` dengan `diperbarui` per entri, `kesehatan.json` contoh.

### Tahap 5 (2026-12-04): Rekomendasi konsep per jalur
- "Ganti konsep" mengelompokkan alternatif per jalur (Lemo-Opuscar, Remotion, HyperFrames, lalu Lainnya; kelompok kosong disembunyikan). Kelompok bisa dilipat (`<details>`), yang pertama (atau yang berisi pilihan tersimpan) terbuka.
- Kartu: judul, "Gaya:" (teks jalur setelah " · "), konsep, alasan gaya, suara, uji ringkas (dibuka/ditutup), gambar hanya bila ada preview. Rencana lama (3–5 alternatif, jalur campuran, preview gambar) tetap tampil di kelompok "Lainnya". Panel detail + zoom gambar diganti isi kartu langsung.
- Pilihan tetap satu radio + "Tidak ada yang cocok" + catatan; format data tidak berubah (`alternatif_dipilih` = id, `pilihan_pemilik` "ganti_konsep"). Target sentuh ≥ 44 px (diuji); pilihan ditandai centang + teks, bukan warna saja.
- Demo: rencana #17 punya 9 alternatif teks (3 per jalur); #18 tetap format lama. Uji di `tests/e2e.cjs`.

### Tahap 6 (2026-12-04): critique Rencana + Kantor (dual-agent)
Skor penilai independen sebelum: 27/40; perbaikan: kartu konsep diringkas (detail dilipat), label "Pilih konsep lain (N)", kesehatan bermasalah tampil di atas adegan Kantor.
Skor sesudah tidak dinilai ulang independen. Detail, temuan, dan yang ditunda: `docs/critique-2026-12-04-rencana-kantor.md`.
- Tambahan: meja Developer/tanpa meja, status tak dikenal, progres basi, thumbnail contoh gaya (lihat docs/critique-2026-12-04-rencana-kantor.md).
- Peran Desainer UI/UX → satu nama Developer Studio (meja berlabel Developer; data lama tampil sebagai Developer Studio). sw studio-v16.
- Teks revisi/perintah memakai jadwal Penjaga (tiap 2 jam, menit 07 WIB): "Editor mulai paling lambat pukul HH.07 WIB". sw studio-v17.
