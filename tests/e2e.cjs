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
const shot = (page, name, opts) => page.screenshot({ path: path.join(SHOTS, name), animations: 'disabled', ...(opts || {}) });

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

// Tidak ada luapan horizontal, tab tidak tumpang tindih, target sentuh >= 44 px
async function layoutChecks(page, label) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(o.sw <= o.w, `${label}: halaman melebar ${o.sw} > ${o.w}`);
  const boxes = await page.$$eval('.tab', (ts) => ts.map((t) => { const r = t.getBoundingClientRect(); return [r.left, r.right, r.height]; }));
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] >= boxes[i - 1][1] - 0.5, `${label}: tab tumpang tindih`);
  assert.ok(boxes.every((b) => b[2] >= 44), `${label}: tinggi tab < 44`);
  const labels = await page.$$eval('.tab-label', (ss) => ss.map((s) => s.scrollWidth <= s.clientWidth + 1));
  assert.ok(labels.every(Boolean), `${label}: label tab terpotong`);
  const small = await page.$$eval('main .btn, main .icon-btn, .topbar .icon-btn', (bs) => bs.filter((b) => {
    const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5;
  }).map((b) => b.textContent.trim().slice(0, 30)));
  assert.deepStrictEqual(small, [], `${label}: tombol < 44 px`);
}

async function demoTests(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  const errors = [];
  watchConsole(page, errors);
  await page.goto(BASE + '?demo=1');
  await page.waitForSelector('.vcard[data-no="15"] .media img');
  await page.waitForSelector('.vcard[data-no="16"] .media img');
  assert.strictEqual(await page.locator('#demoBadge').isVisible(), true);
  assert.strictEqual(await page.locator('[data-count="review"]').textContent(), '2');
  assert.ok(/2 video/.test(await page.locator('.page-sub').textContent()));
  await shot(page, 'review.png');

  // Review hanya fokus video menunggu; status produksi pindah ke tab Produksi
  assert.strictEqual(await page.locator('#view-review .prod, #view-review #planSection').count(), 0);
  assert.strictEqual(await page.locator('[data-count="produksi"]').textContent(), '2', 'badge rencana usulan');
  await page.click('.tab[data-tab="produksi"]');
  await page.waitForSelector('#view-produksi:not([hidden]) .prod');
  const prod = await page.locator('.prod').textContent();
  assert.ok(/Besok · 01\.05 WIB/.test(prod), prod);
  assert.ok(/#17/.test(prod) && /Undang teman lewat tautan/.test(prod) && /Fitur ekspor PDF/.test(prod));
  await page.locator('.prod').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'produksi.png');
  await page.click('.tab[data-tab="review"]');
  await page.waitForSelector('.vcard[data-no="15"] .media img');

  // caption (bagian Instagram/TikTok saja)
  await page.click('.vcard[data-no="15"] details[data-caption] summary');
  await page.waitForFunction(() => /bawaulin\.cash/.test(document.querySelector('.vcard[data-no="15"] .caption-text').textContent));
  assert.ok(!/Catatan produksi/.test(await page.locator('.vcard[data-no="15"] .caption-text').textContent()));

  // putar video (dimuat hanya saat diketuk)
  const vidReqs = [];
  page.on('request', (r) => { if (r.url().endsWith('.mp4')) vidReqs.push(r.url()); });
  await page.click('.vcard[data-no="15"] .play-btn');
  await page.waitForFunction(() => { const v = document.querySelector('.vcard[data-no="15"] video'); return v && v.readyState >= 1; });
  assert.strictEqual(vidReqs.length, 1, 'hanya video yang diketuk yang dimuat');
  assert.ok(await page.$('.vcard[data-no="15"] video track'), 'subtitle terpasang');

  // revisi #16: wajib catatan
  await page.click('.vcard[data-no="16"] [data-act="open-rev"]');
  const submit = page.locator('.vcard[data-no="16"] .rev-form [type="submit"]');
  assert.strictEqual(await submit.isDisabled(), true);
  await page.fill('.vcard[data-no="16"] textarea', 'Musik terlalu keras | kecilkan\nsedikit');
  assert.strictEqual(await submit.isDisabled(), false);
  await page.locator('.vcard[data-no="16"] .rev-form').scrollIntoViewIfNeeded();
  await shot(page, 'revisi-form.png');
  await submit.click();
  await page.waitForSelector('.vcard[data-no="16"]', { state: 'detached' });
  await page.waitForSelector('#toast:not([hidden])');
  let text = await page.evaluate(() => window.__studio.state.src.files['produksi/POSTING.md'].text);
  assert.strictEqual(line(text, 16), '| 16 | Undang teman lewat tautan | [mp4](https://github.com/bobypn01-star/bawaulin-konten/blob/hasil/2026-12-03/16-undang-teman.mp4) | [caption](caption/16-undang-teman.md) | ❌ |  | Musik terlalu keras / kecilkan sedikit |');

  // acc #15 -> kartu tetap tampil dengan tombol TikTok
  await page.click('.vcard[data-no="15"] [data-act="acc"]');
  await page.waitForSelector('.vcard[data-no="15"] [data-act="tt-open"]');
  assert.strictEqual(await page.locator('[data-count="review"]').isVisible(), false);
  text = await page.evaluate(() => window.__studio.state.src.files['produksi/POSTING.md'].text);
  assert.strictEqual(line(text, 15), '| 15 | Mulai trip pertama | [mp4](https://github.com/bobypn01-star/bawaulin-konten/blob/hasil/2026-12-03/15-mulai-trip-pertama.mp4) | [caption](caption/15-mulai-trip-pertama.md) | ✅ |  |  |');
  const commits = await page.evaluate(() => window.__studio.state.src.commits.map((c) => c.message));
  assert.deepStrictEqual(commits, ['Studio: revisi #16', 'Studio: acc #15']);
  const orig = fs.readFileSync(path.join(ROOT, 'demo/produksi/POSTING.md'), 'utf8').split('\n');
  const nowLines = text.split('\n');
  assert.strictEqual(orig.length, nowLines.length);
  assert.strictEqual(orig.map((l, i) => (l === nowLines[i] ? null : i)).filter((x) => x != null).length, 2);

  // ===== Panel TikTok (#15) =====
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.click('.vcard[data-no="15"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  const sub = page.locator('#ttSubmit');
  const accTxt = await page.locator('.tt-account').textContent();
  assert.ok(/bawaulin \(demo\)/.test(accTxt) && /@bawaulin\.cash/.test(accTxt));
  const cap = await page.inputValue('#ttCaption');
  assert.ok(cap.startsWith('Mau jalan-jalan bareng teman?') && !/Catatan produksi/.test(cap), 'caption default bagian TikTok: ' + cap);
  assert.strictEqual(await page.locator('#ttCount').textContent(), String(cap.length));
  assert.strictEqual(await page.locator('input[name="privacy"]:checked').count(), 0, 'tidak ada privasi default');
  assert.strictEqual(await sub.isDisabled(), true, 'tombol mati sebelum privasi dipilih');
  assert.ok(await page.locator('#ttDraftNote', { hasText: 'lolos audit' }).isVisible());
  assert.strictEqual((await page.locator('#ttSubmit').textContent()).trim(), 'Kirim ke draf TikTok');
  for (const n of ['komentar', 'duet', 'stitch', 'komersial']) assert.strictEqual(await page.locator(`#ttForm input[name="${n}"]`).isChecked(), false);
  assert.strictEqual(await page.locator('#ttForm input[name="stitch"]').isDisabled(), true, 'stitch nonaktif dari akun');
  await page.waitForTimeout(400);
  await shot(page, 'tiktok-panel.png');

  // baris akun -> kartu Akun TikTok
  await page.click('[data-act="tt-account"]');
  await page.waitForSelector('#view-akun:not([hidden]) #ttAccountCard');
  assert.strictEqual(await page.locator('#sheet').isHidden(), true);
  const acc = await page.locator('#ttAccountCard').textContent();
  assert.ok(/Terhubung/.test(acc) && /bawaulin \(demo\)/.test(acc) && /@bawaulin\.cash/.test(acc) && /Diperbarui Hari ini 06\.05 WIB/.test(acc), acc);
  assert.ok(/Login dengan TikTok dikelola lewat Composio; izin: info profil dasar, unggah & posting video\./.test(acc));
  assert.strictEqual(await page.getAttribute('#ttConnect', 'href'), 'https://dashboard.composio.dev/~/org/connect/apps/tiktok');
  assert.strictEqual(await page.getAttribute('#ttConnect', 'target'), '_blank');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await shot(page, 'akun.png');
  await page.click('.tab[data-tab="review"]');
  await page.click('.vcard[data-no="15"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);

  // validasi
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
  assert.strictEqual(await page.getAttribute('#ttConsent a[href*="bc-policy"]', 'href'), 'https://www.tiktok.com/legal/page/global/bc-policy/en');
  assert.strictEqual(await page.getAttribute('#ttConsent a[href*="music-usage"]', 'href'), 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en');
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
  await page.waitForTimeout(300);
  await shot(page, 'tiktok-panel-isi.png');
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
  await page.waitForSelector('.vcard[data-no="15"] .tt-diminta');
  // #12 diminta 07.40 lebih dulu -> slot 11.22; #15 -> slot sesudahnya 19.22
  assert.ok(/Diminta — Perkiraan: Kamis 19\.22 \(hari ini\) WIB/.test(await page.locator('.vcard[data-no="15"] .tt-status').textContent()));
  assert.ok(/Perkiraan: Kamis 19\.22/.test(await page.locator('#toast').textContent()));
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.evaluate(() => { const el = document.querySelector('.vcard[data-no="15"] .tt-status'); window.scrollBy(0, el.getBoundingClientRect().bottom - window.innerHeight + 120); });
  await shot(page, 'tiktok-status.png');
  // batalkan (dua ketukan)
  await page.click('.vcard[data-no="15"] [data-act="tt-cancel"]');
  await page.click('.vcard[data-no="15"] [data-act="tt-cancel"]');
  await page.waitForSelector('.vcard[data-no="15"] [data-act="tt-open"]');
  tt = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/tiktok-antrean.json'].text));
  assert.strictEqual(tt[tt.length - 1].status, 'dibatalkan');
  assert.strictEqual(tt.length, 5);

  // ===== Jadwal (muat ulang agar data demo segar) =====
  await page.goto(BASE + '?demo=1&r=2#jadwal');
  await page.waitForSelector('.item.sched[data-no="12"] .thumb img');
  assert.ok(/Hari ini · 11\.22 WIB/.test(await page.locator('.item.sched[data-no="12"] .slot').textContent()));
  assert.ok(/Hari ini · 19\.22 WIB/.test(await page.locator('.item.sched[data-no="13"] .slot').textContent()));
  await shot(page, 'jadwal.png');
  assert.ok(/TikTok: Diminta — Perkiraan: Kamis 11\.22 \(hari ini\) WIB/.test(await page.locator('.item.sched[data-no="12"] .tt-status').textContent()));
  assert.ok(/Perkiraan: Kamis 11\.22/.test(await page.locator('.tt-item[data-no="12"] .slot').textContent()));
  // gagal -> "Coba posting lagi" membuat entri baru di akhir antrean
  await page.evaluate(() => {
    const st = window.__studio.state;
    const f = st.src.files['produksi/tiktok-antrean.json'];
    const list = JSON.parse(f.text);
    list.push({ nomor: 13, judul: 'Kas bareng teman kos', status: 'gagal', diminta: '2026-12-02T20:00:00+07:00', selesai: '2026-12-03T11:22:00+07:00', pesan: 'unaudited_client_can_only_post_to_private_accounts' });
    list.push({ nomor: 9, judul: 'Bagi tagihan tanpa ribet', status: 'diminta', diminta: '2026-12-03T09:00:00+07:00' });
    f.text = JSON.stringify(list, null, 2) + '\n';
    st.tt.list = list;
    window.__studio.render();
  });
  // #12 (07.40) -> Kamis 11.22, #9 (09.00) -> Kamis 19.22
  assert.ok(/Perkiraan: Kamis 19\.22/.test(await page.locator('.tt-item[data-no="9"] .slot').textContent()));
  assert.ok(/TikTok: Gagal/.test(await page.locator('.item.sched[data-no="13"] .tt-gagal').textContent()));
  await page.click('.item.sched[data-no="13"] [data-act="tt-open"]');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  await page.click('.radio-row:has(input[value="SELF_ONLY"])');
  await page.click('#ttSubmit');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.waitForSelector('.item.sched[data-no="13"] .tt-diminta');
  assert.ok(/Perkiraan: Jumat 11\.22 \(besok\) WIB/.test(await page.locator('.item.sched[data-no="13"] .tt-status').textContent()), 'entri baru di akhir antrean');
  const ttl = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/tiktok-antrean.json'].text));
  assert.strictEqual(ttl[ttl.length - 1].nomor, 13);
  assert.strictEqual(ttl[ttl.length - 1].status, 'diminta');
  assert.strictEqual(ttl.filter((e) => e.nomor === 13 && e.status === 'gagal').length, 1, 'entri gagal lama tetap tercatat');
  const order = await page.$$eval('.tt-item .slot', (els) => els.map((e) => e.textContent.trim()));
  assert.deepStrictEqual(order, ['Perkiraan: Kamis 11.22 (hari ini) WIB', 'Perkiraan: Kamis 19.22 (hari ini) WIB', 'Perkiraan: Jumat 11.22 (besok) WIB']);
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  assert.strictEqual(await page.locator('.item.sched[data-no="13"] [data-act="tt-open"]').count(), 0);
  assert.strictEqual(await page.locator('.tt-item').count(), 3);
  assert.strictEqual(await page.locator('.tt-hist').count(), 3);
  assert.ok(/TikTok tayang/.test(await page.locator('.item.posted', { hasText: 'Siapa yang belum bayar?' }).textContent()), 'status TikTok di riwayat tayang');
  await page.locator('.tt-item').first().scrollIntoViewIfNeeded();
  await shot(page, 'jadwal-tiktok.png');
  // status draf: salin caption, buka TikTok, sudah saya posting
  const dr = page.locator('.tt-draf-item[data-no="9"]');
  assert.ok(/Di draf TikTok — selesaikan di aplikasi TikTok/.test(await dr.textContent()));
  assert.strictEqual(await dr.locator('a.btn', { hasText: 'Buka TikTok' }).getAttribute('href'), 'https://www.tiktok.com/');
  assert.ok(/TikTok (di draf|diminta)/.test(await page.locator('.item.posted', { hasText: 'Bagi tagihan tanpa ribet' }).textContent()));
  await dr.scrollIntoViewIfNeeded();
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await shot(page, 'tiktok-draf.png');
  await dr.locator('[data-act="tt-copy"]').click();
  await page.waitForFunction(() => /Caption tersalin/.test(document.querySelector('#toast').textContent));
  assert.ok(/Makan bareng, tagihan dibagi rata/.test(await page.evaluate(() => navigator.clipboard.readText())));
  await dr.locator('[data-act="tt-posted"]').click();
  await dr.locator('[data-act="tt-posted"]').click();
  await page.waitForSelector('.tt-draf-item[data-no="9"]', { state: 'detached' });
  const ttd = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/tiktok-antrean.json'].text));
  const e9 = ttd.find((e) => e.nomor === 9 && e.publish_id === 'v_inbox_demo_0009');
  assert.strictEqual(e9.status, 'tayang');
  assert.strictEqual(e9.selesai, '2026-12-03T10:00:00+07:00');
  assert.strictEqual(await page.evaluate(() => window.__studio.state.src.commits.slice(-1)[0].message), 'Studio: TikTok tayang #9');
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.locator('.item.posted').first().scrollIntoViewIfNeeded();
  await shot(page, 'jadwal-tayang.png');
  // batalkan acc butuh dua ketukan
  const nCommits = await page.evaluate(() => window.__studio.state.src.commits.length);
  await page.click('.item.sched[data-no="13"] [data-act="unacc"]');
  assert.strictEqual(await page.evaluate(() => window.__studio.state.src.commits.length), nCommits);
  await page.click('.item.sched[data-no="13"] [data-act="unacc"]');
  await page.waitForSelector('.item.sched[data-no="13"]', { state: 'detached' });
  text = await page.evaluate(() => window.__studio.state.src.files['produksi/POSTING.md'].text);
  assert.ok(/\| ⏳ \| *\| *\|$/.test(line(text, 13)));
  // modal video
  await page.click('.item.sched[data-no="12"] .thumb');
  await page.waitForFunction(() => { const v = document.querySelector('#modal video'); return v && v.readyState >= 1; });
  await page.click('#modalClose');

  await page.goto(BASE + '?demo=1&r=3#revisi');
  await page.waitForSelector('.item.rev-item[data-no="14"] .thumb img');
  assert.ok(/Teks pembuka terlalu cepat/.test(await page.locator('.item.rev-item[data-no="14"]').textContent()));
  assert.ok(/Menunggu sesi produksi berikutnya/.test(await page.locator('.item.rev-item[data-no="14"]').textContent()));
  await shot(page, 'revisi.png');

  // tautan lama (#terjadwal, #menunggu) tetap bekerja; #produksi ke tab baru
  await page.goto(BASE + '?demo=1&r=7#menunggu');
  await page.waitForSelector('#view-review:not([hidden]) .vcard');
  await page.goto(BASE + '?demo=1&r=8#produksi');
  await page.waitForSelector('#view-produksi:not([hidden]) .prod');
  await page.goto(BASE + '?demo=1&r=4#terjadwal');
  await page.waitForSelector('#view-jadwal:not([hidden]) .item.sched');

  // ukuran 360x780, 430x900, 390x844: semua tab
  for (const [w, hgt] of [[360, 780], [430, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: hgt });
    for (const t of ['review', 'produksi', 'jadwal', 'revisi', 'akun']) {
      await page.click(`.tab[data-tab="${t}"]`);
      await page.waitForTimeout(200);
      await layoutChecks(page, `${w}px/${t}`);
      if (w === 360) { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(150); await shot(page, `${t}-360.png`); }
    }
  }
  // panel TikTok pada 360
  await page.setViewportSize({ width: 360, height: 780 });
  await page.click('.tab[data-tab="jadwal"]');
  await page.click('.item.sched[data-no="13"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm');
  await page.waitForTimeout(400);
  const ov = await page.evaluate(() => ({ sw: document.querySelector('.sheet-body').scrollWidth, cw: document.querySelector('.sheet-body').clientWidth }));
  assert.ok(ov.sw <= ov.cw, 'panel TikTok melebar di 360');
  await shot(page, 'tiktok-panel-360.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet', { state: 'hidden' });

  // ===== Rencana berikutnya =====
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + '?demo=1&r=5#produksi');
  await page.waitForSelector('#planSection');
  await page.locator('#planSection').scrollIntoViewIfNeeded();
  await page.waitForSelector('#planSection .plan[data-plan="17"] .plan-thumb img');
  await page.waitForSelector('#planSection .plan[data-plan="18"] .plan-thumb img');
  const ps = await page.locator('#planSection').textContent();
  assert.ok(/Kalau tidak dinilai sampai sesi dimulai, rencana dipakai apa adanya\./.test(ps));
  assert.ok(/#17 · Sesi Jumat 01\.05/.test(ps), ps); // format "YYYY-MM-DD HH.MM"
  assert.ok(/#18 · Sesi Jumat 01\.05/.test(ps), ps); // format ISO +07:00
  assert.ok(/2 perlu dinilai/.test(ps));
  assert.ok(/Gaya: layar ponsel · Suara: Gadis \(wanita\)/.test(ps));
  // konsep bisa dibuka, alur adegan bisa dibuka
  assert.ok(await page.locator('.plan[data-plan="17"] .plan-concept.clamp').count() === 1);
  await page.click('.plan[data-plan="17"] .plan-concept');
  assert.ok(await page.locator('.plan[data-plan="17"] .plan-concept.clamp').count() === 0);
  await page.click('.plan[data-plan="17"] details summary');
  assert.ok(await page.locator('.plan[data-plan="17"] .scenes li').count() === 4);
  assert.ok(/Bagi rata di bawaulin/.test(await page.locator('.plan[data-plan="17"] .scenes').textContent()));
  await page.locator('#planSection').scrollIntoViewIfNeeded();
  await page.evaluate(() => { const el = document.querySelector('#planSection'); window.scrollBy(0, el.getBoundingClientRect().top - 70); });
  await shot(page, 'rencana.png');
  // perbesar gambar
  await page.click('.plan[data-plan="18"] .plan-thumb');
  await page.waitForSelector('#modal:not([hidden]) img');
  await page.click('#modalClose');
  // setujui #17
  await page.click('.plan[data-plan="17"] [data-act="plan-approve"]');
  await page.waitForSelector('.plan[data-plan="17"] [data-act="plan-undo"]');
  let plan = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/rencana.json'].text));
  assert.strictEqual(plan[0].status, 'disetujui');
  assert.strictEqual(plan[0].dinilai, '2026-12-03T10:00:00+07:00');
  assert.strictEqual(plan[0].pilihan_pemilik, null);
  assert.strictEqual(await page.evaluate(() => window.__studio.state.src.commits.slice(-1)[0].message), 'Studio: setujui rencana #17');
  assert.strictEqual(await page.locator('[data-count="produksi"]').textContent(), '1');
  // tolak #18 -> lembar bawah dengan pilihan wajib
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.click('.plan[data-plan="18"] [data-act="plan-reject"]');
  await page.waitForSelector('#planForm');
  const psub = page.locator('#planSubmit');
  assert.strictEqual(await psub.isDisabled(), true, 'tanpa pilihan -> mati');
  await page.click('#planForm .radio-row:has(input[value="ganti_ide"])');
  assert.strictEqual(await psub.isDisabled(), false, 'ganti ide boleh tanpa catatan');
  assert.strictEqual(await page.locator('#altField').isHidden(), true);
  // ganti konsep -> galeri alternatif, wajib pilih satu
  await page.click('#planForm .radio-row:has(input[value="ganti_konsep"])');
  await page.waitForSelector('#altField:not([hidden])');
  assert.strictEqual(await page.locator('#altField .alt-card').count(), 5);
  assert.strictEqual(await psub.isDisabled(), true, 'ganti konsep tanpa alternatif -> mati');
  assert.ok(/Pilih salah satu alternatif/.test(await page.locator('#planErr').textContent()));
  await page.waitForSelector('#altField .alt-card[data-alt="a1"] .alt-img img');
  await page.click('#altField .alt-card[data-alt="a3"]');
  assert.strictEqual(await psub.isDisabled(), false, 'alternatif dipilih, catatan opsional');
  await page.waitForSelector('#altDetail:not([hidden])');
  const det = await page.locator('#altDetail').textContent();
  assert.ok(/Kalender jatuh tempo/.test(det) && /kinetik tipografi/.test(det) && /bawaulin\.cash/.test(det), det);
  await page.$eval('.sheet-body', (b) => { b.scrollTop = document.querySelector('#altField').offsetTop - 60; });
  await page.waitForTimeout(300);
  await shot(page, 'rencana-alternatif.png');
  await psub.click();
  await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.waitForSelector('.plan[data-plan="18"] .alt-summary');
  assert.ok(/Diganti ke: Kalender jatuh tempo/.test(await page.locator('.plan[data-plan="18"] .alt-summary').textContent()));
  plan = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/rencana.json'].text));
  assert.strictEqual(plan[1].status, 'ditolak');
  assert.strictEqual(plan[1].pilihan_pemilik, 'ganti_konsep');
  assert.strictEqual(plan[1].alternatif_dipilih, 'a3');
  assert.strictEqual(plan[1].catatan_pemilik, '');
  assert.strictEqual(plan[1].dinilai, '2026-12-03T10:00:00+07:00');
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/produksi/rencana.json'), 'utf8'));
  assert.deepStrictEqual(plan[1].alternatif, fx[1].alternatif, 'alternatif tidak berubah');
  assert.strictEqual(plan[1].konsep, fx[1].konsep, 'kolom lain tidak berubah');
  assert.strictEqual(await page.evaluate(() => window.__studio.state.src.commits.slice(-1)[0].message), 'Studio: tolak rencana #18');
  // ubah pilihan: terisi ulang, lalu "Tidak ada yang cocok" -> catatan wajib
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.click('.plan[data-plan="18"] [data-act="plan-reject"]');
  await page.waitForSelector('#planForm');
  assert.strictEqual(await page.locator('#altField input[value="a3"]').isChecked(), true, 'pilihan sebelumnya terisi');
  await page.click('#altField .alt-none');
  assert.strictEqual(await psub.isDisabled(), true, 'tidak ada yang cocok tanpa catatan -> mati');
  assert.ok(/Tulis catatan/.test(await page.locator('#planErr').textContent()));
  await page.fill('#planNote', 'Pakai cerita kos-kosan | jangan restoran');
  assert.strictEqual(await psub.isDisabled(), false);
  await page.$eval('.sheet-body', (b) => { b.scrollTop = b.scrollHeight; });
  await page.waitForTimeout(300);
  await shot(page, 'rencana-tolak.png');
  await psub.click();
  await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.waitForFunction(() => !document.querySelector('.plan[data-plan="18"] .alt-summary') && /kos-kosan/.test(document.querySelector('.plan[data-plan="18"] .note-rev').textContent));
  plan = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/rencana.json'].text));
  assert.strictEqual(plan[1].alternatif_dipilih, null);
  assert.strictEqual(plan[1].catatan_pemilik, 'Pakai cerita kos-kosan / jangan restoran');
  assert.ok(/sudah dinilai/.test(await page.locator('#planSection .card-head').textContent()));
  // tampilkan lagi dengan alternatif untuk screenshot ringkasan
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.click('.plan[data-plan="18"] [data-act="plan-reject"]');
  await page.click('#altField .alt-card[data-alt="a2"]');
  await page.click('#planSubmit');
  await page.waitForSelector('.plan[data-plan="18"] .alt-summary');
  assert.strictEqual((await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/rencana.json'].text)))[1].alternatif_dipilih, 'a2');
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.evaluate(() => { const el = document.querySelector('.plan[data-plan="18"]'); window.scrollBy(0, el.getBoundingClientRect().top - 70); });
  await shot(page, 'rencana-dinilai.png');
  // batalkan penilaian #17 (dua ketukan)
  await page.click('.plan[data-plan="17"] [data-act="plan-undo"]');
  await page.click('.plan[data-plan="17"] [data-act="plan-undo"]');
  await page.waitForSelector('.plan[data-plan="17"] [data-act="plan-approve"]');
  plan = await page.evaluate(() => JSON.parse(window.__studio.state.src.files['produksi/rencana.json'].text));
  assert.strictEqual(plan[0].status, 'usulan');
  assert.strictEqual(plan[0].dinilai, null);
  // 360 px
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 8000 });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.waitForTimeout(200);
  await layoutChecks(page, '360px/rencana');
  await page.evaluate(() => { const el = document.querySelector('#planSection'); window.scrollBy(0, el.getBoundingClientRect().top - 70); });
  await shot(page, 'rencana-360.png');

  // keadaan kosong bila rencana.json tidak ada
  const p2 = await ctx.newPage();
  await p2.clock.setFixedTime(NOW);
  await p2.route('**/demo/produksi/rencana.json', (r) => r.fulfill({ status: 404, body: '' }));
  await p2.goto(BASE + '?demo=1&r=6#produksi');
  await p2.waitForSelector('#planSection .empty');
  assert.ok(/Rencana dibuat di akhir setiap sesi produksi\./.test(await p2.locator('#planSection').textContent()));
  await p2.close();

  await ctx.close();
  return errors.filter((e) => !/rencana\.json.*404|status of 404/.test(e));
}

async function tokenTests(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  const errors = [];
  watchConsole(page, errors);

  // tanpa token: tab Akun dengan formulir token
  await page.goto(BASE);
  await page.waitForSelector('#view-akun:not([hidden]) #tokenForm');
  assert.ok(/Belum terhubung/.test(await page.locator('#ttAccountCard').textContent()));
  assert.strictEqual(await page.locator('details.disclosure[open]').count(), 1, 'panduan token terbuka saat belum ada token');
  await shot(page, 'akun-tanpa-token.png');
  await page.click('.tab[data-tab="review"]');
  assert.ok(/Sambungkan GitHub dulu/.test(await page.locator('#view-review').textContent()));
  await page.click('#view-review [data-act="goto"][data-tab="akun"]');
  await page.waitForSelector('#view-akun:not([hidden]) #tokenForm');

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
        const fm = path.join(ROOT, 'demo', p);
        if (u.searchParams.get('ref') === 'main' && fs.existsSync(fm)) return route.fulfill({ status: 200, headers: cors, body: fs.readFileSync(fm) });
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
        // sesi otomatis mengubah berkas lebih dulu -> 409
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

  // token salah, lalu benar
  await page.fill('#tokenInput', 'github_pat_SALAH');
  await page.click('#tokenForm [type="submit"]');
  await page.waitForFunction(() => /Token tidak valid/.test(document.querySelector('#tokenMsg').textContent));
  await page.fill('#tokenInput', 'github_pat_TEST');
  await page.click('#tokenForm [type="submit"]');
  await page.waitForSelector('#view-review:not([hidden]) .vcard[data-no="15"] .media img');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('studio-bawaulin-token')), 'github_pat_TEST');

  // gambar rencana diambil lewat API (ref=main, raw)
  await page.click('.tab[data-tab="produksi"]');
  await page.waitForSelector('#planSection');
  await page.locator('#planSection').scrollIntoViewIfNeeded();
  await page.waitForSelector('#planSection .plan[data-plan="17"] .plan-thumb img');
  assert.ok(log.some((l) => /^GET produksi\/rencana\/17-bayar-patungan-qris\.jpg main/.test(l)), 'preview via API ref=main');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('.tab[data-tab="review"]');
  await page.waitForSelector('#view-review:not([hidden]) .vcard[data-no="15"]');

  // muat ulang pakai ETag -> 304
  await page.click('#btnRefresh');
  await page.waitForFunction(() => !document.querySelector('#btnRefresh').classList.contains('spin'));

  // acc #15 dengan konflik 409 lalu coba ulang
  await page.click('.vcard[data-no="15"] [data-act="acc"]');
  await page.waitForSelector('.vcard[data-no="15"] [data-act="tt-open"]');
  await page.waitForFunction(() => /disetujui/.test(document.querySelector('#toast').textContent));
  const final = files['produksi/POSTING.md'];
  assert.strictEqual(putCount, 2);
  assert.strictEqual(final.lastMessage, 'Studio: acc #15');
  assert.ok(/\| ✅ \|  \|  \|$/.test(line(final.text, 15)), line(final.text, 15));
  assert.ok(/instagram\.com\/p\/X12/.test(line(final.text, 12)), 'perubahan pihak lain tetap ada');

  // TikTok via API
  await page.click('.vcard[data-no="15"] [data-act="tt-open"]');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  await page.click('.radio-row:has(input[value="PUBLIC_TO_EVERYONE"])');
  await page.click('#ttSubmit');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  const ta = files['produksi/tiktok-antrean.json'];
  assert.strictEqual(ta.lastMessage, 'Studio: TikTok #15');
  const arr = JSON.parse(ta.text);
  assert.strictEqual(arr.length, 5);
  assert.strictEqual(arr[4].nomor, 15);
  assert.strictEqual(arr[4].privacy_level, 'PUBLIC_TO_EVERYONE');
  assert.strictEqual(arr[4].status, 'diminta');

  // revisi via API
  await page.click('.vcard[data-no="16"] [data-act="open-rev"]');
  await page.fill('.vcard[data-no="16"] textarea', 'Tambah logo di akhir');
  await page.click('.vcard[data-no="16"] [type="submit"]');
  await page.waitForSelector('.vcard[data-no="16"]', { state: 'detached' });
  assert.strictEqual(final.lastMessage, 'Studio: revisi #16');
  assert.ok(/\| ❌ \|  \| Tambah logo di akhir \|$/.test(line(final.text, 16)));
  assert.ok(log.some((l) => / "(sha\d|st1|tc1|ta1)"$/.test(l)), 'GET bersyarat dengan If-None-Match dikirim');

  // keluar (dua ketukan)
  await page.click('.tab[data-tab="akun"]');
  await page.click('[data-act="logout"]');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('studio-bawaulin-token')), 'github_pat_TEST');
  await page.click('[data-act="logout"]');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('studio-bawaulin-token')), null);
  await page.waitForSelector('#tokenForm');
  assert.ok(/Belum terhubung/.test(await page.locator('#ttAccountCard').textContent()));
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
