/* 茶温实验台 · 教师端
   三件事：看得见每个组的每一次判断、比得清四种模型、带得走整份数据。 */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (v, d = 2) => (Number.isFinite(v) ? Number(v.toFixed(d)).toString() : '—');

  const T = { token: null, snap: null, tab: 'overview', demoToggle: true };
  const GROUP_COLORS = ['#1b6b58', '#c08428', '#a8543a', '#35607f', '#6b8f3a', '#8b5fa8', '#b8804a', '#3f8b8b'];

  /* ---------------- 登录 ---------------- */
  async function login() {
    const pin = $('#pinInput').value.trim();
    $('#pinErr').textContent = '';
    try {
      const r = await fetch('/api/t/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin })
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || '登录失败');
      T.token = j.token;
      sessionStorage.setItem('tl.t', T.token);
      $('#loginBg').hidden = true;
      $('#shell').hidden = false;
      start();
    } catch (e) { $('#pinErr').textContent = e.message; }
  }

  /* ---------------- 数据 ---------------- */
  async function pull() {
    try {
      const r = await fetch('/api/t/snapshot?t=' + encodeURIComponent(T.token));
      if (r.status === 401) throw new Error('expired');
      T.snap = await r.json();
      render();
    } catch (e) {
      if (e.message === 'expired') { sessionStorage.removeItem('tl.t'); location.reload(); }
    }
  }

  async function act(action, extra = {}) {
    const r = await fetch('/api/t/act', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ t: T.token, action, ...extra })
    });
    const j = await r.json();
    if (!r.ok) toast(j.error || '操作失败');
    pull();
    return j;
  }

  function toast(msg, ms = 2400) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  /* ---------------- 启动 ---------------- */
  function start() {
    const tabs = [['overview', '总览'], ['items', '逐题透视'], ['data', '数据对比'], ['models', '模型战场'], ['scale', '过程评价'], ['summary', '课堂小结'], ['log', '课堂日志']];
    $('#tabs').innerHTML = tabs.map(([k, n]) => `<button class="ttab ${T.tab === k ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('');
    $$('#tabs .ttab').forEach((b) => b.addEventListener('click', () => { T.tab = b.dataset.tab; render(); }));

    $('#qrBtn').addEventListener('click', showQR);
    $('#approveBtn').addEventListener('click', () => act('approve', { all: true }));
    $('#prevStage').addEventListener('click', () => {
      const floor = T.snap.stage === 0 ? 0 : 1;   // 候场只属于课前，开课后不再退回去
      act('stage', { stage: Math.max(floor, T.snap.stage - 1) });
    });
    $('#nextStage').addEventListener('click', () => act('stage', { stage: Math.min(9, T.snap.stage + 1) }));
    $('#lockBtn').addEventListener('click', () => {
      if (!T.snap) return;
      const on = !T.snap.lockPast;
      act('lock', { on });
      toast(on ? '已锁定讲完的环节：学生只能改当前环节' : '已解锁：学生可以回改之前的答案');
    });
    $('#cfgBtn').addEventListener('click', showConfig);
    $('#closeBtn').addEventListener('click', () => {
      if (confirm('结束课堂？学生的平板会停止提交，已收的数据仍在。')) act('close');
    });

    pull();
    setInterval(pull, 2000);
    setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false }); }, 1000);

    const es = new EventSource('/api/t/live?t=' + encodeURIComponent(T.token));
    es.addEventListener('event', (e) => {
      const d = JSON.parse(e.data);
      if (d.kind === 'join') toast(d.text);
      pull();
    });
  }

  /* ---------------- 二维码 ---------------- */
  function showQR() {
    const url = T.snap.room.url;
    $('#modalHost').innerHTML = `<div class="modal-bg" id="qrModal">
      <div class="modal" style="max-width:460px;text-align:center">
        <h2 style="font-size:22px">扫码进入</h2>
        <p class="small muted" style="margin:6px 0 16px">平板相机扫一扫即可，无需安装任何 App</p>
        <div class="qr-box" style="max-width:300px;margin:0 auto"><canvas id="qrCanvas" width="600" height="600"></canvas></div>
        <p class="mono" style="font-size:15px;margin:14px 0 4px;word-break:break-all">${esc(url)}</p>
        <p class="small muted">房间码 <b style="font-family:var(--mono);font-size:17px;color:var(--jade-d)">${esc(T.snap.room.code)}</b></p>
        <button class="btn" style="margin-top:18px;width:100%" onclick="document.getElementById('qrModal').remove()">知道了</button>
      </div></div>`;
    drawQR($('#qrCanvas'), url);
  }

  function drawQR(canvas, text) {
    const qr = TeaQR.encode(text);
    const quiet = 4, scale = Math.floor(canvas.width / (qr.size + quiet * 2));
    const px = (qr.size + quiet * 2) * scale;
    canvas.width = px; canvas.height = px;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#16241f';
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        if (qr.modules[y][x]) ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
      }
    }
  }

  /* ---------------- 设置 ---------------- */
  function showConfig() {
    const c = T.snap.config;
    $('#modalHost').innerHTML = `<div class="modal-bg" id="cfgModal">
      <div class="modal">
        <h2 style="font-size:22px">课堂参数</h2>
        <p class="small muted" style="margin:6px 0 18px">按今天上午实测的室温填——参数跟着现场走，本身就是"模型是现实的近似"。</p>
        <div class="vstack">
          <label><span class="small muted">班级/课题</span><input class="field" id="c_class" value="${esc(c.className)}"></label>
          <div class="two-col" style="gap:12px">
            <label><span class="small muted">室温 ℃</span><input class="field" id="c_room" inputmode="decimal" value="${c.roomTemp}"></label>
            <label><span class="small muted">初始水温 ℃</span><input class="field" id="c_t0" inputmode="decimal" value="${c.t0}"></label>
            <label><span class="small muted">目标温度 ℃</span><input class="field" id="c_target" inputmode="decimal" value="${c.target}"></label>
            <label><span class="small muted">采样点数</span><input class="field" id="c_points" inputmode="numeric" value="${c.points}"></label>
          </div>
        </div>
        <div class="hstack" style="margin-top:20px">
          <button class="btn ghost" onclick="document.getElementById('cfgModal').remove()">取消</button>
          <div class="spacer"></div>
          <button class="btn" id="cfgSave">保存并下发</button>
        </div>
      </div></div>`;
    $('#cfgSave').addEventListener('click', async () => {
      await act('config', {
        patch: {
          className: $('#c_class').value,
          roomTemp: $('#c_room').value,
          t0: $('#c_t0').value,
          target: $('#c_target').value,
          points: $('#c_points').value
        }
      });
      $('#cfgModal').remove();
      toast('参数已下发到所有平板');
    });
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    const s = T.snap;
    if (!s) return;
    // 教师正在某个输入框里打字时不要重绘，否则光标和未保存的文字会被刷掉
    const ae = document.activeElement;
    if (ae && ae.closest && ae.closest('#view') && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) return;
    $('#roomCode').textContent = s.room.code;
    $('#pendN').textContent = s.pending;
    $('#approveBtn').hidden = s.pending === 0;
    const st = s.stages[s.stage] || s.stages[0];
    $('#stageName').textContent = st.name;
    // 首尾两个环节：按钮到边即停，避免"点了没反应"
    const prv = $('#prevStage'), nxt = $('#nextStage');
    const prevStop = s.stage <= 1;                 // 候场与"情境"之间不再后退
    prv.disabled = prevStop;
    nxt.disabled = s.stage >= 9;
    prv.textContent = prevStop ? '已是第一环节' : '‹ 上一环节';
    nxt.textContent = s.stage >= 9 ? '已到最后环节' : '下一环节 ›';
    prv.style.opacity = prevStop ? .45 : 1;
    nxt.style.opacity = s.stage >= 9 ? .45 : 1;
    const lk = $('#lockBtn');
    lk.textContent = s.lockPast ? '🔒 已锁定' : '🔓 可回改';
    lk.classList.toggle('ghost', !s.lockPast);
    lk.style.background = s.lockPast ? 'var(--amber)' : '';
    lk.style.color = s.lockPast ? '#fff' : '';
    $$('#tabs .ttab').forEach((b) => b.classList.toggle('on', b.dataset.tab === T.tab));
    const fn = { overview, items, data, models, scale, summary, log }[T.tab] || overview;
    $('#view').innerHTML = fn(s);
    bind(T.tab, s);
  }

  /* ============ 总览 ============ */
  function overview(s) {
    const online = s.devices.filter((d) => d.status === 'active' || d.status === 'idle').length;
    const total = s.devices.length;
    const answeredGroups = new Set(s.groups.filter((g) => g.n > 0).map((g) => g.group)).size;
    const st = s.stages[s.stage];

    return `
    <div class="kpis" style="margin-bottom:16px">
      ${kpi(online + '/' + total, '平板在线')}
      ${kpi(s.pending, '待放行', s.pending ? 'var(--amber)' : null)}
      ${kpi(answeredGroups, '已交数据组数')}
      ${kpi(`${s.stage}/9`, '当前环节：' + st.name)}
      ${kpi(s.items.q8 ? s.items.q8.n : 0, '已交量表')}
    </div>

    ${s.pending ? `<div class="note" style="margin-bottom:16px">
      <span>⏳</span><div><b>${s.pending} 台平板在等放行。</b>
      核对组号后点右上角"放行"，或逐台点名字放行。</div></div>` : ''}

    <div class="grid2">
      <div class="card">
        <div class="hstack" style="margin-bottom:14px"><h3 style="font-size:17px">环节推进</h3>
          <div class="spacer"></div><span class="small muted">已完成 / 在线组数</span></div>
        ${s.progress.filter((p) => p.id >= 1 && p.id <= 8).map((p) => `
          <div style="margin-bottom:10px">
            <div class="hstack small" style="justify-content:space-between;margin-bottom:4px">
              <span style="${p.id === s.stage ? 'font-weight:700;color:var(--jade-d)' : ''}">${p.id}. ${esc(p.name)}</span>
              <span class="mono muted">${p.done}/${p.total}</span>
            </div>
            <div class="bar ${p.id === s.stage ? 'amber' : ''}"><i style="width:${p.total ? (p.done / p.total) * 100 : 0}%;${p.id !== s.stage ? 'background:var(--jade)' : ''}"></i></div>
          </div>`).join('')}
      </div>

      <div class="card">
        <div class="hstack" style="margin-bottom:10px"><h3 style="font-size:17px">入班</h3>
          <div class="spacer"></div>
          <button class="btn sm ghost" id="qrBtn2">放大二维码</button></div>
        <div class="hstack" style="gap:20px;align-items:flex-start">
          <div class="qr-box" style="width:170px;flex:0 0 auto"><canvas id="qrCanvas2" width="340" height="340"></canvas></div>
          <div style="flex:1;min-width:0">
            <div class="roomcode" style="font-size:34px">${esc(s.room.code)}</div>
            <div class="small muted" style="margin:4px 0 12px">房间码 · 学生输这个或直接扫码</div>
            <div class="mono small" style="word-break:break-all;color:var(--ink-2)">${esc(s.room.url)}</div>
          </div>
        </div>
        <div class="hr"></div>
        <div class="small muted">待放行名单</div>
        <div id="pendList" style="margin-top:6px">${pendList(s)}</div>
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <div class="hstack" style="margin-bottom:12px"><h3 style="font-size:17px">每组的进度</h3>
        <div class="spacer"></div>
        <span class="legend-line"><i style="background:var(--jade)"></i>完成</span>
        <span class="legend-line"><i style="background:#8fbfa9"></i>进行中</span>
        <span class="legend-line"><i style="background:#f0ece1"></i>未开始</span></div>
      ${matrix(s)}
    </div>

    <div class="card" style="margin-top:16px">
      <h3 style="font-size:17px;margin-bottom:8px">课堂动态</h3>
      <div class="feed">${s.events.slice().reverse().map((e) => `<div><time>${hhmm(e.ts)}</time><span>${esc(e.text)}</span></div>`).join('') || '<div class="muted">还没有动静</div>'}</div>
    </div>`;
  }

  function pendList(s) {
    const p = s.devices.filter((d) => d.status === 'pending');
    if (!p.length) return '<div class="small muted">（无）</div>';
    return p.map((d) => `<div class="hstack" style="justify-content:space-between;padding:5px 0">
      <span><b>${esc(d.group)}</b>${d.nickname ? ' · ' + esc(d.nickname) : ''} <span class="small muted mono">${esc(d.ip)}</span></span>
      <button class="btn sm ghost" data-approve="${d.id}">放行</button></div>`).join('') +
      `<button class="btn sm" style="width:100%;margin-top:8px" data-approve="all">全部放行</button>`;
  }

  function matrix(s) {
    const stages = s.stages.filter((x) => x.id >= 1 && x.id <= 8);
    const devs = s.devices.filter((d) => d.status !== 'kicked');
    if (!devs.length) return '<div class="small muted">还没有平板进入</div>';
    const head = `<div class="matrix" style="grid-template-columns:72px repeat(${stages.length},1fr)">` +
      `<div></div>${stages.map((x) => `<div class="small muted" style="text-align:center;font-size:11px">${x.id}</div>`).join('')}</div>`;
    const rows = devs.map((d) => {
      const cells = stages.map((x) => {
        const done = cellDone(s, d, x.id);
        return `<div class="mx-cell ${done === 2 ? 'done' : done === 1 ? 'part' : ''}" title="${esc(d.group)} · ${esc(x.name)}">${done === 2 ? '✓' : ''}</div>`;
      }).join('');
      return `<div class="matrix" style="grid-template-columns:72px repeat(${stages.length},1fr);margin-bottom:4px">
        <div class="small" style="font-weight:600">${esc(d.group)}</div>${cells}</div>`;
    }).join('');
    return head + rows;
  }

  function cellDone(s, d, stageId) {
    const it = s.items;
    const has = (q) => it[q] && it[q].byDevice && it[q].byDevice[d.id];
    if (stageId === 1) return has('q1a') && has('q1b') ? 2 : has('q1a') || has('q1b') ? 1 : 0;
    if (stageId === 2) { const n = ['q2a', 'q2b', 'q2c'].filter(has).length; return n === 3 ? 2 : n ? 1 : 0; }
    if (stageId === 3) {
      const g = s.groups.find((x) => x.id === d.id);
      const n = g ? g.n : 0;
      return n >= s.config.points ? 2 : n > 0 ? 1 : 0;
    }
    if (stageId === 4) return has('q4model') ? 2 : 0;
    if (stageId === 5) return has('q5') ? 2 : 0;
    if (stageId === 6) return has('q6') ? 2 : 0;
    if (stageId === 7) return has('q7') ? 2 : 0;
    if (stageId === 8) return has('q8') ? 2 : 0;
    return 0;
  }

  /* ============ 逐题透视 ============ */
  const ITEM_META = [
    { qid: 'q1a', name: 'Q1-1 哪些量在变', opts: { temp: '水温', time: '时间', room: '室温', cup: '杯子容积', leaf: '茶叶质量' }, correct: ['temp', 'time'] },
    { qid: 'q1b', name: 'Q1-2 影响因素', opts: { room: '室温', volume: '茶水量', cup: '杯体材质', t0: '初始水温', wind: '开窗通风', sugar: '加糖' }, correct: ['room', 'volume', 'cup', 't0'] },
    { qid: 'q2a', name: 'Q2-1 变化趋势', opts: { decrease: '一直下降', updown: '先降后升', flat: '基本不变', osc: '振荡' }, correct: ['decrease'] },
    { qid: 'q2b', name: 'Q2-2 下降快慢', opts: { const: '匀速', fastslow: '先快后慢', slowfast: '先慢后快' }, correct: ['fastslow'] },
    { qid: 'q2c', name: 'Q2-3 最终温度', opts: { zero: '降到 0℃', room: '停室温附近', below: '低于室温', never: '说不准' }, correct: ['room'] },
    { qid: 'q4basis', name: 'Q4-2 选模依据', opts: { mono: '单调递减', slowslow: '先快后慢', asymptote: '室温为渐近线', allpts: '穿过每一点', sym: '图象对称' }, correct: ['mono', 'slowslow', 'asymptote'] }
  ];

  function items(s) {
    return `<div class="grid2">
      <div class="card">
        <h3 style="font-size:17px;margin-bottom:4px">客观题：正确率与干扰项</h3>
        <p class="small muted" style="margin:0 0 14px">绿条=正确选项；红条=学生的错误选择。哪条红得最厉害，哪里就要讲。</p>
        ${ITEM_META.map((m) => {
      const it = s.items[m.qid];
      if (!it || !it.n) return `<div style="padding:12px 0;border-bottom:1px dashed var(--line)">
            <b class="small">${m.name}</b><div class="small muted">还没有人作答</div></div>`;
      const rate = Math.round((it.correct / it.n) * 100);
      const bars = Object.entries(it.options).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({
        label: m.opts[k] || k, value: v,
        color: m.correct.includes(k) ? 'var(--jade)' : 'var(--clay)',
        cls: ''
      }));
      return `<div style="padding:14px 0;border-bottom:1px dashed var(--line)">
          <div class="hstack" style="margin-bottom:8px">
            <b class="small">${m.name}</b><div class="spacer"></div>
            <span class="mono" style="font-size:19px;font-weight:700;color:${rate >= 70 ? 'var(--ok)' : rate >= 40 ? 'var(--amber)' : 'var(--bad)'}">${rate}%</span>
            <span class="small muted">${it.correct}/${it.n}</span>
          </div>
          ${Chart.bars(bars)}
          ${it.avgMs ? `<div class="small muted" style="margin-top:6px">平均用时 ${(it.avgMs / 1000).toFixed(1)} 秒</div>` : ''}
        </div>`;
    }).join('')}
      </div>

      <div class="card">
        <h3 style="font-size:17px;margin-bottom:4px">开放题：学生原话</h3>
        <p class="small muted" style="margin:0 0 14px">原文不改，课上可以直接投出来追问。</p>
        <div class="eyebrow" style="margin-top:10px">Q1-3 打算怎样研究温度与时间的关系</div>
        ${s.texts.q1c.length ? s.texts.q1c.map((t) => `<div class="textline"><b>${esc(t.group)}</b>${esc(t.text)}</div>`).join('') : '<div class="small muted" style="padding:8px 0">（还没有）</div>'}
        <div class="eyebrow" style="margin-top:16px">Q4-3 选模理由</div>
        ${s.texts.q4why.length ? s.texts.q4why.map((t) => `<div class="textline"><b>${esc(t.group)}</b>${esc(t.text)}</div>`).join('') : '<div class="small muted" style="padding:8px 0">（还没有）</div>'}
        <div class="eyebrow" style="margin-top:16px">Q7 误差归因</div>
        ${s.q7 && s.q7.length ? s.q7.map((t) => `<div class="textline">
          <b>${esc(t.group)} · 预测 ${t.minutes == null || t.minutes <= 0 ? '<span style="color:var(--clay)">无解</span>' : fmt(t.minutes, 1) + ' min'}${t.modelT60 != null ? `（模型 ${t.modelT60 <= 0 ? '无解' : fmt(t.modelT60, 1) + ' min'}）` : ''}</b>
          <div class="pill-row" style="margin-bottom:4px">
            ${(t.reasons || []).map((r) => `<span class="pill amber">${esc(REASON[r] || r)}</span>`).join('') || '<span class="pill">未选原因</span>'}
          </div>
          ${t.text ? esc(t.text) : ''}
        </div>`).join('') : '<div class="small muted" style="padding:8px 0">（还没有）</div>'}
      </div>
    </div>`;
  }

  /* ============ 数据对比 ============ */
  function data(s) {
    const cfg = s.config;
    const series = s.groups.filter((g) => g.n > 0).map((g, i) => ({
      type: 'points', pts: g.points.map((p) => [p.t, p.T]), color: GROUP_COLORS[i % 8], r: 5
    }));
    if (s.median.some((v) => v != null)) {
      series.push({ type: 'line', pts: s.median.map((v, i) => [i * cfg.interval, v]).filter((p) => p[1] != null), color: '#16241f', w: 2, dash: '6 4' });
    }
    const xMax = Math.max(4, (cfg.points - 1) * cfg.interval);
    const chart = s.groups.some((g) => g.n > 0) ? Chart.plot({
      series, xDomain: [0, xMax], yDomain: [10, 90],
      xLabel: '时间 / min', yLabel: '温度 / ℃', height: 380, width: 1100, ticksX: Math.max(4, cfg.points - 1), ticksY: 4,
      hlines: [{ y: cfg.roomTemp, color: '#c08428', label: '室温 ' + cfg.roomTemp + '℃', dash: '5 4', right: true },
      { y: cfg.target, color: '#a8543a', label: '目标 ' + cfg.target + '℃', dash: '5 4' }]
    }) : emptyChart();

    const rows = s.groups.length ? s.groups.map((g, i) => {
      const out = g.meanDev != null && g.meanDev > 2.5;
      return `<tr class="${out ? 'out' : ''}">
        <td><span class="legend-line"><i style="background:${GROUP_COLORS[i % 8]}"></i>${esc(g.group)}</span></td>
        ${Array.from({ length: cfg.points }, (_, k) => `<td class="num">${g.points[k] ? fmt(g.points[k].T, 1) : '—'}</td>`).join('')}
        <td class="num">${g.meanDev == null ? '—' : fmt(g.meanDev)}</td>
        <td>${g.nonMonotone ? `<span class="tag clay">${g.nonMonotone} 处回升</span>` : '<span class="tag jade">单调</span>'}</td>
      </tr>`;
    }).join('') : '';

    const outliers = s.groups.filter((g) => (g.meanDev != null && g.meanDev > 2.5) || g.nonMonotone > 0);

    return `
    <div class="card">
      <div class="hstack" style="margin-bottom:6px">
        <h3 style="font-size:17px">各组数据叠在一起</h3><div class="spacer"></div>
        <span class="small muted">虚线 = 全组中位数</span>
      </div>
      <div class="legend" style="margin:2px 0 8px">
        ${s.groups.map((g, i) => `<span><i style="background:${GROUP_COLORS[i % 8]}"></i>${esc(g.group)}</span>`).join('')}
        <span><i style="background:#16241f"></i>中位数</span>
      </div>
      ${chart}
      ${outliers.length ? `<div class="note clay" style="margin-top:12px"><span>⚠</span><div>
        <b>${outliers.map((g) => esc(g.group)).join('、')}</b> 的数据与其他组偏离较大${outliers.some((g) => g.nonMonotone) ? '，或有温度回升' : ''}。
        这正是课上最该问的一句：<b>是读数出了问题，还是真的发生了别的散热过程？</b>
        不建议直接删掉，留着它，学生才有机会谈数据诚信。</div></div>` : ''}
    </div>

    <div class="card" style="margin-top:16px;overflow-x:auto">
      <h3 style="font-size:17px;margin-bottom:10px">原始数据表</h3>
      ${s.groups.length ? `<table class="data">
        <thead><tr><th>组</th>${Array.from({ length: cfg.points }, (_, k) => `<th>${(k * cfg.interval).toFixed(0)} min</th>`).join('')}<th>与中位数平均偏差</th><th>单调性</th></tr></thead>
        <tbody>${rows}</tbody></table>` : '<div class="small muted">还没有组提交数据</div>'}
    </div>`;
  }

  /* ============ 模型战场 ============ */
  function models(s) {
    const cfg = s.config;
    const pts = classPoints(s);
    const cmps = pts ? Models.compareAll(pts, cfg) : [];

    const four = cmps.length ? `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px">
      ${cmps.map((c) => {
      const f = Models.evalModel(c.model);
      const curve = [];
      for (let x = 0; x <= 30; x += 0.2) { const y = f(x); if (Number.isFinite(y) && y > 0 && y < 140) curve.push([x, y]); }
      const bad = [];
      if (!c.diag.monotone) bad.push(`对称轴后回升 · ${fmt(c.diag.reboundAt, 0)}min`);
      if (c.diag.plateau === -Infinity || c.diag.plateau === Infinity) bad.push('无水平渐近线');
      if (c.t60 == null || c.t60 < 0) bad.push('外推无解');
      return `<div class="tile">
          <div class="hstack"><b>${c.name}</b><div class="spacer"></div>
            <span class="mono" style="font-weight:700;color:${c.mad < 0.5 ? 'var(--ok)' : c.mad < 1.2 ? 'var(--amber)' : 'var(--bad)'}">${fmt(c.mad)}℃</span></div>
          ${Chart.miniPlot({
        series: [{ type: 'points', pts: pts, color: '#1b6b58', r: 3.2 }, { type: 'line', pts: curve, color: '#c08428', w: 2 }],
        xDomain: [0, 12], yDomain: [0, 100], ticksY: 2,
        hlines: [{ y: cfg.roomTemp, color: '#35607f', dash: '3 3' }],
        width: 260, height: 170
      })}
          <div class="small mono" style="margin:4px 0;font-size:11px;color:var(--ink-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.formula)}</div>
          <div class="pill-row">${bad.length ? bad.map((b) => `<span class="pill clay" style="font-size:10.5px;padding:2px 7px">${esc(b)}</span>`).join('') : '<span class="pill jade" style="font-size:10.5px;padding:2px 7px">三条判据都过</span>'}</div>
        </div>`;
    }).join('')}</div>` : '<div class="small muted">还没有数据可以拟合</div>';

    const subs = s.models.slice().sort((a, b) => (a.mad || 99) - (b.mad || 99));
    const pickDist = {};
    Object.entries(s.items.q4model ? s.items.q4model.options : {}).forEach(([k, v]) => (pickDist[k] = v));

    return `
    <div class="card">
      <div class="hstack" style="margin-bottom:4px">
        <h3 style="font-size:17px">四图同屏</h3><div class="spacer"></div>
        <span class="small muted">同一组数据（${T.demo || !pts ? '示例' : '全组中位数'}）拟合四种模型</span>
      </div>
      <p class="small muted" style="margin:0 0 14px">
        让全班一起看：<b>偏差最小的曲线，往往带着最荒唐的尾巴。</b>
      </p>
      ${four}
    </div>

    <div class="grid2" style="margin-top:16px">
      <div class="card">
        <div class="hstack" style="margin-bottom:10px"><h3 style="font-size:17px">各组交上来的模型</h3>
          <div class="spacer"></div><span class="small muted">各组用自己组的数据拟合</span></div>
        ${subs.length ? `<table class="data">
          <thead><tr><th>组</th><th>模型</th><th>平均偏差</th><th>预测到 ${cfg.target}℃</th></tr></thead>
          <tbody>${subs.map((m) => `<tr>
            <td><b>${esc(m.group)}</b></td>
            <td>${esc((Models.label || {})[m.model] || m.name || m.model)}<div class="small muted mono" style="font-size:11px">${esc(m.formula || '')}</div></td>
            <td class="num" style="color:${m.mad < 0.5 ? 'var(--ok)' : m.mad < 1.2 ? 'var(--amber)' : 'var(--bad)'}">${m.mad == null ? '—' : fmt(m.mad)}℃</td>
            <td class="num">${m.t60 == null || m.t60 < 0 ? '无解' : fmt(m.t60, 1) + ' min'}</td>
          </tr>`).join('')}</tbody></table>` : '<div class="small muted">还没有组采用模型</div>'}
      </div>

      <div class="card">
        <h3 style="font-size:17px;margin-bottom:10px">选模分布</h3>
        ${Object.keys(pickDist).length ? Chart.bars(Object.entries(pickDist).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({
      label: { linear: '一次函数', quad: '二次函数', recip: '反比例型', exp: '指数型' }[k] || k,
      value: v, color: k === 'quad' ? 'var(--clay)' : k === 'exp' ? 'var(--jade)' : 'var(--amber)'
    })), { unit: ' 组' }) : '<div class="small muted">还没有组选模</div>'}
        <div class="hr"></div>
        <h3 style="font-size:15px;margin-bottom:8px">试错轨迹（改过几次参数）</h3>
        ${s.attemptsByGroup.length ? Chart.bars(s.attemptsByGroup.map((g) => ({
      label: g.group, value: g.n,
      color: 'var(--blue)'
    })), { unit: ' 次' }) : '<div class="small muted">还没有调整记录</div>'}
        <p class="small muted" style="margin-top:10px">改得多不等于学得好，但"改了又改"的组，值得请他们说说为什么。</p>
      </div>
    </div>`;
  }

  /* ============ 过程评价 ============ */
  function scale(s) {
    const sc = s.scales;
    if (!sc.length) return `<div class="card"><h3 style="font-size:17px">还没有组提交</h3><p class="small muted">推进到"过程评价"环节后，这里会实时长出来。</p></div>`;
    const avg = (k) => Models.mean(sc.map((x) => x[k] || 0));
    const axes = [{ label: '会思考', value: avg('think') }, { label: '会合作', value: avg('coop') }, { label: '会表达', value: avg('express') }];
    return `<div class="grid2">
      <div class="card">
        <h3 style="font-size:17px;margin-bottom:8px">班级三维画像</h3>
        <div style="max-width:320px;margin:0 auto">${Chart.radar(axes, { max: 5, size: 300 })}</div>
        <div class="kpis" style="margin-top:12px">
          ${axes.map((a) => `<div class="tile"><div class="n">${a.value.toFixed(2)}</div><div class="l">${a.label}</div></div>`).join('')}
        </div>
      </div>
      <div class="card">
        <h3 style="font-size:17px;margin-bottom:10px">各组自评</h3>
        <table class="data"><thead><tr><th>组</th><th>会思考</th><th>会合作</th><th>会表达</th><th>一句话</th></tr></thead>
        <tbody>${sc.map((x) => `<tr>
          <td><b>${esc(x.group)}</b></td>
          <td class="num">${x.think || '—'}</td><td class="num">${x.coop || '—'}</td><td class="num">${x.express || '—'}</td>
          <td class="small">${esc(x.note || '')}</td></tr>`).join('')}</tbody></table>
      </div>
    </div>`;
  }

  /* ============ 课堂小结（逐组） ============ */
  const MODEL_NAME = { linear: '一次函数', quad: '二次函数', recip: '反比例型', exp: '指数型' };

  function modelVerdicts(m, cfg) {
    if (!m || !m.params || !m.model) return [];
    const rep = [];
    let d;
    try { d = Models.diagnostics({ type: m.model, p: m.params }, cfg, []); } catch (e) { return []; }
    if (!d.monotone) rep.push(`对称轴后回升·${fmt(d.reboundAt, 0)}min`);
    if (d.plateau === -Infinity || d.plateau === Infinity) rep.push('无水平渐近线');
    else if (d.plateau != null && Math.abs(d.plateau - cfg.roomTemp) > 5) rep.push('渐近线不在室温');
    if (d.t60 == null || d.t60 <= 0) rep.push('外推无解');
    return rep;
  }

  /** 该组有哪些组（含没交数据的） */
  function groupList(s) {
    const set = new Set();
    s.devices.filter((d) => d.status !== 'kicked').forEach((d) => set.add(d.group));
    return [...set].sort((a, b) => {
      const n = (x) => parseInt(String(x).replace(/\D/g, ''), 10) || 0;
      return n(a) - n(b);
    });
  }

  /**
   * 依据"这一组自己的数据与模型"生成一段评语。
   * 全部是规则拼装：没有联网、没有让模型自由发挥，教师可以逐句改。
   */
  function autoNote(group, s) {
    const cfg = s.config;
    const g = s.groups.find((x) => x.group === group);
    const m = s.models.find((x) => x.group === group);
    const sc = s.scales.find((x) => x.group === group);
    const q7 = (s.q7 || []).find((x) => x.group === group);
    const gdev = s.devices.find((d) => d.group === group);
    const q6 = gdev && s.items.q6 && s.items.q6.byDevice ? s.items.q6.byDevice[gdev.id] : null;
    const q6v = q6 && q6.value ? q6.value : null;
    const cfgRoom = cfg.roomTemp;
    const pts = (g && g.points) || [];
    const lastT = pts.length ? pts[pts.length - 1].T : null;

    const ranked = s.models.filter((x) => x.mad != null).sort((a, b) => a.mad - b.mad);
    const pos = m ? ranked.findIndex((x) => x.group === group) + 1 : 0;
    const best = ranked[0];

    /* ---------- 没交数据 ---------- */
    if (!g || !g.n || !pts.length) {
      return `你们组今天没来得及把读数传到平板上。不要紧，这不影响你们参与后面的讨论，但建模的起点是数据。\n`
        + `课后：一杯热水，每分钟记一次温度，记六次（顺便记下今天的室温）。下节课我们从你们这杯茶开始。`;
    }

    /* ---------- 有数据、没定模型 ---------- */
    if (!m) {
      return `你们组录了 ${pts.length} 个点，散点的样子已经出来了，只是模型还没定下来。`
        + `这不算落后——"选哪个、凭什么"本来就是这节课最难的一步。\n`
        + `课后：挑一个你觉得最像的函数，把曲线和这 ${pts.length} 个点摆在同一张图上，算一算平均偏差。下节课从你这里开始讲。`;
    }

    const d = (() => { try { return Models.diagnostics({ type: m.model, p: m.params }, cfg, []); } catch (e) { return null; } })();
    const tv = m.model === 'quad' && m.params && m.params.a ? -m.params.b / (2 * m.params.a) : null;
    const L = [];

    /* ---------- 第一段：你们做了什么 ---------- */
    let head = `你们组用${MODEL_NAME[m.model] || m.model}拟合了 ${pts.length} 个点，平均偏差 ${fmt(m.mad)}℃`;
    if (pos === 1 && ranked.length > 1) head += `，是全班最小的`;
    else if (pos > 1) head += `，在全班排第 ${pos}`;
    head += '。';
    L.push(head);

    /* ---------- 第二段：这条曲线的强与弱 ---------- */
    const body = [];
    if (m.model === 'quad') {
      body.push(`偏差是小，可这条抛物线的对称轴在 ${fmt(tv, 0)} 分钟——过了那里，温度要回升。`);
      body.push(`"数据内的华丽，不等于数据外的可靠"，这句话今天是你们组用一条曲线换来的。`);
    } else if (m.model === 'linear') {
      body.push(`直线只用两个数就串起了这些点，干净利落。`);
      if (d && (d.plateau === -Infinity || d.plateau === Infinity)) {
        body.push(`可它没有水平渐近线：照它算下去，茶迟早凉到 0℃ 以下。而你测到的最后一点是 ${fmt(lastT, 1)}℃——谁更可信？`);
      }
    } else if (m.model === 'recip') {
      const plateau = d && d.plateau != null && Number.isFinite(d.plateau) ? d.plateau : null;
      if (plateau != null) {
        body.push(`它把"先快后慢"的形状画出来了，可 x = 0 处没有定义（实测第一杯就是 ${cfg.t0}℃），x 越大越贴近 ${fmt(plateau, 1)}℃，离室温 ${cfg.roomTemp}℃ 还差 ${fmt(Math.abs(plateau - cfg.roomTemp), 1)}℃。`);
      } else {
        body.push(`它能画出"先快后慢"，却照顾不到"最后停在室温"这件事。`);
      }
      body.push(`形状像，不等于衰减的"快慢机制"对——这大概是它拟合不上的原因。`);
    } else {
      if (pos === 1) {
        body.push(`它同时满足三条：单调下降、渐近线落在室温 ${cfg.roomTemp}℃、外推也算得出时间。偏差最小还经得起追问，这是很难得的组合。`);
      } else if (best && best.group !== group) {
        body.push(`偏差 ${fmt(m.mad)}℃ 不是最小（${best.group}的${MODEL_NAME[best.model] || best.model}只有 ${fmt(best.mad)}℃），可你选它要的不是数字好看，而是它能回答"茶最后会停在几度"。`);
        if (m.t60 > 0) body.push(`用你的模型，${fmt(m.t60, 1)} 分钟后到 ${cfg.target}℃——这个预测下节课可以拿去验证。`);
      } else {
        body.push(`渐近线落在室温、外推算得出时间，这两条让它比单纯的"偏差小"更耐问。`);
      }
    }
    L.push(body.join(''));

    /* ---------- 第三段：数据侧的一句（只在有问题时说） ---------- */
    const extra = [];
    if (g.nonMonotone > 0) {
      extra.push(`另外，你们的数据里有 ${g.nonMonotone} 处回升——是读数出了岔子，还是真发生了别的散热过程？别急着改，留着它更有意思。`);
    } else if (g.meanDev != null && g.meanDev > 2.5) {
      extra.push(`你们的数据整体比全班中位数偏了 ${fmt(g.meanDev)}℃，值得复测一次：同一天同一壶茶，不该差这么多。`);
    }
    if (q6v && q6v.verdict === 'doubt') extra.push(`检验环节你们自己写了"存疑"，这份怀疑是对的。`);
    else if (q6v && q6v.verdict === 'cond') extra.push(`你们写"有条件地用"——那就有条件到哪里，正是课后要想清的。`);
    if (q7 && (q7.reasons || []).includes('model')) extra.push(`你把误差归给了模型本身，而不是"测错了"，这一步比算对数字值钱。`);
    if (sc && (sc.think || 0) - (sc.express || 0) >= 1) {
      const odd = (parseInt(String(group).replace(/\D/g, ''), 10) || 0) % 2 === 1;
      extra.push(odd
        ? `自评里"会思考"${sc.think}、"会表达"${sc.express}——想明白是一半，讲清楚是另一半。`
        : `自评里"会思考"给了 ${sc.think}，"会表达"只有 ${sc.express}——差的那一分，多半卡在"怎么让别组听懂"上。`);
    }
    if (extra.length) L.push(extra.slice(0, 2).join(''));

    /* ---------- 第四段：课后一题 ---------- */
    const ask = {
      quad: `把你们的二次函数限制在 0 到 ${fmt(tv, 0)} 分钟这一段，它还能预测 20 分钟后的水温吗？如果不能，缺的到底是什么？`,
      linear: `用你们那条直线的斜率算一算，茶什么时候凉到 30℃？把答案和"茶不会低于室温"摆在一起看，矛盾出在哪？`,
      recip: `把相邻的"有效温差之比"（水温减去室温）算成一行数。它们是常数吗？如果一路变大，说明衰减不是反比例的。`,
      exp: `把 r 换成室温 ${cfg.roomTemp - 10}℃ 的一组数据重算一次，r 会变大还是变小？为什么它和室温有关？`
    }[m.model] || '';
    const sumAsk = m.model === 'quad' ? ask : `${ask}${m.model === 'exp' && m.t60 > 0 ? `另外，${fmt(m.t60, 1)} 分钟这个答案，下一次做实验时能验证吗？` : ''}`;
    L.push(`课后：${sumAsk}`);

    return L.filter(Boolean).join('\n');
  }

  function noteCard(group, s) {
    const g = s.groups.find((x) => x.group === group);
    const m = s.models.find((x) => x.group === group);
    const note = (s.notes || {})[group] || {};
    const text = note.text || autoNote(group, s);
    const tag = m
      ? `<span class="tag jade">${esc(MODEL_NAME[m.model] || m.model)}</span><span class="mono small">${fmt(m.mad)}℃</span>`
      : (g && g.n ? '<span class="tag amber">未定模型</span>' : '<span class="tag gray">未交数据</span>');
    return `<div class="note-card">
      <div class="nc-head">
        <b style="font-size:15px">${esc(group)}</b>${tag}
        <div class="spacer"></div>
        <span class="nc-state ${note.pushed ? 'on' : ''}">${note.pushed ? '已发送' : '未发送'}</span>
      </div>
      <textarea class="field nc-text" data-group="${esc(group)}" rows="7">${esc(text)}</textarea>
      <div class="hstack" style="margin-top:8px">
        <button class="btn sm ghost" data-gen="${esc(group)}">重新生成</button>
        <span class="small muted" style="margin-left:4px">发送时自动附上该组交的全部数据</span>
        <div class="spacer"></div>
        <button class="btn sm ${note.pushed ? 'ghost' : ''}" data-send="${esc(group)}">${note.pushed ? '再发一次' : '发送给这一组'}</button>
      </div>
    </div>`;
  }

  function summary(s) {
    const groups = groupList(s);
    const notes = s.notes || {};
    const sent = Object.values(notes).filter((n) => n.pushed).length;
    return `
    <div class="card">
      <div class="hstack" style="margin-bottom:6px">
        <h3 style="font-size:17px">给每个组的话</h3><div class="spacer"></div>
        <span class="small muted">已发送 ${sent} / ${groups.length} 组</span>
      </div>
      <p class="small muted" style="margin:0 0 14px">
        每一份都从<b>该组自己的数据与模型</b>写起：他偏差排第几、曲线哪里站不住、误差归到哪里，最后留一道只有他答得上的题。
        文字可以直接改——你是最后的把关人。
      </p>
      <div class="hstack">
        <button class="btn sm" id="genAll">一键生成全组评语</button>
        <button class="btn sm ghost" id="saveAll">只保存</button>
        <button class="btn sm ghost" id="pushAll">全部发送</button>
        <button class="btn sm ghost" id="hideAll">全部撤回</button>
        <div class="spacer"></div>
        <a class="btn sm ghost" href="/api/t/export?t=${encodeURIComponent(T.token)}&fmt=summary">导出小结（Markdown）</a>
      </div>
    </div>

    ${groups.length ? `<div class="notes-grid" style="margin-top:14px">${groups.map((g) => noteCard(g, s)).join('')}</div>`
        : '<div class="card" style="margin-top:14px"><div class="small muted">还没有平板进入课堂</div></div>'}

    <details class="card" style="margin-top:16px">
      <summary style="cursor:pointer;font-size:15px;font-weight:600">全班层面的点评角度（口语收尾时用）</summary>
      <div style="margin-top:10px">${hints(s).length ? `<ol style="margin:0;padding-left:20px;line-height:1.85">${hints(s).map((h) => `<li style="margin-bottom:6px">${esc(h)}</li>`).join('')}</ol>` : '<div class="small muted">数据还不够</div>'}</div>
    </details>`;
  }

  /** 全班层面的线索（收进 details，不占主视线） */
  function hints(s) {
    const out = [];
    const cfg = s.config;
    const picks = (s.items.q4model && s.items.q4model.options) || {};
    const total = Object.values(picks).reduce((a, b) => a + b, 0);
    if (total) {
      const sorted = Object.entries(picks).sort((a, b) => b[1] - a[1]);
      if (sorted.length > 1) out.push(`选模是分歧的：${sorted.map(([k, v]) => `${MODEL_NAME[k] || k} ${v} 组`).join('、')}。分歧多半落在"要不要一条水平渐近线"上。`);
      else out.push(`全班都选了${MODEL_NAME[sorted[0][0]] || sorted[0][0]}。正好反过来问：另外三个，你们凭什么排除？`);
    }
    const ms = s.models.filter((x) => x.mad != null).sort((a, b) => a.mad - b.mad);
    if (ms.length) {
      const best = ms[0];
      const v = modelVerdicts(best, cfg);
      if (v.length) out.push(`偏差最小的是 ${best.group}（${fmt(best.mad)}℃），但它带着"${v.join('、')}"——让数据自己说。`);
      const t60s = s.models.filter((x) => x.t60 > 0).map((x) => x.t60);
      if (t60s.length) {
        const lo = Math.min(...t60s), hi = Math.max(...t60s);
        if (hi - lo > 1.5) out.push(`各组预测相差 ${fmt(hi - lo, 1)} 分钟。同一杯茶，为什么答案不一样？`);
      }
    }
    const odd = s.groups.filter((x) => (x.meanDev != null && x.meanDev > 2.5) || x.nonMonotone > 0);
    if (odd.length) out.push(`${odd.map((x) => x.group).join('、')} 的数据偏离较大。不删，正好谈一次数据诚信。`);
    return out;
  }

  /* ============ 日志 ============ */
  function log(s) {
    return `<div class="card">
      <div class="hstack" style="margin-bottom:12px">
        <h3 style="font-size:17px">课堂日志</h3><div class="spacer"></div>
        <a class="btn sm ghost" href="/api/t/export?t=${encodeURIComponent(T.token)}&fmt=csv">导出 CSV</a>
        <a class="btn sm ghost" href="/api/t/export?t=${encodeURIComponent(T.token)}&fmt=json">导出 JSON</a>
        <button class="btn sm clay" id="resetBtn">清空本次作答</button>
      </div>
      <div class="feed" style="max-height:520px">${s.events.slice().reverse().map((e) => `<div><time>${hhmmss(e.ts)}</time><span>${esc(e.text)}</span></div>`).join('')}</div>
      <p class="small muted" style="margin-top:14px">
        数据同时追加保存在本机 <span class="mono">tea-lab/data/</span> 目录，下课后整份带走即可。
      </p>
    </div>`;
  }

  /* ---------------- 绑定 ---------------- */
  function bind(tab, s) {
    if ($('#qrCanvas2')) drawQR($('#qrCanvas2'), s.room.url);
    if ($('#qrBtn2')) $('#qrBtn2').addEventListener('click', showQR);
    $$('[data-approve]').forEach((b) => b.addEventListener('click', () => {
      const v = b.dataset.approve;
      act('approve', v === 'all' ? { all: true } : { deviceId: v });
    }));
    if (tab === 'summary') {
      const boxes = () => Array.from(document.querySelectorAll('.nc-text'));
      const grow = (el) => { el.style.height = 'auto'; el.style.height = Math.max(120, el.scrollHeight + 4) + 'px'; };
      boxes().forEach((el) => {
        grow(el);
        el.addEventListener('input', () => grow(el));
      });
      const collect = () => boxes().map((t) => ({ group: t.dataset.group, text: t.value.trim() }));

      const genAll = $('#genAll');
      if (genAll) {
        genAll.addEventListener('click', () => {
          if (Object.keys(s.notes || {}).length && !confirm('会覆盖已有评语（含你改过的），确定重新生成？')) return;
          boxes().forEach((t) => { t.value = autoNote(t.dataset.group, s); t.style.height = 'auto'; t.style.height = Math.max(120, t.scrollHeight + 4) + 'px'; });
          toast('已按各组的数据与模型生成，改完再发');
        });
        $('#saveAll').addEventListener('click', async () => {
          await act('note_edit', { notes: collect() });
          toast('已保存（未发送）');
        });
        $('#pushAll').addEventListener('click', async () => {
          await act('note_edit', { notes: collect() });
          await act('note_all', { push: true });
          toast('已发送到各组平板');
        });
        $('#hideAll').addEventListener('click', async () => {
          await act('note_all', { push: false });
          toast('已撤回全部小结');
        });
      }

      $$('[data-gen]').forEach((b) => b.addEventListener('click', () => {
        const gname = b.dataset.gen;
        const ta = document.querySelector(`.nc-text[data-group="${gname}"]`);
        if (ta) { ta.value = autoNote(gname, s); ta.style.height = 'auto'; ta.style.height = Math.max(120, ta.scrollHeight + 4) + 'px'; ta.focus(); }
      }));

      $$('[data-send]').forEach((b) => b.addEventListener('click', async () => {
        const gname = b.dataset.send;
        const ta = document.querySelector(`.nc-text[data-group="${gname}"]`);
        const text = ta ? ta.value.trim() : '';
        if (!text) return toast('先写点东西再发');
        await act('note', { group: gname, text, push: true });
        toast(`${gname} 收到了自己的小结`);
      }));
    }

    if ($('#resetBtn')) $('#resetBtn').addEventListener('click', () => {
      if (confirm('清空本次所有作答与数据？建议先导出。')) act('reset', { what: 'answers' });
    });
    if (tab === 'models' && $('#demoToggle')) { /* 预留 */ }
  }

  /* ---------------- 工具 ---------------- */
  function classPoints(s) {
    const cfg = s.config;
    const med = s.median;
    if (med && med.some((v) => v != null)) {
      return med.map((v, i) => [i * cfg.interval, v]).filter((p) => p[1] != null);
    }
    // 课前试用：给出论文里的实测数据
    const demo = cfg.roomTemp >= 20
      ? [[0, 85.0], [1, 80.4], [2, 76.4], [3, 73.5], [4, 70.5], [5, 68.0]]
      : [[0, 85.0], [1, 81.2], [2, 77.8], [3, 74.9], [4, 72.1], [5, 69.7]];
    T.demo = true;
    return demo;
  }

  function emptyChart() {
    return Chart.plot({
      series: [], xDomain: [0, 6], yDomain: [10, 95], height: 380, width: 1100,
      xLabel: '时间 / min', yLabel: '温度 / ℃',
      notes: [{ x: 3, y: 55, text: '等待各组录入数据…', color: '#7c8b84' }]
    });
  }

  const kpi = (n, l, color) => `<div class="kpi"><div class="n" ${color ? `style="color:${color}"` : ''}>${esc(n)}</div><div class="l">${esc(l)}</div></div>`;
  const REASON = {
    room: '室温取值', cup: '杯体吸热', evap: '蒸发散热', measure: '读数误差',
    few: '样本太少', model: '模型形式', stir: '搅拌/位置'
  };
  const hhmm = (ts) => { const d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const hhmmss = (ts) => { const d = new Date(ts); return hhmm(ts) + ':' + String(d.getSeconds()).padStart(2, '0'); };

  /* ---------------- 引导 ---------------- */
  document.addEventListener('DOMContentLoaded', () => {
    const saved = sessionStorage.getItem('tl.t');
    if (saved) {
      T.token = saved;
      $('#loginBg').hidden = true;
      $('#shell').hidden = false;
      start();
      return;
    }
    $('#pinInput').focus();
    $('#pinBtn').addEventListener('click', login);
    $('#pinInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
  });
})();
