// Uji parser & penyunting markdown: node tests/unit.cjs
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const MD = require('../js/md.js');
const root = path.join(__dirname, '..');
const posting = fs.readFileSync(path.join(root, 'demo/produksi/POSTING.md'), 'utf8');
const status = fs.readFileSync(path.join(root, 'demo/produksi/STATUS.md'), 'utf8');

const p = MD.parsePosting(posting);
assert.ok(p.ok);
assert.strictEqual(p.rows.length, 8);
const r15 = p.rows.find((r) => r.no === 15);
assert.strictEqual(r15.judul, 'Mulai trip pertama');
assert.strictEqual(r15.acc, 'wait');
assert.strictEqual(r15.videoPath, '2026-12-03/15-mulai-trip-pertama.mp4');
assert.strictEqual(r15.posterPath, '2026-12-03/15-mulai-trip-pertama.jpg');
assert.strictEqual(r15.srtPath, '2026-12-03/15-mulai-trip-pertama.srt');
assert.strictEqual(r15.captionPath, 'produksi/caption/15-mulai-trip-pertama.md');
const r10 = p.rows.find((r) => r.no === 10);
assert.ok(r10.posted);
assert.strictEqual(r10.diposting.url, 'https://www.instagram.com/p/DEMO0010/');
assert.strictEqual(r10.diposting.date.toISOString(), '2026-11-30T12:22:00.000Z');
assert.strictEqual(p.rows.find((r) => r.no === 14).acc, 'rev');
assert.strictEqual(p.views[9].views, '1.284');
assert.ok(/Slot harian/.test(p.platform));

// Edit hanya menyentuh satu baris
const a = MD.setAcc(posting, 15, 'ok');
assert.ok(a.found);
const before = posting.split('\n'), after = a.text.split('\n');
assert.strictEqual(before.length, after.length);
const diff = before.map((l, i) => (l !== after[i] ? i : -1)).filter((i) => i >= 0);
assert.strictEqual(diff.length, 1);
assert.strictEqual(after[diff[0]], '| 15 | Mulai trip pertama | [mp4](https://github.com/bobypn01-star/bawaulin-konten/blob/hasil/2026-12-03/15-mulai-trip-pertama.mp4) | [caption](caption/15-mulai-trip-pertama.md) | ✅ |  |  |');
const rv = MD.setAcc(posting, 16, 'rev', 'Ganti musik | lebih\nceria');
assert.ok(/\| ❌ \|  \| Ganti musik \/ lebih ceria \|$/.test(rv.text.split('\n').find((l) => l.startsWith('| 16 '))));
assert.strictEqual(MD.parsePosting(rv.text).rows.find((r) => r.no === 16).catatan, 'Ganti musik / lebih ceria');
assert.strictEqual(MD.setAcc(posting, 99, 'ok').found, false);

// Tahan banting: CRLF, baris kosong, kolom kurang, tanpa pipa penutup
const messy = '# X\r\n\r\n| No | Judul | Video | Caption | Acc | Diposting | Catatan |\r\n|---|---|---|---|---|---|---|\r\n| 3 | Satu | | | ⏳\r\n\r\n| 4 | Dua | [mp4](https://github.com/o/r/blob/hasil/2026-01-01/04-dua.mp4) | | ✅ | | |\r\n';
const m = MD.parsePosting(messy);
assert.deepStrictEqual(m.rows.map((r) => [r.no, r.acc]), [[3, 'wait'], [4, 'ok']]);
const me = MD.setAcc(messy, 3, 'rev', 'ulang');
assert.ok(me.text.includes('| 3 | Satu |  |  | ❌ |  | ulang |\r\n'));

const s = MD.parseStatus(status);
assert.deepStrictEqual(s.antrean, [17, 18, 19, 20, 21]);
assert.strictEqual(s.selesai[0].nomor, 16);
assert.strictEqual(s.selesai[1].catatan, 'Musik diganti ke versi akustik karena yang lama terlalu ramai.');
assert.strictEqual(s.gagal.length, 1);
assert.strictEqual(s.gaya.length, 3);

// Jadwal (WIB)
const now = new Date('2026-12-03T05:00:00Z'); // 12.00 WIB Kamis
const slots = MD.postingSlots(now, 3).map((d) => d.toISOString());
assert.deepStrictEqual(slots, ['2026-12-03T12:22:00.000Z', '2026-12-04T04:22:00.000Z', '2026-12-04T12:22:00.000Z']);
const fri = new Date('2026-12-04T00:00:00Z'); // Jumat 07.00 WIB -> sesi berikutnya Senin 01.05
assert.strictEqual(MD.productionSessions(fri, 1)[0].toISOString(), '2026-12-06T18:05:00.000Z');
assert.strictEqual(MD.timeLabel(new Date('2026-12-06T18:05:00Z')), '01.05');
console.log('unit: semua lulus');
