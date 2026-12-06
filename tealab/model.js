/*!
 * model.js —— 四种候选函数模型的拟合与偏差计算
 * 与两篇论文的口径一致：一次 / 二次 / 反比例 / 指数，以"平均偏差（MAD）"为数值判据。
 * 纯函数，无依赖；学生端与教师端共用，保证"学生看到的偏差"与"教师大屏的偏差"同源。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Models = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------- 线性方程组（高斯消元，带主元） ---------- */
  function solveLinear(A, b) {
    const n = b.length;
    const M = A.map((row, i) => row.slice().concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-12) return null;
      [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, i) => row[n] / row[i]);
  }

  /* ---------- 一次函数 y = a·x + b ---------- */
  function fitLinear(pts) {
    const n = pts.length;
    const sx = pts.reduce((s, p) => s + p[0], 0);
    const sy = pts.reduce((s, p) => s + p[1], 0);
    const sxx = pts.reduce((s, p) => s + p[0] * p[0], 0);
    const sxy = pts.reduce((s, p) => s + p[0] * p[1], 0);
    const det = n * sxx - sx * sx;
    if (Math.abs(det) < 1e-12) return null;
    const a = (n * sxy - sx * sy) / det;
    const b = (sy - a * sx) / n;
    return { a, b };
  }
  // 两点定参（文章第一组最初的做法）
  function linearFromTwo(pts, i = 0, j = 1) {
    const p = pts[i], q = pts[j];
    if (!p || !q || p[0] === q[0]) return null;
    const a = (q[1] - p[1]) / (q[0] - p[0]);
    return { a, b: p[1] - a * p[0] };
  }

  /* ---------- 二次函数 y = a·x² + b·x + c ---------- */
  function fitQuad(pts) {
    const S = (k) => pts.reduce((s, p) => s + Math.pow(p[0], k), 0);
    const T = (k) => pts.reduce((s, p) => s + Math.pow(p[0], k) * p[1], 0);
    const A = [[S(4), S(3), S(2)], [S(3), S(2), S(1)], [S(2), S(1), pts.length]];
    const b = [T(2), T(1), T(0)];
    const sol = solveLinear(A, b);
    if (!sol) return null;
    return { a: sol[0], b: sol[1], c: sol[2] };
  }

  /* ---------- 反比例型（文章第三组：y = k/(x+s) + R） ---------- */
  // 固定偏移 s 与水平基准 R，对 k 做最小二乘
  function fitRecip(pts, R, s = 1) {
    let num = 0, den = 0;
    for (const [x, y] of pts) {
      const w = 1 / (x + s);
      num += w * (y - R);
      den += w * w;
    }
    if (den < 1e-12) return null;
    return { k: num / den, s, R };
  }
  // 双参数版：y = k/(x+s) + b
  function fitRecip2(pts, s = 1) {
    const n = pts.length;
    let s1 = 0, s2 = 0, sy = 0, s1y = 0;
    for (const [x, y] of pts) {
      const w = 1 / (x + s);
      s1 += w; s2 += w * w; sy += y; s1y += w * y;
    }
    const sol = solveLinear([[s2, s1], [s1, n]], [s1y, sy]);
    if (!sol) return null;
    return { k: sol[0], b: sol[1], s };
  }

  /* ---------- 指数型 y = R + A·r^x ---------- */
  // 相邻有效温差之比（文章第四组的核心方法）
  function ratioTable(pts, R) {
    const out = [];
    for (let i = 1; i < pts.length; i++) {
      const e0 = pts[i - 1][1] - R;
      const e1 = pts[i][1] - R;
      if (Math.abs(e0) < 1e-9) continue;
      out.push({ i, ratio: e1 / e0 });
    }
    return out;
  }
  function fitExpRatio(pts, R) {
    const rt = ratioTable(pts, R);
    if (!rt.length) return null;
    const r = mean(rt.map((o) => o.ratio));
    if (!(r > 0) || Math.abs(r - 1) < 1e-9) return null;
    const As = pts.map(([x, y]) => (y - R) / Math.pow(r, x)).filter((v) => Number.isFinite(v));
    return { r, R, A: mean(As), ratios: rt.map((o) => o.ratio) };
  }
  // 对数线性最小二乘（ln(T-R) 对 x 回归）
  function fitExpLog(pts, R) {
    const good = pts.filter(([, y]) => y - R > 1e-6);
    if (good.length < 2) return null;
    const f = fitLinear(good.map(([x, y]) => [x, Math.log(y - R)]));
    if (!f) return null;
    return { r: Math.exp(f.a), R, A: Math.exp(f.b) };
  }

  /* ---------- 求值 ---------- */
  function evalModel(model) {
    const { type, p } = model;
    if (type === 'linear') return (x) => p.a * x + p.b;
    if (type === 'quad') return (x) => p.a * x * x + p.b * x + p.c;
    if (type === 'recip') return (x) => (x + p.s <= 1e-9 ? NaN : p.k / (x + p.s) + (p.b != null ? p.b : p.R));
    if (type === 'exp') return (x) => p.R + p.A * Math.pow(p.r, x);
    return () => NaN;
  }

  /* ---------- 平均偏差 ---------- */
  function mad(pts, fn) {
    const ds = pts.map(([x, y]) => Math.abs(fn(x) - y)).filter((d) => Number.isFinite(d));
    return ds.length ? mean(ds) : Infinity;
  }
  function maxDev(pts, fn) {
    const ds = pts.map(([x, y]) => Math.abs(fn(x) - y)).filter((d) => Number.isFinite(d));
    return ds.length ? Math.max(...ds) : Infinity;
  }

  /* ---------- 预测降到目标温度所需时间 ---------- */
  function timeToTarget(model, target, horizon = 300) {
    const { type, p } = model;
    if (type === 'linear') {
      if (Math.abs(p.a) < 1e-12) return null;
      return (target - p.b) / p.a;
    }
    if (type === 'quad') {
      if (Math.abs(p.a) < 1e-12) {
        if (Math.abs(p.b) < 1e-12) return null;
        return (target - p.c) / p.b;
      }
      const A = p.a, B = p.b, C = p.c - target;
      const disc = B * B - 4 * A * C;
      if (disc < 0) return null;
      const roots = [(-B + Math.sqrt(disc)) / (2 * A), (-B - Math.sqrt(disc)) / (2 * A)];
      const tv = -p.b / (2 * p.a);
      // 取对称轴之后（温度仍在下降的一侧）且为正的根
      const ok = roots.filter((r) => Number.isFinite(r) && r > 0 && r >= tv - 1e-9).sort((a, b) => a - b);
      return ok.length ? ok[0] : null;
    }
    if (type === 'recip') {
      const b = p.b != null ? p.b : p.R;
      const d = target - b;
      if (Math.abs(d) < 1e-9) return null;
      return p.k / d - p.s;
    }
    if (type === 'exp') {
      const d = target - p.R;
      if (d <= 0 || p.A <= 0 || !(p.r > 0) || p.r === 1) return null;
      return Math.log(d / p.A) / Math.log(p.r);
    }
    return null;
  }

  /* ---------- 现实性检验：三重判据的自动化部分 ---------- */
  function diagnostics(model, config, pts) {
    const f = evalModel(model);
    const { type, p } = model;
    const R = config.roomTemp;
    const T0 = config.t0;
    const out = { monotone: true, drop: true, plateau: null, reboundAt: null, f0: f(0), t60: timeToTarget(model, config.target) };

    // 单调性 / 是否回升：在 [0, 60] 分钟上采样
    let prev = f(0);
    for (let x = 0.5; x <= 60; x += 0.5) {
      const v = f(x);
      if (!Number.isFinite(v)) { out.monotone = false; break; }
      if (v > prev + 1e-6) { out.monotone = false; out.reboundAt = x; break; }
      prev = v;
    }
    // 水平渐近线
    if (type === 'exp') out.plateau = p.R;
    else if (type === 'recip') out.plateau = p.b != null ? p.b : p.R;
    else if (type === 'linear') out.plateau = -Infinity;
    else if (type === 'quad') out.plateau = p.a > 0 ? Infinity : -Infinity;

    out.f0ok = Math.abs(out.f0 - T0) < 3;             // 初始温度是否对得上
    out.validAtZero = Number.isFinite(f(0));
    out.plateauOk = out.plateau != null && Math.abs(out.plateau - R) < 5;
    out.withinRange = out.t60 != null && out.t60 > 0 && out.t60 < 120;
    return out;
  }

  /* ---------- 便捷构造 ---------- */
  const build = {
    linear: (pts, opts = {}) => {
      const p = opts.twoPoint ? linearFromTwo(pts, opts.i ?? 0, opts.j ?? 1) : fitLinear(pts);
      return p ? { type: 'linear', p } : null;
    },
    quad: (pts) => {
      const p = fitQuad(pts);
      return p ? { type: 'quad', p } : null;
    },
    recip: (pts, R, s = 1, twoParam = false) => {
      if (twoParam) {
        const p = fitRecip2(pts, s);
        return p ? { type: 'recip', p } : null;
      }
      const p = fitRecip(pts, R, s);
      return p ? { type: 'recip', p } : null;
    },
    exp: (pts, R, method = 'ratio') => {
      const p = method === 'log' ? fitExpLog(pts, R) : fitExpRatio(pts, R);
      return p ? { type: 'exp', p } : null;
    }
  };

  const label = {
    linear: '一次函数', quad: '二次函数', recip: '反比例型', exp: '指数型'
  };
  const formula = {
    linear: (p) => `y = ${fmt(p.a)}x ${p.b >= 0 ? '+' : '−'} ${fmt(Math.abs(p.b))}`,
    quad: (p) => `y = ${fmt(p.a)}x² ${p.b >= 0 ? '+' : '−'} ${fmt(Math.abs(p.b))}x ${p.c >= 0 ? '+' : '−'} ${fmt(Math.abs(p.c))}`,
    recip: (p) => `y = ${fmt(p.k)}/(x + ${fmt(p.s)}) + ${fmt(p.b != null ? p.b : p.R)}`,
    exp: (p) => `y = ${fmt(p.R)} + ${fmt(p.A)}·${fmt(p.r, 4)}^x`
  };
  function fmt(v, d = 4) {
    if (!Number.isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1000 || (a < 0.001 && a > 0)) return v.toExponential(2);
    return String(Number(v.toFixed(d)));
  }

  /* ---------- 四模型总览（学生端的"对比表"、教师端"四图同屏"共用） ---------- */
  function compareAll(pts, config, opts = {}) {
    const R = config.roomTemp;
    const list = [];
    const push = (type, m) => {
      if (!m) return;
      const f = evalModel(m);
      const d = diagnostics(m, config, pts);
      list.push({
        type, name: label[type], model: m, formula: formula[type](m.p),
        mad: mad(pts, f), maxDev: maxDev(pts, f),
        t60: d.t60, diag: d
      });
    };
    push('linear', build.linear(pts, { twoPoint: opts.twoPoint }));
    push('quad', build.quad(pts));
    push('recip', build.recip(pts, R, 1, true));
    push('exp', build.exp(pts, R, opts.expMethod || 'ratio'));
    return list;
  }

  return {
    fitLinear, fitQuad, fitRecip, fitRecip2, fitExpRatio, fitExpLog, linearFromTwo,
    ratioTable, evalModel, mad, maxDev, timeToTarget, diagnostics,
    build, label, formula, compareAll, mean, clamp, fmt
  };
});
