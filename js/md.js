/* Studio bawaulin — parser markdown & logika jadwal (tanpa DOM).
   Bisa dipakai di browser (window.StudioMD) maupun Node (module.exports). */
(function (root) {
  'use strict';

  var TZ_OFFSET_H = 7; // WIB = UTC+7, tanpa DST
  var HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  var HARI_PANJANG = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  }

  function splitLines(text) {
    return String(text == null ? '' : text).split(/\r?\n/);
  }

  function eolOf(text) {
    return /\r\n/.test(text) ? '\r\n' : '\n';
  }

  /* Pecah satu baris tabel menjadi sel. null bila bukan baris tabel. */
  function splitRow(line) {
    var s = String(line).trim();
    if (s.charAt(0) !== '|') return null;
    s = s.slice(1);
    if (s.charAt(s.length - 1) === '|' && s.charAt(s.length - 2) !== '\\') s = s.slice(0, -1);
    // pisah di | yang tidak di-escape
    var cells = [], cur = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '\\' && s.charAt(i + 1) === '|') { cur += '\\|'; i++; continue; }
      if (ch === '|') { cells.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  function isSeparator(cells) {
    if (!cells || !cells.length) return false;
    var dash = 0;
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i].replace(/\s+/g, '');
      if (c === '') continue;
      if (!/^:?-{1,}:?$/.test(c)) return false;
      dash++;
    }
    return dash > 0;
  }

  /* Cari semua tabel. Tiap tabel: {heading, headers, keys, start, end, rows:[{cells, line}]} */
  function parseTables(text) {
    var lines = splitLines(text);
    var tables = [];
    var heading = '';
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      var h = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
      if (h) { heading = h[1]; i++; continue; }
      var head = splitRow(line);
      var sep = i + 1 < lines.length ? splitRow(lines[i + 1]) : null;
      if (head && sep && isSeparator(sep) && !isSeparator(head)) {
        var t = { heading: heading, headers: head, keys: head.map(norm), start: i, rows: [] };
        var j = i + 2;
        while (j < lines.length) {
          var l = lines[j];
          if (l.trim() === '') {
            // baris kosong: tabel boleh berlanjut bila baris berikutnya masih baris tabel
            if (j + 1 < lines.length && splitRow(lines[j + 1]) && !/^\s*#/.test(lines[j + 1])) { j++; continue; }
            break;
          }
          var cells = splitRow(l);
          if (!cells) break;
          if (!isSeparator(cells)) {
            while (cells.length < head.length) cells.push('');
            t.rows.push({ cells: cells, line: j });
          }
          j++;
        }
        t.end = j - 1;
        tables.push(t);
        i = j;
        continue;
      }
      i++;
    }
    return tables;
  }

  function colIndex(table, names, fallback) {
    for (var n = 0; n < names.length; n++) {
      var want = norm(names[n]);
      for (var k = 0; k < table.keys.length; k++) if (table.keys[k] === want) return k;
    }
    for (n = 0; n < names.length; n++) {
      want = norm(names[n]);
      for (k = 0; k < table.keys.length; k++) if (table.keys[k].indexOf(want) === 0) return k;
    }
    return fallback == null ? -1 : fallback;
  }

  function cell(row, idx) {
    return idx >= 0 && idx < row.cells.length ? row.cells[idx] : '';
  }

  /* Ambil tautan pertama: [teks](url) atau URL polos. */
  function firstLink(s) {
    s = String(s || '');
    var m = /\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/.exec(s);
    if (m) return { text: m[1], url: m[2] };
    m = /(https?:\/\/[^\s)|]+)/.exec(s);
    if (m) return { text: m[1], url: m[1] };
    return null;
  }

  function stripMd(s) {
    return String(s || '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\\\|/g, '|')
      .replace(/[*_`]+/g, '')
      .trim();
  }

  function parseNo(s) {
    var m = /\d+/.exec(String(s || ''));
    return m ? parseInt(m[0], 10) : null;
  }

  function accState(s) {
    s = String(s || '');
    if (/✅|✔|☑/.test(s)) return 'ok';
    if (/❌|✖|✗/.test(s)) return 'rev';
    return 'wait';
  }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  /* URL kolom Video -> path di branch hasil */
  function mediaPathFromUrl(url) {
    if (!url) return '';
    var m = /\/(?:blob|raw)\/hasil\/([^?#]+)/.exec(url);
    if (m) return safeDecode(m[1]);
    m = /raw\.githubusercontent\.com\/[^/]+\/[^/]+\/hasil\/([^?#]+)/.exec(url);
    if (m) return safeDecode(m[1]);
    if (!/^[a-z]+:/i.test(url)) return safeDecode(url.replace(/^\.?\//, '').split(/[?#]/)[0]);
    return '';
  }

  /* Path relatif dari folder produksi/ -> path repo */
  function resolveRepoPath(base, rel) {
    if (!rel) return '';
    var m = /\/(?:blob|raw)\/[^/]+\/([^?#]+)/.exec(rel);
    if (/^https?:/i.test(rel)) return m ? safeDecode(m[1]) : '';
    rel = safeDecode(rel.split(/[?#]/)[0]);
    var parts = rel.charAt(0) === '/' ? [] : base.split('/').filter(Boolean);
    rel.split('/').forEach(function (p) {
      if (!p || p === '.') return;
      if (p === '..') parts.pop(); else parts.push(p);
    });
    return parts.join('/');
  }

  function swapExt(path, ext) {
    return path ? path.replace(/\.[a-z0-9]+$/i, '') + ext : '';
  }

  function parseDiposting(s) {
    s = String(s || '').trim();
    if (!s) return null;
    var link = firstLink(s);
    var m = /(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2})[.:](\d{2}))?/.exec(s);
    var date = null, label = '';
    if (m) {
      var hh = m[4] ? parseInt(m[4], 10) : 0, mm = m[5] ? parseInt(m[5], 10) : 0;
      date = fromWib(+m[1], +m[2] - 1, +m[3], hh, mm);
      label = m[1] + '-' + m[2] + '-' + m[3] + (m[4] ? ' ' + pad(hh) + '.' + m[5] + ' WIB' : '');
    } else {
      label = stripMd(s.replace(/·.*$/, ''));
    }
    return { raw: s, date: date, label: label, url: link ? link.url : '' };
  }

  function sectionBody(text, titleRe) {
    var lines = splitLines(text), out = [], inside = false;
    for (var i = 0; i < lines.length; i++) {
      var h = /^\s{0,3}##\s+(.*)$/.exec(lines[i]);
      if (h) { if (inside) break; inside = titleRe.test(h[1]); continue; }
      if (/^\s{0,3}#\s+/.test(lines[i]) && inside) break;
      if (inside) out.push(lines[i]);
    }
    return inside || out.length ? out.join('\n').trim() : '';
  }

  function sections(text) {
    var lines = splitLines(text), res = [], cur = null;
    lines.forEach(function (l) {
      var h = /^\s{0,3}##\s+(.*?)\s*#*\s*$/.exec(l);
      if (h) { cur = { title: h[1], lines: [] }; res.push(cur); return; }
      if (cur) cur.lines.push(l);
    });
    res.forEach(function (s) { s.body = s.lines.join('\n').trim(); });
    return res;
  }

  function findPostingTable(tables) {
    for (var i = 0; i < tables.length; i++) {
      var t = tables[i];
      if (t.keys.indexOf('no') >= 0 && t.keys.indexOf('acc') >= 0) return t;
    }
    for (i = 0; i < tables.length; i++) if (colIndex(tables[i], ['acc']) >= 0) return tables[i];
    return null;
  }

  function parsePosting(text) {
    var tables = parseTables(text);
    var t = findPostingTable(tables);
    var out = { rows: [], views: {}, platform: '', ok: !!t };
    if (t) {
      var c = {
        no: colIndex(t, ['no', 'nomor', '#'], 0),
        judul: colIndex(t, ['judul'], 1),
        video: colIndex(t, ['video'], 2),
        caption: colIndex(t, ['caption'], 3),
        acc: colIndex(t, ['acc'], 4),
        diposting: colIndex(t, ['diposting', 'tayang'], 5),
        catatan: colIndex(t, ['catatan'], 6)
      };
      t.rows.forEach(function (r, order) {
        var no = parseNo(cell(r, c.no));
        if (no == null) return;
        var vlink = firstLink(cell(r, c.video));
        var clink = firstLink(cell(r, c.caption));
        var vpath = vlink ? mediaPathFromUrl(vlink.url) : '';
        var dp = parseDiposting(cell(r, c.diposting));
        out.rows.push({
          no: no,
          order: order,
          judul: stripMd(cell(r, c.judul)) || ('Video #' + no),
          videoUrl: vlink ? vlink.url : '',
          videoPath: vpath,
          posterPath: swapExt(vpath, '.jpg'),
          srtPath: swapExt(vpath, '.srt'),
          tanggal: (/(\d{4}-\d{2}-\d{2})/.exec(vpath) || [])[1] || '',
          captionPath: clink ? resolveRepoPath('produksi', clink.url) : '',
          accRaw: cell(r, c.acc),
          acc: accState(cell(r, c.acc)),
          diposting: dp,
          posted: !!dp,
          catatan: stripMd(cell(r, c.catatan)),
          line: r.line
        });
      });
    }
    // Catatan views
    tables.forEach(function (vt) {
      if (vt === t) return;
      var isViews = /views/i.test(vt.heading) || vt.keys.some(function (k) { return k.indexOf('views') === 0; });
      if (!isViews) return;
      var ci = {
        no: colIndex(vt, ['no', 'nomor'], 0),
        tayang: colIndex(vt, ['tayang (wib)', 'tayang'], 1),
        views: colIndex(vt, ['views 7 hari', 'views'], 2),
        jangkauan: colIndex(vt, ['jangkauan', 'reach'], 3),
        rata: colIndex(vt, ['rata-rata ditonton', 'rata-rata'], 4)
      };
      vt.rows.forEach(function (r) {
        var no = parseNo(cell(r, ci.no));
        if (no == null) return;
        out.views[no] = {
          tayang: stripMd(cell(r, ci.tayang)),
          views: stripMd(cell(r, ci.views)),
          jangkauan: stripMd(cell(r, ci.jangkauan)),
          rata: stripMd(cell(r, ci.rata))
        };
      });
    });
    out.platform = sectionBody(text, /platform/i);
    return out;
  }

  function cleanNote(s) {
    return String(s || '').replace(/\r?\n+/g, ' ').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
  }

  /* Ubah satu baris tabel posting. fn(cellsByName) mengubah objek {acc, catatan, ...}.
     Mengembalikan {text, found}. Baris lain tidak disentuh sama sekali. */
  function updatePostingRow(text, no, changes) {
    var tables = parseTables(text);
    var t = findPostingTable(tables);
    if (!t) return { text: text, found: false };
    var ci = {
      acc: colIndex(t, ['acc'], 4),
      catatan: colIndex(t, ['catatan'], 6)
    };
    var noIdx = colIndex(t, ['no', 'nomor', '#'], 0);
    var lines = splitLines(text);
    for (var i = 0; i < t.rows.length; i++) {
      var r = t.rows[i];
      if (parseNo(cell(r, noIdx)) !== Number(no)) continue;
      var cells = r.cells.slice();
      while (cells.length < t.headers.length) cells.push('');
      Object.keys(changes).forEach(function (k) {
        if (ci[k] == null || ci[k] < 0) return;
        cells[ci[k]] = k === 'catatan' ? cleanNote(changes[k]) : String(changes[k]);
      });
      var indent = (/^\s*/.exec(lines[r.line]) || [''])[0];
      lines[r.line] = indent + '| ' + cells.join(' | ') + ' |';
      return { text: lines.join(eolOf(text)), found: true };
    }
    return { text: text, found: false };
  }

  function setAcc(text, no, state, note) {
    var sym = state === 'ok' ? '✅' : state === 'rev' ? '❌' : '⏳';
    var ch = { acc: sym };
    if (note != null) ch.catatan = note;
    return updatePostingRow(text, no, ch);
  }

  function parseBullets(body) {
    return splitLines(body).map(function (l) { return l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim(); })
      .filter(function (l) { return l && !/^\|/.test(l) && !/^_?\(?(kosong|tidak ada|belum ada|-)\)?_?$/i.test(l); });
  }

  function parseStatus(text) {
    var out = { antrean: [], selesai: [], gagal: [], gaya: [], ok: false };
    var secs = sections(text);
    secs.forEach(function (s) {
      var t = s.title.toUpperCase();
      if (/ANTREAN/.test(t)) {
        out.ok = true;
        var body = s.body.replace(/^\s*[-*+]\s+/gm, '');
        out.antrean = (body.match(/\d+/g) || []).map(Number);
      } else if (/SELESAI/.test(t)) {
        out.ok = true;
        var tbl = parseTables(s.body)[0];
        if (tbl) {
          var ci = {
            tanggal: colIndex(tbl, ['tanggal'], 0), nomor: colIndex(tbl, ['nomor', 'no'], 1),
            judul: colIndex(tbl, ['judul'], 2), gaya: colIndex(tbl, ['gaya'], 3),
            suara: colIndex(tbl, ['suara'], 4), durasi: colIndex(tbl, ['durasi'], 5),
            video: colIndex(tbl, ['video'], 6), catatan: colIndex(tbl, ['catatan untuk pemilik', 'catatan'], 7)
          };
          tbl.rows.forEach(function (r, idx) {
            var vl = firstLink(cell(r, ci.video));
            out.selesai.push({
              idx: idx,
              tanggal: stripMd(cell(r, ci.tanggal)),
              nomor: parseNo(cell(r, ci.nomor)),
              judul: stripMd(cell(r, ci.judul)),
              gaya: stripMd(cell(r, ci.gaya)),
              suara: stripMd(cell(r, ci.suara)),
              durasi: stripMd(cell(r, ci.durasi)),
              videoPath: vl ? mediaPathFromUrl(vl.url) : '',
              catatan: stripMd(cell(r, ci.catatan))
            });
          });
          out.selesai.sort(function (a, b) {
            if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? 1 : -1;
            return (b.nomor || 0) - (a.nomor || 0);
          });
        }
      } else if (/DIPINDAH|GAGAL/.test(t)) {
        out.ok = true;
        out.gagal = parseBullets(s.body).map(stripMd);
      } else if (/GAYA/.test(t)) {
        out.gaya = parseBullets(s.body).map(stripMd);
      }
    });
    return out;
  }

  /* ===== Waktu WIB ===== */
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function wib(date) {
    var d = new Date(date.getTime() + TZ_OFFSET_H * 3600000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), dow: d.getUTCDay() };
  }

  function fromWib(y, m, d, h, mi) {
    return new Date(Date.UTC(y, m, d, h - TZ_OFFSET_H, mi || 0));
  }

  /* Slot berikutnya (> now) untuk daftar jam [[h,m],...] pada hari yang diizinkan */
  function nextSlots(now, count, times, days) {
    var res = [];
    var w = wib(now);
    for (var dayOff = 0; res.length < count && dayOff < 400; dayOff++) {
      var base = fromWib(w.y, w.m, w.d + dayOff, 0, 0);
      var bw = wib(base);
      if (days && days.indexOf(bw.dow) < 0) continue;
      for (var k = 0; k < times.length && res.length < count; k++) {
        var s = fromWib(bw.y, bw.m, bw.d, times[k][0], times[k][1]);
        if (s.getTime() > now.getTime()) res.push(s);
      }
    }
    return res;
  }

  var POST_TIMES = [[11, 22], [19, 22]];
  var PROD_TIMES = [[1, 5], [6, 5]];
  var WEEKDAYS = [1, 2, 3, 4, 5];

  function postingSlots(now, count) { return nextSlots(now, count, POST_TIMES); }
  function productionSessions(now, count) { return nextSlots(now, count, PROD_TIMES, WEEKDAYS); }

  function dayLabel(date, now) {
    var a = wib(date), b = wib(now || new Date());
    var da = Date.UTC(a.y, a.m, a.d), db = Date.UTC(b.y, b.m, b.d);
    var diff = Math.round((da - db) / 86400000);
    if (diff === 0) return 'Hari ini';
    if (diff === 1) return 'Besok';
    if (diff === -1) return 'Kemarin';
    return HARI_PANJANG[a.dow] + ', ' + a.d + ' ' + BULAN[a.m];
  }

  function timeLabel(date) { var a = wib(date); return pad(a.h) + '.' + pad(a.mi); }

  function dateLabel(date) { var a = wib(date); return HARI[a.dow] + ', ' + a.d + ' ' + BULAN[a.m] + ' ' + a.y; }

  function relLabel(date, now) {
    var ms = date.getTime() - (now || new Date()).getTime();
    var past = ms < 0; ms = Math.abs(ms);
    var min = Math.round(ms / 60000);
    var txt;
    if (min < 1) txt = 'kurang dari 1 menit';
    else if (min < 60) txt = min + ' menit';
    else if (min < 60 * 24) { var h = Math.floor(min / 60), m = min % 60; txt = h + ' jam' + (m && h < 6 ? ' ' + m + ' menit' : ''); }
    else txt = Math.round(min / 1440) + ' hari';
    return past ? txt + ' lalu' : 'dalam ' + txt;
  }

  /* Ambil bagian caption untuk platform tertentu (mis. "Instagram Reels / TikTok").
     Mendukung judul markdown (## ...) maupun label tebal (**...**). Bila tidak ada, seluruh teks. */
  function captionSection(text, re) {
    re = re || /tiktok/i;
    var lines = splitLines(text), start = -1, level = 7, bold = false;
    for (var i = 0; i < lines.length; i++) {
      var h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(lines[i]);
      if (h && re.test(h[2])) { start = i + 1; level = h[1].length; break; }
      var b = /^\s*\*\*([^*]+)\*\*\s*:?\s*$/.exec(lines[i]);
      if (b && re.test(b[1])) { start = i + 1; bold = true; break; }
    }
    if (start < 0) {
      // buang judul level-1 di awal (mis. "# 15 — Judul")
      return String(text || '').replace(/^\s*#\s+[^\n]*\n/, '').trim();
    }
    var out = [];
    for (var j = start; j < lines.length; j++) {
      var hh = /^\s{0,3}(#{1,6})\s+/.exec(lines[j]);
      if (hh && (bold || hh[1].length <= level)) break;
      if (bold && /^\s*\*\*[^*]+\*\*\s*:?\s*$/.test(lines[j])) break;
      if (/^\s*(---|\*\*\*)\s*$/.test(lines[j])) break;
      out.push(lines[j]);
    }
    return out.join('\n').trim();
  }

  /* "0:22" / "1:05" / "22 dtk" / "22s" -> detik */
  function parseDuration(s) {
    s = String(s || '').trim();
    var m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
    if (m) return m[3] != null ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
    m = /(\d+(?:[.,]\d+)?)\s*(?:s|dtk|detik|sec)/i.exec(s);
    if (m) return parseFloat(m[1].replace(',', '.'));
    return null;
  }

  /* Tanggal ISO dengan zona WIB, mis. 2026-12-03T10:00:00+07:00 */
  function isoWib(date) {
    var a = wib(date), d = new Date(date.getTime() + TZ_OFFSET_H * 3600000);
    return a.y + '-' + pad(a.m + 1) + '-' + pad(a.d) + 'T' + pad(a.h) + ':' + pad(a.mi) + ':' + pad(d.getUTCSeconds()) + '+07:00';
  }

  var api = {
    splitRow: splitRow, parseTables: parseTables, parsePosting: parsePosting, parseStatus: parseStatus,
    updatePostingRow: updatePostingRow, setAcc: setAcc, cleanNote: cleanNote,
    mediaPathFromUrl: mediaPathFromUrl, resolveRepoPath: resolveRepoPath, firstLink: firstLink, stripMd: stripMd,
    sections: sections, wib: wib, fromWib: fromWib, postingSlots: postingSlots, productionSessions: productionSessions,
    dayLabel: dayLabel, captionSection: captionSection, parseDuration: parseDuration, isoWib: isoWib, timeLabel: timeLabel, dateLabel: dateLabel, relLabel: relLabel, pad: pad
  };
  root.StudioMD = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
