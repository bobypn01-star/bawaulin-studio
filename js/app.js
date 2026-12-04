/* Studio bawaulin — aplikasi utama (tanpa build step). */
(function () {
  'use strict';
  var MD = window.StudioMD;

  var CFG = {
    owner: 'bobypn01-star',
    repo: 'bawaulin-konten',
    mainRef: 'main',
    mediaRef: 'hasil',
    posting: 'produksi/POSTING.md',
    status: 'produksi/STATUS.md',
    ttCreator: 'produksi/tiktok-creator.json',
    ttAntrean: 'produksi/tiktok-antrean.json',
    rencana: 'produksi/rencana.json',
    kantorStatus: 'kantor/status.json',
    kantorPerintah: 'kantor/perintah.json',
    kantorKesehatan: 'kantor/kesehatan.json',
    api: 'https://api.github.com'
  };
  var TOKEN_KEY = 'studio-bawaulin-token';
  var TAB_KEY = 'studio-bawaulin-tab';
  var params = new URLSearchParams(location.search);
  var DEMO = params.get('demo') === '1';
  var TABS = ['review', 'produksi', 'jadwal', 'revisi', 'kantor', 'akun'];
  var LEGACY_TABS = { menunggu: 'review', terjadwal: 'jadwal', pengaturan: 'akun' };

  /* ===== Penyimpanan aman ===== */
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* abaikan */ } }
  };

  /* ===== Utilitas ===== */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : '#'; }
  function now() { return new Date(); }

  function utf8ToB64(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64ToUtf8(b64) {
    var bin = atob(String(b64 || '').replace(/\s+/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }
  function encPath(p) { return p.split('/').map(encodeURIComponent).join('/'); }

  function ApiError(status, message) {
    this.status = status;
    this.message = message;
    this.conflict = status === 409 || status === 422;
  }
  ApiError.prototype = Object.create(Error.prototype);

  /* Pesan galat dalam bahasa pemilik: apa yang terjadi + langkah berikutnya (tanpa nama berkas/kode mentah). */
  function errMessage(status) {
    if (status === 0) return 'Tidak bisa terhubung. Periksa koneksi internet lalu coba lagi.';
    if (status === 401) return 'Kunci GitHub ditolak atau sudah kedaluwarsa. Buka tab Akun dan tempel kunci baru.';
    if (status === 403) return 'GitHub menolak akses. Pastikan kunci punya izin baca & tulis ke bawaulin-konten, atau tunggu beberapa menit bila terlalu sering memuat.';
    if (status === 404) return 'Data tidak ditemukan. Pastikan kunci GitHub punya akses ke bawaulin-konten.';
    if (status === 409 || status === 422) return 'Data berubah di server saat menyimpan. Muat ulang lalu coba lagi.';
    return 'GitHub sedang bermasalah (kode ' + status + '). Coba lagi sebentar lagi.';
  }

  /* ===== Sumber data: GitHub ===== */
  function GitHubSource(token) {
    this.token = token;
    this.etags = {}; // url -> {etag, text, sha}
  }
  GitHubSource.prototype.url = function (path, ref) {
    return CFG.api + '/repos/' + CFG.owner + '/' + CFG.repo + '/contents/' + encPath(path) + '?ref=' + encodeURIComponent(ref);
  };
  GitHubSource.prototype.req = function (url, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    headers.Authorization = 'Bearer ' + this.token;
    return fetch(url, { method: opts.method || 'GET', headers: headers, body: opts.body, cache: 'no-store' })
      .catch(function () { throw new ApiError(0, errMessage(0)); });
  };
  GitHubSource.prototype.getText = function (path, opt) {
    var self = this, ref = (opt && opt.ref) || CFG.mainRef;
    var url = this.url(path, ref);
    var cached = this.etags[url];
    var headers = { Accept: 'application/vnd.github+json' };
    if (cached && !(opt && opt.fresh)) headers['If-None-Match'] = cached.etag;
    return this.req(url, { headers: headers }).then(function (res) {
      if (res.status === 304 && cached) return { text: cached.text, sha: cached.sha };
      if (!res.ok) return res.json().catch(function () { return {}; }).then(function (j) { throw new ApiError(res.status, errMessage(res.status)); });
      var etag = res.headers.get('ETag');
      return res.json().then(function (j) {
        if (Array.isArray(j) || j.type !== 'file') throw new ApiError(404, errMessage(404));
        var done = function (text) {
          if (etag) self.etags[url] = { etag: etag, text: text, sha: j.sha };
          return { text: text, sha: j.sha };
        };
        if (j.encoding === 'base64' && j.content) return done(b64ToUtf8(j.content));
        // berkas > 1 MB: ambil isi mentah
        return self.getBlob(path, ref).then(function (b) { return b.text(); }).then(done);
      });
    });
  };
  GitHubSource.prototype.getBlob = function (path, ref) {
    return this.req(this.url(path, ref || CFG.mediaRef), { headers: { Accept: 'application/vnd.github.raw' } }).then(function (res) {
      if (!res.ok) throw new ApiError(res.status, errMessage(res.status));
      return res.blob();
    });
  };
  GitHubSource.prototype.putText = function (path, text, sha, message) {
    var self = this, url = CFG.api + '/repos/' + CFG.owner + '/' + CFG.repo + '/contents/' + encPath(path);
    return this.req(url, {
      method: 'PUT',
      headers: { Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message, content: utf8ToB64(text), sha: sha, branch: CFG.mainRef })
    }).then(function (res) {
      Object.keys(self.etags).forEach(function (k) { if (k.indexOf('/contents/' + encPath(path) + '?') > 0) delete self.etags[k]; });
      if (!res.ok) return res.json().catch(function () { return {}; }).then(function (j) { throw new ApiError(res.status, errMessage(res.status)); });
      return res.json().then(function (j) { return { sha: j.content && j.content.sha }; });
    });
  };

  /* ===== Sumber data: demo (fixture lokal, tulisan hanya di memori) ===== */
  function DemoSource() {
    this.files = {}; // path -> {text, sha}
    this.commits = [];
    this.n = 0;
  }
  DemoSource.prototype.getText = function (path) {
    var self = this;
    if (this.files[path]) return Promise.resolve({ text: this.files[path].text, sha: this.files[path].sha });
    return fetch('demo/' + encPath(path), { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new ApiError(404, errMessage(404));
      return res.text();
    }).then(function (text) {
      self.files[path] = { text: text, sha: 'demo-' + (self.n++) };
      return { text: text, sha: self.files[path].sha };
    });
  };
  DemoSource.prototype.getBlob = function (path, ref) {
    var base = (ref || CFG.mediaRef) === CFG.mediaRef ? 'demo/hasil/' : 'demo/';
    return fetch(base + encPath(path)).then(function (res) {
      if (!res.ok) throw new ApiError(res.status === 404 ? 404 : res.status, errMessage(404));
      return res.blob();
    });
  };
  DemoSource.prototype.putText = function (path, text, sha, message) {
    var cur = this.files[path];
    if (cur && cur.sha !== sha) return Promise.reject(new ApiError(409, errMessage(409)));
    var nsha = 'demo-' + (this.n++);
    this.files[path] = { text: text, sha: nsha };
    this.commits.push({ path: path, message: message, text: text });
    return new Promise(function (r) { setTimeout(function () { r({ sha: nsha }); }, 250); });
  };

  /* ===== Status aplikasi ===== */
  var state = {
    src: null,
    tab: 'review',
    loading: false,
    error: null,
    posting: null, postingText: '', postingSha: '',
    status: null, statusError: null,
    loadedAt: null,
    busy: {}, // no -> true saat menyimpan
    recentAcc: {}, // nomor yang di-acc pada sesi ini (tetap tampil di Menunggu acc)
    tt: { loaded: false, creator: null, creatorError: null, list: [], sha: undefined, error: null },
    plan: { loaded: false, list: [], error: null },
    kantor: { loaded: false, loading: false, data: null, missing: false, error: null, at: null, health: null },
    cmd: { list: [], error: null, broken: false, busy: false, draft: '', kategori: '', showAll: false }
  };
  var blobCache = {}; // key -> Promise<objectURL>

  function initSource() {
    if (DEMO) { state.src = new DemoSource(); return true; }
    var t = store.get(TOKEN_KEY);
    if (t) { state.src = new GitHubSource(t); return true; }
    state.src = null;
    return false;
  }


  /* ===== Tema (gelap bawaan, terang opsional) ===== */
  var THEME_KEY = 'studio-bawaulin-theme';
  function applyTheme(t) {
    t = /^(light|system)$/.test(t || '') ? t : 'dark';
    if (t === 'dark') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
    var light = t === 'light' || (t === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', light ? '#f1f4ef' : '#0b110e');
    return t;
  }

  /* ===== Toast (dengan aksi, mis. Urungkan) ===== */
  var toastTimer;
  function hideToast() { clearTimeout(toastTimer); var el = $('#toast'); el.hidden = true; el.innerHTML = ''; }
  function toast(msg, kind, action) {
    var el = $('#toast');
    el.innerHTML = icon(kind === 'err' ? 'alert' : kind === 'ok' ? 'checkCircle' : 'info', 'toast-ico') + '<span>' + esc(msg) + '</span>' +
      (action ? '<button type="button" class="toast-act">' + esc(action.label) + '</button>' : '') +
      '<button type="button" class="toast-close" aria-label="Tutup pemberitahuan">' + icon('x') + '</button>';
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.hidden = false;
    el.querySelector('.toast-close').onclick = hideToast;
    if (action) el.querySelector('.toast-act').onclick = function () { hideToast(); action.fn(); };
    clearTimeout(toastTimer);
    // durasi mengikuti panjang teks; lebih lama bila ada aksi atau galat
    var ms = Math.min(12000, 3000 + msg.length * 45) + (action ? 3000 : 0) + (kind === 'err' ? 2000 : 0);
    toastTimer = setTimeout(hideToast, ms);
  }

  /* ===== Muat data ===== */
  function load(opts) {
    if (!state.src) { render(); return Promise.resolve(); }
    if (state.loading) return Promise.resolve();
    state.loading = true;
    state.error = null;
    $('#btnRefresh').classList.add('spin');
    if (!state.posting) render();
    var fresh = !!(opts && opts.fresh);
    loadKantor();
    var pPost = state.src.getText(CFG.posting, { fresh: fresh }).then(function (r) {
      state.postingText = r.text;
      state.postingSha = r.sha;
      state.posting = MD.parsePosting(r.text);
    });
    var pStat = state.src.getText(CFG.status, { fresh: fresh }).then(function (r) {
      state.status = MD.parseStatus(r.text);
      state.statusError = null;
    }, function (e) { state.statusError = e && e.status === 404 ? 'Status produksi belum ada.' : (e && e.message) || 'Status produksi belum bisa dimuat.'; });
    var pCreator = state.src.getText(CFG.ttCreator, { fresh: fresh }).then(function (r) {
      var c = JSON.parse(r.text);
      if (!c || typeof c !== 'object') throw new Error('isi tidak valid');
      state.tt.creator = c; state.tt.creatorError = null;
    }).catch(function (e) {
      state.tt.creator = null;
      state.tt.creatorError = e && e.status === 404 ? 'Data akun TikTok belum ada. Akan muncul setelah jadwal posting berikutnya berjalan.'
        : 'Data akun TikTok tidak bisa dibaca. Coba muat ulang.';
    });
    var pAntrean = state.src.getText(CFG.ttAntrean, { fresh: fresh }).then(function (r) {
      state.tt.list = parseAntrean(r.text); state.tt.sha = r.sha; state.tt.error = null;
    }).catch(function (e) {
      if (e && e.status === 404) { state.tt.list = []; state.tt.sha = undefined; state.tt.error = null; return; }
      state.tt.error = 'Antrean TikTok tidak bisa dibaca. Coba muat ulang; sampai terbaca, Studio tidak mengubahnya agar datanya aman.';
    });
    var pTt = Promise.all([pCreator, pAntrean]).then(function () { state.tt.loaded = true; });
    var pPlan = state.src.getText(CFG.rencana, { fresh: fresh }).then(function (r) {
      state.plan.list = parsePlan(r.text); state.plan.error = null; state.plan.loaded = true;
    }).catch(function (e) {
      state.plan.loaded = true;
      if (e && e.status === 404) { state.plan.list = []; state.plan.error = null; return; }
      state.plan.error = 'Rencana tidak bisa dibaca. Coba muat ulang; kalau tetap, data rencana dari sesi produksi kemungkinan rusak.';
    });
    return Promise.all([pPost, pStat, pTt, pPlan]).then(function () {
      state.loadedAt = now();
    }, function (e) {
      state.error = e;
      if (e && e.status === 401) toast('Kunci GitHub ditolak. Tempel kunci baru di tab Akun.', 'err');
    }).then(function () {
      state.loading = false;
      $('#btnRefresh').classList.remove('spin');
      render();
    });
  }

  /* ===== Tulis berkas: ambil (sha terbaru) -> terapkan -> PUT; bila 409/422 ambil ulang & coba sekali lagi.
     changeFn(text|null) -> {text, found}. Berkas yang belum ada dibuat (text null, tanpa sha). ===== */
  function mutateFile(path, changeFn, message, notFoundMsg) {
    var src = state.src;
    function attempt(n) {
      return src.getText(path, { fresh: n > 0 }).catch(function (e) {
        if (e && e.status === 404) return { text: null, sha: undefined };
        throw e;
      }).then(function (r) {
        var res = changeFn(r.text);
        if (!res.found) throw new ApiError(404, notFoundMsg || 'Data tidak ditemukan. Muat ulang.');
        if (res.text === r.text) return r;
        return src.putText(path, res.text, r.sha, message).then(function (p) {
          return { text: res.text, sha: p.sha };
        }, function (e) {
          if (e && e.conflict && n === 0) return attempt(1);
          throw e;
        });
      });
    }
    return attempt(0);
  }

  function mutatePosting(no, changeFn, message) {
    return mutateFile(CFG.posting, function (t) { return t == null ? { found: false } : changeFn(t); }, message,
      'Video #' + no + ' tidak ada lagi di daftar (mungkin baru diubah). Muat ulang.').then(function (r) {
      state.postingText = r.text;
      state.postingSha = r.sha;
      state.posting = MD.parsePosting(r.text);
      return r;
    });
  }

  /* kind: acc | revisi | unacc | unrev */
  function doAction(no, kind, note, opts) {
    if (state.busy[no]) return Promise.resolve();
    state.busy[no] = true;
    render();
    var msg, fn, okText, undo = null;
    var demo = DEMO ? ' (demo, tidak tersimpan)' : '';
    if (kind === 'acc') {
      msg = 'Studio: acc #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'ok'); };
      undo = { label: 'Urungkan', fn: function () { doAction(no, 'unacc', null, { quiet: true }); } };
    } else if (kind === 'revisi') {
      var wasRev = (findRow(no) || {}).acc === 'rev';
      msg = 'Studio: revisi #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'rev', note); };
      okText = wasRev ? 'Catatan revisi #' + no + ' diperbarui.' : 'Revisi #' + no + ' dikirim. Editor mulai paling lambat pukul ' + guardStartText() + ' WIB.';
      if (!wasRev) undo = { label: 'Urungkan', fn: function () { doAction(no, 'unrev', null, { quiet: true }); } };
    } else if (kind === 'unrev') {
      msg = 'Studio: batal revisi #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'wait', ''); }; // catatan revisi ikut dihapus
      okText = 'Revisi #' + no + ' dibatalkan. Video kembali ke Hari ini untuk diputuskan.';
    } else {
      msg = 'Studio: batal acc #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'wait'); };
      okText = 'Acc #' + no + ' dibatalkan. Video kembali ke Hari ini.';
    }
    return mutatePosting(no, fn, msg).then(function () {
      if (kind === 'acc') { state.recentAcc[no] = true; state.justAcc = no; okText = '#' + no + ' di-acc. Tayang di Instagram ' + slotLabelFor(no) + '.'; }
      if (kind === 'unacc') delete state.recentAcc[no];
      toast(okText + demo, 'ok', undo);
    }, function (e) {
      toast('Belum tersimpan (#' + no + '): ' + (e && e.message ? e.message : e), 'err', { label: 'Coba lagi', fn: function () { doAction(no, kind, note); } });
    }).then(function () {
      delete state.busy[no];
      render();
      state.justAcc = null;
    });
  }
  /* ===== Media (poster/video lewat blob) ===== */
  function blobUrl(path, ref) {
    var key = (ref || CFG.mediaRef) + ':' + path;
    if (!blobCache[key]) {
      blobCache[key] = state.src.getBlob(path, ref || CFG.mediaRef).then(function (b) { return URL.createObjectURL(b); });
      blobCache[key].catch(function () { delete blobCache[key]; });
    }
    return blobCache[key];
  }

  // Antrean poster (maks 2 paralel) + lazy lewat IntersectionObserver
  var posterQueue = [], posterActive = 0;
  function pumpPosters() {
    while (posterActive < 2 && posterQueue.length) {
      var job = posterQueue.shift();
      posterActive++;
      job().then(done, done);
    }
    function done() { posterActive--; pumpPosters(); }
  }
  function hideThumb(el) { var it = el.closest('.alt-item'); if (it) it.classList.add('no-thumb'); el.setAttribute('data-state', 'err'); }
  function loadPoster(el) {
    var path = el.getAttribute('data-poster');
    if (!path || el.getAttribute('data-state')) return;
    el.setAttribute('data-state', 'loading');
    posterQueue.push(function () {
      return blobUrl(path, el.getAttribute('data-ref') || undefined).then(function (url) {
        var img = new Image();
        img.alt = '';
        img.decoding = 'async';
        if (el.hasAttribute('data-hide-err')) img.onerror = function () { hideThumb(el); };
        img.src = url;
        var ph = el.querySelector('.ph');
        if (ph) ph.remove();
        el.insertBefore(img, el.firstChild);
        el.setAttribute('data-state', 'done');
      }, function () {
        if (el.hasAttribute('data-hide-err')) { hideThumb(el); return; }
        var ph = el.querySelector('.ph');
        if (ph) { ph.className = 'ph'; ph.textContent = 'Poster belum ada'; }
        el.setAttribute('data-state', 'err');
      });
    });
    pumpPosters();
  }
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) { if (en.isIntersecting) { io.unobserve(en.target); loadPoster(en.target); } });
  }, { rootMargin: '300px 0px' }) : null;
  function observePosters(root) {
    $$('[data-poster]', root).forEach(function (el) {
      if (el.getAttribute('data-state')) return;
      if (io) io.observe(el); else loadPoster(el);
    });
  }

  function srtToVtt(srt) {
    return 'WEBVTT\n\n' + String(srt).replace(/\r/g, '').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  }

  function playInto(media) {
    var vpath = media.getAttribute('data-video');
    if (!vpath || media.getAttribute('data-playing')) return;
    media.setAttribute('data-playing', '1');
    var btn = media.querySelector('.play-btn');
    if (btn) btn.remove();
    var ld = document.createElement('div');
    ld.className = 'loading';
    ld.innerHTML = '<span><i class="spinner" aria-hidden="true"></i>Memuat video…</span>';
    media.appendChild(ld);
    var srtPath = media.getAttribute('data-srt');
    var pVid = blobUrl(vpath);
    var pSrt = srtPath ? state.src.getBlob(srtPath).then(function (b) { return b.text(); })
      .then(function (t) { return URL.createObjectURL(new Blob([srtToVtt(t)], { type: 'text/vtt' })); })
      .catch(function () { return null; }) : Promise.resolve(null);
    Promise.all([pVid, pSrt]).then(function (r) {
      var v = document.createElement('video');
      v.controls = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.preload = 'auto';
      v.src = r[0];
      var img = media.querySelector('img');
      if (img) v.poster = img.src;
      if (r[1]) {
        var tr = document.createElement('track');
        tr.kind = 'subtitles'; tr.label = 'Indonesia'; tr.srclang = 'id'; tr.src = r[1]; tr.default = false; // subtitle sudah tertanam di video (F16)
        v.appendChild(tr);
      }
      $$('img, .ph, .loading', media).forEach(function (n) { n.remove(); });
      media.insertBefore(v, media.firstChild);
      var p = v.play();
      if (p && p.catch) p.catch(function () { /* autoplay diblokir: pengguna tekan play */ });
    }, function (e) {
      media.removeAttribute('data-playing');
      ld.innerHTML = '<span>Gagal memuat video. Ketuk untuk coba lagi.</span>';
      ld.style.pointerEvents = 'auto';
      ld.onclick = function () { ld.remove(); media.insertAdjacentHTML('beforeend', playBtnHtml()); };
      toast('Video gagal dimuat: ' + (e && e.message ? e.message : e), 'err');
    });
  }

  function loadCaption(det) {
    if (det.getAttribute('data-loaded')) return;
    det.setAttribute('data-loaded', '1');
    var box = det.querySelector('.caption-text');
    var path = det.getAttribute('data-caption');
    if (!path) { box.textContent = 'Caption belum tersedia.'; return; }
    state.src.getText(path, { ref: CFG.mainRef }).then(function (r) {
      box.textContent = MD.captionSection(r.text, /instagram|reels|tiktok/i) || '(caption kosong)';
      var act = det.querySelector('.caption-actions');
      if (act) act.hidden = false;
    }, function (e) {
      det.removeAttribute('data-loaded');
      box.textContent = 'Gagal memuat caption: ' + e.message;
    });
  }

  /* ===== Lapisan (sheet & modal): fokus dipindah, dikunci, dan dikembalikan ===== */
  var layers = []; // tumpukan {el, back}: modal bisa dibuka di atas sheet
  function topLayer() { return layers.length ? layers[layers.length - 1].el : null; }
  function focusables(root) {
    return $$('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
      .filter(function (n) { return n.offsetParent !== null || n === document.activeElement; });
  }
  function openLayer(el, first) {
    layers = layers.filter(function (l) { return l.el !== el; });
    layers.push({ el: el, back: document.activeElement });
    el.hidden = false;
    document.body.style.overflow = 'hidden';
    hideToast();
    var f = first || focusables(el)[0];
    if (f) f.focus({ preventScroll: true });
  }
  function closeLayer(el) {
    el.hidden = true;
    var i = -1;
    layers.forEach(function (l, k) { if (l.el === el) i = k; });
    if (i < 0) return;
    var b = layers[i].back;
    layers = layers.filter(function (l, k) { return k !== i; });
    if (!layers.length) document.body.style.overflow = '';
    if (b && b.isConnected && b.offsetParent !== null) b.focus({ preventScroll: true });
    else if (layers.length) { var f = focusables(topLayer())[0]; if (f) f.focus({ preventScroll: true }); }
    else { var m = $('#main'); if (m) m.focus({ preventScroll: true }); }
  }
  document.addEventListener('keydown', function (e) {
    var top = topLayer();
    if (e.key !== 'Tab' || !top || top.hidden) return;
    var f = focusables(top);
    if (!f.length) return;
    var a = f[0], z = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === a || !top.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && (document.activeElement === z || !top.contains(document.activeElement))) { e.preventDefault(); a.focus(); }
  });

  function openModal(row) {
    var body = $('#modalBody');
    body.innerHTML = mediaHtml(row, false) + '<h2 class="modal-title" id="modalTitle">#' + row.no + ' · ' + esc(row.judul) + '</h2>';
    $('#modal').setAttribute('aria-label', 'Video #' + row.no);
    openLayer($('#modal'), $('#modalClose'));
    var media = body.querySelector('.media');
    observePosters(body);
    loadPoster(media);
    playInto(media);
  }
  function openImage(src, label) {
    $('#modalBody').innerHTML = '<div class="media plan-media"><img src="' + esc(src) + '" alt="' + esc(label) + '"></div>';
    $('#modal').setAttribute('aria-label', label);
    openLayer($('#modal'), $('#modalClose'));
  }
  function closeModal() {
    var m = $('#modal');
    $$('video', m).forEach(function (v) { try { v.pause(); } catch (e) { /* */ } });
    $('#modalBody').innerHTML = '';
    closeLayer(m);
  }

  /* ===== Ikon SVG (gaya Lucide, stroke 2) ===== */
  var ICONS = {
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    user: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    timer: '<path d="M10 2h4M12 14l3-3"/><circle cx="12" cy="14" r="8"/>',
    external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
    checkCircle: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    xCircle: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
    instagram: '<rect width="20" height="20" x="2" y="2" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><path d="M17.5 6.5h.01"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    send: '<path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.63l-19 6.5a.5.5 0 0 0-.02.93l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="m21.85 2.15-10.94 10.94"/>',
    clapper: '<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9M12.4 3.4l3.1 4M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    list: '<path d="M10 12h11M10 18h11M10 6h11M4 10h2M4 6h1v4M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
    film: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18M3 7.5h4M3 12h18M3 16.5h4M17 3v18M17 7.5h4M17 16.5h4"/>',
    flask: '<path d="M10 2v7.53a2 2 0 0 1-.21.9L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.07-10.12a2 2 0 0 1-.21-.9V2M8.5 2h7M7 16h10"/>',
    play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
    zoom: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
    shuffle: '<path d="m18 14 4 4-4 4M18 2l4 4-4 4"/><path d="M2 18h1.97a4 4 0 0 0 3.3-1.7l5.45-8.6a4 4 0 0 1 3.3-1.7H22M2 6h1.97a4 4 0 0 1 3.3 1.7l.69 1.1M22 18h-5.93a4 4 0 0 1-3.3-1.7l-.68-1.1"/>',
    images: '<rect width="16" height="16" x="6" y="6" rx="2"/><path d="M2 14V4a2 2 0 0 1 2-2h10"/><circle cx="12" cy="11" r="1.5"/><path d="m22 17-3.5-3.5L12 20"/>',
    building: '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4"/>',
    tiktok: '<path fill="currentColor" stroke="none" d="M16.6 2h-3.4v13.3a2.9 2.9 0 1 1-2.1-2.8V9a6.3 6.3 0 1 0 5.5 6.3V8.6a8 8 0 0 0 4.6 1.5V6.7a4.6 4.6 0 0 1-4.6-4.7Z"/>'
  };
  function icon(name, cls) {
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICONS[name] || '') + '</svg>';
  }
  function badge(kind, text, ic) {
    var map = { wait: ['b-wait', 'clock'], ok: ['b-ok', 'checkCircle'], rev: ['b-rev', 'xCircle'], tt: ['b-tt', 'tiktok'], muted: ['b-muted', null], orange: ['b-orange', null] };
    var m = map[kind] || map.muted;
    var ico = ic === false ? '' : (ic || m[1]);
    return '<span class="badge ' + m[0] + '">' + (ico ? icon(ico) : '') + esc(text) + '</span>';
  }

  /* ===== Waktu: satu format untuk seluruh aplikasi (F22) ===== */
  var HARI_PANJANG = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  function fmtWhen(d) { return d ? MD.dayLabel(d, now()) + ' ' + MD.timeLabel(d) + ' WIB' : ''; }
  function fmtDay(d) { return d ? MD.dayLabel(d, now()) : ''; }
  /* versi di tengah kalimat: "besok 11.22 WIB" */
  function fmtWhenLc(d) { return fmtWhen(d).replace(/^Hari ini/, 'hari ini').replace(/^Besok/, 'besok').replace(/^Kemarin/, 'kemarin'); }
  function isoLabelLc(iso) {
    var s = isoLabel(iso);
    return s.replace(/^Hari ini/, 'hari ini').replace(/^Besok/, 'besok').replace(/^Kemarin/, 'kemarin');
  }
  function isoLabel(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d.getTime()) ? String(iso) : fmtWhen(d);
  }
  function shortDate(iso) {
    var m = /(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    return m ? fmtDay(MD.fromWib(+m[1], +m[2] - 1, +m[3], 12, 0)) : (iso || '');
  }
  /* sisa waktu ringkas: "45 mnt lagi", "9 jam lagi", "2 hari lagi" */
  function leftLabel(d) {
    var min = Math.round((d.getTime() - now().getTime()) / 60000);
    if (min <= 0) return 'sudah lewat';
    if (min < 60) return min + ' mnt lagi';
    if (min < 60 * 48) return Math.floor(min / 60) + ' jam lagi';
    return Math.round(min / 1440) + ' hari lagi';
  }
  function isSoon(d) { var ms = d.getTime() - now().getTime(); return ms < 3 * 3600000; }
  /* Penjaga jalan tiap 2 jam pada menit 07 WIB (00.07, 02.07, … 22.07): jam genap berikutnya, termasuk jam ini bila belum lewat :07 */
  function guardStartText(d) {
    var w = new Date((d || now()).getTime() + 7 * 3600000), h = w.getUTCHours(), m = w.getUTCMinutes();
    var next = h % 2 === 0 ? (m < 7 ? h : h + 2) : h + 1;
    return (next % 24 < 10 ? '0' : '') + (next % 24) + '.07';
  }
  function nextSessionText() {
    var s = MD.productionSessions(now(), 1)[0];
    return fmtWhenLc(s);
  }

  /* ===== TikTok ===== */
  var PRIVACY_LABEL = {
    PUBLIC_TO_EVERYONE: 'Semua orang',
    MUTUAL_FOLLOW_FRIENDS: 'Teman',
    FOLLOWER_OF_CREATOR: 'Pengikut',
    SELF_ONLY: 'Hanya saya'
  };
  var TT_MAX_CAPTION = 2200;
  var MUSIC_URL = 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en';
  var BC_URL = 'https://www.tiktok.com/legal/page/global/bc-policy/en';
  var COMPOSIO_TIKTOK_URL = 'https://dashboard.composio.dev/~/org/connect/apps/tiktok';
  var TIKTOK_APP_URL = 'https://www.tiktok.com/';
  /* Buka aplikasi TikTok di profil akun. iOS/Android: tautan tiktok.com diteruskan ke aplikasi bila terpasang;
     Android memakai intent agar aplikasi pasti terbuka, dengan cadangan ke web. */
  function tiktokAppUrl() {
    var u = state.tt.creator && state.tt.creator.username;
    var web = TIKTOK_APP_URL + (u ? '@' + encodeURIComponent(u) : '');
    if (/Android/i.test(navigator.userAgent || '')) {
      return 'intent://www.tiktok.com/' + (u ? '@' + encodeURIComponent(u) : '') +
        '#Intent;scheme=https;package=com.zhiliaoapp.musically;S.browser_fallback_url=' + encodeURIComponent(web) + ';end';
    }
    return web;
  }

  function parseAntrean(text) {
    var v = JSON.parse(String(text || '').trim() || '[]');
    if (!Array.isArray(v)) throw new Error('antrean harus berupa array');
    return v;
  }
  function ttLatest(list, no) {
    for (var i = list.length - 1; i >= 0; i--) if (Number(list[i].nomor) === Number(no)) return list[i];
    return null;
  }
  function privacyLabel(p) { return PRIVACY_LABEL[p] || p || ''; }
  /* Mode draf: TikTok mengabaikan privasi untuk draf, tetapi entri tetap memakai nilai yang sah
     (tipe sama dengan entri lama). Pilih yang paling aman: "Hanya saya". */
  function draftPrivacy() {
    var o = (state.tt.creator && state.tt.creator.privacy_level_options) || [];
    return o.indexOf('SELF_ONLY') >= 0 || !o.length ? 'SELF_ONLY' : o[o.length - 1];
  }
  function ttDraftMode() { return !!(state.tt.creator && state.tt.creator.aplikasi_teraudit === false); }
  /* Alasan gagal dari TikTok dalam bahasa pemilik */
  function ttReason(pesan) {
    var p = String(pesan || '');
    if (/spam_risk|too_many/i.test(p)) return 'Batas posting harian TikTok tercapai saat itu.';
    if (/duration/i.test(p)) return 'Durasi video melebihi batas akun TikTok.';
    if (/token|auth|access/i.test(p)) return 'Akses ke akun TikTok kedaluwarsa. Hubungkan ulang di tab Akun.';
    var m = /:\s*(.+)$/.exec(p);
    return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) + '.' : (p || 'TikTok menolak video ini.');
  }
  /* Perkiraan jam TikTok: maks. 1 entri "diminta" per slot (11.22 / 19.22 WIB),
     urut dari `diminta` paling lama; entri ke-1 = slot berikutnya, ke-2 = slot sesudahnya, dst. */
  function ttPendingOrdered() {
    return (state.tt.list || []).map(function (e, i) { return { e: e, i: i }; })
      .filter(function (x) { return x.e.status === 'diminta'; })
      .sort(function (a, b) {
        var ta = new Date(a.e.diminta).getTime(), tb = new Date(b.e.diminta).getTime();
        ta = isNaN(ta) ? Infinity : ta; tb = isNaN(tb) ? Infinity : tb;
        return ta - tb || a.i - b.i;
      }).map(function (x) { return x.e; });
  }
  function ttSlotFor(entry) {
    var pend = ttPendingOrdered();
    var idx = pend.indexOf(entry);
    if (idx < 0) return null;
    return MD.postingSlots(now(), idx + 1)[idx];
  }
  function ttSlotLabel(entry) { var d = ttSlotFor(entry); return d ? fmtWhenLc(d) : ''; }
  function findRow(no) {
    return state.posting ? state.posting.rows.filter(function (r) { return r.no === Number(no); })[0] : null;
  }
  function durationOf(no) {
    var s = state.status && state.status.selesai.filter(function (x) { return x.nomor === Number(no); })[0];
    return s ? MD.parseDuration(s.durasi) : null;
  }
  function slotLabelFor(no) {
    var rows = scheduledRows(), idx = -1;
    rows.forEach(function (r, i) { if (r.no === Number(no)) idx = i; });
    if (idx < 0) return 'sesuai antrean';
    return fmtWhenLc(MD.postingSlots(now(), idx + 1)[idx]);
  }

  /* Baris TikTok ringkas untuk satu video (Jadwal, Sudah tayang, kartu acc). Satu tempat, satu bahasa (F11). */
  /* gagal karena batas harian dan terjadi hari ini (WIB): kirim ulang baru bisa besok */
  function ttLimitedToday(e) {
    if (!e || e.status !== 'gagal' || !/spam_risk|too_many/i.test(e.pesan || '')) return false;
    var d = new Date(e.selesai || e.diminta);
    if (isNaN(d.getTime())) return false;
    var a = MD.wib(d), n = MD.wib(now());
    return a.y === n.y && a.m === n.m && a.d === n.d;
  }
  function ttLineHtml(row, opts) {
    if (!state.tt.loaded) return '';
    var e = ttLatest(state.tt.list, row.no);
    var busy = state.busy['tt' + row.no];
    var sendLabel = (opts && opts.also) ? 'Kirim juga ke TikTok' : 'Kirim ke TikTok';
    var send = '<button class="btn btn-tiktok btn-sm" type="button" data-act="tt-open"' + (busy ? ' disabled' : '') + '>' + icon('tiktok') + sendLabel + '</button>';
    var h = '<div class="tt-line">';
    if (!e || e.status === 'dibatalkan') {
      h += '<span class="muted small">' + (e ? 'TikTok: permintaan dibatalkan' : 'Belum dikirim ke TikTok') + '</span>' + send;
    } else if (e.status === 'diminta') {
      h += badge('wait', (ttDraftMode() ? 'Ke draf TikTok ' : 'TikTok ') + ttSlotLabel(e), 'tiktok') +
        '<button class="btn btn-quiet btn-sm" type="button" data-act="tt-cancel"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : 'Batalkan TikTok') + '</button>';
    } else if (e.status === 'draf') {
      h += badge('orange', 'Di draf TikTok — perlu kamu posting', 'tiktok') +
        (opts && opts.inJadwal ? '' : '<button class="btn btn-quiet btn-sm" type="button" data-act="goto" data-tab="jadwal" data-anchor="ttDrafts">Selesaikan</button>');
    } else if (e.status === 'tayang') {
      h += badge('ok', 'Tayang di TikTok' + (e.selesai ? ' · ' + isoLabel(e.selesai).replace(/ WIB$/, '') : ''), 'tiktok');
    } else if (e.status === 'gagal') {
      var limited = ttLimitedToday(e);
      h += badge('rev', 'TikTok gagal', 'tiktok') +
        (limited ? '<button class="btn btn-tiktok btn-sm" type="button" disabled>' + icon('clock') + 'Coba lagi besok</button>'
          : '<button class="btn btn-tiktok btn-sm" type="button" data-act="tt-open"' + (busy ? ' disabled' : '') + '>' + icon('refresh') + 'Coba lagi</button>') +
        '<span class="tt-line-text">' + esc(ttReason(e.pesan)) + '</span>';
    }
    return h + '</div>';
  }

  function ttDraftBoxHtml(e) {
    var c = state.tt.creator, no = Number(e.nomor), busy = state.busy['tt' + no];
    return '<div class="tt-box is-draf" data-no="' + no + '">' +
      '<div class="tt-box-head">' + icon('tiktok') + '<span>' + esc(e.judul || ('Video #' + no)) + ' <span class="muted">#' + no + '</span></span></div>' +
      '<ol class="tt-steps"><li>Salin caption.</li><li>Buka aplikasi TikTok' + (c && c.username ? ' (@' + esc(c.username) + ')' : '') + ' → Profil → Draf / kotak masuk.</li>' +
      '<li>Tempel caption, pilih <b>Semua orang</b>, lalu Posting.</li></ol>' +
      (e.selesai || e.diminta ? '<span class="muted small">Masuk draf ' + esc(isoLabelLc(e.selesai || e.diminta)) + '</span>' : '') +
      '<div class="tt-draf-actions">' +
      '<button class="btn btn-ghost btn-sm" type="button" data-act="tt-copy" data-tt="' + no + '">' + icon('copy') + 'Salin caption</button>' +
      '<a class="btn btn-tiktok btn-sm" data-tt-app href="' + esc(tiktokAppUrl()) + '" target="_blank" rel="noopener">' + icon('tiktok') + 'Buka aplikasi TikTok</a>' +
      '<button class="btn btn-primary btn-sm" type="button" data-act="tt-posted" data-tt="' + no + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : icon('check') + 'Sudah saya posting') + '</button>' +
      '</div></div>';
  }

  function copyText(txt, okMsg) {
    var done = function () { toast(okMsg || 'Tersalin', 'ok'); };
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        if (ok) done(); else throw new Error('x');
      } catch (er) { toast('Tidak bisa menyalin otomatis. Tekan lama teksnya untuk menyalin.', 'err'); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, fallback);
    else fallback();
  }
  function ttCopyCaption(no) {
    var e = null;
    for (var i = state.tt.list.length - 1; i >= 0; i--) {
      var x = state.tt.list[i];
      if (Number(x.nomor) === no && x.status === 'draf') { e = x; break; }
    }
    if (!e) e = ttLatest(state.tt.list, no);
    var txt = e && e.caption ? String(e.caption) : '';
    if (!txt) { toast('Caption #' + no + ' kosong.', 'err'); return; }
    copyText(txt, 'Caption #' + no + ' tersalin. Tempel di TikTok.');
  }

  function ttMarkPosted(no) {
    state.busy['tt' + no] = true;
    render();
    ttMutate(no, function (list) {
      for (var i = list.length - 1; i >= 0; i--) {
        var e = list[i];
        if (Number(e.nomor) !== no || e.status !== 'draf') continue;
        e.status = 'tayang';
        e.selesai = MD.isoWib(now());
        return;
      }
      throw new ApiError(0, 'Draf TikTok #' + no + ' tidak ada lagi (mungkin sudah ditandai tayang). Muat ulang.');
    }, 'Studio: TikTok tayang #' + no).then(function () {
      toast('TikTok #' + no + ' ditandai tayang.' + (DEMO ? ' (demo)' : ''), 'ok');
      return publisherSesuaikan().catch(function () { /* status kantor menyusul di jadwal berikutnya */ });
    }, function (e) {
      toast('Belum tersimpan: ' + (e && e.message ? e.message : e), 'err');
    }).then(function () { delete state.busy['tt' + no]; render(); });
  }

  /* Setelah CEO menandai TikTok tayang: Publisher tidak lagi "Menunggu kamu" bila draf TikTok habis.
     Langsung tulis kantor/status.json lalu muat ulang Kantor, supaya tidak menunggu jadwal posting/penjaga. */
  function publisherSesuaikan() {
    var sisa = state.tt.list.filter(function (x) { return x.status === 'draf'; }).map(function (x) { return '#' + x.nomor; });
    return mutateFile(CFG.kantorStatus, function (text) {
      if (text == null) return { found: true, text: null };
      var d; try { d = JSON.parse(text); } catch (er) { return { found: true, text: text }; }
      var ubah = false;
      (d.karyawan || []).forEach(function (k) {
        if (!/publisher/i.test(String(k.peran || '') + ' ' + String(k.id || '')) || k.status !== 'menunggu-ceo') return;
        if (sisa.length) { k.tahap = 'Posting draf TikTok ' + sisa.join(', ') + ' di aplikasi TikTok'; }
        else { k.status = 'istirahat'; k.tahap = 'Siaga: jadwal posting 11.22 & 19.22 WIB'; k.progres = 100; }
        k.diperbarui = MD.isoWib(now()); ubah = true;
      });
      if (!ubah) return { found: true, text: text };
      d.diperbarui = MD.isoWib(now());
      return { found: true, text: JSON.stringify(d, null, 1) + '\n' };
    }, 'Studio: Publisher siaga setelah TikTok tayang').then(function () { return loadKantor(); });
  }

  function avatarHtml(c) {
    var name = String((c && (c.nickname || c.username)) || '?');
    var initials = name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?';
    return '<div class="avatar">' +
      (c && c.avatar_url && /^https:\/\//.test(c.avatar_url) ? '<img src="' + esc(c.avatar_url) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
      '<span>' + esc(initials) + '</span></div>';
  }

  function ttSwitch(name, label, disabled, note) {
    return '<label class="switch-row' + (disabled ? ' is-disabled' : '') + '"><span class="switch-text">' + esc(label) +
      (note ? '<span class="muted small">' + esc(note) + '</span>' : '') + '</span>' +
      '<input type="checkbox" role="switch" name="' + name + '"' + (disabled ? ' disabled' : '') + '><span class="switch" aria-hidden="true"></span></label>';
  }

  /* Panel TikTok. Mode draf (aplikasi_teraudit=false): akun, pratinjau, caption, "Kirim ke draf TikTok" + catatan apa yang dipilih nanti.
     Mode teraudit: form lengkap sesuai pedoman UX Content Posting API. */
  function openTikTok(no) {
    var row = findRow(no);
    if (!row) return;
    var c = state.tt.creator, draft = ttDraftMode();
    var wrap = $('#sheet');
    var h = '<div class="sheet-backdrop" data-act="sheet-close"></div>' +
      '<form class="sheet" id="ttForm" data-no="' + row.no + '" data-mode="' + (draft ? 'draf' : 'penuh') + '" role="dialog" aria-modal="true" aria-labelledby="ttTitle" novalidate>' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="ttTitle">' + icon('tiktok') + (draft ? 'Kirim ke draf TikTok' : 'Posting ke TikTok') + '</h2><button class="icon-btn" type="button" data-act="sheet-close" aria-label="Tutup">' + icon('x') + '</button></div>' +
      '<div class="sheet-body">';
    if (c) {
      h += '<button type="button" class="tt-account tt-account-link" data-act="tt-account" aria-label="Akun TikTok ' + esc(c.username || '') + ', buka tab Akun">' + avatarHtml(c) +
        '<div class="tt-account-text"><span class="muted small">' + (draft ? 'Masuk ke draf akun:' : 'Diposting ke akun:') + '</span>' +
        '<strong>' + esc(c.nickname || c.username) + '</strong><span class="muted small">@' + esc(c.username || '') + '</span></div>' + icon('chevronRight', 'chev') + '</button>';
    } else {
      h += '<div class="notice notice-err">' + icon('alert') + '<div><b>Akun TikTok belum diketahui.</b> ' + esc(state.tt.creatorError || 'Data akun TikTok belum dimuat.') + '</div></div>';
    }
    var dur = durationOf(row.no);
    h += '<div class="tt-preview">' + mediaHtml(row, false) + '<div class="tt-preview-text"><strong>' + esc(row.judul) + '</strong><span class="muted small">#' + row.no +
      (dur ? ' · ' + dur + ' detik' : '') + '</span><span class="muted small">Ketuk untuk memutar</span></div></div>';
    h += '<div class="field"><label for="ttCaption" class="field-label">Caption</label>' +
      '<textarea id="ttCaption" name="caption" rows="6" disabled placeholder="Memuat caption…"></textarea>' +
      '<div class="counter" aria-live="polite"><span id="ttCount">0</span> / ' + TT_MAX_CAPTION + '</div></div>';
    if (draft) {
      h += '<div class="notice notice-info tt-later" id="ttDraftNote">' + icon('info') + '<div><b>Video masuk ke draf TikTok pada slot berikutnya (11.22 / 19.22 WIB).</b>' +
        ' Setelah itu kamu yang memposting dari aplikasi TikTok. Di sana kamu memilih:<ul><li>siapa yang boleh melihat (pilih Semua orang),</li><li>komentar, Duet, dan Stitch,</li><li>label promosi bila perlu.</li></ul>' +
        '<span class="muted small">Pilihan ini muncul di Studio setelah aplikasi lolos peninjauan TikTok.</span></div></div>';
    } else {
      var opts = c && Array.isArray(c.privacy_level_options) ? c.privacy_level_options : [];
      h += '<fieldset class="field"><legend class="field-label">Siapa yang boleh melihat video ini <span class="req">wajib</span></legend><div class="radio-list">';
      opts.forEach(function (o) {
        h += '<label class="radio-row"><input type="radio" name="privacy" value="' + esc(o) + '"><span>' + esc(privacyLabel(o)) + '</span></label>';
      });
      if (!opts.length) h += '<div class="radio-row muted small">Pilihan privasi belum tersedia dari akun TikTok.</div>';
      h += '</div><div class="notice notice-warn" id="ttBcPrivacy" hidden>' + icon('info') + '<div>Konten bermerek tidak bisa diatur ke "Hanya saya".</div></div></fieldset>';
      h += '<fieldset class="field"><legend class="field-label">Izinkan penonton untuk</legend><div class="group">' +
        ttSwitch('komentar', 'Berkomentar', c && c.comment_disabled, c && c.comment_disabled ? 'Dimatikan di pengaturan akun TikTok' : '') +
        ttSwitch('duet', 'Duet (merekam video berdampingan)', c && c.duet_disabled, c && c.duet_disabled ? 'Dimatikan di pengaturan akun TikTok' : '') +
        ttSwitch('stitch', 'Stitch (memakai potongan video ini)', c && c.stitch_disabled, c && c.stitch_disabled ? 'Dimatikan di pengaturan akun TikTok' : '') + '</div></fieldset>';
      h += '<fieldset class="field"><legend class="field-label">Pengungkapan konten komersial</legend><div class="group">' +
        ttSwitch('komersial', 'Video ini mempromosikan merek, produk, atau layanan', false, 'Nyalakan bila video berisi promosi.') + '</div>' +
        '<div id="ttBc" class="bc-box" hidden><div class="group">' +
        '<label class="check-row"><input type="checkbox" name="organic"><span><b>Merek kamu sendiri</b><span class="muted small">Kamu mempromosikan diri sendiri atau bisnismu.</span></span></label>' +
        '<label class="check-row"><input type="checkbox" name="branded"><span><b>Konten bermerek</b><span class="muted small">Kamu mempromosikan merek lain atau pihak ketiga.</span></span></label></div>' +
        '<div id="ttBcLabel" class="bc-label" hidden></div></div></fieldset>';
    }
    h += '</div><div class="sheet-foot"><div id="ttErr" class="form-msg err" role="alert"></div>' +
      '<p class="consent" id="ttConsent"></p>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit" id="ttSubmit" disabled>' + icon(draft ? 'inbox' : 'tiktok') + '<span>' + (draft ? 'Kirim ke draf TikTok' : 'Posting ke TikTok') + '</span></button>' +
      '<p class="form-hint" id="ttHint" aria-live="polite"></p></div></form>';
    wrap.innerHTML = h;
    openLayer(wrap, wrap.querySelector('.sheet-head .icon-btn'));
    observePosters(wrap);
    ttValidate();
    var ta = $('#ttCaption');
    var fill = function (text) {
      if (!ta.isConnected) return;
      ta.value = String(text || '').slice(0, TT_MAX_CAPTION);
      ta.disabled = false;
      ta.placeholder = 'Tulis caption TikTok…';
      ttValidate();
    };
    if (row.captionPath) {
      state.src.getText(row.captionPath, { ref: CFG.mainRef }).then(function (r) { fill(MD.captionSection(r.text, /tiktok/i)); }, function () { fill(''); });
    } else fill('');
  }

  function closeSheet() {
    var w = $('#sheet');
    $$('video', w).forEach(function (v) { try { v.pause(); } catch (e) { /* */ } });
    closeLayer(w);
    w.innerHTML = '';
  }

  /* Validasi panel TikTok; alasan tombol nonaktif ditampilkan sebagai petunjuk (F20). */
  function ttValidate() {
    var f = $('#ttForm');
    if (!f) return null;
    var c = state.tt.creator, draft = f.getAttribute('data-mode') === 'draf';
    var cap = f.caption.value;
    $('#ttCount').textContent = cap.length;
    $('#ttCount').parentNode.classList.toggle('over', cap.length > TT_MAX_CAPTION);
    var priv = '', kom = false, org = false, br = false;
    if (!draft) {
      priv = (f.querySelector('input[name="privacy"]:checked') || {}).value || '';
      kom = f.komersial.checked; org = f.organic.checked; br = f.branded.checked;
      $('#ttBc').hidden = !kom;
      var bcActive = kom && br;
      var selfOnly = f.querySelector('input[name="privacy"][value="SELF_ONLY"]');
      if (selfOnly) {
        selfOnly.disabled = bcActive;
        selfOnly.closest('.radio-row').classList.toggle('is-disabled', bcActive);
      }
      $('#ttBcPrivacy').hidden = !bcActive;
      var lab = $('#ttBcLabel');
      if (kom && (org || br)) {
        lab.hidden = false;
        lab.textContent = br ? 'Video akan diberi label "Kemitraan berbayar".' : 'Video akan diberi label "Dipromosikan".';
      } else lab.hidden = true;
    }
    var consent = 'Dengan ' + (draft ? 'mengirim' : 'memposting') + ', kamu menyetujui <a href="' + MUSIC_URL + '" target="_blank" rel="noopener">Konfirmasi Penggunaan Musik TikTok</a>';
    if (kom && br) consent += ' dan <a href="' + BC_URL + '" target="_blank" rel="noopener">Kebijakan Konten Bermerek</a>';
    $('#ttConsent').innerHTML = consent + '.';
    var errs = [];
    if (!c) errs.push('Data akun TikTok belum tersedia.');
    var no = Number(f.getAttribute('data-no'));
    var dur = durationOf(no);
    if (c && c.max_video_post_duration_sec && dur && dur > c.max_video_post_duration_sec) {
      errs.push('Video ' + dur + ' detik, lebih panjang dari batas akun (' + c.max_video_post_duration_sec + ' detik).');
    }
    if (f.caption.disabled) errs.push('Memuat caption…');
    else if (cap.length > TT_MAX_CAPTION) errs.push('Caption terlalu panjang: kurangi ' + (cap.length - TT_MAX_CAPTION) + ' karakter.');
    if (!draft) {
      if (!priv) errs.push('Pilih siapa yang boleh melihat video ini.');
      if (kom && !org && !br) errs.push('Pilih minimal satu: Merek kamu sendiri atau Konten bermerek.');
      if (kom && br && priv === 'SELF_ONLY') errs.push('Konten bermerek tidak bisa "Hanya saya". Pilih privasi lain.');
    }
    var busy = state.busy['tt' + no];
    $('#ttSubmit').disabled = errs.length > 0 || !!busy;
    $('#ttHint').textContent = errs[0] || '';
    return { ok: !errs.length, draft: draft, priv: priv, kom: kom, org: org, br: br, caption: cap };
  }

  function ttSubmit() {
    var f = $('#ttForm');
    var v = ttValidate();
    if (!v || !v.ok) return;
    var no = Number(f.getAttribute('data-no'));
    var row = findRow(no);
    // Bentuk entri tetap sama; di mode draf pilihan yang tidak dipakai TikTok dikosongkan (null/false).
    var entry = {
      nomor: no,
      judul: row ? row.judul : '',
      caption: v.caption,
      privacy_level: v.draft ? draftPrivacy() : v.priv,
      izinkan_komentar: v.draft ? false : f.komentar.checked,
      izinkan_duet: v.draft ? false : f.duet.checked,
      izinkan_stitch: v.draft ? false : f.stitch.checked,
      brand_organic: !v.draft && v.kom && v.org,
      branded_content: !v.draft && v.kom && v.br,
      status: 'diminta',
      diminta: MD.isoWib(now()),
      selesai: null,
      publish_id: null,
      pesan: ''
    };
    state.busy['tt' + no] = true;
    $('#ttSubmit').disabled = true;
    $('#ttSubmit span').textContent = 'Mengirim…';
    ttMutate(no, function (list) {
      var cur = ttLatest(list, no);
      if (cur && cur.status === 'diminta') throw new ApiError(0, 'Video #' + no + ' sudah ada di antrean TikTok.');
      if (cur && cur.status === 'tayang') throw new ApiError(0, 'Video #' + no + ' sudah tayang di TikTok.');
      if (cur && cur.status === 'draf') throw new ApiError(0, 'Video #' + no + ' sudah ada di draf TikTok. Selesaikan di aplikasi TikTok.');
      list.push(entry);
    }, 'Studio: TikTok #' + no).then(function () {
      closeSheet();
      var mine = ttLatest(state.tt.list, no);
      var when = mine ? ttSlotLabel(mine) : '';
      toast((v.draft ? 'Masuk draf TikTok ' + when + '. Setelah itu posting dari aplikasi TikTok.' : 'Diposting ke TikTok ' + when + '.') + (DEMO ? ' (demo)' : ''), 'ok',
        { label: 'Urungkan', fn: function () { ttCancel(no, true); } });
    }, function (e) {
      if ($('#ttForm')) $('#ttErr').textContent = 'Belum terkirim: ' + (e && e.message ? e.message : e);
    }).then(function () {
      delete state.busy['tt' + no];
      if ($('#ttForm')) { $('#ttSubmit span').textContent = v.draft ? 'Kirim ke draf TikTok' : 'Posting ke TikTok'; ttValidate(); }
      render();
    });
  }

  function ttCancel(no, quiet) {
    state.busy['tt' + no] = true;
    render();
    ttMutate(no, function (list) {
      for (var i = list.length - 1; i >= 0; i--) {
        var e = list[i];
        if (Number(e.nomor) !== no) continue;
        if (e.status !== 'diminta') throw new ApiError(0, 'Permintaan TikTok #' + no + ' sudah diproses, tidak bisa dibatalkan.');
        e.status = 'dibatalkan';
        e.selesai = MD.isoWib(now());
        e.pesan = 'Dibatalkan dari Studio';
        return;
      }
      throw new ApiError(0, 'Permintaan TikTok #' + no + ' tidak ditemukan. Muat ulang.');
    }, 'Studio: batal TikTok #' + no).then(function () {
      toast('Permintaan TikTok #' + no + ' dibatalkan.' + (DEMO ? ' (demo)' : ''), 'ok');
    }, function (e) {
      toast('Belum dibatalkan: ' + (e && e.message ? e.message : e), 'err');
    }).then(function () {
      delete state.busy['tt' + no];
      render();
    });
  }

  function ttMutate(no, fn, message) {
    if (state.tt.error) return Promise.reject(new ApiError(0, state.tt.error));
    return mutateFile(CFG.ttAntrean, function (text) {
      var list = text == null ? [] : parseAntrean(text);
      fn(list);
      return { found: true, text: JSON.stringify(list, null, 2) + '\n' };
    }, message).then(function (r) {
      state.tt.list = parseAntrean(r.text);
      state.tt.sha = r.sha;
    });
  }

  /* ===== Rencana produksi berikutnya ===== */
  var PLAN_CHOICE = { ganti_konsep: 'Konsep diganti', ganti_ide: 'Ide diganti' };
  function parsePlan(text) {
    var v = JSON.parse(String(text || '').trim() || '[]');
    if (!Array.isArray(v)) throw new Error('rencana harus berupa array');
    return v;
  }
  /* "2026-12-04 01.05" (WIB) atau ISO "2026-12-04T01:05:00+07:00" */
  function parseSesi(sesi) {
    var m = /^\s*(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2})[.:](\d{2})(?::\d{2})?\s*(?:WIB)?\s*$/.exec(String(sesi || ''));
    if (m) return MD.fromWib(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    var d = new Date(sesi);
    return sesi && !isNaN(d.getTime()) ? d : null;
  }
  function sessionLabel(sesi) {
    var d = parseSesi(sesi);
    return d ? 'Sesi ' + fmtWhenLc(d) : (sesi ? 'Sesi ' + sesi : 'Sesi berikutnya');
  }
  function planRows() {
    return (state.plan.list || []).filter(function (e) { return /^(usulan|disetujui|ditolak)$/.test(e.status || 'usulan'); })
      .slice().sort(function (a, b) {
        var da = parseSesi(a.sesi), db = parseSesi(b.sesi);
        var ta = da ? da.getTime() : 0, tb = db ? db.getTime() : 0;
        return ta - tb || (a.nomor || 0) - (b.nomor || 0);
      });
  }
  function pendingPlans() { return planRows().filter(function (e) { return (e.status || 'usulan') === 'usulan'; }); }
  function planAlts(e) { return Array.isArray(e.alternatif) ? e.alternatif.filter(function (a) { return a && a.id; }) : []; }
  function altName(e, id) {
    var alts = planAlts(e);
    for (var i = 0; i < alts.length; i++) if (alts[i].id === id) return 'Pilihan ' + (i + 1);
    return 'Pilihan';
  }
  function findAlt(e, id) {
    if (!e || !id || !Array.isArray(e.alternatif)) return null;
    for (var i = 0; i < e.alternatif.length; i++) if (e.alternatif[i].id === id) return e.alternatif[i];
    return null;
  }
  function findPlan(list, no) {
    for (var i = list.length - 1; i >= 0; i--) if (Number(list[i].nomor) === Number(no) && list[i].status !== 'dibuat') return list[i];
    return null;
  }
  function styleBadges(o) {
    var b = [];
    if (o.jalur) b.push(badge('muted', 'Gaya: ' + o.jalur, 'film'));
    if (o.suara) b.push(badge('muted', 'Suara: ' + o.suara, false));
    return b.length ? '<div class="plan-style">' + b.join('') + '</div>' : '';
  }
  function scenesHtml(rows) {
    return '<ol class="scenes">' + rows.map(function (r) {
      return '<li><span class="sc-narr">“' + esc(r.narasi || '') + '”</span><span class="sc-screen">' + icon('chevronRight', 'ico-sm') + esc(r.layar || '') + '</span></li>';
    }).join('') + '</ol>';
  }
  function planDueHtml(e) {
    var d = parseSesi(e.sesi);
    if (!d) return '<span class="plan-due">' + icon('clock') + esc(sessionLabel(e.sesi)) + '</span>';
    var soon = isSoon(d);
    return '<span class="plan-due' + (soon ? ' soon' : '') + '">' + icon('clock') + 'Nilai sebelum ' + esc(fmtWhenLc(d)) + ' · ' + esc(leftLabel(d)) + '</span>';
  }

  /* isi konsep (rencana asli atau alternatif terpilih) dalam satu bentuk */
  function conceptBodyHtml(o, key, rows) {
    var h = '';
    if (o.konsep) {
      h += '<p class="plan-concept clamp" id="pc-' + key + '">' + esc(o.konsep) + '</p>' +
        (o.konsep.length > 140 ? '<button type="button" class="more-btn" data-act="plan-more" aria-expanded="false" aria-controls="pc-' + key + '">Baca selengkapnya' + icon('chevronDown', 'ico-sm') + '</button>' : '');
    }
    h += styleBadges(o);
    if (rows.length || o.alasan_gaya) {
      h += '<details class="disclosure"><summary>' + icon('film') + '<span>Alur adegan' + (rows.length ? ' (' + rows.length + ')' : '') + '</span>' + icon('chevronDown', 'chev') + '</summary>' +
        (rows.length ? scenesHtml(rows) : '') + (o.alasan_gaya ? '<p class="small muted plan-why">Kenapa gaya ini: ' + esc(o.alasan_gaya) + '</p>' : '') + '</details>';
    }
    return h;
  }
  function planThumbHtml(prevRel, label) {
    var prev = prevRel ? MD.resolveRepoPath('produksi', prevRel) : '';
    return prev ? '<button class="plan-thumb" type="button" data-act="zoom" data-label="' + esc(label) + '" data-poster="' + esc(prev) + '" data-ref="' + CFG.mainRef + '" aria-label="Perbesar ' + esc(label) + '"><span class="ph skel-bg" aria-hidden="true"></span></button>'
      : '<div class="plan-thumb">' + icon('film') + '</div>';
  }

  function planCardHtml(e) {
    var no = Number(e.nomor), st = e.status || 'usulan', busy = state.busy['plan' + no];
    var alts = planAlts(e);
    var alt = st === 'ditolak' && e.pilihan_pemilik === 'ganti_konsep' ? findAlt(e, e.alternatif_dipilih) : null;
    var ideaOut = st === 'ditolak' && e.pilihan_pemilik === 'ganti_ide';
    var konsepOwn = st === 'ditolak' && e.pilihan_pemilik === 'ganti_konsep' && !alt; // "tidak ada yang cocok" + catatan
    // yang akan diproduksi: alternatif terpilih, atau rencana asli
    var shown = alt || e;
    var b = st === 'disetujui' ? badge('ok', 'Disetujui') : st === 'ditolak' ? badge('orange', PLAN_CHOICE[e.pilihan_pemilik] || 'Diganti', 'shuffle') : badge('wait', 'Perlu dinilai');
    var h = '<article class="plan' + (st === 'usulan' ? ' is-due' : '') + '" data-plan="' + no + '"><div class="plan-top">';
    h += planThumbHtml(shown.preview, alt ? altName(e, alt.id) + ': ' + (alt.judul || '') : 'Gambar rencana #' + no);
    h += '<div class="plan-main"><div class="meta">' + b + '<span>#' + no + (alt ? ' · ' + esc(altName(e, alt.id)) : '') + '</span></div>' +
      '<h3>' + esc(ideaOut ? 'Ide lain dari daftar' : (shown.judul || e.judul || ('Rencana #' + no))) + '</h3>' +
      (st === 'usulan' ? planDueHtml(e) : '<span class="plan-due">' + icon('clapper') + esc(sessionLabel(e.sesi)) + '</span>') + '</div></div>';
    if (ideaOut) {
      h += '<div class="note note-info"><span class="note-label">Ide diganti</span>Sesi produksi akan mengambil ide lain dari daftar ide.' +
        (e.catatan_pemilik ? '<div class="mt8"><b>Catatanmu:</b> ' + esc(e.catatan_pemilik) + '</div>' : '') + '</div>';
    } else {
      if (e.topik) h += '<p class="plan-topic"><b>Ide:</b> ' + esc(e.topik) + '</p>';
      if (konsepOwn) {
        h += '<div class="note note-info"><span class="note-label">Konsep dari catatanmu</span>' + esc(e.catatan_pemilik || '') + '</div>';
      } else {
        h += conceptBodyHtml(shown, alt ? no + '-' + alt.id : no, Array.isArray(alt ? alt.uji_ringkas : e.uji_baris) ? (alt ? alt.uji_ringkas : e.uji_baris) : []);
        if (alt && e.catatan_pemilik) h += '<div class="note note-info"><span class="note-label">Catatanmu</span>' + esc(e.catatan_pemilik) + '</div>';
      }
    }
    if (alt || ideaOut || konsepOwn) {
      // rencana asli dilipat agar tidak tertukar dengan yang akan dibuat
      h += '<details class="disclosure plan-orig"><summary>' + icon('list') + '<span>' + (ideaOut ? 'Rencana awal' : 'Konsep awal') + ': ' + esc(e.judul || '') + '</span>' + icon('chevronDown', 'chev') + '</summary>' +
        (e.konsep ? '<p class="small">' + esc(e.konsep) + '</p>' : '') + styleBadges(e) + '</details>';
    }
    if (st === 'usulan') {
      h += '<div class="plan-actions">' +
        '<button class="btn btn-primary" type="button" data-act="plan-approve"' + (busy ? ' disabled' : '') + '>' + (busy ? '<i class="spinner" aria-hidden="true"></i>Menyimpan…' : icon('check') + 'Setujui rencana') + '</button>' +
        '<button class="btn btn-ghost" type="button" data-act="plan-alt"' + (busy ? ' disabled' : '') + '>' + icon('images') + (alts.length ? 'Pilih konsep lain (' + alts.length + ')' : 'Ganti konsep') + '</button>' +
        '<button class="btn btn-rev" type="button" data-act="plan-idea"' + (busy ? ' disabled' : '') + '>' + icon('shuffle') + 'Ganti ide</button></div>';
    } else {
      h += '<div class="plan-judged">' + (st === 'disetujui' ? 'Kamu setujui' : 'Kamu ganti') + (e.dinilai ? ' ' + esc(isoLabelLc(e.dinilai)) : '') + '. Bisa diubah sampai sesi dimulai.</div>' +
        '<div class="item-actions">' + (st === 'ditolak' ? '<button class="btn btn-ghost btn-sm" type="button" data-act="' + (ideaOut ? 'plan-idea' : 'plan-alt') + '"' + (busy ? ' disabled' : '') + '>' + icon('pencil') + 'Ubah pilihan</button>' : '') +
        '<button class="btn btn-quiet btn-sm" type="button" data-act="plan-undo"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : icon('undo') + 'Batalkan penilaian') + '</button></div>';
    }
    return h + '</article>';
  }

  function planSectionHtml() {
    if (!state.plan.loaded) return '';
    var rows = planRows(), pending = pendingPlans().length;
    var h = '<section class="stack" id="planSection" aria-labelledby="planH">' + sectionHead('Rencana sesi berikutnya', 'list', rows.length ? countPill(pending ? pending + ' perlu dinilai' : 'sudah dinilai', pending ? 'wait' : 'ok') : '', null, 'planH');
    if (state.plan.error) h += '<div class="notice notice-err">' + icon('alert') + '<div>' + esc(state.plan.error) + '</div></div>';
    if (!rows.length) return h + emptyHtml('clapper', 'Belum ada rencana', 'Rencana dibuat di akhir setiap sesi produksi.') + '</section>';
    h += '<p class="section-sub">Tidak dinilai sampai sesi mulai? Rencana dipakai apa adanya.</p>';
    return h + '<div class="list">' + rows.map(planCardHtml).join('') + '</div></section>';
  }

  function planMutate(no, fn, message) {
    if (state.plan.error) return Promise.reject(new ApiError(0, state.plan.error));
    return mutateFile(CFG.rencana, function (text) {
      var list = text == null ? [] : parsePlan(text);
      var e = findPlan(list, no);
      if (!e) throw new ApiError(404, 'Rencana #' + no + ' tidak ada lagi atau sudah dibuat. Muat ulang.');
      fn(e);
      return { found: true, text: JSON.stringify(list, null, 2) + '\n' };
    }, message).then(function (r) { state.plan.list = parsePlan(r.text); });
  }

  function planAction(no, kind, choice, note, altId) {
    var key = 'plan' + no;
    if (state.busy[key]) return Promise.resolve();
    state.busy[key] = true;
    render();
    var msg, fn, ok, undo = { label: 'Urungkan', fn: function () { planAction(no, 'undo'); } };
    if (kind === 'approve') {
      msg = 'Studio: setujui rencana #' + no; ok = 'Rencana #' + no + ' disetujui.';
      fn = function (e) {
        if (e.status === 'dibuat') throw new ApiError(0, 'Rencana #' + no + ' sudah dibuat.');
        e.status = 'disetujui'; e.pilihan_pemilik = null; e.catatan_pemilik = ''; e.dinilai = MD.isoWib(now());
        if ('alternatif_dipilih' in e || Array.isArray(e.alternatif)) e.alternatif_dipilih = null;
      };
    } else if (kind === 'reject') {
      // Format data tetap: ganti konsep/ide dicatat sebagai status "ditolak" + pilihan_pemilik.
      msg = 'Studio: tolak rencana #' + no;
      ok = choice === 'ganti_ide' ? 'Rencana #' + no + ': sesi berikutnya memakai ide lain.' : 'Rencana #' + no + ': konsep diganti.';
      fn = function (e) {
        if (e.status === 'dibuat') throw new ApiError(0, 'Rencana #' + no + ' sudah dibuat.');
        if (altId && !findAlt(e, altId)) throw new ApiError(0, 'Konsep pilihanmu tidak ada lagi di rencana #' + no + '. Muat ulang.');
        e.status = 'ditolak'; e.pilihan_pemilik = choice; e.catatan_pemilik = MD.cleanNote(note || ''); e.dinilai = MD.isoWib(now());
        if (choice === 'ganti_konsep' || 'alternatif_dipilih' in e || Array.isArray(e.alternatif)) e.alternatif_dipilih = choice === 'ganti_konsep' ? (altId || null) : null;
      };
      if (altId) { var pe = findPlan(state.plan.list, no), pa = findAlt(pe, altId); ok = 'Rencana #' + no + ' memakai ' + altName(pe, altId) + (pa && pa.judul ? ': ' + pa.judul : '') + '.'; }
    } else {
      undo = null;
      msg = 'Studio: batal nilai rencana #' + no; ok = 'Penilaian rencana #' + no + ' dibatalkan.';
      fn = function (e) {
        if (e.status === 'dibuat') throw new ApiError(0, 'Rencana #' + no + ' sudah dibuat, penilaian tidak bisa dibatalkan.');
        e.status = 'usulan'; e.pilihan_pemilik = null; e.catatan_pemilik = ''; e.dinilai = null;
        if ('alternatif_dipilih' in e || Array.isArray(e.alternatif)) e.alternatif_dipilih = null;
      };
    }
    return planMutate(no, fn, msg).then(function () {
      toast(ok + (DEMO ? ' (demo)' : ''), 'ok', undo);
    }, function (e) {
      toast('Rencana #' + no + ' belum tersimpan: ' + (e && e.message ? e.message : e), 'err');
    }).then(function () { delete state.busy[key]; render(); });
  }

  function altCardHtml(e, a, i) {
    var prev = a.preview ? MD.resolveRepoPath('produksi', a.preview) : '';
    return '<label class="alt-card" data-alt="' + esc(a.id) + '"><input type="radio" name="alt" value="' + esc(a.id) + '" aria-label="Pilihan ' + (i + 1) + ': ' + esc(a.judul || a.id) + '">' +
      (prev ? '<span class="alt-img" data-poster="' + esc(prev) + '" data-ref="' + CFG.mainRef + '"><span class="ph skel-bg" aria-hidden="true"></span></span>' : '<span class="alt-img">' + icon('film') + '</span>') +
      '<span class="alt-body"><span class="alt-id">Pilihan ' + (i + 1) + '</span><b>' + esc(a.judul || a.id) + '</b>' +
      (a.konsep ? '<span class="alt-desc">' + esc(a.konsep) + '</span>' : '') + '</span>' +
      '<span class="alt-check" aria-hidden="true">' + icon('check') + '</span></label>';
  }
  /* Rekomendasi konsep dikelompokkan per jalur: "Lemo-Opuscar · gaya" → kelompok Lemo-Opuscar, gaya "gaya" */
  var ALT_GROUPS = ['Lemo-Opuscar', 'Remotion', 'HyperFrames'];
  function altSplit(a) {
    var j = String(a.jalur || '').trim();
    for (var g = 0; g < ALT_GROUPS.length; g++) {
      var n = ALT_GROUPS[g];
      if (j.toLowerCase().indexOf(n.toLowerCase()) === 0) return { group: n, gaya: j.slice(n.length).replace(/^\s*[·\-–:]\s*/, '') };
    }
    return { group: 'Lainnya', gaya: j };
  }
  function altItemHtml(e, a, i) {
    var sp = altSplit(a), rows = Array.isArray(a.uji_ringkas) ? a.uji_ringkas : [];
    var prev = a.preview ? MD.resolveRepoPath('produksi', a.preview) : '';
    var lbl = 'Pilihan ' + (i + 1) + ': ' + (a.judul || a.id);
    return '<div class="alt-item' + (prev ? ' has-thumb' : '') + '">' +
      (prev ? '<button type="button" class="alt-thumb" data-act="zoom" data-hide-err="1" data-label="' + esc('Contoh gaya, bukan video final. ' + lbl) + '" data-poster="' + esc(prev) + '" data-ref="' + CFG.mainRef + '" aria-label="Perbesar contoh gaya ' + esc(lbl) + '"><span class="ph skel-bg" aria-hidden="true"></span></button>' : '') +
      '<label class="alt-card alt-row" data-alt="' + esc(a.id) + '"><input type="radio" name="alt" value="' + esc(a.id) + '" aria-label="' + esc(lbl) + '">' +
      '<span class="alt-body"><span class="alt-id">Pilihan ' + (i + 1) + (sp.gaya ? ' · Gaya: ' + esc(sp.gaya) : '') + '</span><b>' + esc(a.judul || a.id) + '</b>' +
      (a.konsep ? '<span class="alt-desc">' + esc(a.konsep) + '</span>' : '') +
      (prev ? '<span class="alt-sample small muted">Contoh gaya — bukan video final</span>' : '') +
      '</span><span class="alt-check" aria-hidden="true">' + icon('check') + '</span></label>' +
      (a.alasan_gaya || a.suara || rows.length ? '<details class="alt-uji"><summary>Alasan, suara' + (rows.length ? ' &amp; ' + rows.length + ' adegan' : '') + '</summary>' +
        (a.alasan_gaya ? '<p class="alt-why small muted">Kenapa gaya ini: ' + esc(a.alasan_gaya) + '</p>' : '') +
        (a.suara ? '<p class="alt-why small muted">Suara: ' + esc(a.suara) + '</p>' : '') +
        (rows.length ? scenesHtml(rows) : '') + '</details>' : '') + '</div>';
  }
  function altGroupsHtml(e, alts, checkedId) {
    var groups = {}, order = ALT_GROUPS.concat(['Lainnya']);
    alts.forEach(function (a, i) { var g = altSplit(a).group; (groups[g] = groups[g] || []).push({ a: a, i: i }); });
    var first = true, h = '';
    order.forEach(function (g) {
      if (!groups[g]) return;
      var open = first || groups[g].some(function (x) { return x.a.id === checkedId; });
      first = false;
      h += '<details class="alt-group"' + (open ? ' open' : '') + '><summary><span>' + esc(g) + '</span><span class="muted small">' + groups[g].length + ' konsep</span>' + icon('chevronRight', 'chev') + '</summary>' +
        '<div class="alt-list">' + groups[g].map(function (x) { return altItemHtml(e, x.a, x.i); }).join('') + '</div></details>';
    });
    return h;
  }
  function altDetailHtml(e, a) {
    if (!a) return '';
    var rows = Array.isArray(a.uji_ringkas) ? a.uji_ringkas : [];
    var prev = a.preview ? MD.resolveRepoPath('produksi', a.preview) : '';
    return '<div class="alt-detail-head"><span class="alt-id">' + esc(altName(e, a.id)) + '</span><b>' + esc(a.judul || '') + '</b></div>' +
      (a.konsep ? '<p>' + esc(a.konsep) + '</p>' : '') + styleBadges(a) +
      (rows.length ? scenesHtml(rows) : '') +
      (a.alasan_gaya ? '<p class="small muted">Kenapa gaya ini: ' + esc(a.alasan_gaya) + '</p>' : '') +
      (prev ? '<button type="button" class="alt-zoom" data-act="zoom" data-label="' + esc(altName(e, a.id) + ': ' + (a.judul || '')) + '" data-poster="' + esc(prev) + '" data-ref="' + CFG.mainRef + '" aria-label="Perbesar gambar ' + esc(altName(e, a.id)) + '"><span class="ph skel-bg" aria-hidden="true"></span><span class="alt-zoom-hint">' + icon('zoom', 'ico-sm') + 'Perbesar</span></button>' : '');
  }

  function sheetShell(id, title, ic, body, submitHtml, attrs) {
    return '<div class="sheet-backdrop" data-act="sheet-close"></div>' +
      '<form class="sheet" id="' + id + '" ' + (attrs || '') + ' role="dialog" aria-modal="true" aria-labelledby="' + id + 'Title" novalidate>' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="' + id + 'Title">' + (ic ? icon(ic) : '') + esc(title) + '</h2><button class="icon-btn" type="button" data-act="sheet-close" aria-label="Tutup">' + icon('x') + '</button></div>' +
      '<div class="sheet-body">' + body + '</div><div class="sheet-foot">' + submitHtml + '</div></form>';
  }

  /* Ganti konsep: pilih satu dari alternatif (positif, oranye) atau "Tidak ada yang cocok" + catatan (F3, F18) */
  function openPlanAlt(no) {
    var e = findPlan(state.plan.list, no);
    if (!e) return;
    var alts = planAlts(e);
    var body = '<p class="sheet-sub">' + esc(e.judul || '') + ' · ' + esc(sessionLabel(e.sesi)) + '<br>Idenya tetap; pilih cara penyajian lain' + (alts.length ? ' dari ' + alts.length + ' rekomendasi konsep berikut.' : '.') + '</p>';
    if (alts.length) {
      body += '<fieldset class="field"><legend class="sr-only">Konsep pengganti</legend>' +
        '<div class="alt-groups">' + altGroupsHtml(e, alts, e.status === 'ditolak' && e.pilihan_pemilik === 'ganti_konsep' ? e.alternatif_dipilih : '') + '</div>' +
        '<label class="radio-row alt-none"><input type="radio" name="alt" value="none"><span><b>Tidak ada yang cocok</b><span class="muted small">Tulis konsep yang kamu mau di catatan.</span></span></label></fieldset>';
    }
    body += '<div class="field"><label for="planNote" class="field-label">Catatan untuk sesi produksi <span class="req" id="planNoteReq" hidden>wajib</span></label>' +
      '<textarea id="planNote" name="catatan" rows="3" maxlength="500" placeholder="Contoh: pakai cerita kos-kosan, jangan restoran"></textarea></div>';
    var foot = '<div id="planErr" class="form-msg err" role="alert"></div>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit" id="planSubmit" disabled>' + icon('check') + '<span>Pakai konsep ini</span></button><p class="form-hint" id="planHint" aria-live="polite"></p>';
    var wrap = $('#sheet');
    wrap.innerHTML = sheetShell('planForm', 'Ganti konsep · rencana #' + no, 'images', body, foot, 'data-plan="' + no + '" data-mode="ganti_konsep"');
    var f = $('#planForm');
    if (e.status === 'ditolak' && e.pilihan_pemilik === 'ganti_konsep') {
      var ar = f.querySelector('input[name="alt"][value="' + (e.alternatif_dipilih || 'none') + '"]');
      if (ar) ar.checked = true;
      f.catatan.value = e.catatan_pemilik || '';
    }
    openLayer(wrap, wrap.querySelector('.sheet-head .icon-btn'));
    planValidate();
    observePosters(wrap);
    var sel = f.querySelector('.alt-card input:checked');
    if (sel) sel.closest('.alt-card').scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  /* Ganti ide: satu-satunya aksi merah; catatan opsional */
  function openPlanIdea(no) {
    var e = findPlan(state.plan.list, no);
    if (!e) return;
    var body = '<p class="sheet-sub">' + esc(e.judul || '') + ' · ' + esc(sessionLabel(e.sesi)) + '<br>Sesi produksi akan mengambil ide lain dari daftar ide.</p>' +
      '<div class="field"><label for="planNote" class="field-label">Catatan (opsional)</label>' +
      '<textarea id="planNote" name="catatan" rows="3" maxlength="500" placeholder="Contoh: jangan bahas QRIS dulu, fiturnya belum rilis"></textarea></div>';
    var foot = '<div id="planErr" class="form-msg err" role="alert"></div>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit" id="planSubmit">' + icon('shuffle') + '<span>Ganti ide</span></button><p class="form-hint" id="planHint"></p>';
    var wrap = $('#sheet');
    wrap.innerHTML = sheetShell('planForm', 'Ganti ide · rencana #' + no, 'shuffle', body, foot, 'data-plan="' + no + '" data-mode="ganti_ide"');
    var f = $('#planForm');
    if (e.status === 'ditolak' && e.pilihan_pemilik === 'ganti_ide') f.catatan.value = e.catatan_pemilik || '';
    openLayer(wrap, f.catatan);
  }

  function planValidate() {
    var f = $('#planForm');
    if (!f) return null;
    var no = Number(f.getAttribute('data-plan'));
    var choice = f.getAttribute('data-mode');
    var e = findPlan(state.plan.list, no);
    var note = f.catatan.value.trim();
    if (choice === 'ganti_ide') return { ok: true, choice: choice, note: note, alt: null };
    var hasAlts = !!f.querySelector('input[name="alt"]');
    var alt = (f.querySelector('input[name="alt"]:checked') || {}).value || '';
    var needNote = !hasAlts || alt === 'none';
    $('#planNoteReq').hidden = !needNote;
    $$('.alt-card', f).forEach(function (c) { c.classList.toggle('is-selected', c.getAttribute('data-alt') === alt); });
    var det = $('#altDetail');
    if (det) {
      var a = alt && alt !== 'none' ? findAlt(e, alt) : null;
      det.hidden = !a;
      if (a && det.getAttribute('data-for') !== alt) { det.innerHTML = altDetailHtml(e, a); det.setAttribute('data-for', alt); $$('[data-poster]', det).forEach(loadPoster); }
    }
    var submitLabel = needNote ? 'Kirim catatan konsep' : alt ? 'Pakai ' + altName(e, alt) : 'Pakai konsep ini';
    $('#planSubmit span').textContent = submitLabel;
    var hint = hasAlts && !alt ? 'Pilih satu konsep di atas, atau "Tidak ada yang cocok".'
      : needNote && !note ? 'Tulis konsep seperti apa yang kamu mau.' : '';
    $('#planSubmit').disabled = !!hint;
    $('#planHint').textContent = hint;
    return { ok: !hint, choice: choice, note: note, alt: alt && alt !== 'none' ? alt : null };
  }

  /* ===== Komponen HTML ===== */
  function playBtnHtml() { return '<button class="play-btn" type="button" data-act="play" aria-label="Putar video">' + icon('play') + '</button>'; }

  function mediaHtml(row, withBadge) {
    if (!row.videoPath) return '<div class="media"><div class="ph">' + icon('film') + '<span>Video belum tersedia</span></div></div>';
    return '<div class="media" data-poster="' + esc(row.posterPath) + '" data-video="' + esc(row.videoPath) + '" data-srt="' + esc(row.srtPath) + '">' +
      '<div class="ph skel-bg" aria-hidden="true"></div>' +
      (withBadge ? '<span class="media-chip">#' + row.no + '</span>' : '') +
      playBtnHtml() + '</div>';
  }

  /* poster besar di kartu Hari ini: ketuk -> modal layar penuh untuk menonton */
  function posterBtnHtml(row) {
    if (!row.videoPath) return '<div class="vposter">' + icon('film') + '</div>';
    return '<button class="vposter" type="button" data-act="modal" data-poster="' + esc(row.posterPath) + '" aria-label="Tonton video #' + row.no + ': ' + esc(row.judul) + '">' +
      '<span class="ph skel-bg" aria-hidden="true"></span><span class="play-btn" aria-hidden="true">' + icon('play') + '</span></button>';
  }

  function thumbHtml(row) {
    if (!row.videoPath) return '<div class="thumb">' + icon('film') + '</div>';
    return '<button class="thumb" type="button" data-act="modal" data-no="' + row.no + '" data-poster="' + esc(row.posterPath) + '" aria-label="Putar video #' + row.no + '">' +
      '<span class="ph skel-bg" aria-hidden="true"></span><span class="mini-play">' + icon('play') + '</span></button>';
  }

  function captionHtml(row) {
    return '<details class="disclosure" data-caption="' + esc(row.captionPath) + '"><summary>' + icon('list') + '<span>Caption</span>' + icon('chevronDown', 'chev') + '</summary>' +
      '<div class="caption-text">Memuat…</div>' +
      '<div class="caption-actions" hidden><button class="btn btn-ghost btn-sm" type="button" data-act="copy">' + icon('copy') + 'Salin caption</button></div></details>';
  }

  function emptyHtml(ic, title, text, action) {
    return '<div class="empty"><span class="empty-ico">' + icon(ic) + '</span><strong>' + esc(title) + '</strong>' +
      (text ? '<p>' + esc(text) + '</p>' : '') + (action || '') + '</div>';
  }
  function pageHead(title, sub, extra) {
    return '<header class="page-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p class="page-sub">' + sub + '</p>' : '') + '</div>' + (extra || '') + '</header>';
  }
  function sectionHead(title, ic, extra, id, hid) {
    return '<div class="section-head"' + (id ? ' id="' + id + '"' : '') + '><h2' + (hid ? ' id="' + hid + '"' : '') + '>' + (ic ? icon(ic) : '') + esc(title) + '</h2>' + (extra || '') + '</div>';
  }
  function countPill(n, kind) { return '<span class="count-pill ' + (kind || '') + '">' + n + '</span>'; }

  function errorHtml() {
    var e = state.error;
    var showSet = !DEMO && (e.status === 401 || e.status === 403 || e.status === 404);
    return '<div class="notice notice-err">' + icon('alert') + '<div><b>Data belum bisa dimuat.</b> ' + esc(e.message || String(e)) +
      '<div class="row-actions"><button class="btn btn-primary btn-sm" type="button" data-act="reload">' + icon('refresh') + 'Coba lagi</button>' +
      (showSet ? '<button class="btn btn-ghost btn-sm" type="button" data-act="goto" data-tab="akun">' + icon('key') + 'Buka tab Akun</button>' : '') + '</div></div></div>';
  }

  function skeletonHtml() {
    return '<div class="skel" style="height:28px;width:45%;margin:6px 0 4px"></div><div class="skel" style="height:16px;width:60%;margin-bottom:6px"></div>' +
      '<div class="tickets"><div class="skel" style="height:132px;border-radius:12px"></div><div class="skel" style="height:132px;border-radius:12px"></div></div>' +
      '<div class="skel-card"><div style="padding:16px"><div class="skel" style="height:20px;width:50%"></div><div class="skel" style="height:44px;margin-top:12px"></div><div class="skel" style="height:44px;margin-top:8px"></div></div></div>';
  }

  function noTokenHtml() {
    return emptyHtml('key', 'Sambungkan GitHub dulu', 'Studio perlu kunci GitHub untuk membaca video dan jadwal dari bawaulin-konten.',
      '<div class="empty-actions"><button class="btn btn-primary" type="button" data-act="goto" data-tab="akun">' + icon('key') + 'Masukkan kunci</button>' +
      '<a class="btn btn-ghost" href="?demo=1">' + icon('flask') + 'Coba mode demo</a></div>');
  }

  function rowsBy(fn) { return state.posting ? state.posting.rows.filter(fn) : []; }
  function waitingRows() { return rowsBy(function (r) { return r.acc === 'wait' && !r.posted; }); }
  function scheduledRows() { return rowsBy(function (r) { return r.acc === 'ok' && !r.posted; }); }
  function postedRows() {
    return rowsBy(function (r) { return r.posted; }).sort(function (a, b) {
      var ta = a.diposting.date ? a.diposting.date.getTime() : 0, tb = b.diposting.date ? b.diposting.date.getTime() : 0;
      return tb - ta || b.order - a.order;
    });
  }
  function revisionRows() { return rowsBy(function (r) { return r.acc === 'rev' && !r.posted; }); }
  function doneNote(s) {
    var x = String(s || '').replace(/^\s*revisi selesai\s*[:\-–]?\s*/i, '');
    return x ? x.charAt(0).toUpperCase() + x.slice(1) : 'Revisi sudah dikerjakan.';
  }
  function revisionDoneRows() { return rowsBy(function (r) { return /revisi selesai/i.test(r.catatan); }); }
  function titleFor(no) {
    var r = findRow(no);
    if (r) return r.judul;
    var p = findPlan(state.plan.list || [], no);
    return p ? p.judul : '';
  }

  /* ===== Layar: Hari ini ===== */
  /* Ciri khas: dua slot tayang berikutnya sebagai tiket pos */
  function ticketsHtml() {
    var slots = MD.postingSlots(now(), 2), ig = scheduledRows(), tt = state.tt.loaded ? ttPendingOrdered() : [];
    var h = '<section aria-labelledby="slotH"><div class="trail-head"><h2 id="slotH">Slot tayang berikutnya</h2><span>Instagram · TikTok</span></div><div class="tickets mt8">';
    slots.forEach(function (s, i) {
      var r = ig[i], t = tt[i];
      h += '<a class="ticket' + (r ? '' : ' ticket-empty') + '" href="#jadwal" data-act="goto" data-tab="jadwal">' +
        '<span class="ticket-top"><span>' + esc(fmtDay(s)) + '</span><span>' + esc(leftLabel(s)) + '</span></span>' +
        '<span class="ticket-time">' + MD.timeLabel(s) + '<small>WIB</small></span><span class="ticket-rule" aria-hidden="true"></span>' +
        '<span class="ticket-title">' + (r ? esc(r.judul) : 'Kosong — acc video untuk mengisi') + '</span>' +
        '<span class="ticket-chips">' + (r ? badge('ok', 'IG #' + r.no, 'instagram') : '') + (t ? badge('tt', 'TikTok #' + t.nomor, 'tiktok') : '') + '</span></a>';
    });
    return h + '</div></section>';
  }

  /* Keputusan hari ini: video perlu acc + rencana perlu dinilai, masing-masing dengan tenggat */
  function decisionsHtml(waiting) {
    var posts = [], filled = scheduledRows().length;
    var slots = MD.postingSlots(now(), filled + waiting.length);
    waiting.forEach(function (r, i) {
      var due = slots[filled + i];
      posts.push({ kind: 'video', t: due.getTime(), html: '<li><button class="post is-video" type="button" data-act="jump" data-target="v-' + r.no + '">' +
        '<span class="post-mark" aria-hidden="true"><i></i></span><span class="post-main"><b>#' + r.no + ' ' + esc(r.judul) + '</b><span>Tonton & putuskan</span></span>' +
        '<span class="post-due' + (isSoon(due) ? ' soon' : '') + '"><b>' + MD.timeLabel(due) + '</b><span>' + esc(fmtDay(due)) + ' · ' + esc(leftLabel(due)) + '</span></span></button></li>' });
    });
    pendingPlans().forEach(function (e) {
      var d = parseSesi(e.sesi);
      posts.push({ kind: 'plan', t: d ? d.getTime() : Infinity, html: '<li><button class="post is-plan" type="button" data-act="goto" data-tab="produksi">' +
        '<span class="post-mark" aria-hidden="true"><i></i></span><span class="post-main"><b>Rencana #' + e.nomor + ' ' + esc(e.judul || '') + '</b><span>Nilai rencana</span></span>' +
        (d ? '<span class="post-due' + (isSoon(d) ? ' soon' : '') + '"><b>' + MD.timeLabel(d) + '</b><span>' + esc(fmtDay(d)) + ' · ' + esc(leftLabel(d)) + '</span></span>' : '<span></span>') + '</button></li>' });
    });
    (state.tt.list || []).filter(function (e) { return e.status === 'draf'; }).forEach(function (e) {
      var d = new Date(e.selesai || e.diminta);
      posts.push({ kind: 'tt', t: -Infinity, html: '<li><button class="post is-tt" type="button" data-act="goto" data-tab="jadwal" data-anchor="ttDrafts">' +
        '<span class="post-mark" aria-hidden="true"><i></i></span><span class="post-main"><b>TikTok #' + e.nomor + ' ' + esc(e.judul || '') + '</b><span>Posting dari draf TikTok</span></span>' +
        '<span class="post-due soon"><b>Sekarang</b><span>' + (isNaN(d.getTime()) ? 'draf siap' : 'draf sejak ' + esc(fmtDay(d).toLowerCase())) + '</span></span></button></li>' });
    });
    posts.sort(function (a, b) { return a.t - b.t; });
    var h = '<section class="card decide" aria-labelledby="decideH"><div class="card-head"><h2 id="decideH">Keputusan hari ini</h2>' +
      (posts.length ? countPill(posts.length + ' · urut tenggat', 'wait') : '') + '</div>' +
      '';
    if (!posts.length) return h + '<div class="decide-done">' + icon('checkCircle') + '<span>Tidak ada yang perlu diputuskan. Video baru datang setelah sesi ' + esc(nextSessionText()) + '.</span></div></section>';
    var LIMIT = 3, open = state.decideOpen || posts.length <= LIMIT;
    var list = '<ol class="posts" id="decideList">' + posts.map(function (p, i) {
      return i >= LIMIT && !open ? p.html.replace('<li>', '<li hidden>') : p.html;
    }).join('') + '</ol>';
    var more = open ? '' : '<button type="button" class="more-btn decide-more" data-act="decide-more" aria-controls="decideList" aria-expanded="false">Tampilkan ' + (posts.length - LIMIT) + ' lagi' + icon('chevronDown', 'ico-sm') + '</button>';
    return h + list + more + '</section>';
  }

  function renderReview() {
    var waiting = waitingRows();
    var rows = rowsBy(function (r) { return !r.posted && (r.acc === 'wait' || (r.acc === 'ok' && state.recentAcc[r.no])); });
    var w = MD.wib(now());
    var h = pageHead('Hari ini', esc(HARI_PANJANG[w.dow] + ', ' + MD.dateLabel(now()).replace(/^\w+, /, '')));
    h += decisionsHtml(waiting);
    h += sectionHead('Video menunggu acc', 'inbox', waiting.length ? countPill(waiting.length, 'wait') : '');
    if (!rows.length) {
      h += emptyHtml('checkCircle', 'Semua video sudah diputuskan', 'Video baru muncul setelah sesi produksi ' + nextSessionText() + '.');
    }
    rows.forEach(function (r) {
      var busy = state.busy[r.no];
      if (r.acc === 'ok') {
        h += '<article class="vcard card-acc' + (state.justAcc === r.no ? ' just-acc' : '') + '" data-no="' + r.no + '" id="v-' + r.no + '"><div class="vtop">' + posterBtnHtml(r) +
          '<div class="vside"><div class="meta">' + badge('ok', 'Acc') + '<span>#' + r.no + '</span></div><h3>' + esc(r.judul) + '</h3>' +
          '<div class="vstate">' + icon('instagram') + '<span>Tayang di Instagram <b>' + esc(slotLabelFor(r.no)) + '</b></span></div>' +
          '<button class="btn btn-quiet btn-sm" type="button" data-act="unacc"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : icon('undo') + 'Batalkan acc') + '</button></div></div>' +
          '<div class="vbottom">' + ttLineHtml(r, { also: true }) + '</div></article>';
        return;
      }
      h += '<article class="vcard" data-no="' + r.no + '" id="v-' + r.no + '"><div class="vtop">' + posterBtnHtml(r) +
        '<div class="vside"><div class="meta">' + badge('wait', 'Menunggu acc') + '<span>#' + r.no + '</span></div>' +
        '<h3>' + esc(r.judul) + '</h3>' +
        '<span class="small muted">Ketuk poster untuk menonton</span>' +
        '<div class="actions vactions" data-role="main-actions">' +
        '<button class="btn btn-primary" type="button" data-act="acc"' + (busy ? ' disabled' : '') + '>' + (busy ? '<i class="spinner" aria-hidden="true"></i>Menyimpan…' : icon('check') + 'Acc') + '</button>' +
        '<button class="btn btn-rev" type="button" data-act="open-rev"' + (busy ? ' disabled' : '') + '>' + icon('pencil') + 'Revisi</button></div></div></div>' +
        '<div class="vbottom">' + revFormHtml(r.no, '') +
        (r.catatan ? '<div class="note note-info"><span class="note-label">Catatan produksi</span>' + esc(r.catatan) + '</div>' : '') +
        captionHtml(r) + '</div></article>';
    });
    h += ticketsHtml();
    return h;
  }

  function revFormHtml(no, value, edit) {
    return '<form class="rev-form" hidden>' +
      '<label for="rev-' + no + '" class="field-label">Apa yang perlu diubah? <span class="req">wajib</span></label>' +
      '<textarea id="rev-' + no + '" name="note" required maxlength="500" rows="3" placeholder="Contoh: teks pembuka terlalu cepat, ganti musik yang lebih ceria">' + esc(value) + '</textarea>' +
      '<p class="help">Dibaca sesi produksi ' + esc(nextSessionText()) + '. Catatan yang belum dikirim tetap tersimpan di HP ini.</p>' +
      '<div class="actions"><button class="btn btn-ghost" type="button" data-act="cancel-rev">Batal</button>' +
      '<button class="btn btn-primary" type="submit"' + (value ? '' : ' disabled') + '>' + icon('send') + (edit ? 'Simpan catatan' : 'Kirim revisi') + '</button></div></form>';
  }

  /* ===== Layar: Produksi ===== */
  function renderProduksi() {
    var usulan = pendingPlans();
    var sub = usulan.length ? '<b>' + usulan.length + ' rencana</b> perlu dinilai sebelum sesi mulai' : 'Rencana video berikutnya dan status sesi produksi';
    // rencana yang perlu dinilai tampil lebih dulu; status produksi diringkas (F4)
    return pageHead('Produksi', sub) + planSectionHtml() + productionCardHtml();
  }

  function productionCardHtml() {
    var s = state.status;
    var sessions = MD.productionSessions(now(), 2);
    var h = sectionHead('Status produksi', 'clapper', '<span class="muted small">Sen–Jum 01.05 & 06.05</span>');
    h += '<section class="card pad" aria-label="Status produksi"><div class="prod-line"><span class="sign">' + MD.timeLabel(sessions[0]) + '</span><div><b>Sesi berikutnya ' + esc(fmtDay(sessions[0]).toLowerCase()) + ' · 2 video</b>' +
      '<span>' + esc(leftLabel(sessions[0])) + ' · lalu ' + esc(fmtWhenLc(sessions[1])) + '</span></div></div>';
    if (state.statusError && !s) return h + '<div class="notice notice-err mt12">' + icon('alert') + '<div>' + esc(state.statusError) + ' Coba muat ulang.</div></div></section>';
    if (!s) return h + '</section>';
    h += '<div class="prod-rows">';
    if (s.antrean.length) {
      h += '<div class="prod-row"><span class="label">Antrean ide</span><div><ul class="queue-list">';
      s.antrean.slice(0, 2).forEach(function (n) {
        var t = titleFor(n);
        h += '<li><b>#' + esc(n) + '</b>' + (t ? esc(t) : '<span class="muted">judul menyusul</span>') + '</li>';
      });
      h += '</ul>' + (s.antrean.length > 2 ? '<span class="muted small">+' + (s.antrean.length - 2) + ' ide lagi</span>' : '') + '</div></div>';
    }
    var last = s.selesai[s.selesai.length - 1] && s.selesai[0] && s.selesai[s.selesai.length - 1].tanggal >= s.selesai[0].tanggal ? s.selesai[s.selesai.length - 1] : s.selesai[0];
    if (last) {
      h += '<div class="prod-row"><span class="label">Terakhir selesai</span><div><b>#' + esc(last.nomor) + ' ' + esc(last.judul || '') + '</b>' +
        '<div class="muted small">' + esc(shortDate(last.tanggal)) + (last.durasi ? ' · ' + esc(last.durasi) : '') + (last.gaya ? ' · ' + esc(last.gaya) : '') + '</div>' +
        (last.catatan ? '<div class="small mt8">' + esc(last.catatan) + '</div>' : '') + '</div></div>';
    }
    h += '<div class="prod-row"><span class="label">Gagal / dipindah</span>' + (s.gagal.length ? '<ul class="bul small">' + s.gagal.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul>' : '<span class="muted">Tidak ada</span>') + '</div>';
    if (s.gaya.length) h += '<div class="prod-row"><span class="label">Gaya terakhir</span><span class="small">' + s.gaya.map(esc).join(' · ') + '</span></div>';
    return h + '</div></section>';
  }

  /* ===== Layar: Jadwal ===== */
  function slotStamp(d, extra) {
    return '<div class="slot-stamp"><b>' + MD.timeLabel(d) + '</b><span>' + esc(fmtDay(d)) + '</span><em>' + esc(leftLabel(d)) + (extra ? ' · ' + esc(extra) : '') + '</em></div>';
  }

  function renderJadwal() {
    var rows = scheduledRows();
    var slots = MD.postingSlots(now(), rows.length);
    var h = pageHead('Jadwal tayang', 'Slot harian <b>11.22</b> & <b>19.22 WIB</b>, satu video per slot.');
    h += sectionHead('Antrean Instagram', 'instagram', countPill(rows.length, rows.length ? 'ok' : ''));
    if (!rows.length) {
      h += emptyHtml('calendar', 'Belum ada video terjadwal', 'Video yang kamu acc langsung mendapat slot di sini.', '<button class="btn btn-ghost btn-sm" type="button" data-act="goto" data-tab="review">Buka Hari ini</button>');
    } else {
      h += '<ol class="list" style="list-style:none;margin:0;padding:0">';
      rows.forEach(function (r, i) {
        var busy = state.busy[r.no];
        h += '<li class="item sched" data-no="' + r.no + '">' + thumbHtml(r) + '<div class="item-main">' + slotStamp(slots[i], 'perkiraan') +
          '<h3>#' + r.no + ' ' + esc(r.judul) + '</h3>' +
          '<div class="item-actions"><button class="btn btn-quiet btn-sm" type="button" data-act="unacc"' + (busy ? ' disabled' : '') + '>' +
          (busy ? 'Menyimpan…' : icon('undo') + 'Batalkan acc') + '</button></div></div>' + ttLineHtml(r, { inJadwal: true }) + '</li>';
      });
      h += '</ol>';
    }
    h += renderTikTokSection();
    var posted = postedRows();
    h += sectionHead('Sudah tayang', 'checkCircle', countPill(posted.length));
    if (!posted.length) {
      h += emptyHtml('inbox', 'Belum ada yang tayang', 'Video muncul di sini setelah tayang di Instagram.');
    } else {
      h += '<div class="list">';
      posted.forEach(function (r, i) {
        if (i === 2) h += '</div><details class="disclosure standalone" id="postedMore"><summary>' + icon('clock') + '<span>Tayang sebelumnya (' + (posted.length - 2) + ')</span>' + icon('chevronDown', 'chev') + '</summary><div class="list">';
        var v = state.posting.views[r.no];
        var stats = '';
        if (v && (v.views || v.jangkauan || v.rata)) {
          stats = '<div class="stats-inline">' +
            (v.views ? '<span class="stat">' + icon('eye') + '<b>' + esc(v.views) + '</b> ditonton (7 hari)</span>' : '') +
            (v.jangkauan ? '<span class="stat">' + icon('users') + '<b>' + esc(v.jangkauan) + '</b> jangkauan</span>' : '') +
            (v.rata ? '<span class="stat">' + icon('timer') + '<b>' + esc(v.rata) + '</b> rata-rata</span>' : '') + '</div>';
        } else if (v) {
          stats = '<div class="stats-inline"><span class="stat muted">Jumlah tonton belum dicatat</span></div>';
        }
        var when = r.diposting.date ? fmtWhen(r.diposting.date) : r.diposting.label;
        h += '<div class="item posted no-thumb" data-no="' + r.no + '"><div class="item-main"><div class="posted-head"><div><div class="meta">' + badge('ok', 'Tayang', 'instagram') + '<span>' + esc(when) + '</span></div>' +
          '<h3>#' + r.no + ' ' + esc(r.judul) + '</h3></div>' +
          (r.diposting.url ? '<a class="icon-btn ig-link" href="' + esc(safeUrl(r.diposting.url)) + '" target="_blank" rel="noopener" aria-label="Lihat #' + r.no + ' di Instagram">' + icon('instagram') + '</a>' : '') + '</div>' +
          stats + '</div>' + ttLineHtml(r, { inJadwal: true }) + '</div>';
      });
      h += '</div>' + (posted.length > 2 ? '</details>' : '');
    }
    if (state.posting.platform) {
      h += '<details class="disclosure standalone"><summary>' + icon('info') + '<span>Platform dan jam tayang</span>' + icon('chevronDown', 'chev') + '</summary><div class="plain">' + esc(MD.stripMd(state.posting.platform)) + '</div></details>';
    }
    return h;
  }

  function renderTikTokSection() {
    var list = state.tt.list || [];
    var pending = ttPendingOrdered();
    var drafts = list.filter(function (e) { return e.status === 'draf'; });
    var hist = list.filter(function (e) { return e.status !== 'diminta' && e.status !== 'draf'; }).slice().reverse().slice(0, 15);
    var c = state.tt.creator;
    var h = sectionHead('TikTok', 'tiktok', countPill((drafts.length ? drafts.length + ' perlu diposting · ' : '') + pending.length + ' antre', drafts.length ? 'wait' : ''), 'ttDrafts');
    if (state.tt.error) h += '<div class="notice notice-err">' + icon('alert') + '<div>' + esc(state.tt.error) + '</div></div>';
    if (c) {
      h += '<p class="section-sub">@' + esc(c.username || '') + (ttDraftMode() ? ' · mode draf: video masuk ke draf, kamu yang memposting dari aplikasi TikTok.' : ' · diposting otomatis pada slot.') + '</p>';
    } else if (state.tt.creatorError) {
      h += '<p class="section-sub">' + esc(state.tt.creatorError) + '</p>';
    }
    drafts.forEach(function (e) { h += ttDraftBoxHtml(e); });
    var inIg = {};
    scheduledRows().forEach(function (r) { inIg[r.no] = true; });
    var pendingHere = pending.filter(function (e) { return !inIg[Number(e.nomor)]; });
    if (pending.length > pendingHere.length) {
      h += '<p class="section-sub">' + (pending.length - pendingHere.length) + ' permintaan TikTok lain tampil di Antrean Instagram di atas.</p>';
    }
    if (pendingHere.length) {
      h += '<div class="list">';
      pendingHere.forEach(function (e) {
        var no = Number(e.nomor), busy = state.busy['tt' + no], d = ttSlotFor(e);
        var priv = !ttDraftMode() && e.privacy_level ? privacyLabel(e.privacy_level) : '';
        h += '<div class="item tt-item no-thumb" data-no="' + no + '"><div class="item-main">' + (d ? slotStamp(d, ttDraftMode() ? 'masuk draf' : 'diposting') : '') +
          '<h3>#' + no + ' ' + esc(e.judul || '') + '</h3>' +
          '<div class="meta"><span>Diminta ' + esc(isoLabelLc(e.diminta)) + (priv ? ' · ' + esc(priv) : '') + '</span></div>' +
          '<div class="item-actions"><button class="btn btn-quiet btn-sm" type="button" data-act="tt-cancel"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : 'Batalkan TikTok') + '</button></div></div></div>';
      });
      h += '</div>';
    }
    if (!pending.length && !drafts.length) h += emptyHtml('tiktok', 'Tidak ada antrean TikTok', 'Ketuk "Kirim ke TikTok" pada video di antrean Instagram atau yang sudah tayang.');
    if (hist.length) {
      h += '<details class="disclosure standalone"><summary>' + icon('clock') + '<span>Riwayat TikTok (' + hist.length + ')</span>' + icon('chevronDown', 'chev') + '</summary><div class="list">';
      hist.forEach(function (e) {
        var b = e.status === 'tayang' ? badge('ok', 'Tayang', 'tiktok') : e.status === 'gagal' ? badge('rev', 'Gagal', 'tiktok') : badge('muted', 'Dibatalkan', false);
        h += '<div class="tt-hist"><div class="meta">' + b + '<span>#' + esc(e.nomor) + ' · ' + esc(isoLabel(e.selesai || e.diminta)) + '</span></div>' +
          '<div class="small">' + esc(e.judul || '') + (e.status === 'gagal' ? ' — ' + esc(ttReason(e.pesan)) : '') + '</div></div>';
      });
      h += '</div></details>';
    }
    return h;
  }

  /* ===== Layar: Revisi ===== */
  function renderRevisi() {
    var rows = revisionRows();
    var h = pageHead('Revisi', 'Editor mulai paling lambat pukul <b>' + guardStartText() + ' WIB</b>');
    h += sectionHead('Menunggu sesi produksi', 'pencil', countPill(rows.length, rows.length ? 'rev' : ''));
    if (!rows.length) {
      h += emptyHtml('checkCircle', 'Tidak ada revisi yang menunggu', 'Video yang kamu minta revisi muncul di sini sampai sesi produksi mengerjakannya.');
    } else {
      h += '<div class="list">';
      rows.forEach(function (r) {
        var busy = state.busy[r.no];
        h += '<div class="item rev-item vcard-lite" data-no="' + r.no + '">' + thumbHtml(r) + '<div class="item-main"><div class="meta">' + badge('rev', 'Revisi') + '<span>#' + r.no + '</span></div>' +
          '<h3>' + esc(r.judul) + '</h3>' +
          '<div class="note note-rev"><span class="note-label">Catatanmu</span>' + esc(r.catatan || '(tanpa catatan)') + '</div>' +
          '<div class="item-actions" data-role="main-actions"><button class="btn btn-ghost btn-sm" type="button" data-act="edit-rev"' + (busy ? ' disabled' : '') + '>' + icon('pencil') + 'Ubah catatan</button>' +
          '<button class="btn btn-quiet btn-sm" type="button" data-act="unrev"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : icon('undo') + 'Batalkan revisi') + '</button></div>' +
          revFormHtml(r.no, r.catatan || '', true) + '</div></div>';
      });
      h += '</div>';
    }
    var done = revisionDoneRows();
    h += sectionHead('Revisi selesai', 'checkCircle', countPill(done.length));
    if (!done.length) h += emptyHtml('inbox', 'Belum ada riwayat', 'Revisi yang sudah dikerjakan tercatat di sini.');
    else {
      h += '<div class="list">';
      done.forEach(function (r) {
        var st = r.posted ? badge('ok', 'Tayang', 'instagram') : r.acc === 'ok' ? badge('ok', 'Acc') : r.acc === 'rev' ? badge('rev', 'Revisi lagi') : badge('wait', 'Menunggu acc');
        h += '<div class="item no-thumb"><div class="item-main"><div class="meta">' + st + '<span>#' + r.no + '</span></div><h3>' + esc(r.judul) + '</h3>' +
          '<div class="note note-ok"><span class="note-label">Yang diperbaiki</span>' + esc(doneNote(r.catatan)) + '</div></div></div>';
      });
      h += '</div>';
    }
    return h;
  }

  /* ===== Layar: Akun ===== */
  function ttAccountCardHtml() {
    var c = state.tt.creator;
    var on = !!(c && c.username);
    var h = '<section class="card pad" id="ttAccountCard" aria-labelledby="ttAccH"><div class="card-head"><h2 id="ttAccH">' + icon('tiktok') + 'Akun TikTok</h2>' +
      (on ? badge('ok', 'Terhubung') : badge('muted', 'Belum terhubung', false)) + '</div>';
    if (on) {
      h += '<div class="tt-account">' + avatarHtml(c) + '<div class="tt-account-text">' +
        '<strong>' + esc(c.nickname || c.username) + '</strong><span class="muted">@' + esc(c.username) + '</span></div></div>' +
        '<p class="small">' + (c.aplikasi_teraudit === false
          ? '<b>Mode draf.</b> Video dari Studio masuk ke draf TikTok-mu; kamu yang menekan Posting di aplikasi TikTok. Posting otomatis aktif setelah aplikasi lolos peninjauan TikTok.'
          : '<b>Posting otomatis.</b> Video dari Studio diposting pada slot 11.22 / 19.22 WIB.') + '</p>';
    } else {
      h += '<p class="small muted">' + esc(state.tt.creatorError || (state.src ? 'Data akun TikTok belum tersedia.' : 'Simpan kunci GitHub dulu untuk melihat akun yang terhubung.')) + '</p>';
    }
    if (!state.src) return h + '</section>';
    h += '<a class="btn btn-tiktok btn-block mt12" id="ttConnect" href="' + COMPOSIO_TIKTOK_URL + '" target="_blank" rel="noopener">' + icon('tiktok') + (on ? 'Ganti akun TikTok' : 'Hubungkan akun TikTok') + icon('external', 'ico-sm') + '</a>' +
      '<details class="disclosure mt12"><summary>' + icon('info') + '<span>Cara menghubungkan & detail teknis</span>' + icon('chevronDown', 'chev') + '</summary>' +
      '<ol class="steps"><li>Tombol di atas membuka halaman penghubung (layanan Composio).</li><li>Tekan <b>Connect New</b>, masuk ke TikTok, lalu setujui izinnya.</li><li>Data akun di sini diperbarui pada jadwal posting berikutnya.</li></ol>' +
      '<p class="small muted">Izin yang diminta: info profil dasar, unggah & posting video.' + (c && c.diperbarui ? ' Data akun terakhir diperbarui ' + esc(isoLabelLc(c.diperbarui)) + '.' : '') + '</p></details></section>';
    return h;
  }

  function renderAkun() {
    var has = !!store.get(TOKEN_KEY);
    var theme = store.get(THEME_KEY) || 'dark';
    var h = pageHead('Akun', 'Akun TikTok, kunci GitHub, dan tampilan.');
    h += ttAccountCardHtml();
    h += '<section class="card pad" aria-labelledby="ghH"><div class="card-head"><h2 id="ghH">' + icon('key') + 'Kunci GitHub</h2>' +
      (DEMO ? badge('orange', 'Mode demo', 'flask') : has ? badge('ok', 'Tersimpan') : badge('muted', 'Belum ada', false)) + '</div>' +
      '<p class="small">Studio membaca video, jadwal, dan rencana dari penyimpanan <b>bawaulin-konten</b> memakai kunci (token) ini. Kunci hanya tersimpan di HP ini.</p>';
    if (DEMO) {
      h += '<div class="notice notice-warn mt12">' + icon('flask') + '<div>Mode demo memakai data contoh; perubahan tidak disimpan ke mana pun.</div></div>' +
        '<a class="btn btn-ghost btn-block mt12" href="./">' + icon('logout') + 'Keluar dari demo</a>';
    }
    h += '<form id="tokenForm" class="token-form" autocomplete="off">' +
      '<label for="tokenInput" class="field-label">' + (has ? 'Ganti kunci' : 'Tempel kunci') + '</label>' +
      '<div class="field-row"><input id="tokenInput" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" aria-describedby="tokenMsg" placeholder="' + (has ? 'Kunci tersimpan — tempel untuk mengganti' : 'github_pat_…') + '">' +
      '<button class="btn btn-ghost btn-sm" type="button" data-act="toggle-token" aria-pressed="false">Lihat</button></div>' +
      '<div id="tokenMsg" class="form-msg" role="status"></div>' +
      '<button class="btn btn-primary btn-block" type="submit">' + icon('check') + 'Simpan &amp; periksa</button></form>';
    if (has) h += '<button class="btn btn-danger-ghost btn-block mt12" type="button" data-act="logout">' + icon('logout') + 'Keluar (hapus kunci dari HP ini)</button>';
    h += '<details class="disclosure mt12"' + (has || DEMO ? '' : ' open') + '><summary>' + icon('info') + '<span>Cara membuat kunci (± 2 menit)</span>' + icon('chevronDown', 'chev') + '</summary><ol class="steps">' +
      '<li>Buka <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">halaman token GitHub</a> (login dulu).</li>' +
      '<li>Isi <em>Token name</em>, mis. <code>Studio HP</code>, dan masa berlaku (mis. 1 tahun).</li>' +
      '<li><em>Repository access</em> → <b>Only select repositories</b> → <b>bawaulin-konten</b>.</li>' +
      '<li><em>Repository permissions</em> → <b>Contents</b>: <b>Read and write</b>. Izin lain biarkan.</li>' +
      '<li><b>Generate token</b>, salin <code>github_pat_…</code>, tempel di atas, lalu Simpan.</li></ol></details></section>';
    h += '<section class="card pad" aria-labelledby="themeH"><div class="card-head"><h2 id="themeH">' + icon('eye') + 'Tampilan</h2></div>' +
      '<div class="seg" role="radiogroup" aria-labelledby="themeH">' +
      [['dark', 'Gelap'], ['light', 'Terang'], ['system', 'Ikuti HP']].map(function (o) {
        return '<label><input type="radio" name="theme" value="' + o[0] + '"' + (theme === o[0] ? ' checked' : '') + '>' + o[1] + '</label>';
      }).join('') + '</div></section>';
    if (!DEMO) h += '<a class="btn btn-ghost btn-block" href="?demo=1">' + icon('flask') + 'Coba mode demo (data contoh)</a>';
    h += '<p class="footnote">Studio bawaulin · berjalan di HP, tanpa server</p>';
    return h;
  }

  /* ===== Kantor: status karyawan (kantor/status.json) + Perintah ke Manajer (kantor/perintah.json) ===== */
  var KANTOR_POLL_MS = 45000;
  var K_STATUS = {
    bekerja: { label: 'Bekerja', badge: 'ok', ic: 'clapper', dot: 'ok' },
    istirahat: { label: 'Istirahat', badge: 'muted', ic: 'coffee', dot: 'muted' },
    'menunggu-ceo': { label: 'Menunggu kamu', badge: 'wait', ic: 'alert', dot: 'wait' },
    gagal: { label: 'Gagal', badge: 'rev', ic: 'xCircle', dot: 'rev' }
  };
  var CMD_STATUS = {
    baru: { label: 'Menunggu Manajer', badge: 'wait', ic: 'clock' },
    diproses: { label: 'Diproses', badge: 'tt', ic: 'refresh' },
    selesai: { label: 'Selesai', badge: 'ok', ic: 'checkCircle' },
    ditolak: { label: 'Ditolak', badge: 'rev', ic: 'xCircle' }
  };
  var CMD_KATEGORI = ['Video', 'Revisi', 'Posting', 'Desain', 'Lainnya'];
  var CMD_MAX = 1000;
  var CMD_DRAFT_KEY = 'studio-bawaulin-perintah-draf';

  /* peran lama "Desainer UI/UX" kini satu nama: Developer Studio */
  function peranNama(p) { p = String(p); return /^\s*desainer(\s*ui\s*\/?\s*ux)?\s*$/i.test(p) ? 'Developer Studio' : p; }
  function parseKantorStatus(text) {
    var t = String(text || '').trim();
    if (!t) return { diperbarui: null, karyawan: [] };
    var v = JSON.parse(t);
    if (!v || typeof v !== 'object') throw new Error('status kantor tidak valid');
    var list = Array.isArray(v) ? v : (Array.isArray(v.karyawan) ? v.karyawan : []);
    return {
      diperbarui: v.diperbarui || null,
      karyawan: list.filter(function (k) { return k && typeof k === 'object'; }).map(function (k, i) {
        var p = Number(k.progres);
        return {
          id: String(k.id || 'k' + i), peran: peranNama(k.peran || k.id || 'Karyawan'), sesi: k.sesi ? String(k.sesi) : '',
          tugas: k.tugas ? String(k.tugas) : '', tahap: k.tahap ? String(k.tahap) : '',
          progres: isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : null,
          mulai: k.mulai || null, diperbarui: k.diperbarui || null, status: K_STATUS[k.status] ? k.status : 'istirahat', statusAsli: k.status || '', statusAneh: !!k.status && !K_STATUS[k.status]
        };
      })
    };
  }
  function parsePerintah(text) {
    var t = String(text || '').trim();
    if (!t) return [];
    var v = JSON.parse(t);
    if (!Array.isArray(v)) throw new Error('perintah harus berupa array');
    return v;
  }
  /* "2026-12-04T15:07:00+07:00" dari waktu sekarang */
  function isoWib(d) {
    var w = new Date(d.getTime() + 7 * 3600000);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return w.getUTCFullYear() + '-' + p(w.getUTCMonth() + 1) + '-' + p(w.getUTCDate()) + 'T' + p(w.getUTCHours()) + ':' + p(w.getUTCMinutes()) + ':' + p(w.getUTCSeconds()) + '+07:00';
  }
  function agoLabel(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    var min = Math.round((now().getTime() - d.getTime()) / 60000);
    if (min < 1) return 'baru saja';
    if (min < 60) return min + ' mnt lalu';
    if (min < 60 * 48) return Math.floor(min / 60) + ' jam lalu';
    return Math.round(min / 1440) + ' hari lalu';
  }

  var K_MACET_MIN = 60;
  /* Jam lapor per karyawan: diperbarui entri, cadangan diperbarui global (format lama). */
  function laporInfo(k) {
    var iso = k.diperbarui || (state.kantor.data && state.kantor.data.diperbarui) || null;
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return { iso: null, min: null, macet: false, text: '' };
    var min = Math.max(0, Math.round((now().getTime() - d.getTime()) / 60000));
    var t = min < 1 ? 'baru saja' : min < 60 ? min + ' menit lalu' : min < 60 * 48 ? Math.floor(min / 60) + ' jam lalu' : Math.round(min / 1440) + ' hari lalu';
    return { iso: iso, min: min, macet: k.status === 'bekerja' && min > K_MACET_MIN, text: 'lapor ' + t };
  }
  var HEALTH_STATUS = { HEALTHY: ['ok', 'Sehat'], WARNING: ['wait', 'Perlu perhatian'], DEGRADED: ['wait', 'Terganggu'], CRITICAL: ['rev', 'Kritis'] };
  var HEALTH_SEV = { INFO: 'Info', WARNING: 'Peringatan', DEGRADED: 'Terganggu', CRITICAL: 'Kritis', ERROR: 'Galat' };
  function parseKesehatan(text) {
    var v = JSON.parse(String(text || '').trim() || 'null');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    var st = String(v.status || '').toUpperCase();
    if (!HEALTH_STATUS[st]) return null;
    var temuan = (Array.isArray(v.temuan) ? v.temuan : []).filter(function (t) { return t && typeof t === 'object'; });
    var order = { CRITICAL: 0, ERROR: 0, DEGRADED: 1, WARNING: 2, INFO: 3 };
    temuan.sort(function (a, b) { var x = order[String(a.severity || '').toUpperCase()], y = order[String(b.severity || '').toUpperCase()]; return (x == null ? 9 : x) - (y == null ? 9 : y); });
    return { diperbarui: v.diperbarui || null, status: st, temuan: temuan, perlu: Array.isArray(v.perlu_claude) ? v.perlu_claude : [] };
  }

  function loadKantor() {
    if (!state.src || state.kantor.loading) return Promise.resolve();
    state.kantor.loading = true;
    var src = state.src;
    var pS = src.getText(CFG.kantorStatus).then(function (r) {
      state.kantor.data = parseKantorStatus(r.text); state.kantor.error = null; state.kantor.missing = false;
    }).catch(function (e) {
      if (e && e.status === 404) { state.kantor.data = null; state.kantor.missing = true; state.kantor.error = null; return; }
      if (e instanceof ApiError) { state.kantor.error = e.message; return; }
      state.kantor.error = 'Status kantor tidak bisa dibaca. Manajer akan menulis ulang saat penjaga berikutnya berjalan.';
    });
    var pC = src.getText(CFG.kantorPerintah).then(function (r) {
      state.cmd.list = parsePerintah(r.text); state.cmd.error = null;
    }).catch(function (e) {
      if (e && e.status === 404) { state.cmd.list = []; state.cmd.error = null; return; }
      state.cmd.error = e instanceof ApiError ? e.message : 'Riwayat perintah tidak bisa dibaca. Perintah baru belum bisa dikirim agar riwayat tidak tertimpa.';
      state.cmd.broken = !(e instanceof ApiError);
    });
    var pH = src.getText(CFG.kantorKesehatan).then(function (r) { state.kantor.health = parseKesehatan(r.text); }).catch(function () { state.kantor.health = null; });
    return Promise.all([pS, pC, pH]).then(function () {
      if (!state.cmd.error) state.cmd.broken = false;
      state.kantor.loaded = true; state.kantor.loading = false; state.kantor.at = now();
      render();
    });
  }
  function kantorStale() { return !state.kantor.at || now() - state.kantor.at >= KANTOR_POLL_MS - 1000; }
  setInterval(function () {
    if (state.tab === 'kantor' && state.src && document.visibilityState === 'visible' && kantorStale()) loadKantor();
  }, 5000);

  /* --- adegan piksel --- */
  var office = { timer: null, frame: 0, people: [] };
  function reducedMotion() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function officePeople() {
    var d = state.kantor.data;
    return d ? d.karyawan.map(function (k) { return { id: k.id, peran: k.peran, status: k.status }; }) : [];
  }
  function officeHtml() {
    var KO = window.KantorOffice, people = officePeople();
    var L = KO.layout(people);
    var pct = function (v, of) { return (v / of * 100).toFixed(3) + '%'; };
    var h = '<div class="office" style="aspect-ratio:' + KO.W + ' / ' + KO.H + '">' +
      '<canvas class="office-canvas" aria-hidden="true"></canvas><div class="office-layer">';
    // papan nama meja (selalu tampil; redup bila kosong)
    L.desks.forEach(function (ds) {
      var who = ds.idxs.map(function (ix) { return people[ix]; });
      var st = who.length ? who[0].status : null;
      h += '<span class="desk-tag' + (st ? '' : ' is-empty') + '" style="left:' + pct(ds.d.cx, KO.W) + ';top:' + pct(ds.d.y + 23, KO.H) + '">' +
        (st ? '<i class="dot dot-' + K_STATUS[st].dot + '"></i>' : '') + esc(ds.d.label) + '</span>';
    });
    L.persons.forEach(function (pp) {
      var k = state.kantor.data.karyawan[pp.i], hb = KO.hitBox(pp), s = K_STATUS[k.status];
      h += '<button type="button" class="office-hit" data-act="kantor-detail" data-k="' + pp.i + '" style="left:' + pct(hb.x, KO.W) + ';top:' + pct(hb.y, KO.H) +
        ';width:' + pct(hb.w, KO.W) + ';height:' + pct(hb.h, KO.H) + '" aria-label="' + esc(k.peran + ': ' + (k.statusAneh ? 'status tak dikenal ' + k.statusAsli : s.label) + (k.tugas ? ', ' + k.tugas : '')) + '"></button>';
      if (pp.where === 'pantry') h += '<span class="desk-tag is-pantry" style="left:' + pct(pp.x, KO.W) + ';top:' + pct(pp.y + 15, KO.H) + '"><i class="dot dot-' + s.dot + '"></i>' + esc(pp.label) + '</span>';
    });
    return h + '</div></div>';
  }
  function mountOffice(root) {
    var cv = root.querySelector('.office-canvas');
    stopOffice();
    if (!cv || !window.KantorOffice) return;
    office.people = officePeople();
    office.canvas = cv;
    var paint = function () {
      if (!cv.isConnected) { stopOffice(); return; }
      window.KantorOffice.fit(cv);
      window.KantorOffice.draw(cv, office.people.map(function (p) { return { id: p.id, peran: p.peran, status: p.status }; }), office.frame);
    };
    office.paint = paint;
    paint();
    if (!reducedMotion()) office.timer = setInterval(function () {
      if (state.tab !== 'kantor' || document.visibilityState !== 'visible') return;
      office.frame = (office.frame + 1) % 120; paint();
    }, 280);
  }
  function stopOffice() { if (office.timer) clearInterval(office.timer); office.timer = null; }
  window.addEventListener('resize', function () { if (office.paint && state.tab === 'kantor') office.paint(); });

  function progressHtml(p) {
    if (p == null) return '';
    return '<div class="kbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p + '" aria-label="Progres"><i style="width:' + p + '%"></i></div>';
  }
  /* status tak dikenal: tampilkan teks aslinya; bar progres hanya bila bermakna */
  function statusBadge(k) {
    var s = K_STATUS[k.status];
    if (k.statusAneh) return badge('muted', 'Status tak dikenal: ' + k.statusAsli, 'alert');
    return badge(s.badge, s.label, s.badge === 'muted' ? false : null);
  }
  function showProg(k) {
    if (k.progres == null || k.status === 'istirahat') return false;
    if (k.status === 'bekerja' && (k.progres >= 100 || /^(selesai|mulai)\b/i.test(k.tahap))) return false;
    return true;
  }
  function laporRowHtml(k) {
    var l = laporInfo(k);
    if (!l.iso) return '';
    return '<span class="krow-lapor small' + (l.macet ? ' is-macet' : ' muted') + '">' + (l.macet ? badge('wait', 'Mungkin macet', 'alert') + ' ' : '') + esc(l.text) + '</span>';
  }
  function healthHtml() {
    var h = state.kantor.health;
    if (!h) return '';
    var s = HEALTH_STATUS[h.status], list = h.temuan.slice(0, 5), more = h.temuan.length - list.length;
    var out = '<section class="khealth card pad" aria-labelledby="kHealthH"><div class="khealth-head"><h3 class="kh3" id="kHealthH">Kesehatan kantor</h3>' + badge(s[0], s[1], h.status === 'HEALTHY' ? 'checkCircle' : 'alert') + '</div>';
    if (!list.length) out += '<p class="muted small">Tidak ada temuan.</p>';
    else {
      out += '<ul class="khealth-list">';
      list.forEach(function (t) {
        var sev = HEALTH_SEV[String(t.severity || '').toUpperCase()] || String(t.severity || 'Info');
        out += '<li><b class="khealth-sev">' + esc(sev) + '</b> <span>' + esc(t.ringkas || t.kode || t.komponen || '') + '</span>' +
          (t.tindakan ? '<span class="muted small khealth-do">Tindakan: ' + esc(t.tindakan) + '</span>' : '') + '</li>';
      });
      out += '</ul>';
      if (more > 0) out += '<p class="muted small">+ ' + more + ' temuan lain.</p>';
    }
    var dd = h.diperbarui ? new Date(h.diperbarui) : null;
    if (dd && !isNaN(dd.getTime())) out += '<p class="muted small khealth-when">Dicek ' + esc(agoLabel(h.diperbarui)) + '</p>';
    return out + '</section>';
  }
  function seatNote(i) {
    var pp = (state.kantor.data && window.KantorOffice.layout(officePeople()).persons || []).filter(function (x) { return x.i === i; })[0];
    if (!pp || !pp.note) return '';
    return pp.note === 'tanpa-meja' ? 'Tanpa meja (semua meja penuh)' : 'Tanpa meja sendiri · duduk di meja ' + esc(pp.label);
  }
  function kantorListHtml() {
    var d = state.kantor.data, h = '<ul class="klist">';
    d.karyawan.forEach(function (k, i) {
      var s = K_STATUS[k.status];
      h += '<li><button type="button" class="krow" data-act="kantor-detail" data-k="' + i + '">' +
        '<span class="krow-top"><strong>' + esc(k.peran) + '</strong>' + statusBadge(k) + '</span>' +
        (k.tugas ? '<span class="krow-task">' + esc(k.tugas) + '</span>' : '<span class="krow-task muted">Tidak ada tugas</span>') +
        (showProg(k) ? '<span class="krow-prog">' + progressHtml(k.progres) + '<span class="muted small">' + k.progres + '%' + (k.tahap ? ' · ' + esc(k.tahap) : '') + '</span></span>' :
          (k.tahap && k.status !== 'istirahat' ? '<span class="krow-prog muted small">Tahap: ' + esc(k.tahap) + '</span>' : '')) +
        (seatNote(i) ? '<span class="krow-seat small muted">' + seatNote(i) + '</span>' : '') +
        laporRowHtml(k) + icon('chevronRight', 'chev') + '</button></li>';
    });
    var hadir = d.karyawan.map(function (k) { var x = window.KantorOffice.deskFor(k); return x && x.key; });
    var kosong = window.KantorOffice.DESKS.filter(function (x) { return hadir.indexOf(x.key) < 0; }).map(function (x) { return x.full; });
    h += '</ul>';
    if (kosong.length) h += '<p class="muted small kempty-desks">Meja kosong (belum ada sesi): ' + esc(kosong.join(', ')) + '.</p>';
    return h;
  }
  function kantorOfficeSectionHtml() {
    var k = state.kantor;
    if (!k.loaded) return '<div class="skel office-skel"></div>';
    if (k.error && !k.data) return '<div class="notice notice-err">' + icon('alert') + '<div><b>Status kantor belum bisa dimuat.</b> ' + esc(k.error) +
      '<div class="row-actions"><button class="btn btn-ghost btn-sm" type="button" data-act="kantor-reload">' + icon('refresh') + 'Coba lagi</button></div></div></div>';
    if (!k.data || !k.data.karyawan.length) {
      return officeHtml() + healthHtml() + emptyHtml('users', k.missing ? 'Kantor belum dibuka' : 'Semua meja kosong',
        k.missing ? 'Status karyawan muncul di sini setelah Manajer mulai bekerja dan menulis laporan pertamanya.' : 'Belum ada karyawan yang tercatat. Manajer memperbarui daftar ini setiap penjaga berjalan.');
    }
    var sehat = !k.health || k.health.status === 'HEALTHY';
    var h = (sehat ? '' : healthHtml()) + officeHtml();
    var dd = k.data.diperbarui ? new Date(k.data.diperbarui) : null;
    if (dd && !isNaN(dd.getTime()) && now() - dd > 3 * 3600000) {
      h += '<div class="notice notice-warn">' + icon('clock') + '<div>Laporan terakhir ' + esc(agoLabel(k.data.diperbarui)) + '. Status di bawah mungkin sudah berubah; Manajer memperbaruinya setiap penjaga berjalan.</div></div>';
    }
    if (k.error) h += '<div class="notice notice-err">' + icon('alert') + '<div>Pembaruan terakhir gagal: ' + esc(k.error) + '</div></div>';
    return h + kantorListHtml() + (sehat ? healthHtml() : '');
  }
  function kantorSub() {
    var d = state.kantor.data;
    if (!d || !d.karyawan.length) return '';
    var n = function (st) { return d.karyawan.filter(function (k) { return k.status === st; }).length; };
    var parts = [];
    if (n('bekerja')) parts.push('<b>' + n('bekerja') + ' bekerja</b>');
    if (n('menunggu-ceo')) parts.push('<b>' + n('menunggu-ceo') + ' menunggu kamu</b>');
    if (n('gagal')) parts.push(n('gagal') + ' gagal');
    if (n('istirahat')) parts.push(n('istirahat') + ' istirahat');
    var dd = d.diperbarui ? new Date(d.diperbarui) : null;
    return parts.join(' · ') + (dd && !isNaN(dd.getTime()) ? '<br>Laporan ' + esc(fmtWhenLc(dd)) : '');
  }

  /* --- Perintah ke Manajer --- */
  function cmdFormHtml() {
    var draft = state.cmd.draft, kat = state.cmd.kategori;
    return '<form id="cmdForm" class="card pad cmd-form" novalidate aria-labelledby="cmdH">' +
      '<div class="field"><label for="cmdText" class="field-label">Apa yang perlu dikerjakan?</label>' +
      '<textarea id="cmdText" name="isi" rows="3" maxlength="' + CMD_MAX + '" aria-describedby="cmdHelp" placeholder="Mis. Buat video tentang patungan sewa tenda untuk minggu depan.">' + esc(draft) + '</textarea>' +
      '<p id="cmdHelp" class="help">Manajer memprosesnya paling lambat pukul <b>' + guardStartText() + ' WIB</b> dan membalas di riwayat di bawah.</p></div>' +
      '<fieldset class="field"><legend class="field-label">Kategori <span class="muted">(opsional)</span></legend><div class="chips" role="radiogroup" aria-label="Kategori">' +
      CMD_KATEGORI.map(function (c) {
        return '<label class="chip"><input type="radio" name="kategori" value="' + c + '"' + (kat === c ? ' checked' : '') + '><span>' + c + '</span></label>';
      }).join('') + '</div></fieldset>' +
      '<div id="cmdMsg" class="form-msg err" role="alert"></div>' +
      '<button class="btn btn-primary btn-block" type="submit" id="cmdSend"' + (draft.trim() && !state.cmd.busy ? '' : ' disabled') + '>' +
      (state.cmd.busy ? '<i class="spinner" aria-hidden="true"></i>Mengirim…' : icon('send') + 'Kirim ke Manajer') + '</button></form>';
  }
  function cmdHistoryHtml() {
    var c = state.cmd;
    if (!state.kantor.loaded) return '';
    if (c.error) return '<div class="notice notice-err">' + icon('alert') + '<div>' + esc(c.error) + '</div></div>';
    var list = (c.list || []).filter(function (e) { return e && typeof e === 'object'; }).slice().reverse();
    if (!list.length) return '<p class="muted small cmd-none">Belum ada perintah. Perintah yang kamu kirim muncul di sini beserta balasan Manajer.</p>';
    var shown = c.showAll ? list : list.slice(0, 5);
    var h = '<ol class="cmd-list">';
    shown.forEach(function (e) {
      var s = CMD_STATUS[e.status] || CMD_STATUS.baru;
      var isi = e.isi != null ? e.isi : e.teks;
      h += '<li class="cmd-item"><div class="cmd-meta">' + badge(s.badge, s.label, s.ic) +
        (e.kategori ? '<span class="cmd-cat">' + esc(e.kategori) + '</span>' : '') +
        '<span class="muted small cmd-when">' + esc(isoLabel(e.waktu)) + '</span></div>' +
        '<p class="cmd-isi">' + esc(isi || '') + '</p>' +
        (e.balasan ? '<div class="cmd-reply"><span class="cmd-reply-who">' + icon('users', 'ico-sm') + 'Balasan Manajer</span><p>' + esc(e.balasan) + '</p></div>' :
          (e.status === 'baru' || !e.status ? '<p class="muted small">Belum dibaca. Diproses paling lambat pukul ' + guardStartText() + ' WIB.</p>' : '')) + '</li>';
    });
    h += '</ol>';
    if (list.length > 5) h += '<button class="btn btn-quiet btn-sm" type="button" data-act="cmd-more" aria-expanded="' + (c.showAll ? 'true' : 'false') + '">' +
      (c.showAll ? 'Tampilkan 5 terbaru' : 'Tampilkan ' + (list.length - 5) + ' perintah lama') + '</button>';
    return h;
  }
  function saveCmdDraft() { store.set(CMD_DRAFT_KEY, JSON.stringify({ isi: state.cmd.draft, kategori: state.cmd.kategori })); }
  function cmdId() {
    var w = isoWib(now()).replace(/[-:T]/g, '').slice(0, 14);
    return 'p-' + w.slice(0, 8) + '-' + w.slice(8, 14) + '-' + Math.random().toString(36).slice(2, 6);
  }
  function cmdMutate(fn, message) {
    if (state.cmd.broken) return Promise.reject(new ApiError(0, state.cmd.error));
    return mutateFile(CFG.kantorPerintah, function (text) {
      var list = text == null ? [] : parsePerintah(text);
      var r = fn(list);
      return { found: r !== false, text: JSON.stringify(list, null, 2) + '\n' };
    }, message, 'Perintah itu sudah tidak ada. Muat ulang.').then(function (r) {
      state.cmd.list = parsePerintah(r.text); state.cmd.error = null;
    });
  }
  function sendCmd() {
    var isi = state.cmd.draft.trim();
    if (!isi || state.cmd.busy) return;
    var entry = { id: cmdId(), waktu: isoWib(now()), kategori: state.cmd.kategori || '', isi: isi.slice(0, CMD_MAX), status: 'baru', balasan: '' };
    state.cmd.busy = true;
    renderKantorParts();
    cmdMutate(function (list) { list.push(entry); }, 'Studio: perintah ke Manajer').then(function () {
      state.cmd.draft = ''; state.cmd.kategori = ''; store.del(CMD_DRAFT_KEY);
      state.cmd.busy = false;
      renderKantorParts(true);
      toast('Perintah terkirim. Diproses paling lambat pukul ' + guardStartText() + ' WIB.' + (DEMO ? ' (demo)' : ''), 'ok', { label: 'Urungkan', fn: function () { undoCmd(entry); } });
    }, function (e) {
      state.cmd.busy = false;
      renderKantorParts();
      var m = $('#cmdMsg'); if (m) m.textContent = 'Belum terkirim: ' + (e && e.message ? e.message : String(e));
    });
  }
  function undoCmd(entry) {
    var gone = false;
    cmdMutate(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === entry.id) {
          if (list[i].status && list[i].status !== 'baru') return false;
          list.splice(i, 1); gone = true; return true;
        }
      }
      return false;
    }, 'Studio: batal perintah ke Manajer').then(function () {
      state.cmd.draft = entry.isi; state.cmd.kategori = entry.kategori || ''; saveCmdDraft();
      renderKantorParts(true);
      toast('Perintah dibatalkan. Teksnya dikembalikan ke kotak.', 'ok');
    }, function (e) {
      toast(gone ? 'Belum dibatalkan: ' + e.message : 'Tidak bisa diurungkan: Manajer sudah mulai memprosesnya.', 'err');
      renderKantorParts();
    });
  }

  function renderKantorShell() {
    return pageHead('Kantor', '<span id="kSub"></span>') +
      '<section class="stack" aria-labelledby="kTeamH">' + sectionHead('Tim hari ini', 'users', '', null, 'kTeamH') + '<div id="kOffice" class="stack"></div></section>' +
      '<section class="stack" aria-labelledby="cmdH">' + sectionHead('Perintah ke Manajer', 'send', '', null, 'cmdH') + '<div id="kForm"></div>' +
      '<h3 class="kh3">Riwayat perintah</h3><div id="kHist" class="stack"></div></section>';
  }
  /* Bagian-bagian Kantor diperbarui terpisah agar kotak perintah yang sedang diketik tidak ikut digambar ulang. */
  function renderKantorParts(resetForm) {
    var view = $('#view-kantor');
    if (!view || !view.__kantor) return;
    var set = function (sel, html) { var el = view.querySelector(sel); if (el && el.__html !== html) { el.__html = html; el.innerHTML = html; return true; } return false; };
    set('#kSub', kantorSub());
    if (set('#kOffice', kantorOfficeSectionHtml())) mountOffice(view.querySelector('#kOffice'));
    var form = view.querySelector('#kForm');
    if (resetForm || !form.firstChild) { form.innerHTML = cmdFormHtml(); }
    else {
      var b = form.querySelector('#cmdSend');
      b.disabled = !state.cmd.draft.trim() || state.cmd.busy;
      b.innerHTML = state.cmd.busy ? '<i class="spinner" aria-hidden="true"></i>Mengirim…' : icon('send') + 'Kirim ke Manajer';
      form.querySelector('#cmdText').disabled = state.cmd.busy;
    }
    set('#kHist', cmdHistoryHtml());
  }
  function renderKantorInto(view) {
    if (!view.__kantor) {
      view.__html = null;
      view.innerHTML = renderKantorShell();
      view.__kantor = true;
    }
    renderKantorParts();
  }

  function openKantorDetail(i) {
    var k = state.kantor.data && state.kantor.data.karyawan[i];
    if (!k) return;
    var s = K_STATUS[k.status];
    var mulai = k.mulai ? new Date(k.mulai) : null;
    var row = function (dt, dd) { return '<div class="kdl-row"><dt>' + dt + '</dt><dd>' + dd + '</dd></div>'; };
    var body = '<div class="kd-status">' + statusBadge(k) + '</div>' +
      '<p class="kd-note">' + esc({
        bekerja: 'Sedang mengerjakan tugas di bawah.',
        istirahat: 'Sedang tidak ada tugas. Manajer memberi tugas baru sesuai jadwal.',
        'menunggu-ceo': 'Menunggu keputusanmu sebelum bisa lanjut. Cek Hari ini dan Produksi.',
        gagal: 'Pekerjaan berhenti. Penjaga jadwal melanjutkannya otomatis pada 09.41, 14.41, atau 20.41 WIB.'
      }[k.status]) + '</p><dl class="kdl">' +
      row('Tugas', k.tugas ? esc(k.tugas) : '<span class="muted">Tidak ada</span>') +
      row('Tahap', k.tahap ? esc(k.tahap) : '<span class="muted">—</span>') +
      row('Progres', showProg(k) ? '<span class="kd-prog">' + progressHtml(k.progres) + '<b>' + k.progres + '%</b></span>' : '<span class="muted">—</span>') +
      row('Laporan', (function () { var l = laporInfo(k); return l.iso ? (l.macet ? badge('wait', 'Mungkin macet', 'alert') + ' ' : '') + esc(l.text) + (l.macet ? '<div class="muted small">Berstatus bekerja tapi tak ada laporan lebih dari 60 menit.</div>' : '') : '<span class="muted">—</span>'; })()) +
      row('Mulai', mulai && !isNaN(mulai.getTime()) ? esc(fmtWhen(mulai)) + ' <span class="muted">· ' + esc(agoLabel(k.mulai)) + '</span>' : '<span class="muted">—</span>') +
      row('Sesi', k.sesi ? '<code class="kd-sesi">' + esc(k.sesi) + '</code>' : '<span class="muted">—</span>') + '</dl>';
    var foot = (!DEMO && k.sesi && /^session_[A-Za-z0-9]+$/.test(k.sesi) ? '<a class="btn btn-ghost btn-block" href="https://claude.ai/code/' + encodeURIComponent(k.sesi) + '" target="_blank" rel="noopener">' + icon('external') + 'Buka sesi</a>' : '') +
      (k.status === 'menunggu-ceo' ? '<button class="btn btn-primary btn-block" type="button" data-act="goto" data-tab="review">' + icon('inbox') + 'Buka Hari ini</button>' : '') +
      '<button class="btn btn-quiet btn-block" type="button" data-act="sheet-close">Tutup</button>';
    var wrap = $('#sheet');
    wrap.innerHTML = sheetShell('kDetail', k.peran, 'users', body, foot);
    openLayer(wrap, wrap.querySelector('.sheet-head .icon-btn'));
  }

  /* ===== Render ===== */
  function updateCounts() {
    var c = { review: waitingRows().length, jadwal: (state.tt.list || []).filter(function (e) { return e.status === 'draf'; }).length, revisi: revisionRows().length,
      produksi: pendingPlans().length,
      kantor: state.kantor.data ? state.kantor.data.karyawan.filter(function (k) { return k.status === 'menunggu-ceo'; }).length : 0 };
    Object.keys(c).forEach(function (k) {
      var el = $('[data-count="' + k + '"]');
      if (!el) return;
      el.textContent = c[k];
      el.hidden = (k === 'kantor' ? !state.kantor.data : !state.posting) || !c[k];
    });
  }

  function render() {
    var view = $('#view-' + state.tab);
    $$('.view').forEach(function (v) { v.hidden = v !== view; });
    $$('.tab').forEach(function (t) {
      var on = t.getAttribute('data-tab') === state.tab;
      t.classList.toggle('active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    $('#demoBadge').hidden = !DEMO;
    $('#updated').textContent = state.loading ? 'Memuat…' : state.loadedAt ? 'Diperbarui ' + MD.timeLabel(state.loadedAt) + ' WIB' : (state.src ? '' : 'Belum tersambung');
    // simpan isian yang sedang diketik
    var drafts = {};
    $$('[data-no]', view).forEach(function (c) {
      var f = c.querySelector('.rev-form');
      if (f && !f.hidden) drafts[c.getAttribute('data-no')] = f.note.value;
    });
    var tok = $('#tokenInput') ? $('#tokenInput').value : '';
    var html;
    if (state.tab === 'kantor' && state.src) { renderKantorInto(view); updateCounts(); return; }
    view.__kantor = false;
    if (state.tab === 'akun') html = renderAkun();
    else if (!state.src) html = noTokenHtml();
    else if (state.error && !state.posting) html = errorHtml();
    else if (!state.posting) html = skeletonHtml();
    else if (!state.posting.ok) html = '<div class="notice notice-err">' + icon('alert') + '<div><b>Daftar video tidak bisa dibaca.</b> Tabelnya berubah bentuk; minta sesi produksi memperbaikinya, lalu muat ulang.</div></div>';
    else html = (state.error ? errorHtml() : '') + ({ review: renderReview, produksi: renderProduksi, jadwal: renderJadwal, revisi: renderRevisi })[state.tab]();
    if (view.__html === html) { updateCounts(); return; }
    var hadFocus = document.activeElement && view.contains(document.activeElement) ? focusKey(document.activeElement) : null;
    view.__html = html;
    view.innerHTML = html;
    Object.keys(drafts).forEach(function (no) {
      var c = view.querySelector('[data-no="' + no + '"] .rev-form');
      if (!c) return;
      var card = c.closest('[data-no]');
      openRevForm(card);
      c.note.value = drafts[no];
      syncRevForm(c);
    });
    restoreRevDrafts(view);
    if (tok && $('#tokenInput')) $('#tokenInput').value = tok;
    updateCounts();
    observePosters(view);
    if (hadFocus) { var back = view.querySelector(hadFocus); if (back) back.focus({ preventScroll: true }); }
  }
  /* fokus tetap di tombol yang sama setelah render ulang */
  function focusKey(el) {
    var card = el.closest('[data-no],[data-plan]'), act = el.getAttribute('data-act');
    if (!card || !act) return null;
    var k = card.hasAttribute('data-plan') ? '[data-plan="' + card.getAttribute('data-plan') + '"]' : '[data-no="' + card.getAttribute('data-no') + '"]';
    return k + ' [data-act="' + act + '"]';
  }

  /* catatan revisi yang belum dikirim disimpan di HP (bertahan saat app ditutup) */
  var REV_KEY = 'studio-bawaulin-revdraft';
  function revDrafts() { try { return JSON.parse(store.get(REV_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveRevDraft(no, v) { var d = revDrafts(); if (v) d[no] = v; else delete d[no]; store.set(REV_KEY, JSON.stringify(d)); }
  function restoreRevDrafts(view) {
    var d = revDrafts();
    Object.keys(d).forEach(function (no) {
      var card = view.querySelector('.vcard[data-no="' + no + '"]');
      if (!card) return;
      var f = card.querySelector('.rev-form');
      if (!f || !f.hidden) return;
      openRevForm(card);
      f.note.value = d[no];
      syncRevForm(f);
    });
  }

  function openRevForm(card) {
    var f = card.querySelector('.rev-form');
    f.hidden = false;
    var m = card.querySelector('[data-role="main-actions"]');
    if (m) m.hidden = true;
    return f;
  }
  function closeRevForm(card) {
    var f = card.querySelector('.rev-form');
    f.hidden = true;
    var m = card.querySelector('[data-role="main-actions"]');
    if (m) m.hidden = false;
  }
  function syncRevForm(f) {
    f.querySelector('[type="submit"]').disabled = !f.note.value.trim();
  }

  /* ===== Tab ===== */
  function normTab(t) { t = LEGACY_TABS[t] || t; return TABS.indexOf(t) >= 0 ? t : 'review'; }
  function setTab(t, push) {
    t = normTab(t);
    var changed = t !== state.tab;
    state.tab = t;
    store.set(TAB_KEY, t);
    if (push !== false && location.hash !== '#' + t) history.replaceState(null, '', location.pathname + location.search + '#' + t);
    render();
    if (changed) window.scrollTo(0, 0);
    if (t === 'kantor' && state.src && kantorStale()) loadKantor();
    else if (t !== 'kantor') stopOffice();
  }

  /* ===== Token ===== */
  function saveToken(tok) {
    var msg = $('#tokenMsg');
    tok = String(tok || '').trim();
    if (!tok) { msg.className = 'form-msg err'; msg.textContent = 'Tempel kunci dulu.'; return; }
    if (/\s/.test(tok)) { msg.className = 'form-msg err'; msg.textContent = 'Kunci tidak boleh berisi spasi. Salin ulang dari GitHub.'; return; }
    msg.className = 'form-msg'; msg.innerHTML = '<i class="spinner" aria-hidden="true"></i>Memeriksa kunci…';
    var src = new GitHubSource(tok);
    src.getText(CFG.posting).then(function (r) {
      var saved = store.set(TOKEN_KEY, tok);
      if (DEMO) { location.href = './'; return; }
      state.src = src;
      state.posting = MD.parsePosting(r.text);
      state.postingText = r.text; state.postingSha = r.sha;
      state.error = null;
      toast(saved ? 'Kunci tersimpan. Selamat datang di Studio!' : 'Kunci benar, tetapi browser menolak menyimpannya (mode privat?). Kunci hanya dipakai sampai halaman ditutup.', saved ? 'ok' : 'err');
      $('#tokenInput').value = '';
      setTab('review');
      load();
    }, function (e) {
      msg.className = 'form-msg err';
      msg.textContent = e.message || String(e);
    });
  }

  function confirmTap(t, label, fn) {
    if (t.getAttribute('data-confirm') === '1') { fn(); return; }
    var orig = t.innerHTML;
    t.setAttribute('data-confirm', '1');
    t.textContent = label;
    t.classList.add('is-confirm');
    setTimeout(function () {
      if (!t.isConnected || t.getAttribute('data-confirm') !== '1') return;
      t.removeAttribute('data-confirm'); t.innerHTML = orig; t.classList.remove('is-confirm');
    }, 4000);
  }

  /* ===== Event ===== */
  document.addEventListener('click', function (ev) {
    if (ev.target.name === 'kategori' && ev.target.type === 'radio') {
      // kategori opsional: ketuk lagi untuk melepas pilihan
      if (state.cmd.kategori === ev.target.value) { ev.target.checked = false; state.cmd.kategori = ''; } else state.cmd.kategori = ev.target.value;
      saveCmdDraft();
      return;
    }
    var t = ev.target.closest('[data-act], .tab');
    if (!t) return;
    if (t.classList.contains('tab')) { setTab(t.getAttribute('data-tab')); return; }
    var act = t.getAttribute('data-act');
    var card = t.closest('[data-no]');
    var no = card ? parseInt(card.getAttribute('data-no'), 10) : null;
    var pcard = t.closest('[data-plan]');
    var pno = pcard ? Number(pcard.getAttribute('data-plan')) : null;
    switch (act) {
      case 'play': playInto(t.closest('.media')); break;
      case 'modal': { var row = findRow(no); if (row) openModal(row); break; }
      case 'zoom': {
        var img = t.querySelector('img');
        if (img) openImage(img.src, t.getAttribute('data-label') || 'Gambar');
        break;
      }
      case 'goto': {
        ev.preventDefault();
        if (t.closest('#sheet')) closeSheet();
        setTab(t.getAttribute('data-tab'));
        var anc = t.getAttribute('data-anchor');
        if (anc) { var a = document.getElementById(anc); if (a) a.scrollIntoView({ block: 'start' }); }
        break;
      }
      case 'jump': {
        var target = document.getElementById(t.getAttribute('data-target'));
        if (target) {
          target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          var btn = target.querySelector('.vposter, [data-act="acc"]');
          if (btn) btn.focus({ preventScroll: true });
        }
        break;
      }
      case 'kantor-detail': openKantorDetail(Number(t.getAttribute('data-k'))); break;
      case 'kantor-reload': loadKantor(); break;
      case 'cmd-more': state.cmd.showAll = !state.cmd.showAll; renderKantorParts(); break;
      case 'decide-more': {
        state.decideOpen = true;
        $$('#decideList li[hidden]').forEach(function (li) { li.hidden = false; });
        var firstNew = $('#decideList li:nth-child(4) .post');
        t.remove();
        if (firstNew) firstNew.focus();
        break;
      }
      case 'acc': doAction(no, 'acc'); break;
      case 'open-rev': openRevForm(card).note.focus(); break;
      case 'edit-rev': { var ef = openRevForm(card); ef.note.focus(); syncRevForm(ef); break; }
      case 'cancel-rev': {
        var f = card.querySelector('.rev-form');
        if (!card.classList.contains('vcard-lite')) { f.note.value = ''; saveRevDraft(no, ''); }
        else f.note.value = (findRow(no) || {}).catatan || '';
        syncRevForm(f);
        closeRevForm(card);
        var back = card.querySelector('[data-act="open-rev"], [data-act="edit-rev"]');
        if (back) back.focus();
        break;
      }
      case 'unrev': confirmTap(t, 'Ketuk lagi untuk batalkan revisi', function () { doAction(no, 'unrev'); }); break;
      case 'unacc': confirmTap(t, 'Ketuk lagi untuk batalkan acc', function () { doAction(no, 'unacc'); }); break;
      case 'copy': copyText(t.closest('details').querySelector('.caption-text').textContent, 'Caption disalin'); break;
      case 'tt-open':
        if (state.tt.error) { toast(state.tt.error, 'err'); break; }
        openTikTok(no);
        break;
      case 'sheet-close': closeSheet(); break;
      case 'tt-copy': ttCopyCaption(Number(t.getAttribute('data-tt'))); break;
      case 'tt-posted': {
        var tno = Number(t.getAttribute('data-tt'));
        confirmTap(t, 'Ketuk lagi: sudah tayang di TikTok', function () { ttMarkPosted(tno); });
        break;
      }
      case 'plan-approve': planAction(pno, 'approve'); break;
      case 'plan-alt': openPlanAlt(pno); break;
      case 'plan-idea': openPlanIdea(pno); break;
      case 'plan-undo': confirmTap(t, 'Ketuk lagi untuk batalkan', function () { planAction(pno, 'undo'); }); break;
      case 'plan-more': {
        var p = document.getElementById(t.getAttribute('aria-controls'));
        var open = p.classList.toggle('clamp');
        t.setAttribute('aria-expanded', open ? 'false' : 'true');
        t.firstChild.textContent = open ? 'Baca selengkapnya' : 'Tutup';
        break;
      }
      case 'tt-account':
        closeSheet();
        setTab('akun');
        (function () { var c = $('#ttAccountCard'); if (c) { c.scrollIntoView({ block: 'start' }); c.classList.add('flash'); } })();
        break;
      case 'tt-cancel': confirmTap(t, 'Ketuk lagi untuk batalkan TikTok', function () { ttCancel(no); }); break;
      case 'reload': load({ fresh: true }); break;
      case 'toggle-token': {
        var inp = $('#tokenInput');
        inp.type = inp.type === 'password' ? 'text' : 'password';
        t.textContent = inp.type === 'password' ? 'Lihat' : 'Sembunyi';
        t.setAttribute('aria-pressed', inp.type === 'text' ? 'true' : 'false');
        break;
      }
      case 'logout':
        confirmTap(t, 'Ketuk lagi untuk keluar', function () {
          store.del(TOKEN_KEY);
          state.src = null; state.posting = null; state.status = null; state.error = null; state.loadedAt = null;
          state.tt = { loaded: false, creator: null, creatorError: null, list: [], sha: undefined, error: null };
          state.plan = { loaded: false, list: [], error: null };
          Object.keys(blobCache).forEach(function (k) { blobCache[k].then(function (u) { URL.revokeObjectURL(u); }, function () {}); delete blobCache[k]; });
          $$('.view').forEach(function (v) { v.innerHTML = ''; v.__html = ''; });
          toast('Kunci dihapus dari HP ini.', 'ok');
          render();
        });
        break;
    }
  });

  document.addEventListener('toggle', function (ev) {
    var d = ev.target;
    if (d.matches && d.matches('details[data-caption]') && d.open) loadCaption(d);
  }, true);

  document.addEventListener('input', function (ev) {
    var f = ev.target.closest && ev.target.closest('.rev-form');
    if (f) {
      syncRevForm(f);
      var c = f.closest('.vcard');
      if (c) saveRevDraft(c.getAttribute('data-no'), f.note.value);
    }
    if (ev.target.id === 'ttCaption') ttValidate();
    if (ev.target.id === 'planNote') planValidate();
    if (ev.target.id === 'cmdText') {
      state.cmd.draft = ev.target.value; saveCmdDraft();
      var sb = $('#cmdSend'); if (sb) sb.disabled = !state.cmd.draft.trim() || state.cmd.busy;
      var cm = $('#cmdMsg'); if (cm) cm.textContent = '';
    }
  });
  document.addEventListener('change', function (ev) {
    if (ev.target.closest && ev.target.closest('#ttForm')) ttValidate();
    if (ev.target.closest && ev.target.closest('#planForm')) planValidate();
    if (ev.target.name === 'theme') { store.set(THEME_KEY, ev.target.value); applyTheme(ev.target.value); }
  });

  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.id === 'tokenForm') { ev.preventDefault(); saveToken($('#tokenInput').value); return; }
    if (f.id === 'ttForm') { ev.preventDefault(); ttSubmit(); return; }
    if (f.id === 'cmdForm') { ev.preventDefault(); sendCmd(); return; }
    if (f.id === 'planForm') {
      ev.preventDefault();
      var pv = planValidate();
      if (!pv || !pv.ok) return;
      var pno = Number(f.getAttribute('data-plan'));
      closeSheet();
      planAction(pno, 'reject', pv.choice, pv.note, pv.alt);
      return;
    }
    if (f.classList.contains('rev-form')) {
      ev.preventDefault();
      var note = f.note.value.trim();
      if (!note) { f.note.focus(); return; }
      var no = parseInt(f.closest('[data-no]').getAttribute('data-no'), 10);
      saveRevDraft(no, '');
      f.hidden = true;
      doAction(no, 'revisi', note);
    }
  });

  $('#btnRefresh').addEventListener('click', function () {
    if (!state.src) { setTab('akun'); return; }
    load({ fresh: true });
  });
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', function (e) { if (e.target === e.currentTarget) closeModal(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('#modal').hidden) closeModal();
    else if (!$('#sheet').hidden) closeSheet();
  });
  window.addEventListener('hashchange', function () {
    var h = normTab(location.hash.replace('#', ''));
    if (h !== state.tab) setTab(h, false);
  });

  /* Tarik ke bawah untuk muat ulang */
  (function () {
    var startY = null, dy = 0, ptr = $('#ptr'), txt = $('#ptrText');
    window.addEventListener('touchstart', function (e) {
      if (window.scrollY > 0 || !$('#modal').hidden || !$('#sheet').hidden || e.touches.length !== 1 || !state.src) { startY = null; return; }
      startY = e.touches[0].clientY; dy = 0;
    }, { passive: true });
    window.addEventListener('touchmove', function (e) {
      if (startY == null) return;
      dy = e.touches[0].clientY - startY;
      if (dy <= 0 || window.scrollY > 0) { ptr.style.transform = ''; return; }
      var pos = Math.min(dy * 0.5, 60) - 80;
      ptr.style.transition = 'none';
      ptr.style.transform = 'translate(-50%,' + pos + 'px)';
      var ready = dy > 110;
      ptr.classList.toggle('ready', ready);
      txt.textContent = ready ? 'Lepas untuk muat ulang' : 'Tarik untuk muat ulang';
    }, { passive: true });
    window.addEventListener('touchend', function () {
      if (startY == null) return;
      ptr.style.transition = '';
      ptr.style.transform = '';
      ptr.classList.remove('ready');
      if (dy > 110) load({ fresh: true });
      startY = null; dy = 0;
    });
  })();

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && state.src && state.loadedAt && now() - state.loadedAt > 60000) load();
    else if (document.visibilityState === 'visible' && state.tab === 'kantor' && state.src && kantorStale()) loadKantor();
  });

  /* ===== Mulai ===== */
  applyTheme(store.get(THEME_KEY));
  try { var cd = JSON.parse(store.get(CMD_DRAFT_KEY) || 'null'); if (cd) { state.cmd.draft = String(cd.isi || ''); state.cmd.kategori = CMD_KATEGORI.indexOf(cd.kategori) >= 0 ? cd.kategori : ''; } } catch (e) { /* abaikan */ }
  var hasSrc = initSource();
  var initial = location.hash.replace('#', '') || store.get(TAB_KEY) || 'review';
  state.tab = hasSrc ? normTab(initial) : 'akun';
  if (!hasSrc) history.replaceState(null, '', location.pathname + location.search + '#akun');
  render();
  if (hasSrc) load();

  if ('serviceWorker' in navigator && !params.has('nosw') && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* abaikan */ }); });
  }

  window.__studio = { state: state, CFG: CFG, demo: DEMO, load: load, render: render, tiktokAppUrl: tiktokAppUrl, loadKantor: loadKantor, guardStartText: guardStartText };
})();
