/* Studio bawaulin — adegan kantor 2D piksel (canvas, tanpa server, tanpa aset luar).
   Dunia logis 160×158 piksel, digambar dengan fillRect pada skala bilangan bulat lalu diperkecil CSS
   (image-rendering: pixelated). Tidak bergantung pada app.js: window.KantorOffice.
   Status: bekerja (duduk, mengetik, layar hijau bergulir) · istirahat (di pantry, cangkir beruap)
   · menunggu-ceo (berdiri di meja, balon "!") · gagal (duduk, layar merah, tanda silang merah). */
(function () {
  'use strict';
  var W = 160, H = 158;

  /* Enam meja tetap, dua baris tiga kolom. cx = tengah meja, y = atas permukaan meja. */
  var DESKS = [
    { key: 'manajer', label: 'Manajer', full: 'Manajer', re: /manajer|manager/i, cx: 27, y: 32 },
    { key: 'produser', label: 'Produser', full: 'Produser Video', re: /produser|produksi|video/i, cx: 80, y: 32 },
    { key: 'editor', label: 'Editor', full: 'Editor Revisi', re: /editor|revisi/i, cx: 133, y: 32 },
    { key: 'perencana', label: 'Perencana', full: 'Perencana Konten', re: /perencana|rencana|planner/i, cx: 27, y: 80 },
    { key: 'publisher', label: 'Publisher', full: 'Publisher Sosmed', re: /publisher|sosmed|posting/i, cx: 80, y: 80 },
    { key: 'desainer', label: 'Developer', full: 'Developer Studio', re: /developer|desain|ui\/?ux|designer/i, cx: 133, y: 80 }
  ];
  /* Titik berdiri di pantry (baris bawah). Kelebihan orang menumpuk di baris kedua, digeser setengah. */
  var PANTRY = [{ x: 30, y: 132 }, { x: 80, y: 132 }, { x: 130, y: 132 },
    { x: 55, y: 148 }, { x: 105, y: 148 }, { x: 14, y: 148 }, { x: 146, y: 148 }];

  /* Warna baju per meja + rambut & kulit (bervariasi, bukan stereotip). Oranye merek tidak dipakai di adegan. */
  var LOOK = {
    manajer: { shirt: '#d9b44a', shade: '#a8862f', hair: '#2a1d14', skin: '#c68a5e', pants: '#2f3b46' },
    produser: { shirt: '#5aa2c8', shade: '#3c7a9c', hair: '#141414', skin: '#e0ac82', pants: '#34302c' },
    editor: { shirt: '#d9776a', shade: '#a9564b', hair: '#5a3a22', skin: '#a8714a', pants: '#2f3b46' },
    perencana: { shirt: '#8fc46e', shade: '#679a4c', hair: '#3b2616', skin: '#e0ac82', pants: '#3a3340' },
    publisher: { shirt: '#9fd8e6', shade: '#6fb0c0', hair: '#1c1c22', skin: '#c68a5e', pants: '#34302c' },
    desainer: { shirt: '#b48ad6', shade: '#8a64ad', hair: '#6b4a2b', skin: '#a8714a', pants: '#2f3b46' },
    lain: { shirt: '#c9c2b3', shade: '#9a9384', hair: '#2a1d14', skin: '#c68a5e', pants: '#34302c' }
  };

  var C = {
    wall: '#1d3227', wallLo: '#18291f', trim: '#2f4c3b', win: '#24414b', winHi: '#3f6f7c', winFrame: '#4c6255',
    floorA: '#4f3b2a', floorB: '#57422f', floorLine: '#3d2d20', rug: '#2c4237', rugEdge: '#3a5546',
    deskTop: '#8a6a48', deskHi: '#9c7b56', deskFront: '#6b5036', deskLeg: '#3f2e21',
    monFrame: '#1d2327', monStand: '#2c3338', scrOff: '#10161a', scrOn: '#16362a', scrLine: '#7fd39c', scrLine2: '#4f9a6e',
    scrErr: '#4a1a12', scrErrLine: '#f4846c', chair: '#2b3a44', chairHi: '#3b4d59',
    counter: '#cfc8b8', counterFront: '#8d8676', counterLine: '#6f6a5e', fridge: '#d9dcd6', fridgeLine: '#a9aca6',
    coffee: '#33373b', coffeeLed: '#7fd39c', pot: '#b5653a', leaf: '#4f9a5e', leafHi: '#6fbf7c',
    sign: '#7a5a3a', signHi: '#94704a', signPost: '#4a3726', trail: '#cdbb8e', posWait: '#f2c45a', posPlan: '#e8e0cc',
    white: '#f4f1ea', steam: '#c9d6cf', bang: '#f2c45a', bangInk: '#1a1200', err: '#e5533b', errInk: '#2a0a04', shadow: 'rgba(0,0,0,.28)'
  };

  function rect(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }

  /* Sprite sebagai baris karakter. h rambut, s kulit, e mata, c baju, d bayangan baju, p celana, k sepatu, m cangkir */
  var FRONT = [
    '..hhhh..',
    '.hhhhhh.',
    '.hssssh.',
    '.sesses.',
    '.ssssss.',
    '...ss...',
    '.cccccc.',
    'cccccccc',
    'sccddccs',
    '.cccccc.',
    '.pppppp.',
    '.pp..pp.',
    '.kk..kk.'
  ];
  var FRONT_MUG = [
    '..hhhh..',
    '.hhhhhh.',
    '.hssssh.',
    '.sesses.',
    '.ssssss.',
    '...ss...',
    '.cccccc.',
    'cccccccc',
    'sccddcsm',
    '.cccccc.',
    '.pppppp.',
    '.pp..pp.',
    '.kk..kk.'
  ];
  var BACK = [
    '..hhhh..',
    '.hhhhhh.',
    '.hhhhhh.',
    '..hhhh..',
    '.cccccc.',
    'cccccccc',
    'cddccddc'
  ];
  function sprite(g, rows, x, y, look) {
    var map = { h: look.hair, s: look.skin, e: '#1a1410', c: look.shirt, d: look.shade, p: look.pants, k: '#1c1713', m: C.white };
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      for (var i = 0; i < row.length; i++) {
        var ch = row.charAt(i);
        if (ch !== '.') rect(g, x + i, y + r, 1, 1, map[ch]);
      }
    }
  }

  /* ===== Latar ===== */
  function drawRoom(g) {
    // lantai papan kayu
    for (var y = 22; y < H; y += 4) {
      rect(g, 0, y, W, 4, ((y / 4) | 0) % 2 ? C.floorA : C.floorB);
      rect(g, 0, y + 3, W, 1, C.floorLine);
      var off = ((y / 4) | 0) % 3 * 13;
      for (var x = off; x < W; x += 40) rect(g, x, y, 1, 3, C.floorLine);
    }
    // dinding + list
    rect(g, 0, 0, W, 20, C.wall);
    rect(g, 0, 16, W, 4, C.wallLo);
    rect(g, 0, 20, W, 2, C.trim);
    // jendela kiri & kanan
    [[6, 3], [126, 3]].forEach(function (p) {
      rect(g, p[0], p[1], 28, 11, C.winFrame);
      rect(g, p[0] + 1, p[1] + 1, 26, 9, C.win);
      rect(g, p[0] + 1, p[1] + 1, 26, 3, C.winHi);
      rect(g, p[0] + 13, p[1] + 1, 2, 9, C.winFrame);
      // punggung gunung di jendela
      rect(g, p[0] + 3, p[1] + 7, 6, 3, '#2f5a47'); rect(g, p[0] + 5, p[1] + 6, 3, 1, '#2f5a47');
      rect(g, p[0] + 17, p[1] + 6, 7, 4, '#2f5a47'); rect(g, p[0] + 19, p[1] + 5, 3, 1, '#2f5a47');
    });
    // papan pos jalur di dinding: papan kayu dengan garis jalur titik-titik & penanda pos belah ketupat
    rect(g, 50, 3, 60, 12, C.signPost);
    rect(g, 51, 4, 58, 10, C.sign);
    rect(g, 51, 4, 58, 1, C.signHi);
    for (var tx = 56; tx < 105; tx += 3) rect(g, tx, 9, 1, 1, C.trail);
    [[58, C.posPlan], [72, C.posWait], [88, C.posWait], [102, C.posPlan]].forEach(function (p) {
      rect(g, p[0], 8, 1, 3, p[1]); rect(g, p[0] - 1, 9, 3, 1, p[1]);
    });
    // pantry: sekat rendah, karpet, konter + mesin kopi (kiri), kulkas & tanaman (kanan)
    rect(g, 0, 112, W, 2, C.trim);
    rect(g, 4, 116, 152, 40, C.rugEdge);
    rect(g, 5, 117, 150, 38, C.rug);
    rect(g, 40, 118, 80, 1, C.rugEdge);
    rect(g, 2, 122, 14, 3, C.counter);
    rect(g, 2, 125, 14, 9, C.counterFront);
    rect(g, 2, 128, 14, 1, C.counterLine);
    rect(g, 4, 116, 7, 6, C.coffee);
    rect(g, 5, 117, 5, 2, '#22262a');
    rect(g, 9, 120, 1, 1, C.coffeeLed);
    rect(g, 12, 120, 3, 2, C.white);
    rect(g, 146, 114, 12, 20, C.fridge);
    rect(g, 146, 121, 12, 1, C.fridgeLine);
    rect(g, 155, 116, 1, 3, C.fridgeLine); rect(g, 155, 123, 1, 4, C.fridgeLine);
    // meja bundar kecil di tengah pantry
    rect(g, 74, 140, 12, 5, C.deskTop); rect(g, 74, 140, 12, 1, C.deskHi); rect(g, 79, 145, 2, 4, C.deskLeg);
    rect(g, 77, 138, 2, 2, C.white);
    rect(g, 2, 141, 6, 6, C.pot);
    rect(g, 1, 135, 8, 6, C.leaf);
    rect(g, 3, 133, 4, 3, C.leafHi);
  }

  function drawDesk(g, d, seats, frame, people) {
    var x = d.cx - 15, y = d.y;
    // bayangan & kaki
    rect(g, x + 1, y + 11, 28, 2, C.shadow);
    rect(g, x + 1, y + 8, 2, 4, C.deskLeg);
    rect(g, x + 27, y + 8, 2, 4, C.deskLeg);
    // permukaan + muka meja
    rect(g, x, y, 30, 5, C.deskTop);
    rect(g, x, y, 30, 1, C.deskHi);
    rect(g, x, y + 5, 30, 4, C.deskFront);
    // monitor per kursi
    seats.forEach(function (sx, i) {
      var p = people[i];
      var mx = sx - 5, my = y - 8;
      rect(g, mx, my, 10, 7, C.monFrame);
      rect(g, sx - 1, my + 7, 2, 2, C.monStand);
      var st = p ? p.status : null;
      var scr = st === 'gagal' ? C.scrErr : (st === 'bekerja' ? C.scrOn : C.scrOff);
      rect(g, mx + 1, my + 1, 8, 5, scr);
      if (st === 'bekerja') {
        // baris kode bergulir
        for (var l = 0; l < 3; l++) {
          var w = 2 + ((l * 3 + frame + i * 2) % 5);
          rect(g, mx + 2, my + 2 + l * 1.5 | 0, Math.min(w, 6), 1, l % 2 ? C.scrLine2 : C.scrLine);
        }
      } else if (st === 'gagal') {
        rect(g, mx + 3, my + 2, 1, 1, C.scrErrLine); rect(g, mx + 6, my + 2, 1, 1, C.scrErrLine);
        rect(g, mx + 4, my + 3, 2, 1, C.scrErrLine);
        rect(g, mx + 3, my + 4, 1, 1, C.scrErrLine); rect(g, mx + 6, my + 4, 1, 1, C.scrErrLine);
      }
      // kertas / cangkir kecil di meja
      if (i === 0) rect(g, x + 2, y + 1, 4, 3, C.white);
    });
  }

  function chair(g, x, y) {
    rect(g, x - 5, y, 10, 6, C.chair);
    rect(g, x - 5, y, 10, 1, C.chairHi);
    rect(g, x - 1, y + 6, 2, 2, '#1d272e');
    rect(g, x - 4, y + 8, 8, 1, '#1d272e');
  }

  function bang(g, x, y, frame) {
    // balon "!" amber (berkedip halus 1 px naik-turun)
    var dy = frame % 2;
    y -= dy;
    rect(g, x - 4, y, 9, 9, C.bangInk);
    rect(g, x - 3, y + 1, 7, 7, C.bang);
    rect(g, x, y + 2, 1, 3, C.bangInk);
    rect(g, x, y + 6, 1, 1, C.bangInk);
    rect(g, x - 1, y + 9, 2, 1, C.bangInk);
  }
  function errMark(g, x, y) {
    rect(g, x - 4, y, 9, 9, C.errInk);
    rect(g, x - 3, y + 1, 7, 7, C.err);
    for (var i = 0; i < 5; i++) {
      rect(g, x - 2 + i, y + 2 + i, 1, 1, C.white);
      rect(g, x + 2 - i, y + 2 + i, 1, 1, C.white);
    }
  }

  function seatedPerson(g, sx, y, p, frame) {
    var look = LOOK[p.look] || LOOK.lain;
    var bob = p.status === 'bekerja' ? frame % 2 : 0;
    sprite(g, BACK, sx - 4, y + 7 + bob, look);
    if (p.status === 'bekerja') {
      // tangan bergantian mengetik
      var up = frame % 2;
      rect(g, sx - 5, y + 10 + up, 1, 2, look.skin);
      rect(g, sx + 4, y + 11 - up, 1, 2, look.skin);
    }
    chair(g, sx, y + 13);
    if (p.status === 'gagal') errMark(g, sx + 10, y + 4);
  }

  function standingPerson(g, x, y, p, frame, mug) {
    var look = LOOK[p.look] || LOOK.lain;
    rect(g, x - 4, y + 12, 9, 2, C.shadow);
    var idle = p.status === 'istirahat' && frame % 4 === 0 ? 1 : 0;
    sprite(g, mug ? FRONT_MUG : FRONT, x - 4, y - 1 + idle, look);
    if (mug && frame % 4 < 2) { rect(g, x + 4, y + 4 + idle, 1, 1, C.steam); rect(g, x + 5, y + 2 + idle, 1, 1, C.steam); }
    if (p.status === 'menunggu-ceo') bang(g, x, y - 12, frame);
    if (p.status === 'gagal') errMark(g, x + 9, y - 4);
  }

  /* ===== Tata letak: siapa di mana. people: [{key,status,look,...}] urutan data. ===== */
  function deskFor(p) {
    var t = (p.peran || '') + ' ' + (p.id || '');
    for (var i = 0; i < DESKS.length; i++) if (DESKS[i].re.test(p.peran || '')) return DESKS[i];
    for (var j = 0; j < DESKS.length; j++) if (DESKS[j].re.test(t)) return DESKS[j];
    return null;
  }
  function layout(people) {
    var atDesk = {}, pantry = [], spots = [];
    people.forEach(function (p, idx) {
      var d = deskFor(p);
      p.look = d ? d.key : 'lain';
      p.desk = d ? d.key : null;
      var list = d ? (atDesk[d.key] = atDesk[d.key] || []) : null;
      if (p.status !== 'istirahat' && list && list.length < 2) list.push(idx);
      else pantry.push(idx);
    });
    // yang sedang aktif wajib punya tempat: peran tanpa meja / meja penuh → meja terdekat yang masih muat
    var note = {};
    pantry = pantry.filter(function (idx) {
      if (people[idx].status === 'istirahat') return true;
      var best = null;
      DESKS.forEach(function (d) {
        var n = (atDesk[d.key] || []).length;
        if (n < 2 && (!best || n < best.n)) best = { d: d, n: n };
      });
      if (!best) { note[idx] = 'tanpa-meja'; return true; }
      (atDesk[best.d.key] = atDesk[best.d.key] || []).push(idx);
      note[idx] = 'meja-pinjam';
      return false;
    });
    var out = { desks: [], persons: [] };
    DESKS.forEach(function (d) {
      var idxs = atDesk[d.key] || [];
      var seats = idxs.length === 2 ? [d.cx - 7, d.cx + 7] : [d.cx];
      out.desks.push({ d: d, seats: seats, idxs: idxs });
      idxs.forEach(function (ix, k) {
        out.persons.push({ i: ix, x: seats[k], y: d.y, where: 'desk', label: d.label, two: idxs.length === 2, note: note[ix] || '' });
      });
    });
    pantry.forEach(function (ix, k) {
      var s = PANTRY[k % PANTRY.length];
      var d = people[ix].desk ? DESKS.filter(function (x) { return x.key === people[ix].desk; })[0] : null;
      out.persons.push({ i: ix, x: s.x, y: s.y - 14, where: 'pantry', label: d ? d.label : (people[ix].peran || 'Tamu').split(' ')[0], note: note[ix] || '' });
      spots.push(s);
    });
    return out;
  }

  /* Kotak sentuh & label dalam satuan logis (diubah ke % oleh pemanggil). */
  function hitBox(pp) {
    if (pp.where === 'desk') return { x: pp.x - (pp.two ? 7 : 12), y: pp.y - 10, w: pp.two ? 14 : 24, h: 34 };
    return { x: pp.x - 10, y: pp.y - 4, w: 20, h: 26 };
  }

  function draw(canvas, people, frame) {
    var g = canvas.getContext('2d');
    var k = canvas.__k || 1;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.imageSmoothingEnabled = false;
    rect(g, 0, 0, W, H, C.floorA);
    drawRoom(g);
    var L = layout(people);
    L.desks.forEach(function (ds) {
      drawDesk(g, ds.d, ds.seats, frame, ds.idxs.map(function (ix) { return people[ix]; }));
      if (!ds.idxs.length) chair(g, ds.d.cx, ds.d.y + 13);
    });
    L.persons.forEach(function (pp) {
      var p = people[pp.i];
      if (pp.where === 'desk') {
        if (p.status === 'menunggu-ceo') { chair(g, pp.x + (pp.two ? 0 : 9), pp.y + 13); standingPerson(g, pp.x, pp.y + 10, p, frame, false); }
        else seatedPerson(g, pp.x, pp.y, p, frame);
      } else standingPerson(g, pp.x, pp.y, p, frame, p.status === 'istirahat');
    });
    return L;
  }

  /* Ukuran kanvas: kelipatan bulat dari dunia logis agar piksel tajam di layar HP (dpr 2–3). */
  function fit(canvas) {
    var cssW = canvas.clientWidth || W * 2;
    var dpr = window.devicePixelRatio || 1;
    var k = Math.max(1, Math.round(cssW * dpr / W));
    if (canvas.__k !== k) { canvas.__k = k; canvas.width = W * k; canvas.height = H * k; }
  }

  window.KantorOffice = { W: W, H: H, DESKS: DESKS, layout: layout, hitBox: hitBox, draw: draw, fit: fit, deskFor: deskFor };
})();
