// Uji tab Kantor & Perintah ke Manajer: node tests/kantor.cjs
// Mode demo (fixture demo/kantor) dan mode token tiruan (API GitHub di-mock: berkas hilang, 409 + coba ulang, urungkan).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const PORT = 8766;
const BASE = `http://127.0.0.1:${PORT}/`;
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const NOW = new Date('2026-12-03T03:00:00Z'); // Kamis 10.00 WIB

async function waitServer() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + 'index.html'); if (r.ok) return; } catch (e) { /* tunggu */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server tidak hidup');
}
function watch(page, errors) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
}
async function layout(page, label) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(o.sw <= o.w, `${label}: halaman melebar ${o.sw} > ${o.w}`);
  const labels = await page.$$eval('.tab-label', (ss) => ss.map((s) => s.scrollWidth <= s.clientWidth + 1));
  assert.strictEqual(labels.length, 6);
  assert.ok(labels.every(Boolean), `${label}: label tab terpotong`);
  const small = await page.$$eval('#view-kantor .btn, #view-kantor .office-hit, #view-kantor .krow, #view-kantor .chip span', (bs) => bs.filter((b) => {
    const r = b.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5);
  }).map((b) => b.className + ' ' + b.textContent.trim().slice(0, 20)));
  assert.deepStrictEqual(small, [], `${label}: target sentuh < 44 px`);
  const lv = await page.$$eval('#view-kantor h1, #view-kantor h2, #view-kantor h3', (hs) => hs.map((h) => +h.tagName[1]));
  for (let i = 1; i < lv.length; i++) assert.ok(lv[i] - lv[i - 1] <= 1, `${label}: heading melompat`);
}

async function demo(browser, w, h, shots) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  const errors = [];
  watch(page, errors);
  await page.goto(BASE + '?demo=1#kantor');
  await page.waitForSelector('#view-kantor .office-canvas');
  await page.waitForSelector('#view-kantor .krow');
  assert.strictEqual(await page.locator('[data-count="kantor"]').textContent(), '1', 'lencana menunggu kamu');
  assert.strictEqual(await page.locator('.krow').count(), 6);
  assert.strictEqual(await page.locator('.office-hit').count(), 6);
  assert.ok(/3 bekerja/.test(await page.locator('#kSub').textContent()));
  // kanvas benar-benar tergambar
  const painted = await page.$eval('.office-canvas', (c) => c.width > 0 && c.getContext('2d').getImageData(10, 10, 1, 1).data[3] === 255);
  assert.ok(painted, 'kanvas tergambar');
  // jam lapor per karyawan + penanda macet (bekerja > 60 menit tanpa laporan) + panel kesehatan
  const lapor = await page.$$eval('.krow-lapor', (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  assert.strictEqual(lapor.length, 6);
  assert.ok(/lapor 8 menit lalu/.test(lapor[0]) && !/macet/.test(lapor[0]), lapor[0]);
  assert.ok(/Mungkin macet/.test(lapor[5]) && /lapor 1 jam lalu/.test(lapor[5]), lapor[5]);
  assert.strictEqual(await page.locator('.krow-lapor.is-macet').count(), 1);
  const kes = await page.locator('.khealth').textContent();
  assert.ok(/Kesehatan kantor/.test(kes) && /Perlu perhatian/.test(kes) && /Peringatan/.test(kes) && /Info/.test(kes), kes);
  assert.strictEqual(await page.evaluate(() => document.querySelector('.khealth').compareDocumentPosition(document.querySelector('.office')) & Node.DOCUMENT_POSITION_FOLLOWING), 4, 'kesehatan bermasalah tampil di atas adegan');
  await layout(page, `demo ${w}`);
  if (shots) await page.screenshot({ path: path.join(SHOTS, 'kantor.png'), animations: 'disabled' });

  // ketuk karyawan di adegan -> panel detail
  const editor = await page.$$eval('.office-hit', (bs) => bs.findIndex((b) => /Editor Revisi/.test(b.getAttribute('aria-label'))));
  await page.locator('.office-hit').nth(editor).click();
  await page.waitForSelector('#kDetail');
  const det = await page.locator('#kDetail').textContent();
  assert.ok(/Editor Revisi/.test(det) && /Menunggu kamu/.test(det) && /30%/.test(det) && /Revisi #14/.test(det) && /session_01DemoEditor/.test(det), det);
  assert.ok(/Hari ini 08\.07 WIB/.test(det) && /jam lalu|mnt lalu/.test(det), 'mulai');
  assert.strictEqual(await page.locator('#kDetail a[href^="https://claude.ai/code/"]').count(), 0, 'demo: tanpa tautan sesi');
  assert.strictEqual(await page.evaluate(() => document.activeElement.closest('#kDetail') !== null), true, 'fokus pindah ke panel');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#kDetail', { state: 'detached' });

  // daftar teks juga membuka panel
  await page.locator('.krow', { hasText: 'Publisher Sosmed' }).click();
  assert.ok(/Gagal/.test(await page.locator('#kDetail').textContent()));
  await page.click('#kDetail [data-act="sheet-close"].btn');

  // riwayat perintah: 3 entri, terbaru dulu, balasan tampil
  const items = await page.$$eval('.cmd-item', (is) => is.map((i) => i.textContent.replace(/\s+/g, ' ')));
  assert.strictEqual(items.length, 3);
  assert.ok(/Menunggu Manajer/.test(items[0]) && /musik/.test(items[0]), items[0]);
  assert.ok(/Diproses/.test(items[1]) && /Balasan Manajer/.test(items[1]), items[1]);
  assert.ok(/Manajer memprosesnya paling lambat pukul 10\.07 WIB/.test(await page.locator('#cmdForm').textContent()));

  // kirim perintah: tombol nonaktif saat kosong, kategori opsional bisa dilepas
  assert.ok(await page.locator('#cmdSend').isDisabled());
  await page.fill('#cmdText', 'Buat video tentang patungan sewa tenda.');
  await page.click('.chip:has-text("Desain")');
  await page.click('.chip:has-text("Desain")'); // lepas
  assert.strictEqual(await page.locator('input[name="kategori"]:checked').count(), 0);
  await page.click('.chip:has-text("Video")');
  // muat ulang berkala tidak menghapus isian yang sedang diketik
  await page.fill('#cmdText', 'Buat video tentang patungan sewa tenda untuk minggu depan.');
  await page.evaluate(() => window.__studio.loadKantor());
  await page.waitForTimeout(150);
  assert.strictEqual(await page.inputValue('#cmdText'), 'Buat video tentang patungan sewa tenda untuk minggu depan.');
  if (shots) await page.locator('#cmdForm').evaluate((f) => { f.closest('section').scrollIntoView(); window.scrollBy(0, -84); });
  if (shots) await page.screenshot({ path: path.join(SHOTS, 'kantor-perintah.png'), animations: 'disabled' });
  await page.click('#cmdSend');
  await page.waitForSelector('#toast:not([hidden]) .toast-act');
  assert.ok(/Perintah terkirim/.test(await page.locator('#toast').textContent()));
  assert.strictEqual(await page.inputValue('#cmdText'), '');
  const saved = JSON.parse(await page.evaluate(() => window.__studio.state.src.files['kantor/perintah.json'].text));
  const last = saved[saved.length - 1];
  assert.strictEqual(saved.length, 4);
  assert.deepStrictEqual(Object.keys(last), ['id', 'waktu', 'kategori', 'isi', 'status', 'balasan']);
  assert.strictEqual(last.waktu, '2026-12-03T10:00:00+07:00');
  assert.strictEqual(last.kategori, 'Video');
  assert.strictEqual(last.status, 'baru');
  assert.strictEqual(last.balasan, '');
  assert.ok(/^p-20261203-100000-/.test(last.id), last.id);
  assert.strictEqual(await page.locator('.cmd-item').count(), 4);
  // urungkan dari toast: entri hilang, teks kembali ke kotak
  await page.click('#toast .toast-act');
  await page.waitForFunction(() => document.querySelectorAll('.cmd-item').length === 3);
  assert.strictEqual(await page.inputValue('#cmdText'), 'Buat video tentang patungan sewa tenda untuk minggu depan.');
  assert.strictEqual(JSON.parse(await page.evaluate(() => window.__studio.state.src.files['kantor/perintah.json'].text)).length, 3);

  // gerak dikurangi: tidak ada animasi berjalan
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.click('.tab[data-tab="review"]');
  await page.click('.tab[data-tab="kantor"]');
  await ctx.close();
  return errors;
}

async function token(browser) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('studio-bawaulin-token', 'github_pat_TEST'); } catch (e) { /* */ } });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  const errors = [];
  watch(page, errors);
  const files = {}; // kantor/status.json & kantor/perintah.json belum ada
  let puts = 0, conflictOnce = true;
  await page.route('https://api.github.com/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = decodeURIComponent(u.pathname.replace('/repos/bobypn01-star/bawaulin-konten/contents/', ''));
    const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag' };
    if (req.method() === 'GET') {
      let f = files[p];
      if (!f && !p.startsWith('kantor/')) {
        const cf = path.join(ROOT, 'demo', p);
        if (fs.existsSync(cf)) f = { text: fs.readFileSync(cf, 'utf8'), sha: 'c' };
      }
      if (!f) return route.fulfill({ status: 404, headers: cors, body: '{"message":"Not Found"}' });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ type: 'file', encoding: 'base64', sha: f.sha, content: Buffer.from(f.text).toString('base64') }) });
    }
    if (req.method() === 'PUT') {
      const body = JSON.parse(req.postData());
      puts++;
      assert.strictEqual(p, 'kantor/perintah.json');
      assert.strictEqual(body.branch, 'main');
      if (conflictOnce && files[p]) {
        // Manajer menulis lebih dulu: entri lama jadi "diproses" -> 409, Studio ambil ulang & coba sekali lagi
        conflictOnce = false;
        const l = JSON.parse(files[p].text); l[0].status = 'diproses'; l[0].balasan = 'Sedang dikerjakan.';
        files[p] = { text: JSON.stringify(l, null, 2) + '\n', sha: 'm2' };
        return route.fulfill({ status: 409, headers: cors, body: '{"message":"conflict"}' });
      }
      const cur = files[p];
      assert.strictEqual(body.sha, cur ? cur.sha : undefined, 'PUT memakai sha terbaru');
      files[p] = { text: Buffer.from(body.content, 'base64').toString('utf8'), sha: 's' + puts };
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ content: { sha: files[p].sha } }) });
    }
    return route.fulfill({ status: 405, headers: cors, body: '{}' });
  });

  await page.goto(BASE + '#kantor');
  await page.waitForSelector('#view-kantor .empty');
  assert.ok(/Kantor belum dibuka/.test(await page.locator('#view-kantor').textContent()), 'status.json hilang -> keadaan kosong ramah');
  assert.ok(/Belum ada perintah/.test(await page.locator('#kHist').textContent()));
  assert.strictEqual(await page.locator('.office-canvas').count(), 1, 'kantor kosong tetap digambar');
  await layout(page, 'token 360 kosong');

  // perintah pertama membuat berkas baru (tanpa sha)
  await page.fill('#cmdText', 'Cek kenapa posting TikTok kemarin gagal.');
  await page.click('#cmdSend');
  await page.waitForFunction(() => document.querySelectorAll('.cmd-item').length === 1);
  const l1 = JSON.parse(files['kantor/perintah.json'].text);
  assert.strictEqual(l1.length, 1);
  assert.strictEqual(l1[0].kategori, '');
  // perintah kedua: 409 -> ambil ulang -> berhasil tanpa menimpa tulisan Manajer
  await page.fill('#cmdText', 'Tambahkan video tentang patungan bensin.');
  await page.click('.chip:has-text("Lainnya")');
  await page.click('#cmdSend');
  await page.waitForFunction(() => document.querySelectorAll('.cmd-item').length === 2);
  const l2 = JSON.parse(files['kantor/perintah.json'].text);
  assert.strictEqual(l2.length, 2);
  assert.strictEqual(l2[0].status, 'diproses', 'tulisan Manajer dipertahankan');
  assert.strictEqual(l2[1].kategori, 'Lainnya');
  // urungkan perintah yang sudah diproses ditolak dengan pesan jelas (simulasi: Manajer langsung memproses)
  l2[1].status = 'diproses';
  files['kantor/perintah.json'] = { text: JSON.stringify(l2, null, 2) + '\n', sha: 'm3' };
  await page.click('#toast .toast-act');
  await page.waitForFunction(() => /Tidak bisa diurungkan/.test(document.querySelector('#toast').textContent));
  assert.strictEqual(JSON.parse(files['kantor/perintah.json'].text).length, 2);

  // status.json muncul -> muat ulang berkala menampilkan kantor
  files['kantor/status.json'] = { text: fs.readFileSync(path.join(ROOT, 'demo/kantor/status.json'), 'utf8'), sha: 'k1' };
  await page.evaluate(() => { window.__studio.state.kantor.at = null; });
  await page.clock.runFor(6000);
  await page.waitForSelector('.krow');
  assert.strictEqual(await page.locator('.krow').count(), 6);
  await page.locator('.krow', { hasText: 'Manajer' }).first().click();
  assert.strictEqual(await page.locator('#kDetail a[href="https://claude.ai/code/session_01DemoManajer0000000000"]').count(), 1, 'tautan sesi');
  await page.keyboard.press('Escape');
  // status.json kosong -> keadaan kosong, bukan galat
  files['kantor/status.json'] = { text: '', sha: 'k2' };
  await page.evaluate(() => window.__studio.loadKantor());
  await page.waitForSelector('#kOffice .empty');
  assert.ok(/Semua meja kosong/.test(await page.locator('#kOffice').textContent()));
  await layout(page, 'token 360');
  await ctx.close();
  // 404 (berkas belum ada) & 409 (konflik) disengaja
  return errors.filter((e) => !/status of (404|409)/.test(e));
}

// Jadwal Penjaga: tiap 2 jam menit 07 WIB
async function jadwal(browser) {
  const page = await (await browser.newContext()).newPage();
  const errors = [];
  watch(page, errors);
  await page.goto(BASE + '?demo=1#kantor');
  await page.waitForSelector('#view-kantor');
  const wib = (h, m) => new Date(Date.UTC(2026, 11, 3, h - 7, m)); // jam WIB → UTC
  const got = await page.evaluate((cases) => cases.map((c) => window.__studio.guardStartText(new Date(c))), [wib(10, 0), wib(10, 7), wib(10, 6), wib(11, 30), wib(23, 10), wib(0, 3), wib(22, 8)].map((d) => d.toISOString()));
  assert.deepStrictEqual(got, ['10.07', '12.07', '10.07', '12.07', '00.07', '00.07', '00.07'], got.join());
  return errors;
}
// Penempatan: Developer Studio di meja Developer, status tak dikenal tampil apa adanya, dua entri satu meja, progres basi disembunyikan
async function meja(browser) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  watch(page, errors);
  await page.clock.setFixedTime(NOW);
  const j = (peran, status, extra) => Object.assign({ id: peran.toLowerCase().replace(/\W+/g, '-'), peran, status, tugas: 't', diperbarui: '2026-12-03T09:50:00+07:00' }, extra || {});
  const data = { diperbarui: '2026-12-03T09:52:00+07:00', karyawan: [
    j('Developer Studio', 'bekerja', { tahap: 'selesai', progres: 100 }),
    j('Desainer UI/UX', 'bekerja', { tahap: 'uji', progres: 50 }),
    j('Auditor Gizmo', 'bekerja', { tahap: 'mulai', progres: 5 }),
    j('Produser Video', 'sedang-ngopi', {}) ] };
  await page.route('**/demo/kantor/status.json', (r) => r.fulfill({ status: 200, body: JSON.stringify(data) }));
  await page.goto(BASE + '?demo=1#kantor');
  await page.waitForSelector('#view-kantor .krow');
  const rows = await page.$$eval('.krow', (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ')));
  assert.ok(/Status tak dikenal: sedang-ngopi/.test(rows[3]), rows[3]);
  assert.ok(!/100%/.test(rows[0]) && /Tahap: selesai/.test(rows[0]), rows[0]);
  assert.ok(/50%/.test(rows[1]) && /Developer Studio/.test(rows[1]) && !/Desainer/.test(rows[1]), rows[1]);
  assert.deepStrictEqual(await page.evaluate(() => { const L = window.KantorOffice.layout(window.__studio.state.kantor.data.karyawan.map((k) => ({ id: k.id, peran: k.peran, status: k.status }))); return L.persons.filter((p) => p.where === 'desk' && p.label === 'Developer').length; }), 2, 'dua peran di meja berlabel Developer');
  assert.ok(!/ 5%/.test(rows[2]) && /Tahap: mulai/.test(rows[2]), rows[2]);
  // dua entri satu meja: keduanya di meja Developer, tanpa label 'tanpa meja'
  const desainer = await page.$$eval('.office-hit', (b) => b.map((x) => x.getAttribute('aria-label')));
  assert.strictEqual(desainer.length, 4);
  assert.ok(!/Tanpa meja/.test(rows[0]) && !/Tanpa meja/.test(rows[1]), 'Developer Studio & Desainer UI/UX lama sama-sama di meja Developer');
  // peran tanpa meja → meja terdekat yang muat, dengan keterangan
  assert.ok(/Tanpa meja sendiri · duduk di meja/.test(rows[2]), rows[2]);
  const pos = await page.evaluate(() => { const L = window.KantorOffice.layout(window.__studio.state.kantor.data.karyawan.map((k) => ({ id: k.id, peran: k.peran, status: k.status }))); return L.persons.map((p) => p.where + ':' + p.label); });
  assert.deepStrictEqual(pos.filter((x) => x.startsWith('pantry')).length, 1, pos.join());
  return errors;
}
// JSON rusak tidak boleh membuat tab Kantor macet di kerangka muat; kesehatan hilang -> panel tidak ada
async function rusak(browser) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  watch(page, errors);
  await page.route('**/demo/kantor/status.json', (r) => r.fulfill({ status: 200, body: '{rusak' }));
  await page.route('**/demo/kantor/perintah.json', (r) => r.fulfill({ status: 200, body: '{rusak' }));
  await page.route('**/demo/kantor/kesehatan.json', (r) => r.fulfill({ status: 200, body: '{rusak' }));
  await page.goto(BASE + '?demo=1#kantor');
  await page.waitForSelector('#kOffice .notice-err', { timeout: 4000 });
  assert.strictEqual(await page.locator('.khealth').count(), 0);
  assert.strictEqual(await page.locator('#kOffice .skel').count(), 0);
  assert.ok(/tidak bisa dibaca/.test(await page.locator('#kHist').textContent()), 'riwayat perintah: pesan JSON rusak');
  return errors.filter((e) => !/Failed to load resource/.test(e));
}
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  let code = 0;
  try {
    await waitServer();
    const browser = await chromium.launch();
    const errs = []
      .concat(await demo(browser, 390, 844, true))
      .concat(await demo(browser, 360, 780, false))
      .concat(await jadwal(browser))
      .concat(await meja(browser))
      .concat(await rusak(browser))
      .concat(await token(browser));
    await browser.close();
    if (errs.length) { console.error('Error konsol:\n' + errs.join('\n')); code = 1; } else console.log('kantor: semua lulus, tanpa error konsol');
  } catch (e) {
    console.error(e);
    code = 1;
  } finally {
    server.kill();
  }
  process.exit(code);
})();
