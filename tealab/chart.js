/*!
 * chart.js —— 轻量 SVG 图表（无第三方库、无 CDN）
 * 只做课堂真正需要三种图：散点/拟合曲线、对比条形、雷达。
 */
(function (root) {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /**
   * 坐标系绘图
   * opts: { series, xDomain, yDomain, xLabel, yLabel, width, height, bands, hlines, notes, padding }
   * series item: { pts:[[x,y]], type:'points'|'line'|'area', color, dash, r, label }
   */
  function plot(opts) {
    const W = opts.width || 720, H = opts.height || 380;
    const pad = opts.padding || { l: 52, r: 18, t: 16, b: 40 };
    const xD = opts.xDomain || [0, 10], yD = opts.yDomain || [0, 100];
    const [x0, x1] = xD, [y0, y1] = yD;
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
    const X = (x) => pad.l + ((x - x0) / (x1 - x0)) * iw;
    const Y = (y) => pad.t + ih - ((y - y0) / (y1 - y0)) * ih;

    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.aria || '数据图表')}">`;

    // 背景条带
    (opts.bands || []).forEach((b) => {
      s += `<rect x="${X(b.x0)}" y="${pad.t}" width="${Math.max(0, X(b.x1) - X(b.x0))}" height="${ih}" fill="${b.color || 'rgba(27,107,88,.06)'}"/>`;
      if (b.label) s += `<text x="${X(b.x0) + 6}" y="${pad.t + 14}" font-size="11" fill="${b.textColor || '#7c8b84'}">${esc(b.label)}</text>`;
    });

    // 网格
    const nx = opts.ticksX || 6, ny = opts.ticksY || 5;
    for (let i = 0; i <= nx; i++) {
      const v = x0 + ((x1 - x0) * i) / nx;
      s += `<line class="grid" x1="${X(v)}" y1="${pad.t}" x2="${X(v)}" y2="${pad.t + ih}" vector-effect="non-scaling-stroke"/>`;
      s += `<text x="${X(v)}" y="${pad.t + ih + 18}" text-anchor="middle" class="axis-label">${fmtTick(v)}</text>`;
    }
    for (let i = 0; i <= ny; i++) {
      const v = y0 + ((y1 - y0) * i) / ny;
      s += `<line class="grid" x1="${pad.l}" y1="${Y(v)}" x2="${pad.l + iw}" y2="${Y(v)}" vector-effect="non-scaling-stroke"/>`;
      s += `<text x="${pad.l - 8}" y="${Y(v) + 4}" text-anchor="end" class="axis-label">${fmtTick(v)}</text>`;
    }

    // 轴线
    s += `<line class="axis" x1="${pad.l}" y1="${pad.t + ih}" x2="${pad.l + iw}" y2="${pad.t + ih}" vector-effect="non-scaling-stroke"/>`;
    s += `<line class="axis" x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${pad.t + ih}" vector-effect="non-scaling-stroke"/>`;

    // 水平参考线
    (opts.hlines || []).forEach((h) => {
      s += `<line x1="${pad.l}" y1="${Y(h.y)}" x2="${pad.l + iw}" y2="${Y(h.y)}" stroke="${h.color || '#a8543a'}" stroke-width="1.4" stroke-dasharray="${h.dash || '5 4'}"/>`;
      if (h.label) {
        const tx = h.right ? pad.l + iw - 4 : pad.l + 6;
        s += `<text x="${tx}" y="${Y(h.y) - 6}" text-anchor="${h.right ? 'end' : 'start'}" font-size="11.5" font-weight="600" fill="${h.color || '#a8543a'}">${esc(h.label)}</text>`;
      }
    });

    // 数据系列
    (opts.series || []).forEach((se) => {
      const col = se.color || '#1b6b58';
      if (se.type === 'line' || se.type === 'area') {
        const d = se.pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(2)},${Y(p[1]).toFixed(2)}`).join(' ');
        if (se.type === 'area') {
          const first = se.pts[0], last = se.pts[se.pts.length - 1];
          s += `<path d="${d} L${X(last[0]).toFixed(2)},${Y(y0)} L${X(first[0]).toFixed(2)},${Y(y0)} Z" fill="${col}" opacity=".1"/>`;
        }
        s += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${se.w || 2.4}" stroke-linecap="round" stroke-linejoin="round" ${se.dash ? `stroke-dasharray="${se.dash}"` : ''} opacity="${se.opacity == null ? 1 : se.opacity}"/>`;
      }
      if (se.type === 'points') {
        se.pts.forEach((p, i) => {
          const r = se.r || 5;
          if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return;
          if (p[1] < y0 - 1e-9 || p[1] > y1 + 1e-9) return;
          s += `<circle cx="${X(p[0]).toFixed(2)}" cy="${Y(p[1]).toFixed(2)}" r="${r}" fill="${col}" ${se.stroke === false ? '' : 'stroke="#fff" stroke-width="1.6"'} ${se.cls ? `class="${se.cls}"` : ''}/>`;
        });
      }
    });

    // 标注
    (opts.notes || []).forEach((n) => {
      s += `<text x="${X(n.x)}" y="${Y(n.y)}" text-anchor="${n.anchor || 'middle'}" font-size="11" font-weight="600" fill="${n.color || '#47564f'}">${esc(n.text)}</text>`;
      if (n.vline) s += `<line x1="${X(n.x)}" y1="${pad.t}" x2="${X(n.x)}" y2="${pad.t + ih}" stroke="${n.color || '#c08428'}" stroke-width="1.2" stroke-dasharray="4 4"/>`;
    });

    // 轴标题
    if (opts.xLabel) s += `<text x="${pad.l + iw / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="#7c8b84">${esc(opts.xLabel)}</text>`;
    if (opts.yLabel) s += `<text x="14" y="${pad.t + ih / 2}" text-anchor="middle" font-size="12" fill="#7c8b84" transform="rotate(-90 14 ${pad.t + ih / 2})">${esc(opts.yLabel)}</text>`;
    s += '</svg>';
    return s;
  }

  function fmtTick(v) {
    const a = Math.abs(v);
    if (a >= 1000) return (v / 1000).toFixed(a % 1000 ? 1 : 0) + 'k';
    return String(Number(v.toFixed(1)));
  }

  /** 横向条形（选项分布、偏差排名） */
  function bars(items, opts = {}) {
    const max = opts.max || Math.max(1, ...items.map((i) => i.value || 0));
    const unit = opts.unit || '';
    return `<div class="vbars">${items.map((i) => {
      const pct = max ? (i.value / max) * 100 : 0;
      return `<div class="vbar ${i.cls || ''}">
        <span class="vlabel">${esc(i.label)}</span>
        <span class="vtrack"><i style="width:${pct.toFixed(1)}%;background:${i.color || '#1b6b58'}"></i></span>
        <span class="vval">${i.value == null ? '—' : (opts.dec ? i.value.toFixed(opts.dec) : i.value)}${unit}</span>
      </div>`;
    }).join('')}</div>`;
  }

  /** 三维雷达（量表） */
  function radar(axes, opts = {}) {
    const W = opts.size || 260, R = W / 2 - 46, cx = W / 2, cy = W / 2;
    const max = opts.max || 5, n = axes.length;
    const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    let s = `<svg class="chart" viewBox="0 0 ${W} ${W}">`;
    for (let ring = 1; ring <= max; ring++) {
      const pts = axes.map((_, i) => `${cx + Math.cos(ang(i)) * R * (ring / max)},${cy + Math.sin(ang(i)) * R * (ring / max)}`).join(' ');
      s += `<polygon points="${pts}" fill="none" stroke="#e2dbcd" stroke-width="1"/>`;
    }
    axes.forEach((a, i) => {
      const x = cx + Math.cos(ang(i)) * R, y = cy + Math.sin(ang(i)) * R;
      s += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#e2dbcd"/>`;
      const lx = cx + Math.cos(ang(i)) * (R + 26), ly = cy + Math.sin(ang(i)) * (R + 26);
      s += `<text x="${lx}" y="${ly + 4}" text-anchor="middle" font-size="12" font-weight="600" fill="#47564f">${esc(a.label)}</text>`;
      s += `<text x="${lx}" y="${ly + 18}" text-anchor="middle" font-size="11" fill="#7c8b84">${a.value.toFixed(1)}</text>`;
    });
    const d = axes.map((a, i) => `${cx + Math.cos(ang(i)) * R * (a.value / max)},${cy + Math.sin(ang(i)) * R * (a.value / max)}`).join(' ');
    s += `<polygon points="${d}" fill="rgba(27,107,88,.22)" stroke="#1b6b58" stroke-width="2"/>`;
    axes.forEach((a, i) => {
      s += `<circle cx="${cx + Math.cos(ang(i)) * R * (a.value / max)}" cy="${cy + Math.sin(ang(i)) * R * (a.value / max)}" r="4" fill="#1b6b58"/>`;
    });
    s += '</svg>';
    return s;
  }

  /** 四图同屏：把 n 个模型的曲线并排小图 */
  function miniPlot(opts) {
    return plot({
      ...opts,
      width: opts.width || 260, height: opts.height || 190,
      padding: opts.padding || { l: 34, r: 10, t: 10, b: 26 },
      ticksX: opts.ticksX || 3, ticksY: opts.ticksY || 2
    });
  }

  root.Chart = { plot, bars, radar, miniPlot, esc };
})(typeof globalThis !== 'undefined' ? globalThis : this);
