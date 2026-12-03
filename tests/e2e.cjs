// Uji ujung-ke-ujung dengan Playwright: node tests/e2e.cjs
// Menyajikan repo dengan server statis lokal, menguji mode demo dan mode token (API GitHub di-mock).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}/`;
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const NOW = new Date('2026-12-03T03:00:00Z'); // Kamis 10.00 WIB

function line(text, no) { return text.split('\n').find((l) => l.startsWith(`| ${no} `)); }

async function waitServer() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + 'index.html'); if (r.ok) return; } catch (e) { /* tunggu */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server tidak hidup');
}

function watchConsole(page, errors) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url() + ' ' + (r.failure() || {}).errorText));
}

async function noOverflow(page, label) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(o.sw <= o.w, `${label}: halaman melebar ${o.sw} > ${o.w}`);
  // tab bawah tidak saling tumpang tindih
  const boxes = await page.$$eval('.tab', (ts) => ts.map((t) => { const r = t.getBoundingClientRect(); return [r.left, r.right]; }));
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] >= boxes[i - 1][1] - 0.5, `${label}: tab tumpang tindih`);
  const labels = await page.$$eval('.tab span', (ss) => ss.map((s) => s.scrollWidth <= s.clientWidth + 1));
  assert.ok(labels.every(Boolean), `${label}: label tab terpotong`);
}

async function demoTests(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  const errors = [];
  watchConsole(page, errors);
  await page.goto(BASE + '?demo=1');
  await page.waitForSelector('.card[data-no="15"] .media img');
  await page.waitForSelector('.card[data-no="16"] .media img');
  assert.strictEqual(await page.locator('#demoBadge').isVisible(), true);
  assert.strictEqual(await page.locator('[data-count="menunggu"]').textContent(), '2');
  await page.screenshot({ path: path.join(SHOTS, 'menunggu-acc.png') });

  // caption
  await page.click('.card[data-no="15"] details.caption summary');
  await page.waitForFunction(() => /bawaulin\.cash/.test(document.querySelector('.card[data-no="15"] .caption-text').textContent));

  // putar video (dimuat hanya saat diketuk)
  const vidReqs = [];
  page.on('request', (r) => { if (r.url().endsWith('.mp4')) vidReqs.push(r.url()); });
  await page.click('.card[data-no="15"] .play-btn');
  await page.waitForFunction(() => { const v = document.querySelector('.card[data-no="15"] video'); return v && v.readyState >= 1; });
  assert.strictEqual(vidReqs.length, 1, 'hanya video yang diketuk yang dimuat');
  assert.ok(await page.$('.card[data-no="15"] video track'), 'subtitle terpasang');

  // revisi #16: wajib catatan
  await page.click('.card[data-no="16"] [data-act="open-rev"]');
  const submit = page.locator('.card[data-no="16"] .rev-form [type="submit"]');
  assert.strictEqual(await submit.isDisabled(), true);
  await page.fill('.card[data-no="16"] textarea', 'Musik terlalu keras | kecilkan\nsedikit');
  assert.strictEqual(await submit.isDisabled(), false);
  await page.screenshot({ path: path.join(SHOTS, 'revisi-form.png') });
  await submit.click();
  await page.waitForSelector('.card[data-no="16"]', { state: 'detached' });
  await page.waitForSelector('#toast:not([hidden])');
  let text = await page.evaluate(() => window.__studio.state.src.files['produksi/POSTING.md'].text);
  assert.strictEqual(line(text, 16), '| 16 | Undang teman lewat tautan | [mp4](https://github.com/bobypn01-star/bawaulin-konten/blob/hasil/2026-12-03/16-undang-teman.mp4) | [caption](caption/16-undang-teman.md) | ❌ |  | Musik terlalu keras / kecilkan sedikit |');

  // acc #15
  await page.click('.card[data-no="15"] [data-act="acc"]');
  // kartu tetap tampil sebagai "✅ Acc" dengan tombol TikTok
  await page.waitForSelector('.card[data-no="15"] [data-act="tt-open"]');
  assert.strictEqual(await page.locator('[data-count="menunggu"]').isVisible(), false);
  text = await page.evaluate(() => window.__studio.state.src.files['produksi/POSTING.md'].text);
  assert.strictEqual(line(text, 15), '| 15 | Mulai trip pertama | [mp4](https://github.com/bobypn01-star/bawaulin-konten/blob/hasil/2026-12-03/15-mulai-trip-pertama.mp4) | [caption](caption/15-mulai-trip-pertama.md) | ✅ |  |  |');
  const commits = await page.evaluate(() => window.__studio.state.src.commits.map((c) => c.message));
  assert.deepStrictEqual(commits, ['Studio: revisi #16', 'Studio: acc #15']);
  // baris lain tidak berubah
  const orig = fs.readFileSync(path.join(ROOT, 'demo/produksi/POSTING.md'), 'utf8').split('\n');
  const now = text.split('\n');
  assert.strictEqual(orig.length, now.length);
  assert.deepStrictEqual(orig.map((l, i) => (l === now[i] ? null : i)).filter((x) => x != null).length, 2);

  // ===== Panel TikTok (#15) =====
  await page.click('.card[data-no="15"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm');
  const sub = page.locator('#ttSubmit');
  assert.ok(/bawaulin \(demo\)/.test(await page.locator('.tt-account').textContent()));
  assert.ok(/@bawaulin\.cash/.test(await page.locator('.tt-account').textContent()));
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  const cap = await page.inputValue('#ttCaption');
  assert.ok(cap.startsWith('Mau jalan-jalan bareng teman?') && !/Catatan produksi/.test(cap), 'caption default bagian TikTok: ' + cap);
  assert.strictEqual(await page.locator('#ttCount').textContent(), String(cap.length));
  assert.strictEqual(await page.locator('input[name="privacy"]:checked').count(), 0, 'tidak ada privasi default');
  assert.strictEqual(await sub.isDisabled(), true, 'tombol mati sebelum privasi dipilih');
  assert.ok(await page.locator('.hint', { hasText: 'belum lolos audit' }).isVisible());
  for (const n of ['komentar', 'duet', 'stitch', 'komersial']) assert.strictEqual(await page.locator(`#ttForm input[name="${n}"]`).isChecked(), false);
  assert.strictEqual(await page.locator('#ttForm input[name="stitch"]').isDisabled(), true, 'stitch nonaktif dari akun');
  await page.waitForTimeout(500); // tunggu animasi lembar bawah
  await page.screenshot({ path: path.join(SHOTS, 'tiktok-panel.png') });
  // baris akun -> kartu Akun TikTok di Pengaturan
  await page.click('[data-act="tt-account"]');
  await page.waitForSelector('#settings:not([hidden]) #ttAccountCard');
  assert.strictEqual(await page.locator('#sheet').isHidden(), true);
  const acc = await page.locator('#ttAccountCard').textContent();
  assert.ok(/Terhubung/.test(acc) && /bawaulin \(demo\)/.test(acc) && /@bawaulin\.cash/.test(acc) && /Diperbarui Hari ini 06\.05 WIB/.test(acc), acc);
  assert.ok(/Login dengan TikTok dikelola lewat Composio; izin: info profil dasar, unggah & posting video\./.test(acc));
  assert.strictEqual(await page.getAttribute('#ttConnect', 'href'), 'https://dashboard.composio.dev/~/org/connect/apps/tiktok');
  assert.strictEqual(await page.getAttribute('#ttConnect', 'target'), '_blank');
  await page.waitForTimeout(1300);
  await page.screenshot({ path: path.join(SHOTS, 'akun-tiktok.png') });
  await page.click('[data-act="close-settings"]');
  await page.click('.card[data-no="15"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  // pilih "Hanya saya", lalu konten komersial
  await page.click('.radio-row:has(input[value="SELF_ONLY"])');
  assert.strictEqual(await sub.isDisabled(), false);
  await page.click('.switch-row:has(input[name="komersial"])');
  assert.strictEqual(await sub.isDisabled(), true, 'komersial tanpa pilihan -> mati');
  assert.ok(/minimal satu/.test(await page.locator('#ttErr').textContent()));
  await page.click('.check-row:has(input[name="organic"])');
  assert.strictEqual(await sub.isDisabled(), false);
  assert.ok(/Dipromosikan/.test(await page.locator('#ttBcLabel').textContent()));
  assert.ok(!/Kebijakan Konten Bermerek/.test(await page.locator('#ttConsent').textContent()));
  await page.click('.check-row:has(input[name="branded"])');
  assert.ok(/Kemitraan berbayar/.test(await page.locator('#ttBcLabel').textContent()));
  assert.ok(/Kebijakan Konten Bermerek/.test(await page.locator('#ttConsent').textContent()));
  assert.strictEqual(await sub.isDisabled(), true, 'konten bermerek + Hanya saya -> mati');
  assert.ok(/Hanya saya/.test(await page.locator('#ttErr').textContent()));
  assert.strictEqual(await page.locator('input[value="SELF_ONLY"]').isDisabled(), true);
  await page.click('.radio-row:has(input[value="FOLLOWER_OF_CREATOR"])');
  assert.strictEqual(await sub.isDisabled(), false);
  await page.click('.switch-row:has(input[name="komentar"])');
  await page.fill('#ttCaption', 'x'.repeat(2201));
  assert.strictEqual(await sub.isDisabled(), true, 'caption > 2200 -> mati');
  await page.fill('#ttCaption', 'Caption TikTok #15 ✨');
  await page.$eval('.sheet-body', (b) => { b.scrollTop = document.querySelector('#ttForm fieldset').offsetTop - 60; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, 'tiktok-panel-isi.png'), animations: 'disabled' });
  await sub.click();
  await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.waitForFunction(() => /jadwal berikutnya \(11\.22 \/ 19\.22 WIB\)/.test(document.querySelector('#toast').textContent));
  let tt = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/tiktok-antrean.json'].text));
  const e15 = tt[tt.length - 1];
  assert.deepStrictEqual({ ...e15, diminta: undefined }, {
    nomor: 15, judul: 'Mulai trip pertama', caption: 'Caption TikTok #15 ✨', privacy_level: 'FOLLOWER_OF_CREATOR',
    izinkan_komentar: true, izinkan_duet: false, izinkan_stitch: false, brand_organic: true, branded_content: true,
    status: 'diminta', diminta: undefined, selesai: null, publish_id: null, pesan: ''
  });
  assert.strictEqual(e15.diminta, '2026-12-03T10:00:00+07:00');
  assert.strictEqual(await page.evaluate(() => window.__studio.state.src.commits.slice(-1)[0].message), 'Studio: TikTok #15');
  await page.waitForSelector('.card[data-no="15"] .tt-diminta');
  assert.ok(/Diminta — jadwal berikutnya Hari ini 11\.22 WIB/.test(await page.locator('.card[data-no="15"] .tt-status').textContent()));
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.evaluate(() => { const el = document.querySelector('.card[data-no="15"] .tt-status'); window.scrollBy(0, el.getBoundingClientRect().bottom - window.innerHeight + 120); });
  await page.screenshot({ path: path.join(SHOTS, 'tiktok-status.png') });
  // batalkan (dua ketukan)
  await page.click('.card[data-no="15"] [data-act="tt-cancel"]');
  await page.click('.card[data-no="15"] [data-act="tt-cancel"]');
  await page.waitForSelector('.card[data-no="15"] [data-act="tt-open"]');
  tt = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/tiktok-antrean.json'].text));
  assert.strictEqual(tt[tt.length - 1].status, 'dibatalkan');
  assert.strictEqual(tt.length, 4);

  // kembalikan state demo agar screenshot rapi: muat ulang halaman
  await page.goto(BASE + '?demo=1&r=2#terjadwal');
  await page.waitForSelector('.item[data-no="12"] .thumb img');
  const slotTxt = await page.locator('.item[data-no="12"] .slot').textContent();
  assert.ok(/Hari ini · 11\.22 WIB/.test(slotTxt), 'slot pertama: ' + slotTxt);
  assert.ok(/Hari ini · 19\.22 WIB/.test(await page.locator('.item[data-no="13"] .slot').textContent()));
  await page.screenshot({ path: path.join(SHOTS, 'terjadwal.png') });
  // status TikTok pada Terjadwal & bagian TikTok
  assert.ok(/TikTok: Diminta/.test(await page.locator('.item[data-no="12"]:not(.tt-item) .tt-status').textContent()));
  assert.strictEqual(await page.locator('.item[data-no="13"] [data-act="tt-open"]').count(), 1);
  assert.strictEqual(await page.locator('.tt-item').count(), 1);
  assert.strictEqual(await page.locator('.tt-hist').count(), 2);
  await page.locator('.tt-item').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'terjadwal-tiktok.png') });
  // batalkan acc butuh dua ketukan
  await page.click('.item[data-no="13"] [data-act="unacc"]');
  assert.strictEqual(await page.evaluate(() => window.__studio.state.src.commits.length), 0);
  await page.click('.item[data-no="13"] [data-act="unacc"]');
  await page.waitForSelector('.item[data-no="13"]', { state: 'detached' });
  text = await page.evaluate(() => window.__studio.state.src.files['produksi/POSTING.md'].text);
  assert.ok(/\| ⏳ \|  \|  \|$/.test(line(text, 13)));
  // modal video
  await page.click('.item[data-no="12"] .thumb');
  await page.waitForFunction(() => { const v = document.querySelector('#modal video'); return v && v.readyState >= 1; });
  await page.click('#modalClose');

  await page.goto(BASE + '?demo=1&r=3#revisi');
  await page.waitForSelector('.item[data-no="14"] .thumb img');
  await page.screenshot({ path: path.join(SHOTS, 'revisi.png') });
  await page.click('.tab[data-tab="produksi"]');
  await page.waitForSelector('.big-time');
  assert.ok(/Senin · 01\.05 WIB|Besok · 01\.05 WIB/.test(await page.locator('.big-time').textContent()));
  await page.screenshot({ path: path.join(SHOTS, 'produksi.png') });

  // lebar 360 dan 430: tidak ada luapan
  for (const w of [360, 430]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const t of ['menunggu', 'terjadwal', 'revisi', 'produksi']) {
      await page.click(`.tab[data-tab="${t}"]`);
      await page.waitForTimeout(150);
      await noOverflow(page, `${w}px/${t}`);
    }
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await page.click('.tab[data-tab="menunggu"]');
  await page.screenshot({ path: path.join(SHOTS, 'menunggu-360.png') });

  await ctx.close();
  return errors;
}

async function tokenTests(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  const errors = [];
  watchConsole(page, errors);

  // tanpa token: layar pengaturan
  await page.goto(BASE);
  await page.waitForSelector('#settings:not([hidden]) #tokenForm');
  assert.ok(/Belum terhubung/.test(await page.locator('#ttAccountCard').textContent()));
  await page.screenshot({ path: path.join(SHOTS, 'pengaturan.png'), fullPage: false });

  // mock GitHub API
  const files = {
    'produksi/POSTING.md': { text: fs.readFileSync(path.join(ROOT, 'demo/produksi/POSTING.md'), 'utf8'), sha: 'sha1' },
    'produksi/STATUS.md': { text: fs.readFileSync(path.join(ROOT, 'demo/produksi/STATUS.md'), 'utf8'), sha: 'st1' },
    'produksi/tiktok-creator.json': { text: fs.readFileSync(path.join(ROOT, 'demo/produksi/tiktok-creator.json'), 'utf8'), sha: 'tc1' },
    'produksi/tiktok-antrean.json': { text: fs.readFileSync(path.join(ROOT, 'demo/produksi/tiktok-antrean.json'), 'utf8'), sha: 'ta1' }
  };
  const log = [];
  let putCount = 0;
  await page.route('https://api.github.com/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = decodeURIComponent(u.pathname.replace('/repos/bobypn01-star/bawaulin-konten/contents/', ''));
    const h = req.headers();
    log.push(`${req.method()} ${p} ${u.searchParams.get('ref') || ''} ${h['if-none-match'] || ''}`);
    const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag' };
    if (h.authorization !== 'Bearer github_pat_TEST') return route.fulfill({ status: 401, headers: cors, body: '{"message":"Bad credentials"}' });
    if (req.method() === 'GET') {
      if (h.accept === 'application/vnd.github.raw') {
        const f = path.join(ROOT, 'demo/hasil', p);
        if (u.searchParams.get('ref') === 'hasil' && fs.existsSync(f)) return route.fulfill({ status: 200, headers: cors, body: fs.readFileSync(f) });
        return route.fulfill({ status: 404, headers: cors, body: '{}' });
      }
      const f = files[p];
      if (!f) {
        const cf = path.join(ROOT, 'demo', p);
        if (fs.existsSync(cf)) return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ type: 'file', encoding: 'base64', sha: 'c', content: fs.readFileSync(cf).toString('base64') }) });
        return route.fulfill({ status: 404, headers: cors, body: '{}' });
      }
      const etag = `"${f.sha}"`;
      if (h['if-none-match'] === etag) return route.fulfill({ status: 304, headers: { ...cors, etag } });
      return route.fulfill({ status: 200, headers: { ...cors, etag }, contentType: 'application/json', body: JSON.stringify({ type: 'file', encoding: 'base64', sha: f.sha, content: Buffer.from(f.text).toString('base64').replace(/(.{60})/g, '$1\n') }) });
    }
    if (req.method() === 'PUT') {
      const body = JSON.parse(req.postData());
      const f = files[p];
      putCount++;
      if (putCount === 1 && p === 'produksi/POSTING.md') {
        // seseorang (sesi otomatis) mengubah berkas lebih dulu -> 409
        f.text = f.text.replace(/^\| 12 (.*)\| ✅ \| *\| *\|$/m, '| 12 $1| ✅ | 2026-12-03 11.22 WIB · [lihat](https://www.instagram.com/p/X12/) |  |');
        f.sha = 'sha2';
        return route.fulfill({ status: 409, headers: cors, body: '{"message":"is at sha2 but expected sha1"}' });
      }
      assert.strictEqual(body.sha, f.sha, 'PUT memakai sha terbaru');
      assert.strictEqual(body.branch, 'main');
      f.text = Buffer.from(body.content, 'base64').toString('utf8');
      f.sha = 'sha' + (putCount + 1);
      f.lastMessage = body.message;
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ content: { sha: f.sha } }) });
    }
    return route.fulfill({ status: 405, headers: cors, body: '{}' });
  });

  // token salah
  await page.fill('#tokenInput', 'github_pat_SALAH');
  await page.click('#tokenForm [type="submit"]');
  await page.waitForFunction(() => /Token tidak valid/.test(document.querySelector('#tokenMsg').textContent));
  // token benar
  await page.fill('#tokenInput', 'github_pat_TEST');
  await page.click('#tokenForm [type="submit"]');
  await page.waitForSelector('#settings', { state: 'hidden' });
  await page.waitForSelector('.card[data-no="15"] .media img');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('studio-bawaulin-token')), 'github_pat_TEST');

  // muat ulang pakai ETag -> 304
  await page.click('#btnRefresh');
  await page.waitForFunction(() => !document.querySelector('#btnRefresh').classList.contains('spin'));

  // acc #15 dengan konflik 409 lalu coba ulang
  await page.click('.card[data-no="15"] [data-act="acc"]');
  await page.waitForSelector('.card[data-no="15"] [data-act="tt-open"]');
  await page.waitForFunction(() => /disetujui/.test(document.querySelector('#toast').textContent));
  const final = files['produksi/POSTING.md'];
  assert.strictEqual(putCount, 2);
  assert.strictEqual(final.lastMessage, 'Studio: acc #15');
  assert.ok(/\| ✅ \|  \|  \|$/.test(line(final.text, 15)), line(final.text, 15));
  assert.ok(/instagram\.com\/p\/X12/.test(line(final.text, 12)), 'perubahan pihak lain tetap ada');

  // TikTok via API (#15 baru di-acc)
  await page.click('.card[data-no="15"] [data-act="tt-open"]');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  await page.click('.radio-row:has(input[value="PUBLIC_TO_EVERYONE"])');
  await page.click('#ttSubmit');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  const ta = files['produksi/tiktok-antrean.json'];
  assert.strictEqual(ta.lastMessage, 'Studio: TikTok #15');
  const arr = JSON.parse(ta.text);
  assert.strictEqual(arr.length, 4);
  assert.strictEqual(arr[3].nomor, 15);
  assert.strictEqual(arr[3].privacy_level, 'PUBLIC_TO_EVERYONE');
  assert.strictEqual(arr[3].status, 'diminta');

  // revisi via API
  await page.click('.card[data-no="16"] [data-act="open-rev"]');
  await page.fill('.card[data-no="16"] textarea', 'Tambah logo di akhir');
  await page.click('.card[data-no="16"] [type="submit"]');
  await page.waitForSelector('.card[data-no="16"]', { state: 'detached' });
  assert.strictEqual(final.lastMessage, 'Studio: revisi #16');
  assert.ok(/\| ❌ \|  \| Tambah logo di akhir \|$/.test(line(final.text, 16)));
  assert.ok(log.some((l) => / "sha\d"$/.test(l) || /"st1"$/.test(l)), 'GET bersyarat dengan If-None-Match dikirim');

  // keluar
  await page.click('#btnSettings');
  await page.click('[data-act="logout"]');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('studio-bawaulin-token')), null);
  await page.waitForSelector('#tokenForm');
  await ctx.close();
  return errors.filter((e) => !/status of (401|409)/.test(e)); // 401 (token salah) dan 409 (konflik) disengaja
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  let code = 0;
  try {
    await waitServer();
    const browser = await chromium.launch();
    const e1 = await demoTests(browser);
    const e2 = await tokenTests(browser);
    await browser.close();
    const errs = e1.concat(e2);
    if (errs.length) { console.error('Error konsol:\n' + errs.join('\n')); code = 1; } else console.log('e2e: semua lulus, tanpa error konsol');
  } catch (e) {
    console.error(e);
    code = 1;
  } finally {
    server.kill();
  }
  process.exit(code);
})();
