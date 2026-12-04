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

const lastCommit = (page) => page.evaluate(() => window.__studio.state.src.commits.slice(-1)[0].message);
const fileText = (page, p) => page.evaluate((x) => window.__studio.state.src.files[x].text, p);
const toastGone = (page) => page.evaluate(() => { const t = document.querySelector('#toast'); t.hidden = true; });

async function headingOrder(page, label) {
  const lv = await page.$$eval('#main .view:not([hidden]) h1, #main .view:not([hidden]) h2, #main .view:not([hidden]) h3', (hs) => hs.filter((h) => h.offsetParent !== null).map((h) => +h.tagName[1]));
  for (let i = 1; i < lv.length; i++) assert.ok(lv[i] - lv[i - 1] <= 1, `${label}: heading melompat ${lv[i - 1]}→${lv[i]}`);
}

async function demoTests(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  const errors = [];
  watchConsole(page, errors);
  await page.goto(BASE + '?demo=1');
  await page.waitForSelector('.vcard[data-no="15"] .vposter img');
  assert.strictEqual(await page.locator('#demoBadge').isVisible(), true);
  assert.strictEqual(await page.locator('[data-count="review"]').textContent(), '2');
  assert.strictEqual(await page.locator('[data-count="produksi"]').textContent(), '2');

  // Keputusan hari ini: 2 rencana (tenggat sesi Jumat 01.05) + 2 video (tenggat slot besok)
  const posts = await page.$$eval('.decide .post', (ps) => ps.map((p) => p.textContent.replace(/\s+/g, ' ').trim()));
  assert.strictEqual(posts.length, 5, posts.join('|'));
  // draf TikTok yang bisa diposting sekarang tampil paling atas (R1)
  assert.ok(/TikTok #9/.test(posts[0]) && /Sekarang/.test(posts[0]), 'draf TikTok di atas: ' + posts[0]);
  assert.ok(/Rencana #17/.test(posts[1]) && /01\.05/.test(posts[1]) && /15 jam lagi/.test(posts[1]), posts[1]);
  assert.ok(/#15 Mulai trip pertama/.test(posts[3]) && /11\.22/.test(posts[3]) && /Besok\s*·\s*25 jam lagi/.test(posts[3]), posts[3]);
  // tiket slot: hari ini 11.22 (#12 + TikTok #12) dan 19.22 (#13)
  const tickets = await page.$$eval('.ticket', (ts) => ts.map((t) => t.textContent.replace(/\s+/g, ' ')));
  assert.ok(/11\.22/.test(tickets[0]) && /Liburan tetap hemat/.test(tickets[0]) && /TikTok #12/.test(tickets[0]), tickets[0]);
  assert.ok(/19\.22/.test(tickets[1]) && /Kas bareng teman kos/.test(tickets[1]), tickets[1]);
  assert.strictEqual(await page.locator('.stat-tile').count(), 0, 'tanpa stat tile');
  await headingOrder(page, 'review');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'review.png');
  // ketuk keputusan video -> loncat ke kartu
  // baris ke-4 dilipat; Acc video pertama terlihat tanpa gulir
  assert.strictEqual(await page.locator('#decideList li[hidden]').count(), 2);
  const accBottom = await page.$eval('.vcard[data-no="15"] [data-act="acc"]', (e) => e.getBoundingClientRect().bottom);
  assert.ok(accBottom <= await page.$eval('.tabbar', (e) => e.getBoundingClientRect().top), 'Acc pertama di atas lipatan');
  await page.click('[data-act="decide-more"]');
  assert.strictEqual(await page.locator('#decideList li[hidden]').count(), 0);
  await page.click('.decide .post[data-target="v-16"]');
  await page.waitForTimeout(600);
  const top16 = await page.$eval('#v-16', (e) => e.getBoundingClientRect().top);
  assert.ok(top16 >= 0 && top16 < 400, 'loncat ke kartu #16: ' + top16);
  await shot(page, 'review-kartu.png');

  // caption & video (subtitle tidak dobel: track default=false)
  await page.click('.vcard[data-no="15"] details[data-caption] summary');
  await page.waitForFunction(() => /bawaulin\.cash/.test(document.querySelector('.vcard[data-no="15"] .caption-text').textContent));
  const vidReqs = [];
  page.on('request', (r) => { if (r.url().endsWith('.mp4')) vidReqs.push(r.url()); });
  await page.click('.vcard[data-no="15"] .vposter');
  await page.waitForFunction(() => { const v = document.querySelector('#modal video'); return v && v.readyState >= 1; });
  assert.strictEqual(vidReqs.length, 1, 'hanya video yang diketuk yang dimuat');
  assert.strictEqual(await page.$eval('#modal video track', (t) => t.default), false, 'subtitle tidak tampil bawaan');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#modal', { state: 'hidden' });
  assert.ok(await page.evaluate(() => document.activeElement.matches('.vcard[data-no="15"] .vposter')), 'fokus kembali ke poster');

  // revisi #16: wajib catatan, draf catatan bertahan, Urungkan di toast
  await page.click('.vcard[data-no="16"] [data-act="open-rev"]');
  const submit = page.locator('.vcard[data-no="16"] .rev-form [type="submit"]');
  assert.strictEqual(await submit.isDisabled(), true);
  await page.fill('.vcard[data-no="16"] textarea', 'Musik terlalu keras | kecilkan\nsedikit');
  assert.strictEqual(await submit.isDisabled(), false);
  assert.ok(/kecilkan/.test(await page.evaluate(() => localStorage.getItem('studio-bawaulin-revdraft'))), 'draf catatan tersimpan');
  await page.click('.tab[data-tab="jadwal"]');
  await page.click('.tab[data-tab="review"]');
  assert.ok(/kecilkan/.test(await page.inputValue('.vcard[data-no="16"] textarea')), 'draf kembali setelah pindah tab');
  await page.locator('.vcard[data-no="16"]').scrollIntoViewIfNeeded();
  await shot(page, 'revisi-form.png');
  await submit.click();
  await page.waitForSelector('.vcard[data-no="16"]', { state: 'detached' });
  await page.waitForSelector('#toast .toast-act');
  assert.ok(/Revisi #16 dikirim\. Editor mulai paling lambat pukul \d\d\.07 WIB\./.test(await page.locator('#toast').textContent()), 'teks revisi memakai jadwal Penjaga');
  assert.ok(!/sesi produksi/.test(await page.locator('#toast').textContent()));
  let text = await fileText(page, 'produksi/POSTING.md');
  assert.strictEqual(line(text, 16), '| 16 | Undang teman lewat tautan | [mp4](https://github.com/bobypn01-star/bawaulin-konten/blob/hasil/2026-12-03/16-undang-teman.mp4) | [caption](caption/16-undang-teman.md) | ❌ |  | Musik terlalu keras / kecilkan sedikit |');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('studio-bawaulin-revdraft')), '{}');
  await page.click('#toast .toast-act');
  await page.waitForSelector('.vcard[data-no="16"] [data-act="acc"]');
  assert.strictEqual(await lastCommit(page), 'Studio: batal revisi #16');
  assert.ok(/\| ⏳ \|  \|  \|$/.test(line(await fileText(page, 'produksi/POSTING.md'), 16)));
  // kirim lagi untuk alur selanjutnya
  await page.click('.vcard[data-no="16"] [data-act="open-rev"]');
  await page.fill('.vcard[data-no="16"] textarea', 'Musik terlalu keras');
  await page.click('.vcard[data-no="16"] .rev-form [type="submit"]');
  await page.waitForSelector('.vcard[data-no="16"]', { state: 'detached' });

  // acc #15 -> kartu menyebut slot, toast punya Urungkan dan tidak menutupi tab bar
  await toastGone(page);
  await page.click('.vcard[data-no="15"] [data-act="acc"]');
  await page.waitForSelector('.vcard[data-no="15"].card-acc');
  const accCard = await page.locator('.vcard[data-no="15"]').textContent();
  assert.ok(/Tayang di Instagram besok 11\.22 WIB/.test(accCard), accCard);
  assert.ok(/Kirim juga ke TikTok/.test(accCard));
  await page.waitForSelector('#toast .toast-act');
  assert.ok(/di-acc\. Tayang di Instagram besok 11\.22 WIB/.test(await page.locator('#toast').textContent()));
  const tb = await page.$eval('#toast', (t) => t.getBoundingClientRect().bottom);
  const tabTop = await page.$eval('.tabbar', (t) => t.getBoundingClientRect().top);
  assert.ok(tb <= tabTop, 'toast di atas tab bar');
  await page.click('#toast .toast-act');
  await page.waitForSelector('.vcard[data-no="15"] [data-act="acc"]');
  assert.strictEqual(await lastCommit(page), 'Studio: batal acc #15');
  await page.click('.vcard[data-no="15"] [data-act="acc"]');
  await page.waitForSelector('.vcard[data-no="15"] [data-act="tt-open"]');
  assert.strictEqual(await page.locator('[data-count="review"]').isVisible(), false);
  text = await fileText(page, 'produksi/POSTING.md');
  assert.strictEqual(line(text, 15), '| 15 | Mulai trip pertama | [mp4](https://github.com/bobypn01-star/bawaulin-konten/blob/hasil/2026-12-03/15-mulai-trip-pertama.mp4) | [caption](caption/15-mulai-trip-pertama.md) | ✅ |  |  |');
  const commits = await page.evaluate(() => window.__studio.state.src.commits.map((c) => c.message));
  assert.deepStrictEqual(commits, ['Studio: revisi #16', 'Studio: batal revisi #16', 'Studio: revisi #16', 'Studio: acc #15', 'Studio: batal acc #15', 'Studio: acc #15']);
  const orig = fs.readFileSync(path.join(ROOT, 'demo/produksi/POSTING.md'), 'utf8').split('\n');
  const nowLines = text.split('\n');
  assert.strictEqual(orig.length, nowLines.length);
  assert.strictEqual(orig.map((l, i) => (l === nowLines[i] ? null : i)).filter((x) => x != null).length, 2);
  await page.locator('.vcard[data-no="15"]').scrollIntoViewIfNeeded();
  await toastGone(page);
  await shot(page, 'review-acc.png');

  // ===== Panel TikTok mode draf (aplikasi belum teraudit) =====
  await page.click('.vcard[data-no="15"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm[data-mode="draf"]');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  assert.ok(await page.evaluate(() => document.querySelector('#sheet').contains(document.activeElement)), 'fokus pindah ke sheet');
  for (let i = 0; i < 14; i++) await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => document.querySelector('#sheet').contains(document.activeElement)), 'fokus terkunci di sheet');
  const accTxt = await page.locator('.tt-account').textContent();
  assert.ok(/bawaulin \(demo\)/.test(accTxt) && /@bawaulin\.cash/.test(accTxt));
  const cap = await page.inputValue('#ttCaption');
  assert.ok(cap.startsWith('Mau jalan-jalan bareng teman?'), cap);
  assert.strictEqual(await page.locator('#ttForm input[name="privacy"], #ttForm input[name="komentar"], #ttForm input[name="komersial"]').count(), 0, 'mode draf tanpa pilihan yang diabaikan TikTok');
  assert.ok(/siapa yang boleh melihat/.test(await page.locator('#ttDraftNote').textContent()));
  assert.strictEqual((await page.locator('#ttSubmit').textContent()).trim(), 'Kirim ke draf TikTok');
  assert.strictEqual(await page.locator('#ttSubmit').isDisabled(), false);
  await page.fill('#ttCaption', 'x'.repeat(2201));
  assert.strictEqual(await page.locator('#ttSubmit').isDisabled(), true);
  assert.ok(/kurangi 1 karakter/.test(await page.locator('#ttHint').textContent()), 'alasan tombol mati terlihat');
  await page.fill('#ttCaption', 'Caption TikTok #15 ✨');
  await page.waitForTimeout(300);
  await shot(page, 'tiktok-panel.png');
  await page.click('#ttSubmit');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  let tt = JSON.parse(await fileText(page, 'produksi/tiktok-antrean.json'));
  const e15 = tt[tt.length - 1];
  assert.deepStrictEqual({ ...e15, diminta: undefined }, {
    nomor: 15, judul: 'Mulai trip pertama', caption: 'Caption TikTok #15 ✨', privacy_level: 'SELF_ONLY',
    izinkan_komentar: false, izinkan_duet: false, izinkan_stitch: false, brand_organic: false, branded_content: false,
    status: 'diminta', diminta: undefined, selesai: null, publish_id: null, pesan: ''
  });
  assert.strictEqual(e15.diminta, '2026-12-03T10:00:00+07:00');
  assert.strictEqual(await lastCommit(page), 'Studio: TikTok #15');
  // #12 diminta lebih dulu -> 11.22; #15 -> 19.22 hari ini
  await page.waitForFunction(() => /Ke draf TikTok hari ini 19\.22 WIB/.test(document.querySelector('.vcard[data-no="15"] .tt-line').textContent));
  assert.ok(/Masuk draf TikTok hari ini 19\.22 WIB/.test(await page.locator('#toast').textContent()));
  // batalkan TikTok (dua ketukan)
  await page.click('.vcard[data-no="15"] [data-act="tt-cancel"]');
  assert.ok(/batalkan TikTok/.test(await page.locator('.vcard[data-no="15"] [data-act="tt-cancel"]').textContent()));
  await page.click('.vcard[data-no="15"] [data-act="tt-cancel"]');
  await page.waitForSelector('.vcard[data-no="15"] [data-act="tt-open"]');
  tt = JSON.parse(await fileText(page, 'produksi/tiktok-antrean.json'));
  assert.strictEqual(tt[tt.length - 1].status, 'dibatalkan');
  assert.strictEqual(tt.length, 5);

  // akun dari sheet
  await page.click('.vcard[data-no="15"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm');
  await page.click('[data-act="tt-account"]');
  await page.waitForSelector('#view-akun:not([hidden]) #ttAccountCard');
  assert.strictEqual(await page.locator('#sheet').isHidden(), true);
  const acc = await page.locator('#ttAccountCard').textContent();
  assert.ok(/Terhubung/.test(acc) && /@bawaulin\.cash/.test(acc) && /Mode draf/.test(acc), acc);
  assert.ok(!/Composio/.test(await page.locator('#ttAccountCard > p').allTextContents().then((a) => a.join(' '))), 'jargon disembunyikan di detail');
  assert.strictEqual(await page.getAttribute('#ttConnect', 'href'), 'https://dashboard.composio.dev/~/org/connect/apps/tiktok');
  await page.evaluate(() => window.scrollTo(0, 0));
  await toastGone(page);
  await page.waitForTimeout(300);
  await shot(page, 'akun.png');

  // ===== Jadwal =====
  await page.goto(BASE + '?demo=1&r=2#jadwal');
  await page.waitForSelector('.item.sched[data-no="12"] .thumb img');
  assert.ok(/11\.22\s*Hari ini/.test(await page.locator('.item.sched[data-no="12"] .slot-stamp').textContent()));
  assert.ok(/19\.22\s*Hari ini/.test(await page.locator('.item.sched[data-no="13"] .slot-stamp').textContent()));
  assert.ok(/Ke draf TikTok hari ini 11\.22 WIB/.test(await page.locator('.item.sched[data-no="12"] .tt-line').textContent()));
  // #12 sudah tampil di Antrean Instagram -> tidak diulang di bagian TikTok (F5)
  assert.strictEqual(await page.locator('.tt-item[data-no="12"]').count(), 0);
  assert.ok(/1 permintaan TikTok lain tampil di Antrean Instagram/.test(await page.locator('#view-jadwal').textContent()));
  assert.ok(!/Semua orang/.test(await page.locator('.item.sched[data-no="12"]').textContent()), 'privasi tidak ditampilkan di mode draf');
  assert.ok(/ditonton \(7 hari\)/.test(await page.locator('#view-jadwal').textContent()), 'bukan "views"');
  await headingOrder(page, 'jadwal');
  await shot(page, 'jadwal.png');
  // Sudah tayang: aksi TikTok (F1)
  assert.strictEqual(await page.locator('.item.posted[data-no="10"] [data-act="tt-open"]').count(), 1, 'gagal -> Coba lagi');
  assert.ok(/Batas posting harian/.test(await page.locator('.item.posted[data-no="10"]').textContent()));
  assert.ok(/Tayang di TikTok/.test(await page.locator('.item.posted[data-no="11"]').textContent()));
  assert.strictEqual(await page.locator('#postedMore').count(), 1, 'tayang lama dilipat');
  assert.strictEqual(await page.locator('#postedMore .item.posted[data-no="9"]').count(), 1);
  assert.strictEqual(await page.getAttribute('.item.posted[data-no="11"] .ig-link', 'href'), 'https://www.instagram.com/p/DEMO0011/');
  // coba lagi dari Sudah tayang -> entri baru di akhir antrean
  await page.click('.item.posted[data-no="10"] [data-act="tt-open"]');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  await page.click('#ttSubmit');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.waitForFunction(() => /Ke draf TikTok hari ini 19\.22/.test(document.querySelector('.item.posted[data-no="10"] .tt-line').textContent));
  let ttl = JSON.parse(await fileText(page, 'produksi/tiktok-antrean.json'));
  assert.strictEqual(ttl[ttl.length - 1].nomor, 10);
  assert.strictEqual(ttl.filter((e) => e.nomor === 10 && e.status === 'gagal').length, 1, 'entri gagal lama tetap tercatat');
  const order = await page.$$eval('.tt-item .slot-stamp b', (els) => els.map((e) => e.textContent.trim()));
  assert.deepStrictEqual(order, ['19.22'], 'hanya #10 (tidak ada di antrean IG)');
  assert.ok(/Diminta hari ini 10\.00 WIB/.test(await page.locator('.tt-item[data-no="10"]').textContent()), 'tanggal relatif huruf kecil');
  // gagal karena batas harian HARI INI -> "Coba lagi besok" nonaktif (F3)
  await page.evaluate(() => {
    const st = window.__studio.state;
    st.tt.list.push({ nomor: 11, judul: 'Siapa yang belum bayar?', status: 'gagal', diminta: '2026-12-03T08:00:00+07:00', selesai: '2026-12-03T09:00:00+07:00', pesan: 'spam_risk_too_many_posts: batas' });
    window.__studio.render();
  });
  const lim = page.locator('.item.posted[data-no="11"] .tt-line button');
  assert.strictEqual((await lim.textContent()).trim(), 'Coba lagi besok');
  assert.strictEqual(await lim.isDisabled(), true);
  await page.evaluate(() => { const st = window.__studio.state; st.tt.list.pop(); window.__studio.render(); });
  await toastGone(page);
  await page.locator('#ttDrafts').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -70));
  await shot(page, 'jadwal-tiktok.png');
  // draf: salin caption, buka TikTok, sudah saya posting
  const dr = page.locator('.tt-box.is-draf[data-no="9"]');
  assert.strictEqual(await dr.locator('a[data-tt-app]').getAttribute('href'), 'https://www.tiktok.com/@bawaulin.cash');
  // Android: intent ke aplikasi TikTok dengan cadangan web
  const intentHref = await page.evaluate(() => { const o = navigator.userAgent; Object.defineProperty(navigator, 'userAgent', { value: o + ' Android', configurable: true }); const u = window.__studio.tiktokAppUrl(); Object.defineProperty(navigator, 'userAgent', { value: o, configurable: true }); return u; });
  assert.strictEqual(intentHref, 'intent://www.tiktok.com/@bawaulin.cash#Intent;scheme=https;package=com.zhiliaoapp.musically;S.browser_fallback_url=https%3A%2F%2Fwww.tiktok.com%2F%40bawaulin.cash;end');
  await dr.locator('[data-act="tt-copy"]').click();
  await page.waitForFunction(() => /Caption #9 tersalin/.test(document.querySelector('#toast').textContent));
  assert.ok(/Makan bareng, tagihan dibagi rata/.test(await page.evaluate(() => navigator.clipboard.readText())));
  // Publisher "Menunggu kamu" harus ikut selesai saat CEO menandai TikTok tayang
  await page.evaluate(() => { const fs = window.__studio.state.src.files; fs['kantor/status.json'] = { sha: 'ks1', text: JSON.stringify({ diperbarui: '2026-12-03T09:00:00+07:00', karyawan: [{ id: 'publisher-lama', peran: 'Publisher Sosmed', sesi: 's', tugas: 'Posting', tahap: 'Posting draf TikTok', progres: 0, mulai: '2026-12-03T09:00:00+07:00', status: 'menunggu-ceo' }] }) }; });
  await dr.locator('[data-act="tt-posted"]').click();
  await dr.locator('[data-act="tt-posted"]').click();
  await page.waitForSelector('.tt-box.is-draf[data-no="9"]', { state: 'detached' });
  await page.waitForFunction(() => /siaga|Posting draf TikTok #/i.test(window.__studio.state.src.files['kantor/status.json'].text) && JSON.parse(window.__studio.state.src.files['kantor/status.json'].text).karyawan[0].diperbarui);
  {
    const pub = JSON.parse(await fileText(page, 'kantor/status.json')).karyawan[0];
    const sisaDraf = JSON.parse(await fileText(page, 'produksi/tiktok-antrean.json')).filter((e) => e.status === 'draf').length;
    if (sisaDraf) assert.ok(/Posting draf TikTok #/.test(pub.tahap) && pub.status === 'menunggu-ceo', 'publisher: sisa draf disebut');
    else assert.strictEqual(pub.status, 'istirahat', 'publisher kembali siaga');
  }
  const e9 = JSON.parse(await fileText(page, 'produksi/tiktok-antrean.json')).find((e) => e.nomor === 9 && e.publish_id === 'v_inbox_demo_0009');
  assert.strictEqual(e9.status, 'tayang');
  assert.strictEqual(e9.selesai, '2026-12-03T10:00:00+07:00');
  assert.ok(['Studio: TikTok tayang #9', 'Studio: Publisher siaga setelah TikTok tayang'].includes(await lastCommit(page)));
  await toastGone(page);
  await page.locator('.item.posted').first().scrollIntoViewIfNeeded();
  await shot(page, 'jadwal-tayang.png');
  // batalkan acc butuh dua ketukan
  const nCommits = await page.evaluate(() => window.__studio.state.src.commits.length);
  await page.click('.item.sched[data-no="13"] [data-act="unacc"]');
  assert.strictEqual(await page.evaluate(() => window.__studio.state.src.commits.length), nCommits);
  await page.click('.item.sched[data-no="13"] [data-act="unacc"]');
  await page.waitForSelector('.item.sched[data-no="13"]', { state: 'detached' });
  assert.ok(/\| ⏳ \| *\| *\|$/.test(line(await fileText(page, 'produksi/POSTING.md'), 13)));
  // modal video: fokus pindah, terkunci, dan kembali ke thumbnail
  await page.focus('.item.sched[data-no="12"] .thumb');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const v = document.querySelector('#modal video'); return v && v.readyState >= 1; });
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'modalClose');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#modal', { state: 'hidden' });
  assert.ok(await page.evaluate(() => document.activeElement.matches('.item.sched[data-no="12"] .thumb')), 'fokus kembali ke pemicu');

  // ===== Revisi: ubah catatan & batalkan =====
  await page.goto(BASE + '?demo=1&r=3#revisi');
  await page.waitForSelector('.item.rev-item[data-no="14"] .thumb img');
  assert.ok(/Teks pembuka terlalu cepat/.test(await page.locator('.item.rev-item[data-no="14"]').textContent()));
  await headingOrder(page, 'revisi');
  await shot(page, 'revisi.png');
  await page.click('.item.rev-item[data-no="14"] [data-act="edit-rev"]');
  assert.ok(/Teks pembuka/.test(await page.inputValue('#rev-14')));
  await page.fill('#rev-14', 'Teks pembuka tambah 1 detik');
  await page.click('.item.rev-item[data-no="14"] .rev-form [type="submit"]');
  await page.waitForFunction(() => /tambah 1 detik/.test(document.querySelector('.item.rev-item[data-no="14"] .note-rev').textContent));
  assert.strictEqual(await lastCommit(page), 'Studio: revisi #14');
  assert.ok(/\| ❌ \|  \| Teks pembuka tambah 1 detik \|$/.test(line(await fileText(page, 'produksi/POSTING.md'), 14)));
  await page.click('.item.rev-item[data-no="14"] [data-act="unrev"]');
  await page.click('.item.rev-item[data-no="14"] [data-act="unrev"]');
  await page.waitForSelector('.item.rev-item[data-no="14"]', { state: 'detached' });
  assert.strictEqual(await lastCommit(page), 'Studio: batal revisi #14');
  assert.ok(/\| ⏳ \|  \|  \|$/.test(line(await fileText(page, 'produksi/POSTING.md'), 14)));

  // tautan lama tetap bekerja
  await page.goto(BASE + '?demo=1&r=7#menunggu');
  await page.waitForSelector('#view-review:not([hidden]) .vcard');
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
  await page.click('.tab[data-tab="jadwal"]');
  await page.click('.item.sched[data-no="13"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm');
  await page.waitForTimeout(400);
  const ov = await page.evaluate(() => ({ sw: document.querySelector('.sheet-body').scrollWidth, cw: document.querySelector('.sheet-body').clientWidth }));
  assert.ok(ov.sw <= ov.cw, 'panel TikTok melebar di 360');
  await shot(page, 'tiktok-panel-360.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet', { state: 'hidden' });

  // ===== Rencana =====
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + '?demo=1&r=5#produksi');
  await page.waitForSelector('#planSection .plan[data-plan="17"] .plan-thumb img');
  await page.waitForSelector('#planSection .plan[data-plan="18"] .plan-thumb img');
  // rencana tampil sebelum status produksi (F4)
  assert.ok(await page.evaluate(() => document.querySelector('#planSection').compareDocumentPosition(document.querySelector('.prod-line')) & Node.DOCUMENT_POSITION_FOLLOWING));
  const ps = await page.locator('#planSection').textContent();
  assert.ok(/Nilai sebelum besok 01\.05 WIB · 15 jam lagi/.test(ps), ps);
  assert.ok(/2 perlu dinilai/.test(ps) && /Gaya: layar ponsel/.test(ps) && /Suara: Gadis \(wanita\)/.test(ps));
  assert.ok(/Pilih konsep lain \(5\)/.test(ps));
  const prodTxt = await page.locator('#view-produksi').textContent();
  assert.ok(/#17\s*Bayar patungan pakai QRIS/.test(prodTxt) && /\+3 ide lagi/.test(prodTxt) && /Fitur ekspor PDF/.test(prodTxt), 'antrean berjudul');
  await headingOrder(page, 'produksi');
  await shot(page, 'produksi.png');
  // baca selengkapnya, alur adegan
  await page.click('.plan[data-plan="17"] [data-act="plan-more"]');
  assert.strictEqual(await page.locator('.plan[data-plan="17"] .plan-concept.clamp').count(), 0);
  assert.strictEqual(await page.getAttribute('.plan[data-plan="17"] [data-act="plan-more"]', 'aria-expanded'), 'true');
  await page.click('.plan[data-plan="17"] details summary');
  assert.strictEqual(await page.locator('.plan[data-plan="17"] .scenes li').count(), 4);
  await page.evaluate(() => { const el = document.querySelector('.plan[data-plan="17"]'); window.scrollBy(0, el.getBoundingClientRect().top - 70); });
  await shot(page, 'rencana.png');
  await page.click('.plan[data-plan="18"] .plan-thumb');
  await page.waitForSelector('#modal:not([hidden]) img');
  await page.click('#modalClose');
  // setujui #17 + urungkan
  // #17: 9 alternatif teks, dikelompokkan per jalur; kelompok pertama terbuka, sisanya terlipat
  await page.click('.plan[data-plan="17"] [data-act="plan-alt"]');
  await page.waitForSelector('#planForm[data-mode="ganti_konsep"]');
  assert.deepStrictEqual(await page.$$eval('#planForm .alt-group > summary > span:first-child', (e) => e.map((x) => x.textContent)), ['Lemo-Opuscar', 'Remotion', 'HyperFrames']);
  assert.deepStrictEqual(await page.$$eval('#planForm .alt-group', (e) => e.map((x) => x.open)), [true, false, false]);
  assert.strictEqual(await page.locator('#planForm .alt-card').count(), 9);
  assert.strictEqual(await page.locator('#planForm .alt-thumb').count(), 2, 'hanya alternatif berpreview punya thumbnail');
  assert.strictEqual(await page.locator('#planForm .alt-sample').count(), 2);
  assert.ok(/Contoh gaya — bukan video final/.test(await page.locator('.alt-card[data-alt="a1"]').textContent()));
  await page.waitForSelector('#planForm .alt-item:has([data-alt="a1"]) .alt-thumb img');
  await page.click('#planForm .alt-item:has([data-alt="a1"]) .alt-thumb');
  await page.waitForSelector('#modal:not([hidden]) img');
  await page.click('#modalClose');
  // gambar gagal dimuat (a4, kelompok Remotion): thumbnail & keterangan disembunyikan tanpa ruang kosong
  await page.click('#planForm .alt-group:nth-of-type(2) > summary');
  await page.waitForSelector('#planForm .alt-item.no-thumb:has([data-alt="a4"])');
  assert.strictEqual(await page.locator('#planForm .alt-item:has([data-alt="a4"]) .alt-thumb').isVisible(), false);
  assert.strictEqual(await page.locator('#planForm .alt-item:has([data-alt="a4"]) .alt-sample').isVisible(), false);
  await page.click('#planForm .alt-group:nth-of-type(2) > summary');
  assert.ok(/Gaya: Impasto Oil Painting/.test(await page.locator('.alt-card[data-alt="a1"]').textContent()));
  await page.click('.alt-item:has([data-alt="a1"]) .alt-uji > summary');
  assert.ok(/Suara: Gadis/.test(await page.locator('.alt-item:has([data-alt="a1"]) .alt-uji').textContent()));
  const small = await page.$$eval('#planForm .alt-group > summary, #planForm .alt-card', (b) => b.filter((x) => x.getBoundingClientRect().height > 0 && x.getBoundingClientRect().height < 43.5).length);
  assert.strictEqual(small, 0, 'target sentuh >= 44 px');
  await page.click('#planForm .alt-group:nth-of-type(3) > summary');
  await page.click('#planForm .alt-card[data-alt="a8"]');
  assert.strictEqual((await page.locator('#planSubmit').textContent()).trim(), 'Pakai Pilihan 8');
  await page.click('.alt-item:has([data-alt="a8"]) .alt-uji > summary');
  assert.ok(/Layar QRIS/.test(await page.locator('.alt-item:has([data-alt="a8"]) .alt-uji').textContent()));
  await shot(page, 'rencana-kelompok.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.click('.plan[data-plan="17"] [data-act="plan-approve"]');
  await page.waitForSelector('.plan[data-plan="17"] [data-act="plan-undo"]');
  let plan = JSON.parse(await fileText(page, 'produksi/rencana.json'));
  assert.strictEqual(plan[0].status, 'disetujui');
  assert.strictEqual(plan[0].dinilai, '2026-12-03T10:00:00+07:00');
  assert.strictEqual(await lastCommit(page), 'Studio: setujui rencana #17');
  assert.strictEqual(await page.locator('[data-count="produksi"]').textContent(), '1');
  await page.click('#toast .toast-act');
  await page.waitForSelector('.plan[data-plan="17"] [data-act="plan-approve"]');
  assert.strictEqual(JSON.parse(await fileText(page, 'produksi/rencana.json'))[0].status, 'usulan');
  await page.click('.plan[data-plan="17"] [data-act="plan-approve"]');
  await page.waitForSelector('.plan[data-plan="17"] [data-act="plan-undo"]');
  // #18 -> konsep lain (positif, oranye)
  await toastGone(page);
  await page.click('.plan[data-plan="18"] [data-act="plan-alt"]');
  await page.waitForSelector('#planForm[data-mode="ganti_konsep"]');
  const psub = page.locator('#planSubmit');
  assert.strictEqual(await page.locator('#planForm .alt-card').count(), 5);
  assert.ok(/Pilihan 1/.test(await page.locator('#planForm .alt-card').first().textContent()), 'nama pilihan ramah');
  assert.strictEqual(await psub.isDisabled(), true);
  assert.ok(/Pilih satu konsep/.test(await page.locator('#planHint').textContent()));
  assert.strictEqual(await page.locator('#planErr').textContent(), '', 'tidak ada galat sebelum mencoba kirim');
  await page.waitForSelector('#planForm .alt-item:has([data-alt="a1"]) .alt-thumb img');
  await page.click('#planForm .alt-card[data-alt="a3"]');
  assert.strictEqual(await psub.isDisabled(), false);
  assert.strictEqual((await psub.textContent()).trim(), 'Pakai Pilihan 3');
  const det = await page.locator('#planForm .alt-card[data-alt="a3"]').textContent();
  assert.ok(/Kalender jatuh tempo/.test(det) && /Kalender jatuh tempo/.test(det), det);
  assert.strictEqual(await page.locator('#planForm details.alt-group').count(), 1, 'rencana lama: jalur campuran → satu kelompok Lainnya');
  await shot(page, 'rencana-alternatif.png');
  await psub.click();
  await page.waitForSelector('#sheet', { state: 'hidden' });
  // kartu menampilkan konsep yang akan diproduksi (F1); konsep awal dilipat
  await page.waitForFunction(() => /Kalender jatuh tempo/.test((document.querySelector('.plan[data-plan="18"] h3') || {}).textContent));
  assert.ok(/Pilihan 3/.test(await page.locator('.plan[data-plan="18"] .meta').textContent()));
  assert.ok(/kinetik tipografi/.test(await page.locator('.plan[data-plan="18"] .plan-style').first().textContent()));
  assert.strictEqual(await page.locator('.plan[data-plan="18"] details.plan-orig').count(), 1);
  assert.ok(/Kamu ganti hari ini 10\.00 WIB/.test(await page.locator('.plan[data-plan="18"] .plan-judged').textContent()));
  plan = JSON.parse(await fileText(page, 'produksi/rencana.json'));
  assert.strictEqual(plan[1].status, 'ditolak');
  assert.strictEqual(plan[1].pilihan_pemilik, 'ganti_konsep');
  assert.strictEqual(plan[1].alternatif_dipilih, 'a3');
  assert.strictEqual(plan[1].catatan_pemilik, '');
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/produksi/rencana.json'), 'utf8'));
  assert.deepStrictEqual(plan[1].alternatif, fx[1].alternatif, 'alternatif tidak berubah');
  assert.strictEqual(plan[1].konsep, fx[1].konsep, 'kolom lain tidak berubah');
  assert.strictEqual(await lastCommit(page), 'Studio: tolak rencana #18');
  // ubah pilihan: terisi ulang, lalu "Tidak ada yang cocok" -> catatan wajib
  await toastGone(page);
  await page.click('.plan[data-plan="18"] [data-act="plan-alt"]');
  await page.waitForSelector('#planForm');
  assert.strictEqual(await page.locator('#planForm input[value="a3"]').isChecked(), true);
  await page.click('#planForm .alt-none');
  assert.strictEqual(await psub.isDisabled(), true);
  assert.ok(/Tulis konsep/.test(await page.locator('#planHint').textContent()));
  await page.fill('#planNote', 'Pakai cerita kos-kosan | jangan restoran');
  assert.strictEqual((await psub.textContent()).trim(), 'Kirim catatan konsep');
  await psub.click();
  await page.waitForSelector('#sheet', { state: 'hidden' });
  plan = JSON.parse(await fileText(page, 'produksi/rencana.json'));
  assert.strictEqual(plan[1].alternatif_dipilih, null);
  assert.strictEqual(plan[1].catatan_pemilik, 'Pakai cerita kos-kosan / jangan restoran');
  assert.ok(/sudah dinilai/.test(await page.locator('#planSection .section-head').textContent()));
  // kembali ke Pilihan 2 untuk screenshot ringkasan
  await toastGone(page);
  await page.click('.plan[data-plan="18"] [data-act="plan-alt"]');
  await page.click('#planForm .alt-card[data-alt="a2"]');
  await page.fill('#planNote', '');
  await page.click('#planSubmit');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  assert.strictEqual(JSON.parse(await fileText(page, 'produksi/rencana.json'))[1].alternatif_dipilih, 'a2');
  // #17: batalkan penilaian lalu ganti ide
  await page.click('.plan[data-plan="17"] [data-act="plan-undo"]');
  await page.click('.plan[data-plan="17"] [data-act="plan-undo"]');
  await page.waitForSelector('.plan[data-plan="17"] [data-act="plan-idea"]');
  assert.strictEqual(JSON.parse(await fileText(page, 'produksi/rencana.json'))[0].dinilai, null);
  await page.click('.plan[data-plan="17"] [data-act="plan-idea"]');
  await page.waitForSelector('#planForm[data-mode="ganti_ide"]');
  assert.ok(await page.evaluate(() => document.activeElement.id === 'planNote'));
  await page.fill('#planNote', 'Jangan bahas QRIS dulu');
  await page.click('#planSubmit');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  plan = JSON.parse(await fileText(page, 'produksi/rencana.json'));
  assert.strictEqual(plan[0].status, 'ditolak');
  assert.strictEqual(plan[0].pilihan_pemilik, 'ganti_ide');
  assert.strictEqual(plan[0].catatan_pemilik, 'Jangan bahas QRIS dulu');
  assert.strictEqual(await lastCommit(page), 'Studio: tolak rencana #17');
  await toastGone(page);
  await page.evaluate(() => { const el = document.querySelector('.plan[data-plan="18"]'); window.scrollBy(0, el.getBoundingClientRect().top - 70); });
  await shot(page, 'rencana-dinilai.png');
  await page.setViewportSize({ width: 360, height: 780 });
  await page.waitForTimeout(200);
  await layoutChecks(page, '360px/rencana');
  await shot(page, 'rencana-360.png');
  await page.setViewportSize({ width: 390, height: 844 });

  // tema terang opsional
  await page.click('.tab[data-tab="akun"]');
  await page.click('.seg label:has(input[value="light"])');
  assert.strictEqual(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'light');
  await page.click('.tab[data-tab="review"]');
  await page.evaluate(() => window.scrollTo(0, 0));
  await toastGone(page);
  await page.waitForTimeout(300);
  await shot(page, 'review-terang.png');
  await page.evaluate(() => localStorage.removeItem('studio-bawaulin-theme'));

  // keadaan kosong bila rencana tidak ada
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
  assert.strictEqual(await page.locator('#ttConnect').count(), 0, 'tanpa kunci: tombol hubungkan TikTok disembunyikan');
  await shot(page, 'akun-tanpa-token.png');
  await page.click('.tab[data-tab="review"]');
  assert.ok(/Sambungkan GitHub dulu/.test(await page.locator('#view-review').textContent()));
  await page.click('#view-review [data-act="goto"][data-tab="akun"]');
  await page.waitForSelector('#view-akun:not([hidden]) #tokenForm');

  const files = {
    'produksi/POSTING.md': { text: fs.readFileSync(path.join(ROOT, 'demo/produksi/POSTING.md'), 'utf8'), sha: 'sha1' },
    'produksi/STATUS.md': { text: fs.readFileSync(path.join(ROOT, 'demo/produksi/STATUS.md'), 'utf8'), sha: 'st1' },
    // mode token: aplikasi sudah teraudit -> form TikTok lengkap
    'produksi/tiktok-creator.json': { text: fs.readFileSync(path.join(ROOT, 'demo/produksi/tiktok-creator.json'), 'utf8').replace('"aplikasi_teraudit": false', '"aplikasi_teraudit": true'), sha: 'tc1' },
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
  await page.waitForFunction(() => /Kunci GitHub ditolak/.test(document.querySelector('#tokenMsg').textContent));
  await page.fill('#tokenInput', 'github_pat_TEST');
  await page.click('#tokenForm [type="submit"]');
  await page.waitForSelector('#view-review:not([hidden]) .vcard[data-no="15"] .vposter img');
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
  await page.waitForFunction(() => /di-acc/.test(document.querySelector('#toast').textContent));
  const final = files['produksi/POSTING.md'];
  assert.strictEqual(putCount, 2);
  assert.strictEqual(final.lastMessage, 'Studio: acc #15');
  assert.ok(/\| ✅ \|  \|  \|$/.test(line(final.text, 15)), line(final.text, 15));
  assert.ok(/instagram\.com\/p\/X12/.test(line(final.text, 12)), 'perubahan pihak lain tetap ada');

  // ===== Panel TikTok lengkap (aplikasi teraudit) via API =====
  await page.waitForFunction(() => document.querySelector('#toast').hidden || true);
  await page.click('.vcard[data-no="15"] [data-act="tt-open"]');
  await page.waitForSelector('#ttForm[data-mode="penuh"]');
  await page.waitForFunction(() => !document.querySelector('#ttCaption').disabled);
  const sub = page.locator('#ttSubmit');
  assert.strictEqual(await page.locator('input[name="privacy"]:checked').count(), 0, 'tidak ada privasi default');
  assert.strictEqual(await sub.isDisabled(), true, 'tombol mati sebelum privasi dipilih');
  assert.ok(/Pilih siapa/.test(await page.locator('#ttHint').textContent()));
  assert.strictEqual(await page.locator('#ttDraftNote').count(), 0);
  assert.strictEqual((await sub.textContent()).trim(), 'Posting ke TikTok');
  for (const n of ['komentar', 'duet', 'stitch', 'komersial']) assert.strictEqual(await page.locator(`#ttForm input[name="${n}"]`).isChecked(), false);
  assert.strictEqual(await page.locator('#ttForm input[name="stitch"]').isDisabled(), true, 'stitch nonaktif dari akun');
  await page.waitForTimeout(300);
  await shot(page, 'tiktok-panel-lengkap.png');
  await page.click('.radio-row:has(input[value="SELF_ONLY"])');
  assert.strictEqual(await sub.isDisabled(), false);
  await page.click('.switch-row:has(input[name="komersial"])');
  assert.strictEqual(await sub.isDisabled(), true, 'komersial tanpa pilihan -> mati');
  assert.ok(/minimal satu/.test(await page.locator('#ttHint').textContent()));
  await page.click('.check-row:has(input[name="organic"])');
  assert.strictEqual(await sub.isDisabled(), false);
  assert.ok(/Dipromosikan/.test(await page.locator('#ttBcLabel').textContent()));
  assert.ok(!/Kebijakan Konten Bermerek/.test(await page.locator('#ttConsent').textContent()));
  await page.click('.check-row:has(input[name="branded"])');
  assert.ok(/Kemitraan berbayar/.test(await page.locator('#ttBcLabel').textContent()));
  assert.strictEqual(await page.getAttribute('#ttConsent a[href*="bc-policy"]', 'href'), 'https://www.tiktok.com/legal/page/global/bc-policy/en');
  assert.strictEqual(await page.getAttribute('#ttConsent a[href*="music-usage"]', 'href'), 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en');
  assert.strictEqual(await sub.isDisabled(), true, 'konten bermerek + Hanya saya -> mati');
  assert.strictEqual(await page.locator('input[value="SELF_ONLY"]').isDisabled(), true);
  await page.click('.radio-row:has(input[value="FOLLOWER_OF_CREATOR"])');
  assert.strictEqual(await sub.isDisabled(), false);
  await page.click('.switch-row:has(input[name="komentar"])');
  await page.fill('#ttCaption', 'x'.repeat(2201));
  assert.strictEqual(await sub.isDisabled(), true, 'caption > 2200 -> mati');
  await page.fill('#ttCaption', 'Caption TikTok #15');
  await page.$eval('.sheet-body', (b) => { b.scrollTop = document.querySelector('#ttForm fieldset').offsetTop - 60; });
  await page.waitForTimeout(300);
  await shot(page, 'tiktok-panel-isi.png');
  await sub.click();
  await page.waitForSelector('#sheet', { state: 'hidden' });
  const ta = files['produksi/tiktok-antrean.json'];
  assert.strictEqual(ta.lastMessage, 'Studio: TikTok #15');
  const arr = JSON.parse(ta.text);
  assert.strictEqual(arr.length, 5);
  assert.deepStrictEqual({ ...arr[4], diminta: undefined }, {
    nomor: 15, judul: 'Mulai trip pertama', caption: 'Caption TikTok #15', privacy_level: 'FOLLOWER_OF_CREATOR',
    izinkan_komentar: true, izinkan_duet: false, izinkan_stitch: false, brand_organic: true, branded_content: true,
    status: 'diminta', diminta: undefined, selesai: null, publish_id: null, pesan: ''
  });
  await page.waitForFunction(() => /TikTok hari ini 19\.22 WIB/.test(document.querySelector('.vcard[data-no="15"] .tt-line').textContent));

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
