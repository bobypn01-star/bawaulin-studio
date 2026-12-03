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
    api: 'https://api.github.com'
  };
  var TOKEN_KEY = 'studio-bawaulin-token';
  var TAB_KEY = 'studio-bawaulin-tab';
  var params = new URLSearchParams(location.search);
  var DEMO = params.get('demo') === '1';
  var TABS = ['review', 'produksi', 'jadwal', 'revisi', 'akun'];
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

  function errMessage(status, fallback) {
    if (status === 0) return 'Tidak bisa terhubung. Periksa koneksi internet.';
    if (status === 401) return 'Token tidak valid atau sudah kedaluwarsa. Buka Pengaturan dan tempel token baru.';
    if (status === 403) return 'Akses ditolak atau batas permintaan GitHub tercapai. Pastikan token punya izin Contents: Read and write untuk bawaulin-konten.';
    if (status === 404) return 'Berkas tidak ditemukan (atau token tidak punya akses ke repo bawaulin-konten).';
    if (status === 409 || status === 422) return 'Berkas berubah di server saat menyimpan.';
    return fallback || ('Kesalahan GitHub (' + status + ').');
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
      if (!res.ok) return res.json().catch(function () { return {}; }).then(function (j) { throw new ApiError(res.status, errMessage(res.status, j.message)); });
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
      if (!res.ok) return res.json().catch(function () { return {}; }).then(function (j) { throw new ApiError(res.status, errMessage(res.status, j.message)); });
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
    plan: { loaded: false, list: [], error: null }
  };
  var blobCache = {}; // key -> Promise<objectURL>

  function initSource() {
    if (DEMO) { state.src = new DemoSource(); return true; }
    var t = store.get(TOKEN_KEY);
    if (t) { state.src = new GitHubSource(t); return true; }
    state.src = null;
    return false;
  }

  /* ===== Toast ===== */
  var toastTimer;
  function toast(msg, kind) {
    var el = $('#toast');
    el.innerHTML = icon(kind === 'err' ? 'alert' : kind === 'ok' ? 'checkCircle' : 'info', 'toast-ico') + '<span>' + esc(msg) + '</span>';
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.hidden = false;
    el.onclick = function () { el.hidden = true; };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, kind === 'err' ? 6000 : 3500);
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
    var pPost = state.src.getText(CFG.posting, { fresh: fresh }).then(function (r) {
      state.postingText = r.text;
      state.postingSha = r.sha;
      state.posting = MD.parsePosting(r.text);
    });
    var pStat = state.src.getText(CFG.status, { fresh: fresh }).then(function (r) {
      state.status = MD.parseStatus(r.text);
      state.statusError = null;
    }, function (e) { state.statusError = e.message || String(e); });
    var pCreator = state.src.getText(CFG.ttCreator, { fresh: fresh }).then(function (r) {
      var c = JSON.parse(r.text);
      if (!c || typeof c !== 'object') throw new Error('isi tidak valid');
      state.tt.creator = c; state.tt.creatorError = null;
    }, function (e) { return Promise.reject(e); }).catch(function (e) {
      state.tt.creator = null;
      state.tt.creatorError = e && e.status === 404 ? 'Data akun TikTok (tiktok-creator.json) belum tersedia. Akan terisi setelah jadwal posting berikutnya berjalan.'
        : 'tiktok-creator.json tidak bisa dibaca: ' + (e && e.message ? e.message : e);
    });
    var pAntrean = state.src.getText(CFG.ttAntrean, { fresh: fresh }).then(function (r) {
      state.tt.list = parseAntrean(r.text); state.tt.sha = r.sha; state.tt.error = null;
    }, function (e) {
      if (e && e.status === 404) { state.tt.list = []; state.tt.sha = undefined; state.tt.error = null; return; }
      state.tt.error = 'tiktok-antrean.json tidak bisa dibaca: ' + (e && e.message ? e.message : e);
    });
    var pTt = Promise.all([pCreator, pAntrean]).then(function () { state.tt.loaded = true; });
    var pPlan = state.src.getText(CFG.rencana, { fresh: fresh }).then(function (r) {
      state.plan.list = parsePlan(r.text); state.plan.error = null; state.plan.loaded = true;
    }, function (e) {
      if (e && e.status === 404) { state.plan.list = []; state.plan.error = null; state.plan.loaded = true; return; }
      state.plan.error = 'rencana.json tidak bisa dibaca: ' + (e && e.message ? e.message : e); state.plan.loaded = true;
    }).catch(function (e) { state.plan.error = 'rencana.json tidak valid: ' + (e && e.message ? e.message : e); state.plan.loaded = true; });
    return Promise.all([pPost, pStat, pTt, pPlan]).then(function () {
      state.loadedAt = now();
    }, function (e) {
      state.error = e;
      if (e && e.status === 401) toast('Token ditolak GitHub. Tempel token baru di tab Akun.', 'err');
    }).then(function () {
      state.loading = false;
      $('#btnRefresh').classList.remove('spin');
      render();
    });
  }

  /* ===== Tulis POSTING.md (dengan coba ulang sekali bila sha basi) ===== */
  /* Ubah satu berkas: ambil (sha terbaru) -> terapkan -> PUT; bila 409/422 ambil ulang & coba sekali lagi.
     changeFn(text|null) -> {text, found}. Berkas yang belum ada dibuat (text null, tanpa sha). */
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
      'Baris #' + no + ' tidak ditemukan di POSTING.md (mungkin sudah diubah). Muat ulang.').then(function (r) {
      state.postingText = r.text;
      state.postingSha = r.sha;
      state.posting = MD.parsePosting(r.text);
      return r;
    });
  }

  function doAction(no, kind, note) {
    if (state.busy[no]) return;
    state.busy[no] = true;
    render();
    var msg, fn, okText;
    if (kind === 'acc') {
      msg = 'Studio: acc #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'ok'); };
      okText = '#' + no + ' disetujui — akan diposting otomatis';
    } else if (kind === 'revisi') {
      msg = 'Studio: revisi #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'rev', note); };
      okText = 'Revisi #' + no + ' terkirim ke sesi produksi berikutnya';
    } else {
      msg = 'Studio: batal acc #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'wait'); };
      okText = 'Acc #' + no + ' dibatalkan, kembali ke Review';
    }
    return mutatePosting(no, fn, msg).then(function () {
      if (kind === 'acc') state.recentAcc[no] = true;
      if (kind === 'unacc') delete state.recentAcc[no];
      toast(okText + (DEMO ? ' (demo, tidak tersimpan)' : ''), 'ok');
    }, function (e) {
      toast('Gagal menyimpan #' + no + ': ' + (e && e.message ? e.message : e), 'err');
    }).then(function () {
      delete state.busy[no];
      render();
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
  function loadPoster(el) {
    var path = el.getAttribute('data-poster');
    if (!path || el.getAttribute('data-state')) return;
    el.setAttribute('data-state', 'loading');
    posterQueue.push(function () {
      return blobUrl(path, el.getAttribute('data-ref') || undefined).then(function (url) {
        var img = new Image();
        img.alt = '';
        img.decoding = 'async';
        img.src = url;
        var ph = el.querySelector('.ph');
        if (ph) ph.remove();
        el.insertBefore(img, el.firstChild);
        el.setAttribute('data-state', 'done');
      }, function () {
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
        tr.kind = 'subtitles'; tr.label = 'Indonesia'; tr.srclang = 'id'; tr.src = r[1]; tr.default = true;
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

  function openModal(row) {
    var body = $('#modalBody');
    body.innerHTML = mediaHtml(row, false) + '<h3 class="modal-title">#' + row.no + ' · ' + esc(row.judul) + '</h3>';
    $('#modal').hidden = false;
    var media = body.querySelector('.media');
    observePosters(body);
    loadPoster(media);
    playInto(media);
  }
  function closeModal() {
    var m = $('#modal');
    $$('video', m).forEach(function (v) { try { v.pause(); } catch (e) { /* */ } });
    $('#modalBody').innerHTML = '';
    m.hidden = true;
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

  function parseAntrean(text) {
    var v = JSON.parse(String(text || '').trim() || '[]');
    if (!Array.isArray(v)) throw new Error('tiktok-antrean.json harus berupa array');
    return v;
  }
  function ttLatest(list, no) {
    for (var i = list.length - 1; i >= 0; i--) if (Number(list[i].nomor) === Number(no)) return list[i];
    return null;
  }
  function privacyLabel(p) { return PRIVACY_LABEL[p] || p || '—'; }
  function isoLabel(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return MD.dayLabel(d, now()) + ' ' + MD.timeLabel(d) + ' WIB';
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
  function ttSlotLabel(entry) {
    var d = ttSlotFor(entry);
    if (!d) return '';
    var w = MD.wib(d), rel = MD.dayLabel(d, now());
    return 'Perkiraan: ' + HARI_PANJANG[w.dow] + ' ' + MD.timeLabel(d) + (/^(Hari ini|Besok)$/.test(rel) ? ' (' + rel.toLowerCase() + ')' : '');
  }
  function nextSlotLabel() {
    var s = MD.postingSlots(now(), 1)[0];
    return MD.dayLabel(s, now()) + ' ' + MD.timeLabel(s) + ' WIB';
  }
  function findRow(no) {
    return state.posting ? state.posting.rows.filter(function (r) { return r.no === Number(no); })[0] : null;
  }
  function durationOf(no) {
    var s = state.status && state.status.selesai.filter(function (x) { return x.nomor === Number(no); })[0];
    return s ? MD.parseDuration(s.durasi) : null;
  }

  function ttStatusHtml(row) {
    if (!state.tt.loaded) return '';
    var e = ttLatest(state.tt.list, row.no);
    var busy = state.busy['tt' + row.no];
    if (e && e.status === 'diminta') {
      return '<div class="tt-status tt-diminta">' + icon('tiktok', 'tt-ico') + '<div class="tt-text"><b>TikTok: Diminta</b> — ' + esc(ttSlotLabel(e)) + ' WIB' +
        '<div class="muted small">' + esc(privacyLabel(e.privacy_level)) + ' · diminta ' + esc(isoLabel(e.diminta)) + '</div>' +
        '<button class="btn btn-ghost btn-sm tt-cancel" type="button" data-act="tt-cancel"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : 'Batalkan') + '</button></div></div>';
    }
    if (e && e.status === 'draf') return ttDraftHtml(e, busy);
    if (e && e.status === 'tayang') {
      return '<div class="tt-status tt-tayang">' + icon('tiktok', 'tt-ico') + '<div class="tt-text"><b>TikTok: Tayang ✓</b>' +
        '<div class="muted small">' + esc(isoLabel(e.selesai)) + (e.publish_id ? ' · ' + esc(e.publish_id) : '') + '</div></div></div>';
    }
    var head = '';
    if (e && e.status === 'gagal') {
      head = '<div class="tt-status tt-gagal">' + icon('tiktok', 'tt-ico') + '<div class="tt-text"><b>TikTok: Gagal</b>' +
        (e.pesan ? '<div class="small">' + esc(e.pesan) + '</div>' : '') + '</div></div>';
    } else if (e && e.status === 'dibatalkan') {
      head = '<div class="muted small tt-note">TikTok: permintaan sebelumnya dibatalkan.</div>';
    }
    return head + '<button class="btn btn-tiktok btn-block" type="button" data-act="tt-open"' + (busy ? ' disabled' : '') + '>' + icon('tiktok') +
      (e && e.status === 'gagal' ? 'Coba posting lagi ke TikTok' : 'Posting ke TikTok') + '</button>';
  }

  var TIKTOK_APP_URL = 'https://www.tiktok.com/';
  function ttDraftHtml(e, busy) {
    var c = state.tt.creator;
    return '<div class="tt-status tt-draf">' + icon('tiktok', 'tt-ico') + '<div class="tt-text"><b>Di draf TikTok — selesaikan di aplikasi TikTok</b>' +
      '<div class="small">Buka TikTok' + (c && c.username ? ' (@' + esc(c.username) + ')' : '') + ' → kotak masuk/draf, tempel caption, pilih <b>Semua orang</b>, lalu Posting.</div>' +
      (e.selesai || e.diminta ? '<div class="muted small">Masuk draf ' + esc(isoLabel(e.selesai || e.diminta)) + '</div>' : '') +
      '<div class="tt-draf-actions">' +
      '<button class="btn btn-ghost btn-sm" type="button" data-act="tt-copy" data-tt="' + esc(e.nomor) + '">' + icon('copy') + 'Salin caption</button>' +
      '<a class="btn btn-tiktok btn-sm" href="' + TIKTOK_APP_URL + '" target="_blank" rel="noopener">' + icon('tiktok') + 'Buka TikTok</a>' +
      '<button class="btn btn-ok btn-sm" type="button" data-act="tt-posted" data-tt="' + esc(e.nomor) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : icon('check') + 'Sudah saya posting') + '</button>' +
      '</div></div></div>';
  }

  function ttCopyCaption(no) {
    var e = null;
    for (var i = state.tt.list.length - 1; i >= 0; i--) {
      var x = state.tt.list[i];
      if (Number(x.nomor) === no && x.status === 'draf') { e = x; break; }
    }
    if (!e) e = ttLatest(state.tt.list, no);
    var txt = e && e.caption ? String(e.caption) : '';
    if (!txt) { toast('Caption kosong untuk #' + no + '.', 'err'); return; }
    var done = function () { toast('Caption tersalin', 'ok'); };
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        if (ok) done(); else throw new Error('x');
      } catch (er) { toast('Tidak bisa menyalin otomatis — salin manual dari kartu.', 'err'); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, fallback);
    else fallback();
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
      throw new ApiError(0, 'Draf TikTok #' + no + ' tidak ditemukan (mungkin sudah ditandai tayang). Muat ulang.');
    }, 'Studio: TikTok tayang #' + no).then(function () {
      toast('TikTok #' + no + ' ditandai tayang.' + (DEMO ? ' (demo)' : ''), 'ok');
    }, function (e) {
      toast('Gagal menyimpan: ' + (e && e.message ? e.message : e), 'err');
    }).then(function () { delete state.busy['tt' + no]; render(); });
  }

  function ttChip(no) {
    var e = state.tt.loaded ? ttLatest(state.tt.list, no) : null;
    if (!e) return '';
    if (e.status === 'tayang') return badge('ok', 'TikTok tayang', 'tiktok');
    if (e.status === 'diminta') return badge('wait', 'TikTok diminta', 'tiktok');
    if (e.status === 'draf') return badge('orange', 'TikTok di draf', 'tiktok');
    if (e.status === 'gagal') return badge('rev', 'TikTok gagal', 'tiktok');
    return '';
  }

  function avatarHtml(c) {
    var name = String((c && (c.nickname || c.username)) || '?');
    var initials = name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?';
    return '<div class="avatar">' +
      (c && c.avatar_url && /^https:\/\//.test(c.avatar_url) ? '<img src="' + esc(c.avatar_url) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
      '<span>' + esc(initials) + '</span></div>';
  }

  function ttAccountCardHtml() {
    var c = state.tt.creator;
    var on = !!(c && c.username);
    var h = '<section class="card pad" id="ttAccountCard" aria-labelledby="ttAccH"><div class="card-head"><h2 id="ttAccH">' + icon('tiktok') + 'Akun TikTok</h2>' +
      (on ? badge('ok', 'Terhubung') : badge('muted', 'Belum terhubung', false)) + '</div>';
    if (on) {
      h += '<div class="tt-account">' + avatarHtml(c) + '<div class="tt-account-text">' +
        '<strong>' + esc(c.nickname || c.username) + '</strong><span class="muted">@' + esc(c.username) + '</span>' +
        (c.diperbarui ? '<span class="muted small">Diperbarui ' + esc(isoLabel(c.diperbarui)) + '</span>' : '') + '</div></div>';
    } else {
      h += '<p class="muted small">' + esc(state.tt.creatorError || (state.src ? 'Data akun TikTok belum tersedia.' : 'Simpan token GitHub dulu untuk melihat akun yang terhubung.')) + '</p>';
    }
    h += '<p class="muted small">Login dengan TikTok dikelola lewat Composio; izin: info profil dasar, unggah &amp; posting video.</p>' +
      '<a class="btn btn-tiktok btn-block" id="ttConnect" href="' + COMPOSIO_TIKTOK_URL + '" target="_blank" rel="noopener">' + icon('tiktok') + 'Hubungkan / ganti akun TikTok' + icon('external', 'ico-sm') + '</a>' +
      '<p class="muted small help">Di halaman itu tekan <b>Connect New</b>, lalu setujui izin TikTok. Data akun di sini diperbarui pada jadwal posting berikutnya.</p></section>';
    return h;
  }

  function ttSwitch(name, label, disabled, note) {
    return '<label class="switch-row' + (disabled ? ' is-disabled' : '') + '"><span class="switch-text">' + esc(label) +
      (note ? '<span class="muted small">' + esc(note) + '</span>' : '') + '</span>' +
      '<input type="checkbox" role="switch" name="' + name + '"' + (disabled ? ' disabled' : '') + '><span class="switch" aria-hidden="true"></span></label>';
  }

  function openTikTok(no) {
    var row = findRow(no);
    if (!row) return;
    var c = state.tt.creator;
    var wrap = $('#sheet');
    var h = '<div class="sheet-backdrop" data-act="tt-close"></div>' +
      '<form class="sheet" id="ttForm" data-no="' + row.no + '" role="dialog" aria-modal="true" aria-labelledby="ttTitle" novalidate>' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="ttTitle">' + icon('tiktok') + 'Posting ke TikTok</h2><button class="icon-btn" type="button" data-act="tt-close" aria-label="Tutup">' + icon('x') + '</button></div>' +
      '<div class="sheet-body">';
    if (c) {
      h += '<button type="button" class="tt-account tt-account-link" data-act="tt-account" aria-label="Lihat kartu Akun TikTok">' + avatarHtml(c) +
        '<div class="tt-account-text"><span class="muted small">' + (c.aplikasi_teraudit === false ? 'Akan dikirim ke draf akun TikTok:' : 'Akan diposting ke akun TikTok:') + '</span>' +
        '<strong>' + esc(c.nickname || c.username) + '</strong><span class="muted">@' + esc(c.username || '') + '</span>' +
        (c.diperbarui ? '<span class="muted small">Data akun diperbarui ' + esc(isoLabel(c.diperbarui)) + '</span>' : '') + '</div>' + icon('chevronRight', 'chev') + '</button>';
    } else {
      h += '<div class="notice notice-err">' + icon('alert') + '<div><b>Akun TikTok belum diketahui</b><div>' + esc(state.tt.creatorError || 'Data akun TikTok belum dimuat.') + '</div></div></div>';
    }
    var dur = durationOf(row.no);
    h += '<div class="tt-preview">' + mediaHtml(row, true) + '<div class="tt-preview-text"><strong>' + esc(row.judul) + '</strong><span class="muted small">#' + row.no +
      (dur ? ' · ' + dur + ' dtk' : '') + '</span><span class="muted small">Ketuk untuk memutar pratinjau</span></div></div>';
    h += '<div class="field"><label for="ttCaption" class="field-label">Caption</label>' +
      '<textarea id="ttCaption" name="caption" rows="6" disabled placeholder="Memuat caption…"></textarea>' +
      '<div class="counter" aria-live="polite"><span id="ttCount">0</span> / ' + TT_MAX_CAPTION + '</div></div>';
    var opts = c && Array.isArray(c.privacy_level_options) ? c.privacy_level_options : [];
    h += '<fieldset class="field"><legend class="field-label">Siapa yang boleh melihat video ini <span class="req">wajib</span></legend><div class="radio-list" role="radiogroup">';
    opts.forEach(function (o) {
      h += '<label class="radio-row"><input type="radio" name="privacy" value="' + esc(o) + '"><span>' + esc(privacyLabel(o)) + '</span></label>';
    });
    if (!opts.length) h += '<div class="muted small">Pilihan privasi belum tersedia.</div>';
    h += '</div>';
    if (c && c.aplikasi_teraudit === false) {
      h += '<div class="notice notice-warn" id="ttDraftNote">' + icon('info') + '<div><b>Dikirim ke draf TikTok.</b> Sampai aplikasi lolos audit TikTok, video masuk draf/kotak masuk TikTok' +
        (c.username ? ' @' + esc(c.username) : '') + ' pada jadwal berikutnya. Kamu menyelesaikannya di aplikasi TikTok: tempel caption, pilih Semua orang, lalu Posting.</div></div>';
    }
    h += '<div class="notice notice-warn" id="ttBcPrivacy" hidden>' + icon('info') + '<div>Visibilitas konten bermerek tidak bisa diatur ke "Hanya saya".</div></div></fieldset>';
    h += '<fieldset class="field"><legend class="field-label">Izinkan pengguna untuk</legend><div class="group">' +
      ttSwitch('komentar', 'Komentar', c && c.comment_disabled, c && c.comment_disabled ? 'Dinonaktifkan di pengaturan akun TikTok' : '') +
      ttSwitch('duet', 'Duet', c && c.duet_disabled, c && c.duet_disabled ? 'Dinonaktifkan di pengaturan akun TikTok' : '') +
      ttSwitch('stitch', 'Stitch', c && c.stitch_disabled, c && c.stitch_disabled ? 'Dinonaktifkan di pengaturan akun TikTok' : '') + '</div></fieldset>';
    h += '<fieldset class="field"><legend class="field-label">Pengungkapan konten komersial</legend><div class="group">' +
      ttSwitch('komersial', 'Video ini mempromosikan merek, produk, atau layanan', false, 'Nyalakan bila video berisi promosi.') + '</div>' +
      '<div id="ttBc" class="bc-box" hidden>' +
      '<label class="check-row"><input type="checkbox" name="organic"><span><b>Merek Anda sendiri</b><span class="muted small">Kamu mempromosikan diri sendiri atau bisnismu.</span></span></label>' +
      '<label class="check-row"><input type="checkbox" name="branded"><span><b>Konten bermerek</b><span class="muted small">Kamu mempromosikan merek lain atau pihak ketiga.</span></span></label>' +
      '<div id="ttBcLabel" class="bc-label" hidden></div></div></fieldset>';
    h += '</div><div class="sheet-foot"><div id="ttErr" class="form-msg err" role="alert"></div>' +
      '<p class="consent" id="ttConsent"></p>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit" id="ttSubmit" disabled>' + icon('tiktok') + '<span>' + ttSubmitLabel() + '</span></button></div></form>';
    wrap.innerHTML = h;
    wrap.hidden = false;
    document.body.style.overflow = 'hidden';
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
    var closeBtn = wrap.querySelector('.sheet-head .icon-btn');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  function ttDraftMode() { return !!(state.tt.creator && state.tt.creator.aplikasi_teraudit === false); }
  function ttSubmitLabel() { return ttDraftMode() ? 'Kirim ke draf TikTok' : 'Posting ke TikTok'; }

  function closeTikTok() {
    var w = $('#sheet');
    $$('video', w).forEach(function (v) { try { v.pause(); } catch (e) { /* */ } });
    w.hidden = true;
    w.innerHTML = '';
    document.body.style.overflow = '';
  }

  /* Validasi panel sesuai pedoman UX TikTok; memperbarui tombol, label, dan teks persetujuan. */
  function ttValidate() {
    var f = $('#ttForm');
    if (!f) return null;
    var c = state.tt.creator;
    var priv = (f.querySelector('input[name="privacy"]:checked') || {}).value || '';
    var kom = f.komersial.checked, org = f.organic.checked, br = f.branded.checked;
    var cap = f.caption.value;
    $('#ttCount').textContent = cap.length;
    $('#ttCount').parentNode.classList.toggle('over', cap.length > TT_MAX_CAPTION);
    $('#ttBc').hidden = !kom;
    var selfOnly = f.querySelector('input[name="privacy"][value="SELF_ONLY"]');
    var bcActive = kom && br;
    if (selfOnly) {
      selfOnly.disabled = bcActive;
      selfOnly.closest('.radio-row').classList.toggle('is-disabled', bcActive);
    }
    $('#ttBcPrivacy').hidden = !bcActive;
    var lab = $('#ttBcLabel');
    if (kom && (org || br)) {
      lab.hidden = false;
      lab.textContent = br ? 'Video kamu akan diberi label "Kemitraan berbayar".' : 'Video kamu akan diberi label "Dipromosikan".';
    } else lab.hidden = true;
    var consent = 'Dengan memposting, kamu menyetujui <a href="' + MUSIC_URL + '" target="_blank" rel="noopener">Konfirmasi Penggunaan Musik TikTok</a>';
    if (bcActive) consent += ' dan <a href="' + BC_URL + '" target="_blank" rel="noopener">Kebijakan Konten Bermerek</a>';
    $('#ttConsent').innerHTML = consent + '.';
    var errs = [];
    if (!c) errs.push('Data akun TikTok belum tersedia.');
    var no = Number(f.getAttribute('data-no'));
    var dur = durationOf(no);
    if (c && c.max_video_post_duration_sec && dur && dur > c.max_video_post_duration_sec) {
      errs.push('Durasi video (' + dur + ' dtk) melebihi batas akun (' + c.max_video_post_duration_sec + ' dtk).');
    }
    if (f.caption.disabled) errs.push('');
    else if (cap.length > TT_MAX_CAPTION) errs.push('Caption melebihi ' + TT_MAX_CAPTION + ' karakter.');
    if (!priv) errs.push('Pilih siapa yang boleh melihat video ini.');
    if (kom && !org && !br) errs.push('Pilih minimal satu: Merek Anda sendiri dan/atau Konten bermerek.');
    if (bcActive && priv === 'SELF_ONLY') errs.push('Konten bermerek tidak bisa diposting dengan privasi "Hanya saya". Pilih privasi lain.');
    var busy = state.busy['tt' + no];
    $('#ttSubmit').disabled = errs.length > 0 || !!busy;
    var shown = errs.filter(function (e) { return e && (f.getAttribute('data-touched') || !/^Pilih siapa/.test(e)); });
    $('#ttErr').textContent = shown[0] || '';
    return { ok: !errs.length, priv: priv, kom: kom, org: org, br: br, caption: cap };
  }

  function ttSubmit() {
    var f = $('#ttForm');
    var v = ttValidate();
    if (!v || !v.ok) return;
    var no = Number(f.getAttribute('data-no'));
    var row = findRow(no);
    var entry = {
      nomor: no,
      judul: row ? row.judul : '',
      caption: v.caption,
      privacy_level: v.priv,
      izinkan_komentar: f.komentar.checked,
      izinkan_duet: f.duet.checked,
      izinkan_stitch: f.stitch.checked,
      brand_organic: v.kom && v.org,
      branded_content: v.kom && v.br,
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
      if (cur && cur.status === 'draf') throw new ApiError(0, 'Video #' + no + ' sudah ada di draf TikTok — selesaikan di aplikasi TikTok.');
      list.push(entry);
    }, 'Studio: TikTok #' + no).then(function () {
      closeTikTok();
      var mine = ttLatest(state.tt.list, no);
      toast((ttDraftMode() ? 'Akan dikirim ke draf TikTok pada jadwal berikutnya (11.22 / 19.22 WIB); selesaikan di aplikasi TikTok. Status muncul di sini.'
        : 'Akan diposting otomatis pada jadwal berikutnya (11.22 / 19.22 WIB); status muncul di sini.') + (mine ? ' ' + ttSlotLabel(mine) + ' WIB.' : '') + (DEMO ? ' (demo)' : ''), 'ok');
    }, function (e) {
      toast('Gagal mengirim ke antrean TikTok: ' + (e && e.message ? e.message : e), 'err');
      if ($('#ttForm')) $('#ttSubmit span').textContent = ttSubmitLabel();
    }).then(function () {
      delete state.busy['tt' + no];
      ttValidate();
      render();
    });
  }

  function ttCancel(no) {
    state.busy['tt' + no] = true;
    render();
    ttMutate(no, function (list) {
      for (var i = list.length - 1; i >= 0; i--) {
        var e = list[i];
        if (Number(e.nomor) !== no) continue;
        if (e.status !== 'diminta') throw new ApiError(0, 'Permintaan TikTok #' + no + ' sudah diproses (status: ' + e.status + ').');
        e.status = 'dibatalkan';
        e.selesai = MD.isoWib(now());
        e.pesan = 'Dibatalkan dari Studio';
        return;
      }
      throw new ApiError(0, 'Permintaan TikTok #' + no + ' tidak ditemukan.');
    }, 'Studio: batal TikTok #' + no).then(function () {
      toast('Permintaan TikTok #' + no + ' dibatalkan.' + (DEMO ? ' (demo)' : ''), 'ok');
    }, function (e) {
      toast('Gagal membatalkan: ' + (e && e.message ? e.message : e), 'err');
    }).then(function () {
      delete state.busy['tt' + no];
      render();
    });
  }

  function ttMutate(no, fn, message) {
    if (state.tt.error) return Promise.reject(new ApiError(0, state.tt.error + ' — tidak ditulis agar data tidak rusak.'));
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
  var HARI_PANJANG = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var PLAN_CHOICE = { ganti_konsep: 'Ganti konsep (ide sama)', ganti_ide: 'Ganti ide (ambil ide lain)' };
  function parsePlan(text) {
    var v = JSON.parse(String(text || '').trim() || '[]');
    if (!Array.isArray(v)) throw new Error('rencana.json harus berupa array');
    return v;
  }
  /* "2026-12-04 01.05" (WIB, format CLAUDE.md) atau ISO "2026-12-04T01:05:00+07:00" */
  function parseSesi(sesi) {
    var m = /^\s*(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2})[.:](\d{2})(?::\d{2})?\s*(?:WIB)?\s*$/.exec(String(sesi || ''));
    if (m) return MD.fromWib(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    var d = new Date(sesi);
    return sesi && !isNaN(d.getTime()) ? d : null;
  }
  function sessionLabel(sesi) {
    var d = parseSesi(sesi);
    if (!d) return sesi ? 'Sesi ' + sesi : 'Sesi berikutnya';
    var w = MD.wib(d);
    return 'Sesi ' + HARI_PANJANG[w.dow] + ' ' + MD.timeLabel(d);
  }
  function planRows() {
    return (state.plan.list || []).filter(function (e) { return /^(usulan|disetujui|ditolak)$/.test(e.status || 'usulan'); })
      .slice().sort(function (a, b) {
        var da = parseSesi(a.sesi), db = parseSesi(b.sesi);
        var ta = da ? da.getTime() : 0, tb = db ? db.getTime() : 0;
        return ta - tb || (a.nomor || 0) - (b.nomor || 0);
      });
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

  function planCardHtml(e) {
    var no = Number(e.nomor), st = e.status || 'usulan', busy = state.busy['plan' + no];
    var prev = e.preview ? MD.resolveRepoPath('produksi', e.preview) : '';
    var b = st === 'disetujui' ? badge('ok', 'Disetujui') : st === 'ditolak' ? badge('rev', 'Ditolak') : badge('muted', 'Usulan', 'clock');
    var h = '<article class="plan" data-plan="' + no + '"><div class="plan-top">';
    h += prev ? '<button class="plan-thumb" type="button" data-act="plan-img" data-poster="' + esc(prev) + '" data-ref="' + CFG.mainRef + '" aria-label="Perbesar gambar rencana #' + no + '"><span class="ph skel-bg" aria-hidden="true"></span></button>'
      : '<div class="plan-thumb">' + icon('film') + '</div>';
    h += '<div class="plan-main"><div class="plan-badges">' + b + '</div><h3>' + esc(e.judul || ('Rencana #' + no)) + '</h3>' +
      '<div class="meta"><span>#' + no + ' · ' + esc(sessionLabel(e.sesi)) + '</span></div>' +
      (e.topik ? '<p class="plan-topic">' + esc(e.topik) + '</p>' : '') + '</div></div>';
    if (e.konsep) h += '<p class="plan-concept clamp" data-act="plan-more" role="button" tabindex="0" aria-expanded="false" title="Ketuk untuk membaca selengkapnya">' + esc(e.konsep) + '</p>';
    var gaya = [e.jalur ? 'Gaya: <b>' + esc(e.jalur) + '</b>' : '', e.suara ? 'Suara: <b>' + esc(e.suara) + '</b>' : ''].filter(Boolean).join(' · ');
    if (gaya) h += '<div class="plan-style small">' + gaya + '</div>';
    var rows = Array.isArray(e.uji_baris) ? e.uji_baris : [];
    if (rows.length || e.alasan_gaya) {
      h += '<details class="disclosure"><summary>' + icon('film') + '<span>Alur adegan' + (rows.length ? ' (' + rows.length + ')' : '') + '</span>' + icon('chevronDown', 'chev') + '</summary>';
      if (rows.length) {
        h += '<ol class="scenes">' + rows.map(function (r) {
          return '<li><span class="sc-narr">“' + esc(r.narasi || '') + '”</span><span class="sc-screen">' + icon('chevronRight', 'ico-sm') + esc(r.layar || '') + '</span></li>';
        }).join('') + '</ol>';
      }
      if (e.alasan_gaya) h += '<p class="small muted plan-why">Kenapa gaya ini: ' + esc(e.alasan_gaya) + '</p>';
      h += '</details>';
    }
    if (st === 'usulan') {
      h += '<div class="actions"><button class="btn btn-outline-rev" type="button" data-act="plan-reject"' + (busy ? ' disabled' : '') + '>' + icon('x') + 'Tolak</button>' +
        '<button class="btn btn-ok" type="button" data-act="plan-approve"' + (busy ? ' disabled' : '') + '>' + (busy ? '<i class="spinner" aria-hidden="true"></i>Menyimpan…' : icon('check') + 'Setujui') + '</button></div>';
    } else {
      if (st === 'ditolak') {
        var alt = findAlt(e, e.alternatif_dipilih);
        h += '<div class="note note-rev"><b>' + esc(PLAN_CHOICE[e.pilihan_pemilik] || 'Ditolak') + '</b>' +
          (alt ? '<div class="alt-summary">Diganti ke: <b>' + esc(alt.judul || alt.id) + '</b>' + (alt.jalur ? ' · ' + esc(alt.jalur) : '') + '</div>' : '') +
          (e.catatan_pemilik ? '<div>' + esc(e.catatan_pemilik) + '</div>' : '') + '</div>';
      }
      h += '<div class="plan-judged small muted">' + (st === 'disetujui' ? 'Disetujui' : 'Ditolak') + (e.dinilai ? ' ' + esc(isoLabel(e.dinilai)) : '') + '</div>' +
        '<div class="item-actions">' + (st === 'ditolak' ? '<button class="btn btn-ghost btn-sm" type="button" data-act="plan-reject"' + (busy ? ' disabled' : '') + '>' + icon('pencil') + 'Ubah pilihan</button>' : '') +
        '<button class="btn btn-ghost btn-sm" type="button" data-act="plan-undo"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : icon('undo') + 'Batalkan penilaian') + '</button></div>';
    }
    return h + '</article>';
  }

  function planSectionHtml() {
    if (!state.plan.loaded) return '';
    var rows = planRows();
    var pending = rows.filter(function (e) { return (e.status || 'usulan') === 'usulan'; }).length;
    var h = '<section class="card pad plans" id="planSection" aria-labelledby="planH"><div class="card-head"><h2 id="planH">' + icon('list') + 'Rencana berikutnya</h2>' +
      (rows.length ? countPill(pending ? pending + ' perlu dinilai' : 'sudah dinilai', pending ? '' : 'ok') : '') + '</div>';
    if (state.plan.error) h += '<div class="notice notice-err">' + icon('alert') + '<div>' + esc(state.plan.error) + '</div></div>';
    if (!rows.length) {
      h += emptyHtml('clapper', 'Belum ada rencana', 'Rencana dibuat di akhir setiap sesi produksi.');
    } else {
      h += '<p class="small muted plan-hint">' + icon('info', 'ico-sm') + 'Kalau tidak dinilai sampai sesi dimulai, rencana dipakai apa adanya.</p>';
      h += rows.map(planCardHtml).join('');
    }
    return h + '</section>';
  }

  function planMutate(no, fn, message) {
    if (state.plan.error) return Promise.reject(new ApiError(0, state.plan.error + ' — tidak ditulis agar data tidak rusak.'));
    return mutateFile(CFG.rencana, function (text) {
      var list = text == null ? [] : parsePlan(text);
      var e = findPlan(list, no);
      if (!e) throw new ApiError(404, 'Rencana #' + no + ' tidak ditemukan atau sudah dibuat. Muat ulang.');
      fn(e);
      return { found: true, text: JSON.stringify(list, null, 2) + '\n' };
    }, message).then(function (r) { state.plan.list = parsePlan(r.text); });
  }

  function planAction(no, kind, choice, note, altId) {
    var key = 'plan' + no;
    if (state.busy[key]) return Promise.resolve();
    state.busy[key] = true;
    render();
    var msg, fn, ok;
    if (kind === 'approve') {
      msg = 'Studio: setujui rencana #' + no; ok = 'Rencana #' + no + ' disetujui.';
      fn = function (e) {
        if (e.status === 'dibuat') throw new ApiError(0, 'Rencana #' + no + ' sudah dibuat.');
        e.status = 'disetujui'; e.pilihan_pemilik = null; e.catatan_pemilik = ''; e.dinilai = MD.isoWib(now());
        if ('alternatif_dipilih' in e || Array.isArray(e.alternatif)) e.alternatif_dipilih = null;
      };
    } else if (kind === 'reject') {
      msg = 'Studio: tolak rencana #' + no; ok = 'Rencana #' + no + ' ditolak — ' + (PLAN_CHOICE[choice] || '').toLowerCase() + '.';
      if (altId) ok = 'Rencana #' + no + ' diganti ke alternatif ' + altId + '.';
      fn = function (e) {
        if (e.status === 'dibuat') throw new ApiError(0, 'Rencana #' + no + ' sudah dibuat.');
        if (altId && !findAlt(e, altId)) throw new ApiError(0, 'Alternatif ' + altId + ' tidak ada lagi di rencana #' + no + '. Muat ulang.');
        e.status = 'ditolak'; e.pilihan_pemilik = choice; e.catatan_pemilik = MD.cleanNote(note || ''); e.dinilai = MD.isoWib(now());
        if (choice === 'ganti_konsep' || 'alternatif_dipilih' in e || Array.isArray(e.alternatif)) e.alternatif_dipilih = choice === 'ganti_konsep' ? (altId || null) : null;
      };
    } else {
      msg = 'Studio: batal nilai rencana #' + no; ok = 'Penilaian rencana #' + no + ' dibatalkan.';
      fn = function (e) {
        if (e.status === 'dibuat') throw new ApiError(0, 'Rencana #' + no + ' sudah dibuat, penilaian tidak bisa dibatalkan.');
        e.status = 'usulan'; e.pilihan_pemilik = null; e.catatan_pemilik = ''; e.dinilai = null;
        if ('alternatif_dipilih' in e || Array.isArray(e.alternatif)) e.alternatif_dipilih = null;
      };
    }
    return planMutate(no, fn, msg).then(function () {
      toast(ok + (DEMO ? ' (demo)' : ''), 'ok');
    }, function (e) {
      toast('Gagal menyimpan rencana #' + no + ': ' + (e && e.message ? e.message : e), 'err');
    }).then(function () { delete state.busy[key]; render(); });
  }

  function altCardHtml(no, a) {
    var prev = a.preview ? MD.resolveRepoPath('produksi', a.preview) : '';
    return '<label class="alt-card" data-alt="' + esc(a.id) + '"><input type="radio" name="alt" value="' + esc(a.id) + '">' +
      (prev ? '<span class="alt-img" data-poster="' + esc(prev) + '" data-ref="' + CFG.mainRef + '"><span class="ph skel-bg" aria-hidden="true"></span></span>' : '<span class="alt-img">' + icon('film') + '</span>') +
      '<span class="alt-body"><span class="alt-id">' + esc(a.id) + '</span><b>' + esc(a.judul || a.id) + '</b>' +
      '<span class="muted small">' + esc([a.jalur, a.suara].filter(Boolean).join(' · ')) + '</span></span>' +
      '<span class="alt-check" aria-hidden="true">' + icon('check') + '</span></label>';
  }
  function altDetailHtml(a) {
    if (!a) return '';
    var rows = Array.isArray(a.uji_ringkas) ? a.uji_ringkas : [];
    return '<div class="alt-detail-head"><span class="alt-id">' + esc(a.id) + '</span><b>' + esc(a.judul || '') + '</b></div>' +
      (a.konsep ? '<p>' + esc(a.konsep) + '</p>' : '') +
      '<div class="plan-style small">' + [a.jalur ? 'Gaya: <b>' + esc(a.jalur) + '</b>' : '', a.suara ? 'Suara: <b>' + esc(a.suara) + '</b>' : ''].filter(Boolean).join(' · ') + '</div>' +
      (rows.length ? '<ol class="scenes">' + rows.map(function (r) {
        return '<li><span class="sc-narr">“' + esc(r.narasi || '') + '”</span><span class="sc-screen">' + icon('chevronRight', 'ico-sm') + esc(r.layar || '') + '</span></li>';
      }).join('') + '</ol>' : '') +
      (a.alasan_gaya ? '<p class="small muted">Kenapa gaya ini: ' + esc(a.alasan_gaya) + '</p>' : '');
  }

  function openPlanReject(no) {
    var e = findPlan(state.plan.list, no);
    if (!e) return;
    var alts = Array.isArray(e.alternatif) ? e.alternatif.filter(function (a) { return a && a.id; }) : [];
    var wrap = $('#sheet');
    var h = '<div class="sheet-backdrop" data-act="tt-close"></div>' +
      '<form class="sheet" id="planForm" data-plan="' + no + '" role="dialog" aria-modal="true" aria-labelledby="planTitle" novalidate>' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="planTitle">Tolak rencana #' + no + '</h2><button class="icon-btn" type="button" data-act="tt-close" aria-label="Tutup">' + icon('x') + '</button></div>' +
      '<div class="sheet-body"><p class="muted">' + esc(e.judul || '') + ' · ' + esc(sessionLabel(e.sesi)) + '</p>' +
      '<fieldset class="field"><legend class="field-label">Apa yang perlu diganti? <span class="req">wajib</span></legend><div class="radio-stack" role="radiogroup">' +
      '<label class="radio-row"><input type="radio" name="pilihan" value="ganti_konsep"><span><b>Ganti konsep</b><span class="muted small">Idenya tetap, cara penyajiannya diganti' + (alts.length ? ' — pilih salah satu alternatif.' : '.') + '</span></span></label>' +
      '<label class="radio-row"><input type="radio" name="pilihan" value="ganti_ide"><span><b>Ganti ide</b><span class="muted small">Ambil ide lain dari daftar.</span></span></label></div></fieldset>';
    if (alts.length) {
      h += '<fieldset class="field" id="altField" hidden><legend class="field-label">Pilih konsep pengganti <span class="req">wajib</span></legend>' +
        '<p class="muted small help alt-hint">Geser untuk melihat ' + alts.length + ' alternatif, ketuk untuk memilih.</p>' +
        '<div class="alt-gallery" role="radiogroup" aria-label="Alternatif konsep">' + alts.map(function (a) { return altCardHtml(no, a); }).join('') + '</div>' +
        '<div class="alt-detail" id="altDetail" aria-live="polite" hidden></div>' +
        '<label class="radio-row alt-none"><input type="radio" name="alt" value="none"><span><b>Tidak ada yang cocok</b><span class="muted small">Tulis sendiri konsep yang kamu mau di catatan.</span></span></label></fieldset>';
    }
    h += '<div class="field"><label for="planNote" class="field-label">Catatan <span class="req" id="planNoteReq" hidden>wajib</span></label>' +
      '<textarea id="planNote" name="catatan" rows="3" maxlength="500" placeholder="Contoh: pakai cerita kos-kosan, jangan restoran"></textarea>' +
      '<p class="muted small help">Catatan dibaca sesi produksi berikutnya.</p></div></div>' +
      '<div class="sheet-foot"><div id="planErr" class="form-msg err" role="alert"></div>' +
      '<button class="btn btn-danger btn-block btn-lg" type="submit" id="planSubmit" disabled>' + icon('send') + '<span>Kirim penolakan</span></button></div></form>';
    wrap.innerHTML = h;
    wrap.hidden = false;
    document.body.style.overflow = 'hidden';
    // isi ulang pilihan sebelumnya (Ubah pilihan)
    var f = $('#planForm');
    if (e.status === 'ditolak') {
      var pr = f.querySelector('input[name="pilihan"][value="' + e.pilihan_pemilik + '"]');
      if (pr) pr.checked = true;
      if (e.pilihan_pemilik === 'ganti_konsep' && alts.length) {
        var ar = f.querySelector('input[name="alt"][value="' + (e.alternatif_dipilih || 'none') + '"]');
        if (ar) ar.checked = true;
      }
      f.catatan.value = e.catatan_pemilik || '';
    }
    planValidate();
    observePosters(wrap);
    var sel = f.querySelector('.alt-card input:checked');
    if (sel) sel.closest('.alt-card').scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  function planValidate() {
    var f = $('#planForm');
    if (!f) return null;
    var no = Number(f.getAttribute('data-plan'));
    var e = findPlan(state.plan.list, no);
    var hasAlts = !!f.querySelector('input[name="alt"]');
    var choice = (f.querySelector('input[name="pilihan"]:checked') || {}).value || '';
    var alt = (f.querySelector('input[name="alt"]:checked') || {}).value || '';
    var note = f.catatan.value.trim();
    var af = $('#altField');
    if (af) af.hidden = choice !== 'ganti_konsep';
    var needNote = choice === 'ganti_konsep' && (!hasAlts || alt === 'none');
    $('#planNoteReq').hidden = !needNote;
    $$('.alt-card', f).forEach(function (c) { c.classList.toggle('is-selected', c.getAttribute('data-alt') === alt); });
    var det = $('#altDetail');
    if (det) {
      var a = alt && alt !== 'none' ? findAlt(e, alt) : null;
      det.hidden = !a;
      if (a && det.getAttribute('data-for') !== alt) { det.innerHTML = altDetailHtml(a); det.setAttribute('data-for', alt); }
    }
    var err = !choice ? 'Pilih: ganti konsep atau ganti ide.'
      : choice === 'ganti_konsep' && hasAlts && !alt ? 'Pilih salah satu alternatif, atau "Tidak ada yang cocok".'
      : needNote && !note ? 'Tulis catatan: konsep seperti apa yang kamu mau.' : '';
    $('#planSubmit').disabled = !!err;
    $('#planErr').textContent = f.getAttribute('data-touched') ? err : '';
    return { ok: !err, choice: choice, note: note, alt: choice === 'ganti_konsep' && alt && alt !== 'none' ? alt : null };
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
  function sectionHead(title, ic, extra) {
    return '<div class="section-head"><h2>' + (ic ? icon(ic) : '') + esc(title) + '</h2>' + (extra || '') + '</div>';
  }
  function countPill(n, kind) { return '<span class="count-pill ' + (kind || '') + '">' + n + '</span>'; }

  function errorHtml() {
    var e = state.error;
    var showSet = !DEMO && (e.status === 401 || e.status === 403 || e.status === 404);
    return '<div class="notice notice-err notice-block">' + icon('alert') + '<div><b>Data belum bisa dimuat</b><div>' + esc(e.message || String(e)) + '</div>' +
      '<div class="row-actions"><button class="btn btn-primary btn-sm" type="button" data-act="reload">' + icon('refresh') + 'Coba lagi</button>' +
      (showSet ? '<button class="btn btn-ghost btn-sm" type="button" data-act="goto" data-tab="akun">' + icon('key') + 'Buka Akun</button>' : '') + '</div></div></div>';
  }

  function skeletonHtml() {
    return '<div class="skel" style="height:28px;width:55%;margin:6px 0 4px"></div><div class="skel" style="height:16px;width:40%;margin-bottom:16px"></div>' +
      '<div class="skel-card"><div class="skel" style="aspect-ratio:9/16;max-height:52vh;border-radius:16px 16px 0 0"></div><div style="padding:16px"><div class="skel" style="height:20px;width:70%"></div><div class="skel" style="height:14px;width:40%;margin-top:10px"></div><div class="skel" style="height:48px;margin-top:16px"></div></div></div>';
  }

  function noTokenHtml() {
    return emptyHtml('key', 'Sambungkan GitHub dulu', 'Studio butuh token GitHub untuk membaca video dan jadwal dari repo bawaulin-konten.',
      '<div class="empty-actions"><button class="btn btn-primary" type="button" data-act="goto" data-tab="akun">' + icon('key') + 'Masukkan token</button>' +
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
  function revisionDoneRows() { return rowsBy(function (r) { return /revisi selesai/i.test(r.catatan); }); }
  function titleFor(no) { var r = findRow(no); return r ? r.judul : ''; }
  function shortDate(iso) {
    var m = /(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return iso || '';
    return MD.dateLabel(MD.fromWib(+m[1], +m[2] - 1, +m[3], 12, 0)).replace(/^\w+, /, '');
  }

  /* ===== Layar: Review ===== */
  function renderReview() {
    var waiting = waitingRows();
    var rows = rowsBy(function (r) { return !r.posted && (r.acc === 'wait' || (r.acc === 'ok' && state.recentAcc[r.no])); });
    var sub = waiting.length ? '<b>' + waiting.length + ' video</b> menunggu keputusanmu' : 'Tidak ada video yang menunggu';
    var h = pageHead('Perlu ditinjau', sub);
    h += '<nav class="stats" aria-label="Ringkasan">' +
      '<button class="stat-tile" type="button" data-act="goto" data-tab="review"><span class="dot d-wait"></span><b>' + waiting.length + '</b><span>Menunggu</span></button>' +
      '<button class="stat-tile" type="button" data-act="goto" data-tab="jadwal"><span class="dot d-ok"></span><b>' + scheduledRows().length + '</b><span>Terjadwal</span></button>' +
      '<button class="stat-tile" type="button" data-act="goto" data-tab="revisi"><span class="dot d-rev"></span><b>' + revisionRows().length + '</b><span>Revisi</span></button></nav>';
    if (!rows.length) {
      h += emptyHtml('checkCircle', 'Semua video sudah ditinjau', 'Video baru muncul di sini setelah sesi produksi berikutnya (' + nextSessionText() + ').');
    }
    rows.forEach(function (r) {
      var busy = state.busy[r.no];
      if (r.acc === 'ok') {
        h += '<article class="vcard card-acc" data-no="' + r.no + '">' + mediaHtml(r, true) +
          '<div class="vbody"><h3>' + esc(r.judul) + '</h3>' +
          '<div class="meta">' + badge('ok', 'Disetujui') + '<span>Tayang di Instagram sesuai jadwal</span></div>' +
          '<div class="tt-wrap">' + ttStatusHtml(r) + '</div></div></article>';
        return;
      }
      h += '<article class="vcard" data-no="' + r.no + '">' + mediaHtml(r, true) +
        '<div class="vbody"><h3>' + esc(r.judul) + '</h3>' +
        '<div class="meta">' + badge('wait', 'Menunggu acc') + '<span>#' + r.no + (r.tanggal ? ' · dibuat ' + esc(shortDate(r.tanggal)) : '') + '</span></div>' +
        (r.catatan ? '<div class="note note-info">' + esc(r.catatan) + '</div>' : '') +
        captionHtml(r) +
        '<div class="actions" data-role="main-actions">' +
        '<button class="btn btn-outline-rev" type="button" data-act="open-rev"' + (busy ? ' disabled' : '') + '>' + icon('pencil') + 'Revisi</button>' +
        '<button class="btn btn-ok" type="button" data-act="acc"' + (busy ? ' disabled' : '') + '>' + (busy ? '<i class="spinner" aria-hidden="true"></i>Menyimpan…' : icon('check') + 'Acc') + '</button></div>' +
        '<form class="rev-form" hidden>' +
        '<label for="rev-' + r.no + '" class="field-label">Apa yang perlu diubah? <span class="req">wajib</span></label>' +
        '<textarea id="rev-' + r.no + '" name="note" required maxlength="500" rows="3" placeholder="Contoh: teks pembuka terlalu cepat, ganti musik yang lebih ceria"></textarea>' +
        '<p class="muted small help">Catatan ini dibaca sesi produksi berikutnya.</p>' +
        '<div class="actions"><button class="btn btn-ghost" type="button" data-act="cancel-rev">Batal</button>' +
        '<button class="btn btn-danger" type="submit" disabled>' + icon('send') + 'Kirim revisi</button></div></form>' +
        '</div></article>';
    });
    return h;
  }

  /* ===== Layar: Produksi ===== */
  function renderProduksi() {
    var usulan = planRows().filter(function (e) { return (e.status || 'usulan') === 'usulan'; }).length;
    var sub = usulan ? '<b>' + usulan + ' rencana</b> menunggu penilaianmu' : 'Status sesi produksi dan rencana video berikutnya';
    return pageHead('Produksi', sub) + productionCardHtml() + planSectionHtml();
  }

  function nextSessionText() {
    var s = MD.productionSessions(now(), 1)[0];
    return MD.dayLabel(s, now()).toLowerCase() + ' ' + MD.timeLabel(s) + ' WIB';
  }

  function productionCardHtml() {
    var s = state.status;
    var sessions = MD.productionSessions(now(), 2);
    var h = '<section class="card pad prod" aria-labelledby="prodH"><div class="card-head"><h2 id="prodH">' + icon('clapper') + 'Status produksi</h2>' +
      '<span class="muted small">Sen–Jum 01.05 & 06.05</span></div>';
    h += '<div class="prod-next"><span class="muted small">Sesi berikutnya · 2 video</span><b>' + esc(MD.dayLabel(sessions[0], now())) + ' · ' + MD.timeLabel(sessions[0]) + ' WIB</b>' +
      '<span class="muted small">' + esc(MD.relLabel(sessions[0], now())) + ' · lalu ' + esc(MD.dayLabel(sessions[1], now()).toLowerCase()) + ' ' + MD.timeLabel(sessions[1]) + '</span></div>';
    if (state.statusError && !s) return h + '<div class="notice notice-err">' + icon('alert') + '<div>STATUS.md belum bisa dimuat: ' + esc(state.statusError) + '</div></div></section>';
    if (!s) return h + '</section>';
    if (s.antrean.length) {
      h += '<div class="prod-row"><span class="label">Antrean</span><div class="chips">';
      s.antrean.slice(0, 8).forEach(function (n, i) {
        var t = titleFor(n);
        h += '<span class="chip' + (i < 2 ? ' chip-next' : '') + '"' + (t ? ' title="' + esc(t) + '"' : '') + '>#' + n + '</span>';
      });
      if (s.antrean.length > 8) h += '<span class="chip">+' + (s.antrean.length - 8) + '</span>';
      h += '</div></div>';
    }
    var last = s.selesai[0];
    if (last) {
      var bits = [last.gaya, last.durasi, last.suara].filter(Boolean).map(esc).join(' · ');
      h += '<div class="prod-row"><span class="label">Terakhir selesai</span><div class="prod-last"><b>' + esc(last.judul || ('#' + last.nomor)) + '</b>' +
        '<span class="muted small">#' + esc(last.nomor) + ' · ' + esc(shortDate(last.tanggal)) + (bits ? ' · ' + bits : '') + '</span>' +
        (last.catatan ? '<div class="note note-info">' + esc(last.catatan) + '</div>' : '') + '</div></div>';
    }
    if (s.gagal.length) {
      h += '<div class="prod-row"><span class="label">Gagal / dipindah</span><div>' + badge('rev', s.gagal.length + ' video', 'alert') + '<ul class="bul mt8">' +
        s.gagal.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul></div></div>';
    } else {
      h += '<div class="prod-row"><span class="label">Gagal / dipindah</span><span class="muted small">Tidak ada</span></div>';
    }
    if (s.gaya.length) h += '<div class="prod-row"><span class="label">Gaya terakhir</span><span class="small">' + s.gaya.map(esc).join(' · ') + '</span></div>';
    return h + '</section>';
  }

  /* ===== Layar: Jadwal ===== */
  function renderJadwal() {
    var rows = scheduledRows();
    var slots = MD.postingSlots(now(), rows.length);
    var h = pageHead('Jadwal tayang', 'Slot harian <b>11.22</b> & <b>19.22 WIB</b>, satu video per slot, urut dari atas.');
    h += sectionHead('Antrean Instagram', 'instagram', countPill(rows.length, 'ok'));
    if (!rows.length) {
      h += emptyHtml('calendar', 'Belum ada video terjadwal', 'Video yang kamu acc akan muncul di sini dengan perkiraan jam tayang.', '<button class="btn btn-ghost btn-sm" type="button" data-act="goto" data-tab="review">Buka Review</button>');
    } else {
      h += '<ol class="timeline">';
      rows.forEach(function (r, i) {
        var s = slots[i], busy = state.busy[r.no];
        h += '<li class="item sched" data-no="' + r.no + '">' + thumbHtml(r) + '<div class="item-main">' +
          '<div class="slot"><span>' + esc(MD.dayLabel(s, now())) + ' · ' + MD.timeLabel(s) + ' WIB</span><span class="rel">' + esc(MD.relLabel(s, now())) + '</span></div>' +
          '<h3>' + esc(r.judul) + '</h3>' +
          '<div class="meta">' + badge('ok', 'Acc') + '<span>#' + r.no + ' · perkiraan</span></div>' +
          '<div class="item-actions"><button class="btn btn-ghost btn-sm" type="button" data-act="unacc"' + (busy ? ' disabled' : '') + '>' +
          (busy ? 'Menyimpan…' : icon('undo') + 'Batalkan acc') + '</button></div></div>' +
          '<div class="tt-wrap">' + ttStatusHtml(r) + '</div></li>';
      });
      h += '</ol>';
    }
    h += renderTikTokSection();
    var posted = postedRows();
    h += sectionHead('Sudah tayang', 'checkCircle', countPill(posted.length));
    if (!posted.length) {
      h += emptyHtml('inbox', 'Belum ada yang tayang', '');
    } else {
      h += '<div class="list">';
      posted.forEach(function (r) {
        var v = state.posting.views[r.no];
        var stats = '';
        if (v && (v.views || v.jangkauan || v.rata)) {
          stats = '<div class="stats-inline">' +
            (v.views ? '<span class="stat">' + icon('eye') + '<b>' + esc(v.views) + '</b> views 7 hari</span>' : '') +
            (v.jangkauan ? '<span class="stat">' + icon('users') + '<b>' + esc(v.jangkauan) + '</b> jangkauan</span>' : '') +
            (v.rata ? '<span class="stat">' + icon('timer') + '<b>' + esc(v.rata) + '</b> rata-rata</span>' : '') + '</div>';
        } else if (v) {
          stats = '<div class="stats-inline"><span class="stat muted">Views belum dicatat</span></div>';
        }
        var when = r.diposting.date ? MD.dateLabel(r.diposting.date) + ' · ' + MD.timeLabel(r.diposting.date) + ' WIB' : r.diposting.label;
        h += '<div class="item posted"><div class="item-main"><h3>' + esc(r.judul) + '</h3>' +
          '<div class="meta"><span>#' + r.no + ' · ' + esc(when) + '</span>' + ttChip(r.no) + '</div>' + stats +
          (r.diposting.url ? '<div class="item-actions"><a class="btn btn-ghost btn-sm" href="' + esc(safeUrl(r.diposting.url)) + '" target="_blank" rel="noopener">' + icon('instagram') + 'Lihat di Instagram' + icon('external', 'ico-sm') + '</a></div>' : '') +
          '</div></div>';
      });
      h += '</div>';
    }
    if (state.posting.platform) {
      h += '<details class="disclosure standalone"><summary>' + icon('info') + '<span>Platform dan jam tayang</span>' + icon('chevronDown', 'chev') + '</summary><div class="plain">' + esc(MD.stripMd(state.posting.platform)) + '</div></details>';
    }
    return h;
  }

  function renderTikTokSection() {
    var list = state.tt.list || [];
    var pending = ttPendingOrdered();
    var hist = list.filter(function (e) { return e.status !== 'diminta' && e.status !== 'draf'; }).slice().reverse().slice(0, 15);
    var nDraf = list.filter(function (e) { return e.status === 'draf'; }).length;
    var h = sectionHead('TikTok', 'tiktok', countPill(pending.length + ' diminta' + (nDraf ? ' · ' + nDraf + ' draf' : ''), 'tt'));
    if (state.tt.error) h += '<div class="notice notice-err">' + icon('alert') + '<div>' + esc(state.tt.error) + '</div></div>';
    if (state.tt.creator) {
      h += '<p class="lead">Akun <b>' + esc(state.tt.creator.nickname || state.tt.creator.username) + '</b> @' + esc(state.tt.creator.username || '') +
        ' · satu video per slot 11.22 / 19.22 WIB, urut dari permintaan paling lama.</p>';
    } else if (state.tt.creatorError) {
      h += '<p class="lead">' + esc(state.tt.creatorError) + '</p>';
    }
    var drafts = list.filter(function (e) { return e.status === 'draf'; });
    if (drafts.length) {
      h += '<div class="list">';
      drafts.forEach(function (e) {
        var no = Number(e.nomor);
        h += '<div class="item tt-draf-item" data-no="' + no + '"><div class="item-main"><h3>' + esc(e.judul || ('Video #' + no)) + '</h3>' +
          '<div class="meta">' + badge('orange', 'Di draf', 'tiktok') + '<span>#' + no + ' · ' + esc(privacyLabel(e.privacy_level)) + '</span></div>' +
          '<div class="tt-wrap">' + ttDraftHtml(e, state.busy['tt' + no]) + '</div></div></div>';
      });
      h += '</div>';
    }
    if (!pending.length && !drafts.length) h += emptyHtml('tiktok', 'Belum ada permintaan TikTok', 'Ketuk "Posting ke TikTok" pada video yang sudah di-acc.');
    else {
      h += '<div class="list">';
      pending.forEach(function (e) {
        var no = Number(e.nomor), busy = state.busy['tt' + no];
        h += '<div class="item tt-item" data-no="' + no + '"><div class="item-main"><h3>' + esc(e.judul || ('Video #' + no)) + '</h3>' +
          '<div class="meta">' + badge('wait', 'Diminta', 'tiktok') + '<span>#' + no + ' · ' + esc(privacyLabel(e.privacy_level)) + '</span></div>' +
          '<div class="slot mt8"><span>' + esc(ttSlotLabel(e)) + ' WIB</span></div>' +
          '<div class="muted small">Diminta ' + esc(isoLabel(e.diminta)) + '</div>' +
          '<div class="item-actions"><button class="btn btn-ghost btn-sm" type="button" data-act="tt-cancel"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : 'Batalkan') + '</button></div></div></div>';
      });
      h += '</div>';
    }
    if (hist.length) {
      h += '<details class="disclosure standalone"><summary>' + icon('clock') + '<span>Riwayat TikTok (' + hist.length + ')</span>' + icon('chevronDown', 'chev') + '</summary><div class="list inner">';
      hist.forEach(function (e) {
        var b = e.status === 'tayang' ? badge('ok', 'Tayang') : e.status === 'gagal' ? badge('rev', 'Gagal') : badge('muted', 'Dibatalkan', false);
        h += '<div class="item tt-hist"><div class="item-main"><h3>' + esc(e.judul || ('Video #' + e.nomor)) + '</h3>' +
          '<div class="meta">' + b + '<span>#' + esc(e.nomor) + ' · ' + esc(isoLabel(e.selesai || e.diminta)) + '</span></div>' +
          (e.pesan ? '<div class="note' + (e.status === 'gagal' ? ' note-rev' : ' note-info') + '">' + esc(e.pesan) + '</div>' : '') + '</div></div>';
      });
      h += '</div></details>';
    }
    return h;
  }

  /* ===== Layar: Revisi ===== */
  function renderRevisi() {
    var rows = revisionRows();
    var h = pageHead('Revisi', 'Dikerjakan pada sesi produksi berikutnya: <b>' + esc(nextSessionText()) + '</b>');
    h += sectionHead('Menunggu produksi', 'pencil', countPill(rows.length, 'rev'));
    if (!rows.length) {
      h += emptyHtml('checkCircle', 'Tidak ada revisi yang menunggu', 'Video yang kamu minta revisi akan muncul di sini.');
    } else {
      h += '<div class="list">';
      rows.forEach(function (r) {
        h += '<div class="item rev-item" data-no="' + r.no + '">' + thumbHtml(r) + '<div class="item-main"><h3>' + esc(r.judul) + '</h3>' +
          '<div class="meta">' + badge('rev', 'Revisi') + '<span>#' + r.no + '</span></div>' +
          '<div class="note note-rev">' + esc(r.catatan || '(tanpa catatan)') + '</div>' +
          '<div class="meta mt8">' + badge('orange', 'Menunggu sesi produksi berikutnya', 'clock') + '</div></div></div>';
      });
      h += '</div>';
    }
    var done = revisionDoneRows();
    h += sectionHead('Riwayat revisi selesai', 'clock', countPill(done.length));
    if (!done.length) h += emptyHtml('inbox', 'Belum ada riwayat', '');
    else {
      h += '<div class="list">';
      done.forEach(function (r) {
        var st = r.posted ? badge('muted', 'Sudah tayang', 'checkCircle') : r.acc === 'ok' ? badge('ok', 'Acc') : r.acc === 'rev' ? badge('rev', 'Revisi lagi') : badge('wait', 'Menunggu acc');
        h += '<div class="item"><div class="item-main"><h3>' + esc(r.judul) + '</h3><div class="meta">' + st + '<span>#' + r.no + '</span></div>' +
          '<div class="note note-ok">' + esc(r.catatan) + '</div></div></div>';
      });
      h += '</div>';
    }
    return h;
  }

  /* ===== Layar: Akun ===== */
  function renderAkun() {
    var has = !!store.get(TOKEN_KEY);
    var h = pageHead('Akun', 'Koneksi TikTok dan GitHub untuk Studio.');
    h += ttAccountCardHtml();
    // GitHub
    h += '<section class="card pad" aria-labelledby="ghH"><div class="card-head"><h2 id="ghH">' + icon('key') + 'Token GitHub</h2>' +
      (DEMO ? badge('orange', 'Mode demo', 'flask') : has ? badge('ok', 'Tersimpan') : badge('muted', 'Belum ada', false)) + '</div>' +
      '<p class="muted small">Studio membaca dan menulis langsung ke repo privat <code>' + CFG.owner + '/' + CFG.repo + '</code>. Token hanya disimpan di HP ini.</p>';
    if (DEMO) {
      h += '<div class="notice notice-warn">' + icon('flask') + '<div>Mode demo memakai data contoh; perubahan tidak disimpan ke mana pun.</div></div>' +
        '<a class="btn btn-ghost btn-block" href="./">' + icon('logout') + 'Keluar dari demo</a>';
    }
    h += '<form id="tokenForm" class="token-form" autocomplete="off">' +
      '<label for="tokenInput" class="field-label">' + (has ? 'Ganti token' : 'Tempel token') + '</label>' +
      '<div class="field-row"><input id="tokenInput" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" aria-describedby="tokenMsg" placeholder="' + (has ? 'Token tersimpan — tempel untuk mengganti' : 'github_pat_…') + '">' +
      '<button class="btn btn-ghost btn-sm" type="button" data-act="toggle-token" aria-pressed="false">Lihat</button></div>' +
      '<div id="tokenMsg" class="form-msg" role="status"></div>' +
      '<button class="btn btn-primary btn-block" type="submit">' + icon('check') + 'Simpan &amp; periksa</button></form>';
    if (has) {
      h += '<button class="btn btn-danger-ghost btn-block mt12" type="button" data-act="logout">' + icon('logout') + 'Keluar (hapus token dari HP ini)</button>';
    }
    h += '</section>';
    h += '<details class="disclosure standalone card-like"' + (has || DEMO ? '' : ' open') + '><summary>' + icon('info') + '<span>Cara membuat token (± 2 menit)</span>' + icon('chevronDown', 'chev') + '</summary><ol class="steps">' +
      '<li>Buka <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a> (login dulu).</li>' +
      '<li>Isi <em>Token name</em>, mis. <code>Studio HP</code>, dan pilih masa berlaku (mis. 1 tahun).</li>' +
      '<li>Di <em>Repository access</em> pilih <b>Only select repositories</b> → <b>bawaulin-konten</b>.</li>' +
      '<li>Di <em>Repository permissions</em> → <b>Contents</b>: <b>Read and write</b>. Izin lain biarkan.</li>' +
      '<li>Ketuk <b>Generate token</b>, salin token <code>github_pat_…</code>, tempel di atas, lalu Simpan.</li></ol></details>';
    if (!DEMO) {
      h += '<a class="btn btn-ghost btn-block mt12" href="?demo=1">' + icon('flask') + 'Coba mode demo (data contoh)</a>';
    }
    h += '<p class="footnote">Studio bawaulin · PWA statis, tanpa server</p>';
    return h;
  }

  /* ===== Render ===== */
  function updateCounts() {
    var c = { review: waitingRows().length, jadwal: scheduledRows().length, revisi: revisionRows().length,
      produksi: planRows().filter(function (e) { return (e.status || 'usulan') === 'usulan'; }).length };
    Object.keys(c).forEach(function (k) {
      var el = $('[data-count="' + k + '"]');
      if (!el) return;
      el.textContent = c[k];
      el.hidden = !state.posting || !c[k];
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
    $$('.vcard[data-no]').forEach(function (c) {
      var f = c.querySelector('.rev-form');
      if (f && !f.hidden) drafts[c.getAttribute('data-no')] = f.note.value;
    });
    var tok = $('#tokenInput') ? $('#tokenInput').value : '';
    var html;
    if (state.tab === 'akun') html = renderAkun();
    else if (!state.src) html = noTokenHtml();
    else if (state.error && !state.posting) html = errorHtml();
    else if (!state.posting) html = skeletonHtml();
    else if (!state.posting.ok) html = '<div class="notice notice-err">' + icon('alert') + '<div><b>Tabel POSTING.md tidak dikenali</b><div>Kolom "No" dan "Acc" tidak ditemukan.</div></div></div>';
    else html = (state.error ? errorHtml() : '') + ({ review: renderReview, produksi: renderProduksi, jadwal: renderJadwal, revisi: renderRevisi })[state.tab]();
    if (view.__html === html) { updateCounts(); return; }
    view.__html = html;
    view.innerHTML = html;
    Object.keys(drafts).forEach(function (no) {
      var c = view.querySelector('.vcard[data-no="' + no + '"]');
      if (!c || !c.querySelector('.rev-form')) return;
      openRevForm(c);
      var f = c.querySelector('.rev-form');
      f.note.value = drafts[no];
      syncRevForm(f);
    });
    if (tok && $('#tokenInput')) $('#tokenInput').value = tok;
    updateCounts();
    observePosters(view);
  }

  function openRevForm(card) {
    var f = card.querySelector('.rev-form');
    f.hidden = false;
    card.querySelector('[data-role="main-actions"]').hidden = true;
    return f;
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
  }

  /* ===== Token ===== */
  function saveToken(tok) {
    var msg = $('#tokenMsg');
    tok = String(tok || '').trim();
    if (!tok) { msg.className = 'form-msg err'; msg.textContent = 'Tempel token dulu.'; return; }
    if (/\s/.test(tok)) { msg.className = 'form-msg err'; msg.textContent = 'Token tidak boleh berisi spasi.'; return; }
    msg.className = 'form-msg'; msg.innerHTML = '<i class="spinner" aria-hidden="true"></i>Memeriksa token…';
    var src = new GitHubSource(tok);
    src.getText(CFG.posting).then(function (r) {
      var saved = store.set(TOKEN_KEY, tok);
      if (DEMO) { location.href = './'; return; }
      state.src = src;
      state.posting = MD.parsePosting(r.text);
      state.postingText = r.text; state.postingSha = r.sha;
      state.error = null;
      toast(saved ? 'Token tersimpan. Selamat datang di Studio!' : 'Token benar, tetapi browser menolak menyimpannya (mode privat?). Token hanya dipakai sampai halaman ditutup.', saved ? 'ok' : 'err');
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
    var t = ev.target.closest('[data-act], .tab');
    if (!t) return;
    if (t.classList.contains('tab')) { setTab(t.getAttribute('data-tab')); return; }
    var act = t.getAttribute('data-act');
    var card = t.closest('[data-no]');
    var no = card ? parseInt(card.getAttribute('data-no'), 10) : null;
    switch (act) {
      case 'play': playInto(t.closest('.media')); break;
      case 'modal': {
        var row = findRow(no);
        if (row) openModal(row);
        break;
      }
      case 'goto': setTab(t.getAttribute('data-tab')); break;
      case 'acc': doAction(no, 'acc'); break;
      case 'open-rev': openRevForm(card).note.focus(); break;
      case 'cancel-rev': {
        var f = card.querySelector('.rev-form');
        f.hidden = true; f.note.value = ''; syncRevForm(f);
        card.querySelector('[data-role="main-actions"]').hidden = false;
        break;
      }
      case 'unacc': confirmTap(t, 'Ketuk lagi untuk batalkan', function () { doAction(no, 'unacc'); }); break;
      case 'copy': {
        var txt = t.closest('details').querySelector('.caption-text').textContent;
        (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { toast('Caption disalin', 'ok'); }, function () { toast('Tidak bisa menyalin otomatis — tekan lama teksnya.', 'err'); });
        break;
      }
      case 'tt-open':
        if (state.tt.error) { toast(state.tt.error, 'err'); break; }
        openTikTok(no);
        break;
      case 'tt-close': closeTikTok(); break;
      case 'tt-copy': ttCopyCaption(Number(t.getAttribute('data-tt'))); break;
      case 'tt-posted': {
        var tno = Number(t.getAttribute('data-tt'));
        confirmTap(t, 'Ketuk lagi: sudah tayang di TikTok', function () { ttMarkPosted(tno); });
        break;
      }
      case 'plan-approve': planAction(Number(t.closest('[data-plan]').getAttribute('data-plan')), 'approve'); break;
      case 'plan-reject': openPlanReject(Number(t.closest('[data-plan]').getAttribute('data-plan'))); break;
      case 'plan-undo': {
        var pno = Number(t.closest('[data-plan]').getAttribute('data-plan'));
        confirmTap(t, 'Ketuk lagi untuk batalkan', function () { planAction(pno, 'undo'); });
        break;
      }
      case 'plan-more': {
        var open = t.classList.toggle('clamp');
        t.setAttribute('aria-expanded', open ? 'false' : 'true');
        break;
      }
      case 'plan-img': {
        var img = t.querySelector('img');
        if (!img) break;
        $('#modalBody').innerHTML = '<div class="media plan-media"><img src="' + img.src + '" alt="Gambar rencana"></div>';
        $('#modal').hidden = false;
        break;
      }
      case 'tt-account':
        closeTikTok();
        setTab('akun');
        (function () { var c = $('#ttAccountCard'); if (c) { c.scrollIntoView({ block: 'start' }); c.classList.add('flash'); } })();
        break;
      case 'tt-cancel': confirmTap(t, 'Ketuk lagi untuk batalkan', function () { ttCancel(no); }); break;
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
          Object.keys(blobCache).forEach(function (k) { blobCache[k].then(function (u) { URL.revokeObjectURL(u); }, function () {}); delete blobCache[k]; });
          $$('.view').forEach(function (v) { v.innerHTML = ''; v.__html = ''; });
          toast('Token dihapus dari HP ini.', 'ok');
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
    if (f) syncRevForm(f);
    if (ev.target.id === 'ttCaption') ttValidate();
    if (ev.target.id === 'planNote') planValidate();
  });
  document.addEventListener('change', function (ev) {
    var f = ev.target.closest && ev.target.closest('#ttForm');
    if (f) { f.setAttribute('data-touched', '1'); ttValidate(); }
    var pf = ev.target.closest && ev.target.closest('#planForm');
    if (pf) { pf.setAttribute('data-touched', '1'); planValidate(); }
  });

  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.id === 'tokenForm') { ev.preventDefault(); saveToken($('#tokenInput').value); return; }
    if (f.id === 'ttForm') { ev.preventDefault(); f.setAttribute('data-touched', '1'); ttSubmit(); return; }
    if (f.id === 'planForm') {
      ev.preventDefault();
      f.setAttribute('data-touched', '1');
      var pv = planValidate();
      if (!pv || !pv.ok) return;
      var pno = Number(f.getAttribute('data-plan'));
      closeTikTok();
      planAction(pno, 'reject', pv.choice, pv.note, pv.alt);
      return;
    }
    if (f.classList.contains('rev-form')) {
      ev.preventDefault();
      var note = f.note.value.trim();
      if (!note) { toast('Catatan revisi wajib diisi.', 'err'); return; }
      var no = parseInt(f.closest('[data-no]').getAttribute('data-no'), 10);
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
    if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('data-act') === 'plan-more') { e.preventDefault(); e.target.click(); return; }
    if (e.key !== 'Escape') return;
    if (!$('#modal').hidden) closeModal();
    else if (!$('#sheet').hidden) closeTikTok();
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
  });

  /* ===== Mulai ===== */
  var hasSrc = initSource();
  var initial = location.hash.replace('#', '') || store.get(TAB_KEY) || 'review';
  state.tab = hasSrc ? normTab(initial) : 'akun';
  if (!hasSrc) history.replaceState(null, '', location.pathname + location.search + '#akun');
  render();
  if (hasSrc) load();

  if ('serviceWorker' in navigator && !params.has('nosw') && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* abaikan */ }); });
  }

  window.__studio = { state: state, CFG: CFG, demo: DEMO, load: load, render: render };
})();
