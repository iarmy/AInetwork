/*!
 * qrcode.js —— 极简离线二维码生成器（字节模式，纠错等级 M，版本 1-10）
 * 用途：课堂大屏显示"扫一扫进入"地址，不依赖任何 CDN / 外网。
 * 实现依据 ISO/IEC 18004。输出为模块布尔矩阵，由调用方绘制到 Canvas。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TeaQR = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 版本 -> [ [块数, 总码字, 数据码字], ... ]  （纠错等级 M）
  var RS = {
    1: [[1, 26, 16]],
    2: [[1, 44, 28]],
    3: [[1, 70, 44]],
    4: [[2, 50, 32]],
    5: [[2, 67, 43]],
    6: [[4, 43, 27]],
    7: [[4, 49, 31]],
    8: [[2, 60, 38], [2, 61, 39]],
    9: [[3, 58, 36], [2, 59, 37]],
    10: [[4, 69, 43], [1, 70, 44]]
  };
  var ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
  };
  var EC_M = 0; // 纠错等级 M 的编码位为 00

  // ---------- GF(256) ----------
  var EXP = new Array(256), LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 256; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x = x << 1;
      if (x & 0x100) x ^= 0x11d;
    }
    LOG[0] = -1;
  })();
  function gmul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[(LOG[a] + LOG[b]) % 255];
  }

  function genPoly(ecLen) {
    var poly = [1];
    for (var i = 0; i < ecLen; i++) {
      var next = new Array(poly.length + 1).fill(0);
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gmul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function eccFor(data, ecLen) {
    var gen = genPoly(ecLen);
    var res = new Array(ecLen).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[0];
      res.shift();
      res.push(0);
      for (var j = 0; j < ecLen; j++) res[j] ^= gmul(gen[j + 1], factor);
    }
    return res;
  }

  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        var c2 = str.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function dataCapacity(version) {
    var blocks = RS[version], n = 0;
    for (var i = 0; i < blocks.length; i++) n += blocks[i][0] * blocks[i][2];
    return n;
  }

  function chooseVersion(len) {
    for (var v = 1; v <= 10; v++) {
      var bits = 4 + (v <= 9 ? 8 : 16) + len * 8;
      if (bits <= dataCapacity(v) * 8) return v;
    }
    return null;
  }

  function buildCodewords(bytes, version) {
    var cap = dataCapacity(version);
    var bits = [];
    function put(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    put(4, 4);                       // 字节模式
    put(bytes.length, version <= 9 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) put(bytes[i], 8);
    var limit = cap * 8;
    for (var t = 0; t < 4 && bits.length < limit; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var words = [];
    for (var k = 0; k < bits.length; k += 8) {
      var b = 0;
      for (var j = 0; j < 8; j++) b = (b << 1) | bits[k + j];
      words.push(b);
    }
    var padToggle = true;
    while (words.length < cap) { words.push(padToggle ? 0xec : 0x11); padToggle = !padToggle; }
    return words;
  }

  function interleave(words, version) {
    var blocks = RS[version];
    var dataBlocks = [], ecBlocks = [], offset = 0;
    for (var i = 0; i < blocks.length; i++) {
      for (var b = 0; b < blocks[i][0]; b++) {
        var total = blocks[i][1], dlen = blocks[i][2], eclen = total - dlen;
        var d = words.slice(offset, offset + dlen);
        offset += dlen;
        dataBlocks.push(d);
        ecBlocks.push(eccFor(d, eclen));
      }
    }
    var maxD = 0, maxE = 0;
    dataBlocks.forEach(function (d) { maxD = Math.max(maxD, d.length); });
    ecBlocks.forEach(function (e) { maxE = Math.max(maxE, e.length); });
    var out = [];
    for (var c = 0; c < maxD; c++) dataBlocks.forEach(function (d) { if (c < d.length) out.push(d[c]); });
    for (var c2 = 0; c2 < maxE; c2++) ecBlocks.forEach(function (e) { if (c2 < e.length) out.push(e[c2]); });
    return out;
  }

  function makeMatrix(version) {
    var n = version * 4 + 17;
    var m = [], reserved = [];
    for (var i = 0; i < n; i++) { m.push(new Array(n).fill(null)); reserved.push(new Array(n).fill(false)); }
    return { n: n, m: m, reserved: reserved };
  }

  function placeFinder(m, r, c) {
    for (var dr = -1; dr <= 7; dr++) {
      for (var dc = -1; dc <= 7; dc++) {
        var rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= m.n || cc < 0 || cc >= m.n) continue;
        var v = (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
                (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) ||
                (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
        m.m[rr][cc] = v;
        m.reserved[rr][cc] = true;
      }
    }
  }

  function placeAlignment(m, version) {
    var pos = ALIGN[version];
    for (var i = 0; i < pos.length; i++) {
      for (var j = 0; j < pos.length; j++) {
        var r = pos[i], c = pos[j];
        if (m.reserved[r][c]) continue;
        for (var dr = -2; dr <= 2; dr++) {
          for (var dc = -2; dc <= 2; dc++) {
            var v = (Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0));
            m.m[r + dr][c + dc] = v;
            m.reserved[r + dr][c + dc] = true;
          }
        }
      }
    }
  }

  function placeTiming(m) {
    for (var i = 8; i < m.n - 8; i++) {
      var v = (i % 2 === 0);
      if (!m.reserved[6][i]) { m.m[6][i] = v; m.reserved[6][i] = true; }
      if (!m.reserved[i][6]) { m.m[i][6] = v; m.reserved[i][6] = true; }
    }
  }

  function bchDigit(data) {
    var d = 0;
    while (data !== 0) { d++; data >>>= 1; }
    return d;
  }
  function bchTypeInfo(data) {
    var d = data << 10;
    while (bchDigit(d) - bchDigit(0x537) >= 0) d ^= (0x537 << (bchDigit(d) - bchDigit(0x537)));
    return ((data << 10) | d) ^ 0x5412;
  }
  function bchVersionInfo(data) {
    var d = data << 12;
    while (bchDigit(d) - bchDigit(0x1f25) >= 0) d ^= (0x1f25 << (bchDigit(d) - bchDigit(0x1f25)));
    return (data << 12) | d;
  }

  function placeFormatInfo(m, version, mask) {
    var bits = bchTypeInfo((EC_M << 3) | mask);
    var n = m.n;
    for (var i = 0; i < 15; i++) {
      var v = ((bits >> i) & 1) === 1;
      // 左上
      if (i < 6) { m.m[i][8] = v; m.reserved[i][8] = true; }
      else if (i < 8) { m.m[i + 1][8] = v; m.reserved[i + 1][8] = true; }
      else { m.m[n - 15 + i][8] = v; m.reserved[n - 15 + i][8] = true; }
      // 右上 / 左下
      var hc = i < 8 ? n - 1 - i : (i === 8 ? 7 : 15 - i - 1);
      m.m[8][hc] = v; m.reserved[8][hc] = true;
    }
    // 固定深色模块
    m.m[n - 8][8] = true;
    m.reserved[n - 8][8] = true;
  }

  function placeVersionInfo(m, version) {
    if (version < 7) return;
    var bits = bchVersionInfo(version);
    for (var i = 0; i < 18; i++) {
      var v = ((bits >> i) & 1) === 1;
      var a = Math.floor(i / 3), b = i % 3;
      m.m[m.n - 11 + b][a] = v; m.reserved[m.n - 11 + b][a] = true;
      m.m[a][m.n - 11 + b] = v; m.reserved[a][m.n - 11 + b] = true;
    }
  }

  function mapData(m, codewords) {
    var n = m.n, bitIdx = 0, total = codewords.length * 8;
    var up = true;
    for (var col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (var i = 0; i < n; i++) {
        var row = up ? n - 1 - i : i;
        for (var c = 0; c < 2; c++) {
          var cc = col - c;
          if (m.reserved[row][cc]) continue;
          var bit = false;
          if (bitIdx < total) {
            bit = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          m.m[row][cc] = bit;
        }
      }
      up = !up;
    }
  }

  var MASKS = [
    function (r, c) { return (r + c) % 2 === 0; },
    function (r) { return r % 2 === 0; },
    function (r, c) { return c % 3 === 0; },
    function (r, c) { return (r + c) % 3 === 0; },
    function (r, c) { return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; },
    function (r, c) { return ((r * c) % 2) + ((r * c) % 3) === 0; },
    function (r, c) { return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; },
    function (r, c) { return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; }
  ];

  function applyMask(m, mask) {
    for (var r = 0; r < m.n; r++) {
      for (var c = 0; c < m.n; c++) {
        if (m.reserved[r][c]) continue;
        if (MASKS[mask](r, c)) m.m[r][c] = !m.m[r][c];
      }
    }
  }

  function penalty(m) {
    var n = m.n, score = 0, r, c, run, dark = 0;
    // 规则1：连续同色
    for (r = 0; r < n; r++) {
      run = 1;
      for (c = 1; c < n; c++) {
        if (m.m[r][c] === m.m[r][c - 1]) run++;
        else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (c = 0; c < n; c++) {
      run = 1;
      for (r = 1; r < n; r++) {
        if (m.m[r][c] === m.m[r - 1][c]) run++;
        else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    // 规则2：2x2 同色块
    for (r = 0; r < n - 1; r++) {
      for (c = 0; c < n - 1; c++) {
        var v = m.m[r][c];
        if (v === m.m[r][c + 1] && v === m.m[r + 1][c] && v === m.m[r + 1][c + 1]) score += 3;
      }
    }
    // 规则3：类定位图形 1:1:3:1:1
    var pat = [true, false, true, true, true, false, true];
    function matchAt(get, i, len) {
      if (i + 7 > len) return false;
      for (var k = 0; k < 7; k++) if (get(i + k) !== pat[k]) return false;
      // 前后需有 4 个浅色
      var before = i >= 4 ? !get(i - 1) && !get(i - 2) && !get(i - 3) && !get(i - 4) : true;
      var after = i + 11 <= len ? !get(i + 7) && !get(i + 8) && !get(i + 9) && !get(i + 10) : true;
      return before || after;
    }
    for (r = 0; r < n; r++) {
      for (var i = 0; i < n; i++) if (matchAt(function (k) { return m.m[r][k]; }, i, n)) score += 40;
    }
    for (c = 0; c < n; c++) {
      for (var j = 0; j < n; j++) if (matchAt(function (k) { return m.m[k][c]; }, j, n)) score += 40;
    }
    // 规则4：深色比例
    for (r = 0; r < n; r++) for (c = 0; c < n; c++) if (m.m[r][c]) dark++;
    var ratio = Math.abs((dark * 100) / (n * n) - 50) / 5;
    score += Math.floor(ratio) * 10;
    return score;
  }

  function encode(text) {
    var bytes = utf8Bytes(String(text));
    var version = chooseVersion(bytes.length);
    if (!version) throw new Error('二维码内容过长');
    var words = interleave(buildCodewords(bytes, version), version);

    var best = null, bestScore = Infinity, bestMask = 0;
    for (var mask = 0; mask < 8; mask++) {
      var m = makeMatrix(version);
      placeFinder(m, 0, 0);
      placeFinder(m, 0, m.n - 7);
      placeFinder(m, m.n - 7, 0);
      placeAlignment(m, version);
      placeTiming(m);
      placeVersionInfo(m, version);
      placeFormatInfo(m, version, mask);
      mapData(m, words);
      applyMask(m, mask);
      placeFormatInfo(m, version, mask);
      var s = penalty(m);
      if (s < bestScore) { bestScore = s; best = m; bestMask = mask; }
    }
    var out = [];
    for (var r = 0; r < best.n; r++) out.push(best.m[r].slice());
    return { size: best.n, modules: out, version: version, mask: bestMask };
  }

  return { encode: encode, capacity: dataCapacity };
});
