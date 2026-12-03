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
    api: 'https://api.github.com'
  };
  var TOKEN_KEY = 'studio-bawaulin-token';
  var TAB_KEY = 'studio-bawaulin-tab';
  var params = new URLSearchParams(location.search);
  var DEMO = params.get('demo') === '1';
  var TABS = ['menunggu', 'terjadwal', 'revisi', 'produksi'];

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
    tab: 'menunggu',
    loading: false,
    error: null,
    posting: null, postingText: '', postingSha: '',
    status: null, statusError: null,
    loadedAt: null,
    busy: {}, // no -> true saat menyimpan
    recentAcc: {}, // nomor yang di-acc pada sesi ini (tetap tampil di Menunggu acc)
    tt: { loaded: false, creator: null, creatorError: null, list: [], sha: undefined, error: null }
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
    el.textContent = msg;
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, kind === 'err' ? 6000 : 3500);
  }

  /* ===== Muat data ===== */
  function load(opts) {
    if (!state.src) { showSettings(); return Promise.resolve(); }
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
    return Promise.all([pPost, pStat, pTt]).then(function () {
      state.loadedAt = now();
    }, function (e) {
      state.error = e;
      if (e && e.status === 401) toast('Token ditolak GitHub. Tempel token baru di Pengaturan.', 'err');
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
      okText = '✅ #' + no + ' disetujui — akan diposting otomatis';
    } else if (kind === 'revisi') {
      msg = 'Studio: revisi #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'rev', note); };
      okText = '✏️ Revisi #' + no + ' terkirim ke sesi produksi berikutnya';
    } else {
      msg = 'Studio: batal acc #' + no;
      fn = function (t) { return MD.setAcc(t, no, 'wait'); };
      okText = '↩️ Acc #' + no + ' dibatalkan, kembali ke Menunggu acc';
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
      return blobUrl(path).then(function (url) {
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
        if (ph) ph.textContent = 'Poster belum ada';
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
    ld.innerHTML = '<span>Memuat video…</span>';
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
      box.textContent = r.text.trim() || '(caption kosong)';
      var act = det.querySelector('.caption-actions');
      if (act) act.hidden = false;
    }, function (e) {
      det.removeAttribute('data-loaded');
      box.textContent = 'Gagal memuat caption: ' + e.message;
    });
  }

  function openModal(row) {
    var body = $('#modalBody');
    body.innerHTML = mediaHtml(row, false) + '<h3>#' + row.no + ' · ' + esc(row.judul) + '</h3>';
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
  var ICON_TT = '<svg class="tt-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.6 2h-3.4v13.3a2.9 2.9 0 1 1-2.1-2.8V9a6.3 6.3 0 1 0 5.5 6.3V8.6a8 8 0 0 0 4.6 1.5V6.7a4.6 4.6 0 0 1-4.6-4.7Z"/></svg>';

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
      return '<div class="tt-status tt-diminta">' + ICON_TT + '<div class="tt-text"><b>TikTok: Diminta</b> — jadwal berikutnya ' + esc(nextSlotLabel()) +
        '<div class="muted small">' + esc(privacyLabel(e.privacy_level)) + ' · diminta ' + esc(isoLabel(e.diminta)) + '</div>' +
        '<button class="btn btn-ghost btn-sm tt-cancel" type="button" data-act="tt-cancel"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : 'Batalkan') + '</button></div></div>';
    }
    if (e && e.status === 'tayang') {
      return '<div class="tt-status tt-tayang">' + ICON_TT + '<div class="tt-text"><b>TikTok: Tayang ✓</b>' +
        '<div class="muted small">' + esc(isoLabel(e.selesai)) + (e.publish_id ? ' · ' + esc(e.publish_id) : '') + '</div></div></div>';
    }
    var head = '';
    if (e && e.status === 'gagal') {
      head = '<div class="tt-status tt-gagal">' + ICON_TT + '<div class="tt-text"><b>TikTok: Gagal</b>' +
        (e.pesan ? '<div class="small">' + esc(e.pesan) + '</div>' : '') + '</div></div>';
    } else if (e && e.status === 'dibatalkan') {
      head = '<div class="muted small tt-note">TikTok: permintaan sebelumnya dibatalkan.</div>';
    }
    return head + '<button class="btn btn-tiktok btn-block" type="button" data-act="tt-open"' + (busy ? ' disabled' : '') + '>' + ICON_TT +
      (e && e.status === 'gagal' ? 'Coba posting lagi ke TikTok' : 'Posting ke TikTok') + '</button>';
  }

  function avatarHtml(c) {
    var name = String((c && (c.nickname || c.username)) || '?');
    var initials = name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?';
    return '<div class="avatar">' +
      (c && c.avatar_url && /^https:\/\//.test(c.avatar_url) ? '<img src="' + esc(c.avatar_url) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
      '<span>' + esc(initials) + '</span></div>';
  }

  var COMPOSIO_TIKTOK_URL = 'https://dashboard.composio.dev/~/org/connect/apps/tiktok';
  function ttAccountCardHtml() {
    var c = state.tt.creator;
    var on = !!(c && c.username);
    var h = '<div class="card" id="ttAccountCard"><div class="head-row"><strong>' + ICON_TT + 'Akun TikTok</strong>' +
      '<span class="pill ' + (on ? 'pill-ok' : 'pill-muted') + '">' + (on ? '● Terhubung' : 'Belum terhubung') + '</span></div>';
    if (on) {
      h += '<div class="tt-account" style="margin-top:12px">' + avatarHtml(c) + '<div class="tt-account-text">' +
        '<strong>' + esc(c.nickname || c.username) + '</strong><span class="muted">@' + esc(c.username) + '</span>' +
        (c.diperbarui ? '<span class="muted small">Diperbarui ' + esc(isoLabel(c.diperbarui)) + '</span>' : '') + '</div></div>';
    } else {
      h += '<p class="muted small">' + esc(state.tt.creatorError || (state.src ? 'Data akun TikTok belum tersedia.' : 'Simpan token GitHub dulu untuk melihat akun yang terhubung.')) + '</p>';
    }
    h += '<p class="muted small" style="margin:12px 0 0">Login dengan TikTok dikelola lewat Composio; izin: info profil dasar, unggah &amp; posting video.</p>' +
      '<div class="stack"><a class="btn btn-tiktok btn-block" id="ttConnect" href="' + COMPOSIO_TIKTOK_URL + '" target="_blank" rel="noopener">' + ICON_TT + 'Hubungkan / ganti akun TikTok</a></div>' +
      '<p class="muted small" style="margin:8px 0 0">Di halaman itu tekan <b>Connect New</b>, lalu setujui izin TikTok. Data akun di sini diperbarui pada jadwal posting berikutnya.</p></div>';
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
      '<div class="sheet-head"><h2 id="ttTitle">' + ICON_TT + 'Posting ke TikTok</h2><button class="icon-btn" type="button" data-act="tt-close" aria-label="Tutup">✕</button></div>' +
      '<div class="sheet-body">';
    if (c) {
      h += '<button type="button" class="tt-account tt-account-link" data-act="tt-account" aria-label="Lihat kartu Akun TikTok">' + avatarHtml(c) +
        '<div class="tt-account-text"><span class="muted small">Akan diposting ke akun TikTok:</span>' +
        '<strong>' + esc(c.nickname || c.username) + '</strong><span class="muted">@' + esc(c.username || '') + '</span>' +
        (c.diperbarui ? '<span class="muted small">Data akun diperbarui ' + esc(isoLabel(c.diperbarui)) + '</span>' : '') + '</div><span class="chev" aria-hidden="true">›</span></button>';
    } else {
      h += '<div class="error-box"><h3>Akun TikTok belum diketahui</h3><div>' + esc(state.tt.creatorError || 'Data akun TikTok belum dimuat.') + '</div></div>';
    }
    h += '<div class="tt-preview">' + mediaHtml(row, true) + '<div class="tt-preview-text"><strong>' + esc(row.judul) + '</strong><span class="muted small">#' + row.no +
      (durationOf(row.no) ? ' · ' + durationOf(row.no) + ' dtk' : '') + '</span></div></div>';
    h += '<div class="field"><label for="ttCaption" class="field-label">Caption</label>' +
      '<textarea id="ttCaption" name="caption" rows="6" disabled placeholder="Memuat caption…"></textarea>' +
      '<div class="counter"><span id="ttCount">0</span> / ' + TT_MAX_CAPTION + '</div></div>';
    var opts = c && Array.isArray(c.privacy_level_options) ? c.privacy_level_options : [];
    h += '<fieldset class="field"><legend class="field-label">Siapa yang boleh melihat video ini <span class="req">wajib</span></legend><div class="radio-list" role="radiogroup">';
    opts.forEach(function (o) {
      h += '<label class="radio-row"><input type="radio" name="privacy" value="' + esc(o) + '"><span>' + esc(privacyLabel(o)) + '</span></label>';
    });
    if (!opts.length) h += '<div class="muted small">Pilihan privasi belum tersedia.</div>';
    h += '</div>';
    if (c && c.aplikasi_teraudit === false) {
      h += '<div class="hint">Aplikasi ini belum lolos audit TikTok. Sampai lolos, TikTok bisa menolak postingan atau memaksanya menjadi privat (Hanya saya).</div>';
    }
    h += '<div class="hint" id="ttBcPrivacy" hidden>Visibilitas konten bermerek tidak bisa diatur ke "Hanya saya".</div></fieldset>';
    h += '<fieldset class="field"><legend class="field-label">Izinkan pengguna untuk</legend>' +
      ttSwitch('komentar', 'Komentar', c && c.comment_disabled, c && c.comment_disabled ? 'Dinonaktifkan di pengaturan akun TikTok' : '') +
      ttSwitch('duet', 'Duet', c && c.duet_disabled, c && c.duet_disabled ? 'Dinonaktifkan di pengaturan akun TikTok' : '') +
      ttSwitch('stitch', 'Stitch', c && c.stitch_disabled, c && c.stitch_disabled ? 'Dinonaktifkan di pengaturan akun TikTok' : '') + '</fieldset>';
    h += '<fieldset class="field"><legend class="field-label">Pengungkapan konten komersial</legend>' +
      ttSwitch('komersial', 'Video ini mempromosikan merek, produk, atau layanan', false, 'Nyalakan bila video berisi promosi.') +
      '<div id="ttBc" class="bc-box" hidden>' +
      '<label class="check-row"><input type="checkbox" name="organic"><span><b>Merek Anda sendiri</b><span class="muted small">Kamu mempromosikan diri sendiri atau bisnismu.</span></span></label>' +
      '<label class="check-row"><input type="checkbox" name="branded"><span><b>Konten bermerek</b><span class="muted small">Kamu mempromosikan merek lain atau pihak ketiga.</span></span></label>' +
      '<div id="ttBcLabel" class="bc-label" hidden></div></div></fieldset>';
    h += '</div><div class="sheet-foot"><div id="ttErr" class="form-msg err" role="alert"></div>' +
      '<p class="consent" id="ttConsent"></p>' +
      '<button class="btn btn-tiktok btn-block" type="submit" id="ttSubmit" disabled>' + ICON_TT + 'Posting ke TikTok</button></div></form>';
    wrap.innerHTML = h;
    wrap.hidden = false;
    document.body.style.overflow = 'hidden';
    observePosters(wrap);
    ttValidate();
    // caption default: bagian "Instagram Reels / TikTok"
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

  function closeTikTok() {
    var w = $('#sheet');
    $$('video', w).forEach(function (v) { try { v.pause(); } catch (e) { /* */ } });
    w.hidden = true;
    w.innerHTML = '';
    if ($('#settings').hidden) document.body.style.overflow = '';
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
    // tampilkan pesan hanya setelah pengguna mulai mengisi (kecuali pesan aturan penting)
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
    $('#ttSubmit').lastChild.textContent = 'Mengirim…';
    ttMutate(no, function (list) {
      var cur = ttLatest(list, no);
      if (cur && cur.status === 'diminta') throw new ApiError(0, 'Video #' + no + ' sudah ada di antrean TikTok.');
      if (cur && cur.status === 'tayang') throw new ApiError(0, 'Video #' + no + ' sudah tayang di TikTok.');
      list.push(entry);
    }, 'Studio: TikTok #' + no).then(function () {
      closeTikTok();
      toast('Akan diposting otomatis pada jadwal berikutnya (11.22 / 19.22 WIB); status muncul di sini.' + (DEMO ? ' (demo)' : ''), 'ok');
    }, function (e) {
      toast('Gagal mengirim ke antrean TikTok: ' + (e && e.message ? e.message : e), 'err');
      if ($('#ttForm')) { $('#ttSubmit').lastChild.textContent = 'Posting ke TikTok'; }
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

  /* ===== HTML ===== */
  var ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l13-7.5-13-7.5Z"/></svg>';
  function playBtnHtml() { return '<button class="play-btn" type="button" data-act="play" aria-label="Putar video">' + ICON_PLAY + '</button>'; }

  function mediaHtml(row, withBadge) {
    if (!row.videoPath) return '<div class="media"><div class="ph">Video belum tersedia</div></div>';
    return '<div class="media" data-poster="' + esc(row.posterPath) + '" data-video="' + esc(row.videoPath) + '" data-srt="' + esc(row.srtPath) + '">' +
      '<div class="ph">Memuat poster…</div>' +
      (withBadge ? '<span class="no-badge">#' + row.no + '</span>' : '') +
      playBtnHtml() + '</div>';
  }

  function thumbHtml(row) {
    if (!row.videoPath) return '<div class="thumb">—</div>';
    return '<button class="thumb" type="button" data-act="modal" data-no="' + row.no + '" data-poster="' + esc(row.posterPath) + '" aria-label="Putar video #' + row.no + '">' +
      '<span class="ph">#' + row.no + '</span><span class="mini-play">' + ICON_PLAY + '</span></button>';
  }

  function captionHtml(row) {
    return '<details class="caption" data-caption="' + esc(row.captionPath) + '"><summary>Lihat caption</summary>' +
      '<div class="caption-text">Memuat…</div>' +
      '<div class="caption-actions" hidden><button class="btn btn-ghost btn-sm" type="button" data-act="copy">Salin caption</button></div></details>';
  }

  function emptyHtml(icon, title, text) {
    return '<div class="empty"><span class="big">' + icon + '</span><strong>' + esc(title) + '</strong>' + esc(text || '') + '</div>';
  }

  function sectionTitle(title, extra) {
    return '<div class="section-title"><h2>' + esc(title) + '</h2>' + (extra || '') + '</div>';
  }

  function errorHtml() {
    var e = state.error;
    var showSet = !DEMO && (e.status === 401 || e.status === 403 || e.status === 404);
    return '<div class="error-box"><h3>Data belum bisa dimuat</h3><div>' + esc(e.message || String(e)) + '</div>' +
      '<div class="actions"><button class="btn btn-primary" type="button" data-act="reload">Coba lagi</button>' +
      (showSet ? '<button class="btn btn-ghost" type="button" data-act="settings">Pengaturan</button>' : '<span></span>') + '</div></div>';
  }

  function skeletonHtml() {
    return '<div class="skel" style="height:22px;width:55%;margin:4px"></div><div class="skel" style="height:420px"></div><div class="skel" style="height:120px"></div>';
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

  function renderMenunggu() {
    var rows = rowsBy(function (r) { return !r.posted && (r.acc === 'wait' || (r.acc === 'ok' && state.recentAcc[r.no])); });
    var h = sectionTitle('Menunggu acc', '<span class="pill pill-wait">' + waitingRows().length + ' video</span>');
    if (!rows.length) {
      return h + emptyHtml('🎉', 'Semua video sudah ditinjau', 'Video baru muncul di sini setelah sesi produksi berikutnya.');
    }
    h += '<p class="lead">Tonton, baca caption, lalu ketuk ✅ Acc atau ✏️ Revisi.</p>';
    rows.forEach(function (r) {
      var busy = state.busy[r.no];
      if (r.acc === 'ok') {
        h += '<article class="card card-acc" data-no="' + r.no + '">' + mediaHtml(r, true) +
          '<div class="card-body"><h3>' + esc(r.judul) + '</h3>' +
          '<div class="meta"><span class="pill pill-ok">✅ Acc</span><span>#' + r.no + '</span><span>· tayang di Instagram sesuai jadwal (tab Terjadwal)</span></div>' +
          '<div class="tt-wrap">' + ttStatusHtml(r) + '</div></div></article>';
        return;
      }
      h += '<article class="card" data-no="' + r.no + '">' + mediaHtml(r, true) +
        '<div class="card-body"><h3>' + esc(r.judul) + '</h3>' +
        '<div class="meta"><span class="pill pill-wait">⏳ Menunggu</span><span>#' + r.no + '</span>' +
        (r.tanggal ? '<span>· dibuat ' + esc(r.tanggal) + '</span>' : '') + '</div>' +
        (r.catatan ? '<div class="note done">' + esc(r.catatan) + '</div>' : '') +
        captionHtml(r) +
        '<div class="actions" data-role="main-actions">' +
        '<button class="btn btn-ok" type="button" data-act="acc"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : '✅ Acc') + '</button>' +
        '<button class="btn btn-rev" type="button" data-act="open-rev"' + (busy ? ' disabled' : '') + '>✏️ Revisi</button></div>' +
        '<form class="rev-form" hidden>' +
        '<label for="rev-' + r.no + '">Catatan revisi (wajib)</label>' +
        '<textarea id="rev-' + r.no + '" name="note" required maxlength="500" placeholder="Contoh: teks pembuka terlalu cepat, ganti musik yang lebih ceria"></textarea>' +
        '<div class="actions"><button class="btn btn-ghost" type="button" data-act="cancel-rev">Batal</button>' +
        '<button class="btn btn-danger" type="submit" disabled>Kirim revisi</button></div></form>' +
        '</div></article>';
    });
    return h;
  }

  function renderTerjadwal() {
    var rows = scheduledRows();
    var slots = MD.postingSlots(now(), rows.length);
    var h = sectionTitle('Terjadwal', '<span class="pill pill-ok">' + rows.length + ' video</span>');
    h += '<p class="lead">Slot harian 11.22 & 19.22 WIB, satu video per slot, urut dari atas.</p>';
    if (!rows.length) {
      h += emptyHtml('🗓️', 'Belum ada video terjadwal', 'Video yang kamu acc akan muncul di sini.');
    } else {
      h += '<div class="list">';
      rows.forEach(function (r, i) {
        var s = slots[i], busy = state.busy[r.no];
        h += '<div class="item" data-no="' + r.no + '">' + thumbHtml(r) + '<div class="item-main">' +
          '<div class="slot"><span>' + esc(MD.dayLabel(s, now())) + ' · ' + MD.timeLabel(s) + ' WIB</span><span class="rel">' + esc(MD.relLabel(s, now())) + '</span></div>' +
          '<h3>' + esc(r.judul) + '</h3>' +
          '<div class="meta"><span class="pill pill-ok">✅ Acc</span><span>#' + r.no + '</span><span>· perkiraan</span></div>' +
          '<div class="item-actions"><button class="btn btn-ghost btn-sm" type="button" data-act="unacc"' + (busy ? ' disabled' : '') + '>' +
          (busy ? 'Menyimpan…' : 'Batalkan acc') + '</button></div>' +
          '<div class="tt-wrap">' + ttStatusHtml(r) + '</div></div></div>';
      });
      h += '</div>';
    }
    h += renderTikTokSection();
    var posted = postedRows();
    h += sectionTitle('Sudah tayang', '<span class="pill pill-muted">' + posted.length + '</span>');
    if (!posted.length) {
      h += emptyHtml('📭', 'Belum ada yang tayang', '');
    } else {
      h += '<div class="list">';
      posted.forEach(function (r) {
        var v = state.posting.views[r.no];
        var stats = '';
        if (v && (v.views || v.jangkauan || v.rata)) {
          stats = '<div class="stats">' +
            (v.views ? '<span class="stat">👁 <b>' + esc(v.views) + '</b> views 7 hari</span>' : '') +
            (v.jangkauan ? '<span class="stat">📣 <b>' + esc(v.jangkauan) + '</b> jangkauan</span>' : '') +
            (v.rata ? '<span class="stat">⏱ <b>' + esc(v.rata) + '</b> rata-rata</span>' : '') + '</div>';
        } else if (v) {
          stats = '<div class="stats"><span class="stat muted">Views belum dicatat</span></div>';
        }
        var when = r.diposting.date ? MD.dateLabel(r.diposting.date) + ' · ' + MD.timeLabel(r.diposting.date) + ' WIB' : r.diposting.label;
        h += '<div class="item"><div class="item-main"><h3>' + esc(r.judul) + '</h3>' +
          '<div class="meta"><span>#' + r.no + '</span><span>· ' + esc(when) + '</span></div>' + stats +
          (r.diposting.url ? '<div class="item-actions"><a class="btn btn-ghost btn-sm" href="' + esc(safeUrl(r.diposting.url)) + '" target="_blank" rel="noopener">Lihat di Instagram ↗</a></div>' : '') +
          '</div></div>';
      });
      h += '</div>';
    }
    if (state.posting.platform) {
      h += '<details class="caption"><summary>Platform dan jam tayang</summary><div class="plain">' + esc(MD.stripMd(state.posting.platform)) + '</div></details>';
    }
    return h;
  }

  function renderTikTokSection() {
    var list = state.tt.list || [];
    var pending = list.filter(function (e) { return e.status === 'diminta'; });
    var hist = list.filter(function (e) { return e.status !== 'diminta'; }).slice().reverse().slice(0, 15);
    var h = sectionTitle('TikTok', '<span class="pill pill-tt">' + pending.length + ' diminta</span>');
    if (state.tt.error) h += '<div class="error-box"><div>' + esc(state.tt.error) + '</div></div>';
    if (state.tt.creator) {
      h += '<p class="lead">Akun: <b>' + esc(state.tt.creator.nickname || state.tt.creator.username) + '</b> @' + esc(state.tt.creator.username || '') +
        ' · diposting otomatis pada jadwal berikutnya (' + esc(nextSlotLabel()) + ').</p>';
    } else if (state.tt.creatorError) {
      h += '<p class="lead">' + esc(state.tt.creatorError) + '</p>';
    }
    if (!pending.length) h += emptyHtml('🎵', 'Belum ada permintaan TikTok', 'Ketuk "Posting ke TikTok" pada video yang sudah di-acc.');
    else {
      h += '<div class="list">';
      pending.forEach(function (e) {
        var no = Number(e.nomor), busy = state.busy['tt' + no];
        h += '<div class="item tt-item" data-no="' + no + '"><div class="item-main"><h3>' + esc(e.judul || ('Video #' + no)) + '</h3>' +
          '<div class="meta"><span class="pill pill-tt">' + ICON_TT + 'Diminta</span><span>#' + no + '</span><span>· ' + esc(privacyLabel(e.privacy_level)) + '</span></div>' +
          '<div class="muted small" style="margin-top:6px">Diminta ' + esc(isoLabel(e.diminta)) + ' · jadwal berikutnya ' + esc(nextSlotLabel()) + '</div>' +
          '<div class="item-actions"><button class="btn btn-ghost btn-sm" type="button" data-act="tt-cancel"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Menyimpan…' : 'Batalkan') + '</button></div></div></div>';
      });
      h += '</div>';
    }
    if (hist.length) {
      h += '<div class="section-title"><h2 class="h-sub">Riwayat TikTok</h2></div><div class="list">';
      hist.forEach(function (e) {
        var pill = e.status === 'tayang' ? '<span class="pill pill-ok">Tayang ✓</span>' : e.status === 'gagal' ? '<span class="pill pill-rev">Gagal</span>' : '<span class="pill pill-muted">Dibatalkan</span>';
        h += '<div class="item tt-hist"><div class="item-main"><h3>' + esc(e.judul || ('Video #' + e.nomor)) + '</h3>' +
          '<div class="meta">' + pill + '<span>#' + esc(e.nomor) + '</span><span>· ' + esc(isoLabel(e.selesai || e.diminta)) + '</span></div>' +
          (e.pesan ? '<div class="note' + (e.status === 'gagal' ? '' : ' done') + '">' + esc(e.pesan) + '</div>' : '') + '</div></div>';
      });
      h += '</div>';
    }
    return h;
  }

  function nextSessionText() {
    var s = MD.productionSessions(now(), 1)[0];
    return MD.dayLabel(s, now()) + ' ' + MD.timeLabel(s) + ' WIB (' + MD.relLabel(s, now()) + ')';
  }

  function renderRevisi() {
    var rows = revisionRows();
    var h = sectionTitle('Revisi', '<span class="pill pill-rev">' + rows.length + ' video</span>');
    if (!rows.length) {
      h += emptyHtml('👌', 'Tidak ada revisi yang menunggu', 'Video yang kamu minta revisi akan muncul di sini.');
    } else {
      h += '<p class="lead">Dikerjakan pada sesi produksi berikutnya: ' + esc(nextSessionText()) + '.</p><div class="list">';
      rows.forEach(function (r) {
        h += '<div class="item" data-no="' + r.no + '">' + thumbHtml(r) + '<div class="item-main"><h3>' + esc(r.judul) + '</h3>' +
          '<div class="meta"><span class="pill pill-rev">❌ Revisi</span><span>#' + r.no + '</span></div>' +
          '<div class="note">' + esc(r.catatan || '(tanpa catatan)') + '</div>' +
          '<div class="meta"><span class="pill pill-orange">Menunggu sesi produksi berikutnya</span></div></div></div>';
      });
      h += '</div>';
    }
    var done = revisionDoneRows();
    h += sectionTitle('Riwayat revisi selesai', '<span class="pill pill-muted">' + done.length + '</span>');
    if (!done.length) h += emptyHtml('🗂️', 'Belum ada riwayat', '');
    else {
      h += '<div class="list">';
      done.forEach(function (r) {
        var st = r.posted ? '<span class="pill pill-muted">Sudah tayang</span>' : r.acc === 'ok' ? '<span class="pill pill-ok">✅ Acc</span>' : r.acc === 'rev' ? '<span class="pill pill-rev">❌ Revisi lagi</span>' : '<span class="pill pill-wait">⏳ Menunggu acc</span>';
        h += '<div class="item"><div class="item-main"><h3>' + esc(r.judul) + '</h3><div class="meta">' + st + '<span>#' + r.no + '</span></div>' +
          '<div class="note done">' + esc(r.catatan) + '</div></div></div>';
      });
      h += '</div>';
    }
    return h;
  }

  function titleFor(no) {
    var r = state.posting && state.posting.rows.filter(function (x) { return x.no === no; })[0];
    return r ? r.judul : '';
  }

  function renderProduksi() {
    var s = state.status;
    var sessions = MD.productionSessions(now(), 2);
    var h = '<div class="summary-grid">' +
      '<div class="card"><b>' + waitingRows().length + '</b><span>Menunggu acc</span></div>' +
      '<div class="card"><b>' + scheduledRows().length + '</b><span>Terjadwal</span></div>' +
      '<div class="card"><b>' + postedRows().length + '</b><span>Sudah tayang</span></div></div>';

    h += sectionTitle('Sesi produksi berikutnya');
    h += '<div class="card"><div class="card-body"><div class="big-time">' + esc(MD.dayLabel(sessions[0], now())) + ' · ' + MD.timeLabel(sessions[0]) + ' WIB</div>' +
      '<div class="muted">' + esc(MD.relLabel(sessions[0], now())) + ' · lalu ' + esc(MD.dayLabel(sessions[1], now()).toLowerCase()) + ' ' + MD.timeLabel(sessions[1]) + ' WIB</div>' +
      '<div class="meta"><span class="pill pill-orange">Senin–Jumat 01.05 & 06.05 WIB</span><span class="pill pill-muted">2 video per sesi</span></div>';
    if (s && s.antrean.length) {
      h += '<div class="muted small" style="margin-top:12px">Antrean berikutnya</div><div class="chips">';
      s.antrean.forEach(function (n, i) {
        var t = titleFor(n);
        h += '<span class="chip' + (i < 2 ? ' next' : '') + '"' + (t ? ' title="' + esc(t) + '"' : '') + '>#' + n + '</span>';
      });
      h += '</div><div class="muted small" style="margin-top:8px">Sorotan oranye = dikerjakan di sesi berikutnya.</div>';
    } else if (s) {
      h += '<div class="muted small" style="margin-top:12px">Antrean kosong.</div>';
    }
    h += '</div></div>';

    if (state.statusError && !s) {
      h += '<div class="error-box"><h3>STATUS.md belum bisa dimuat</h3><div>' + esc(state.statusError) + '</div></div>';
      return h;
    }
    if (!s) return h;

    var last = s.selesai[0];
    h += sectionTitle('Terakhir selesai');
    if (!last) h += emptyHtml('🎬', 'Belum ada video selesai', '');
    else {
      h += '<div class="card"><div class="card-body"><h3>' + esc(last.judul || ('#' + last.nomor)) + '</h3>' +
        '<div class="meta"><span>#' + esc(last.nomor) + '</span><span>· ' + esc(last.tanggal) + '</span></div>' +
        '<dl class="kv">' +
        (last.gaya ? '<dt>Gaya</dt><dd>' + esc(last.gaya) + '</dd>' : '') +
        (last.suara ? '<dt>Suara</dt><dd>' + esc(last.suara) + '</dd>' : '') +
        (last.durasi ? '<dt>Durasi</dt><dd>' + esc(last.durasi) + '</dd>' : '') + '</dl>' +
        (last.catatan ? '<div class="note done">' + esc(last.catatan) + '</div>' : '') + '</div></div>';
      var more = s.selesai.slice(1, 6);
      if (more.length) {
        h += '<div class="list">';
        more.forEach(function (x) {
          h += '<div class="item"><div class="item-main"><h3>' + esc(x.judul || ('#' + x.nomor)) + '</h3><div class="meta"><span>#' + esc(x.nomor) + '</span><span>· ' + esc(x.tanggal) + '</span>' +
            (x.gaya ? '<span>· ' + esc(x.gaya) + '</span>' : '') + (x.durasi ? '<span>· ' + esc(x.durasi) + '</span>' : '') + '</div>' +
            (x.catatan ? '<div class="note done">' + esc(x.catatan) + '</div>' : '') + '</div></div>';
        });
        h += '</div>';
      }
    }

    h += sectionTitle('Dipindah / gagal', '<span class="pill ' + (s.gagal.length ? 'pill-rev' : 'pill-muted') + '">' + s.gagal.length + '</span>');
    if (!s.gagal.length) h += emptyHtml('✅', 'Tidak ada', '');
    else h += '<div class="card"><div class="card-body"><ul class="bul">' + s.gagal.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul></div></div>';

    if (s.gaya.length) {
      h += sectionTitle('3 gaya terakhir');
      h += '<div class="card"><div class="card-body"><div class="chips" style="margin-top:0">' + s.gaya.map(function (g) { return '<span class="chip">' + esc(g) + '</span>'; }).join('') + '</div></div></div>';
    }
    return h;
  }

  function updateCounts() {
    var c = { menunggu: waitingRows().length, terjadwal: scheduledRows().length, revisi: revisionRows().length };
    Object.keys(c).forEach(function (k) {
      var el = $('[data-count="' + k + '"]');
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
      t.setAttribute('aria-current', on ? 'page' : 'false');
    });
    $('#demoBadge').hidden = !DEMO;
    $('#updated').textContent = state.loading ? 'Memuat…' : state.loadedAt ? 'Diperbarui ' + MD.timeLabel(state.loadedAt) + ' WIB' : '';
    if (!state.src) { view.innerHTML = ''; return; }
    // simpan isi formulir revisi yang sedang diketik
    var drafts = {};
    $$('.card[data-no]').forEach(function (c) {
      var f = c.querySelector('.rev-form');
      if (f && !f.hidden) drafts[c.getAttribute('data-no')] = f.note.value;
    });
    var html;
    if (state.error && !state.posting) html = errorHtml();
    else if (!state.posting) html = skeletonHtml();
    else {
      if (!state.posting.ok) html = '<div class="error-box"><h3>Tabel POSTING.md tidak dikenali</h3><div>Kolom "No" dan "Acc" tidak ditemukan.</div></div>';
      else html = (state.error ? errorHtml() : '') + ({ menunggu: renderMenunggu, terjadwal: renderTerjadwal, revisi: renderRevisi, produksi: renderProduksi })[state.tab]();
    }
    // jangan render ulang tab yang sedang memutar video bila isinya sama
    if (view.__html === html) { updateCounts(); return; }
    view.__html = html;
    view.innerHTML = html;
    Object.keys(drafts).forEach(function (no) {
      var c = view.querySelector('.card[data-no="' + no + '"]');
      if (!c) return;
      openRevForm(c);
      var f = c.querySelector('.rev-form');
      f.note.value = drafts[no];
      syncRevForm(f);
    });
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
  function setTab(t, push) {
    if (TABS.indexOf(t) < 0) t = 'menunggu';
    state.tab = t;
    store.set(TAB_KEY, t);
    if (push !== false && location.hash !== '#' + t) history.replaceState(null, '', location.pathname + location.search + '#' + t);
    render();
    window.scrollTo(0, 0);
  }

  /* ===== Pengaturan / token ===== */
  function showSettings() {
    var el = $('#settings');
    var has = !!store.get(TOKEN_KEY);
    el.innerHTML = '<div class="settings-inner">' +
      '<div class="head"><h1>Pengaturan</h1>' + ((has || DEMO) ? '<button class="icon-btn" type="button" data-act="close-settings" aria-label="Tutup">✕</button>' : '') + '</div>' +
      '<p class="muted">Studio membaca dan menulis data langsung ke repo privat <code>' + CFG.owner + '/' + CFG.repo + '</code> memakai token GitHub milikmu. Token hanya disimpan di HP ini.</p>' +
      (DEMO ? '<div class="card"><strong>Mode demo aktif</strong><p class="muted small">Data contoh, perubahan tidak disimpan ke mana pun.</p><a class="btn btn-ghost btn-block" href="./">Keluar dari demo</a></div>' : '') +
      ttAccountCardHtml() +
      '<form class="card" id="tokenForm" autocomplete="off">' +
      '<label for="tokenInput"><strong>Token GitHub</strong></label>' +
      '<div class="field-row"><input id="tokenInput" type="password" inputmode="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="' + (has ? 'Token tersimpan — tempel untuk mengganti' : 'github_pat_…') + '">' +
      '<button class="btn btn-ghost btn-sm" type="button" data-act="toggle-token">Lihat</button></div>' +
      '<div class="stack"><button class="btn btn-primary btn-block" type="submit">Simpan & periksa</button></div>' +
      '<div id="tokenMsg" class="form-msg" role="status"></div></form>' +
      '<div class="card"><strong>Cara membuat token (± 2 menit)</strong><ol>' +
      '<li>Buka <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a> (login dulu).</li>' +
      '<li>Isi <em>Token name</em>, mis. <code>Studio HP</code>, dan pilih masa berlaku (mis. 1 tahun).</li>' +
      '<li>Di <em>Repository access</em> pilih <strong>Only select repositories</strong> → <strong>bawaulin-konten</strong>.</li>' +
      '<li>Di <em>Repository permissions</em> → <strong>Contents</strong>: <strong>Read and write</strong>. Izin lain biarkan.</li>' +
      '<li>Ketuk <strong>Generate token</strong>, salin token <code>github_pat_…</code>, tempel di atas, lalu Simpan.</li>' +
      '</ol></div>' +
      (has ? '<div class="card"><strong>Keluar</strong><p class="muted small">Menghapus token dari HP ini. Data di GitHub tidak berubah.</p><button class="btn btn-danger btn-block" type="button" data-act="logout">Keluar</button></div>' : '') +
      (!DEMO ? '<div class="card"><strong>Belum punya token?</strong><p class="muted small">Coba tampilan dengan data contoh.</p><a class="btn btn-ghost btn-block" href="?demo=1">Buka mode demo</a></div>' : '') +
      '<p class="muted small" style="text-align:center;margin-top:18px">Studio bawaulin · PWA statis, tanpa server</p></div>';
    el.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function hideSettings() {
    $('#settings').hidden = true;
    $('#settings').innerHTML = '';
    document.body.style.overflow = '';
  }

  function saveToken(tok) {
    var msg = $('#tokenMsg');
    tok = String(tok || '').trim();
    if (!tok) { msg.className = 'form-msg err'; msg.textContent = 'Tempel token dulu.'; return; }
    if (/\s/.test(tok)) { msg.className = 'form-msg err'; msg.textContent = 'Token tidak boleh berisi spasi.'; return; }
    msg.className = 'form-msg'; msg.textContent = 'Memeriksa token…';
    var src = new GitHubSource(tok);
    src.getText(CFG.posting).then(function (r) {
      if (!store.set(TOKEN_KEY, tok)) {
        msg.className = 'form-msg err';
        msg.textContent = 'Token benar, tetapi browser menolak menyimpan (mode privat?). Token hanya dipakai sampai halaman ditutup.';
      }
      state.src = src;
      state.posting = MD.parsePosting(r.text);
      state.postingText = r.text; state.postingSha = r.sha;
      state.error = null;
      if (DEMO) { location.href = './'; return; }
      hideSettings();
      toast('Token tersimpan. Selamat datang di Studio!', 'ok');
      load();
    }, function (e) {
      msg.className = 'form-msg err';
      msg.textContent = e.message || String(e);
    });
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
        var row = state.posting.rows.filter(function (r) { return r.no === no; })[0];
        if (row) openModal(row);
        break;
      }
      case 'acc': doAction(no, 'acc'); break;
      case 'open-rev': openRevForm(card).note.focus(); break;
      case 'cancel-rev': {
        var f = card.querySelector('.rev-form');
        f.hidden = true; f.note.value = ''; syncRevForm(f);
        card.querySelector('[data-role="main-actions"]').hidden = false;
        break;
      }
      case 'unacc':
        if (t.getAttribute('data-confirm') === '1') { doAction(no, 'unacc'); break; }
        t.setAttribute('data-confirm', '1');
        t.textContent = 'Ketuk lagi untuk batalkan';
        t.classList.add('btn-danger');
        setTimeout(function () {
          if (!t.isConnected) return;
          t.removeAttribute('data-confirm'); t.textContent = 'Batalkan acc'; t.classList.remove('btn-danger');
        }, 4000);
        break;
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
      case 'tt-account':
        closeTikTok();
        showSettings();
        (function () { var card = $('#ttAccountCard'); if (card) { card.scrollIntoView({ block: 'start' }); card.classList.add('flash'); } })();
        break;
      case 'tt-cancel':
        if (t.getAttribute('data-confirm') === '1') { ttCancel(no); break; }
        t.setAttribute('data-confirm', '1');
        t.textContent = 'Ketuk lagi untuk batalkan';
        t.classList.add('btn-danger');
        setTimeout(function () {
          if (!t.isConnected) return;
          t.removeAttribute('data-confirm'); t.textContent = 'Batalkan'; t.classList.remove('btn-danger');
        }, 4000);
        break;
      case 'reload': load({ fresh: true }); break;
      case 'settings': showSettings(); break;
      case 'close-settings': hideSettings(); break;
      case 'toggle-token': {
        var inp = $('#tokenInput');
        inp.type = inp.type === 'password' ? 'text' : 'password';
        t.textContent = inp.type === 'password' ? 'Lihat' : 'Sembunyi';
        break;
      }
      case 'logout':
        store.del(TOKEN_KEY);
        state.src = null; state.posting = null; state.status = null; state.error = null;
        Object.keys(blobCache).forEach(function (k) { blobCache[k].then(function (u) { URL.revokeObjectURL(u); }, function () {}); delete blobCache[k]; });
        $$('.view').forEach(function (v) { v.innerHTML = ''; v.__html = ''; });
        toast('Token dihapus dari HP ini.', 'ok');
        showSettings();
        break;
    }
  });

  document.addEventListener('toggle', function (ev) {
    var d = ev.target;
    if (d.matches && d.matches('details.caption[data-caption]') && d.open) loadCaption(d);
  }, true);

  document.addEventListener('input', function (ev) {
    var f = ev.target.closest && ev.target.closest('.rev-form');
    if (f) syncRevForm(f);
  });
  document.addEventListener('change', function (ev) {
    var f = ev.target.closest && ev.target.closest('#ttForm');
    if (f) { f.setAttribute('data-touched', '1'); ttValidate(); }
  });
  document.addEventListener('input', function (ev) {
    if (ev.target.id === 'ttCaption') ttValidate();
  });

  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.id === 'tokenForm') { ev.preventDefault(); saveToken($('#tokenInput').value); return; }
    if (f.id === 'ttForm') { ev.preventDefault(); f.setAttribute('data-touched', '1'); ttSubmit(); return; }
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
    if (!state.src) { showSettings(); return; }
    load({ fresh: true });
  });
  $('#btnSettings').addEventListener('click', showSettings);
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', function (e) { if (e.target === e.currentTarget) closeModal(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('#modal').hidden) closeModal();
    else if (!$('#sheet').hidden) closeTikTok();
  });
  window.addEventListener('hashchange', function () {
    var h = location.hash.replace('#', '');
    if (TABS.indexOf(h) >= 0 && h !== state.tab) setTab(h, false);
  });

  /* Tarik ke bawah untuk muat ulang */
  (function () {
    var startY = null, dy = 0, ptr = $('#ptr'), txt = $('#ptrText');
    window.addEventListener('touchstart', function (e) {
      if (window.scrollY > 0 || !$('#settings').hidden || !$('#modal').hidden || !$('#sheet').hidden || e.touches.length !== 1) { startY = null; return; }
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

  // Muat ulang ringan saat aplikasi kembali dibuka (304 bila tidak berubah)
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && state.src && state.loadedAt && now() - state.loadedAt > 60000) load();
  });

  /* ===== Mulai ===== */
  var initial = location.hash.replace('#', '') || store.get(TAB_KEY) || 'menunggu';
  state.tab = TABS.indexOf(initial) >= 0 ? initial : 'menunggu';
  if (initSource()) { render(); load(); } else { render(); showSettings(); }

  if ('serviceWorker' in navigator && !params.has('nosw') && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* abaikan */ }); });
  }

  // Untuk pengujian otomatis
  window.__studio = { state: state, CFG: CFG, demo: DEMO, load: load };
})();
