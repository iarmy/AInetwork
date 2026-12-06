/* 茶温实验台 · 学生端逻辑
   设计原则：一屏一题、底部一个按钮、每步都有"看得见的反馈"。 */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (v, d = 2) => (Number.isFinite(v) ? Number(v.toFixed(d)).toString() : '—');

  const LS = { token: 'tealab.token', group: 'tealab.group', nick: 'tealab.nick', view: 'tealab.view' };

  const S = {
    token: null, status: 'pending', group: '', nickname: '',
    config: { roomTemp: 25, t0: 85, target: 60, interval: 1, points: 6 },
    stage: 0, stages: [], answers: {}, points: [], peers: [], modelPicks: {},
    note: null, lockPast: false
  };

  let view = 1;              // 当前显示的环节
  let online = true;
  let pending = [];          // 离线补交队列
  let grpPick = null;
  let sse = null;
  let lastPointCount = 0;

  /* ---------------------------------------------------------------- */
  /* 通讯                                                              */
  /* ---------------------------------------------------------------- */
  async function api(path, body) {
    const opt = body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    };
    const r = await fetch(path, opt);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || '网络异常'), { status: r.status, data: j });
    return j;
  }

  function toast(msg, ms = 2200) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  function setOnline(v) {
    online = v;
    const dot = $('#liveDot');
    if (dot) dot.classList.toggle('off', !v);
    const tag = $('#syncTag');
    if (tag) tag.innerHTML = v ? '<span class="muted small">已连接</span>' : '<span class="small" style="color:var(--clay)">离线 · 数据已暂存</span>';
  }

  /* 提交：在线直接发，离线进队列 */
  async function submit(qid, value, ms = 0) {
    const payload = { token: S.token, qid, value, stage: S.stage, ms, clientTs: Date.now() };
    try {
      const res = await api('/api/answer', payload);
      setOnline(true);
      flushQueue();
      return res;
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw e;
      pending.push({ t: 'answer', ...payload });
      saveQueue();
      setOnline(false);
      return { queued: true };
    }
  }

  function saveQueue() {
    try { localStorage.setItem('tealab.queue', JSON.stringify(pending)); } catch (e) { /* 存不下就算了 */ }
  }
  function flushQueue() {
    if (!pending.length) return;
    const q = pending.slice();
    pending = [];
    localStorage.removeItem('tealab.queue');
    q.forEach((item) => {
      api('/api/' + (item.t === 'points' ? 'points' : 'answer'), item).catch(() => { });
    });
    toast('离线时的记录已补交');
  }

  /* ---------------------------------------------------------------- */
  /* 启动                                                              */
  /* ---------------------------------------------------------------- */
  function boot() {
    const code = new URLSearchParams(location.search).get('r') || '';
    if (code) $('#roomInput').value = code.replace(/\D/g, '').slice(0, 6);

    const grid = $('#grpGrid');
    grid.innerHTML = Array.from({ length: 8 }, (_, i) => `<button data-g="${i + 1}">第${i + 1}组</button>`).join('');
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      $$('#grpGrid button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      grpPick = '第' + b.dataset.g + '组';
    });

    $('#joinBtn').addEventListener('click', join);
    $('#roomInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
    $('#cancelJoin').addEventListener('click', () => {
      localStorage.removeItem(LS.token);
      $('#pending').hidden = true;
      $('#gate').hidden = false;
    });

    const saved = localStorage.getItem(LS.token);
    if (saved) {
      S.token = saved;
      S.group = localStorage.getItem(LS.group) || '';
      S.nickname = localStorage.getItem(LS.nick) || '';
      // 平板切后台、刷新页面后必须重新接上实时通道，否则教师推进环节/投屏小结都收不到
      connectSSE();
      loadMe(true);
      pollMe();
    }
  }

  async function join() {
    const roomCode = $('#roomInput').value.replace(/\D/g, '');
    const nickname = $('#nickInput').value.trim();
    const err = $('#joinErr');
    err.textContent = '';
    if (roomCode.length !== 6) return (err.textContent = '请填写大屏上的 6 位房间码');
    if (!grpPick) return (err.textContent = '请先选一个组号');
    $('#joinBtn').disabled = true;
    try {
      const r = await api('/api/join', { roomCode, group: grpPick, nickname });
      S.token = r.token;
      S.group = grpPick;
      S.nickname = nickname;
      localStorage.setItem(LS.token, r.token);
      localStorage.setItem(LS.group, grpPick);
      localStorage.setItem(LS.nick, nickname);
      $('#gate').hidden = true;
      showPending();
      connectSSE();
      pollMe();
    } catch (e) {
      err.textContent = e.message;
    } finally {
      $('#joinBtn').disabled = false;
    }
  }

  function showPending() {
    $('#pending').hidden = false;
    $('#pendGroup').textContent = S.group + (S.nickname ? ' · ' + S.nickname : '');
  }

  async function loadMe(quiet) {
    try {
      const j = await api('/api/me?token=' + encodeURIComponent(S.token));
      setOnline(true);
      applyState(j);
    } catch (e) {
      if (!quiet) console.warn(e);
      if (e.status === 401) {
        localStorage.removeItem(LS.token);
        location.reload();
      } else setOnline(false);
    }
  }

  function applyState(j) {
    S.status = j.status;
    S.group = j.group || S.group;
    S.config = j.config || S.config;
    S.stage = j.stage ?? 0;
    S.stages = j.stages || [];
    S.answers = j.answers || {};
    S.points = j.points || [];
    S.peers = j.peers || [];
    S.modelPicks = j.modelPicks || {};
    S.note = j.note || null;
    S.lockPast = !!j.lockPast;

    if (S.status === 'kicked') {
      localStorage.removeItem(LS.token);
      alert('你已被老师移出课堂，请重新扫码进入。');
      location.reload();
      return;
    }
    if (S.status === 'pending') {
      $('#pending').hidden = false;
      return;
    }
    if (S.status === 'active' || S.status === 'idle') {
      $('#pending').hidden = true;
      $('#gate').hidden = true;
      $('#app').hidden = false;
      $('#dock').hidden = false;
      if (!S._init) {
        S._init = true;
        const saved = Number(localStorage.getItem(LS.view));
        view = saved && saved <= S.stage ? saved : firstUndone();
      }
      if (view > S.stage && S.stage >= 1 && !(view === 9 && S.note)) view = S.stage;
      if (view < 1) view = 1;
      render();
    }
  }

  /** 第一个没完成的环节：中途才扫码进来的组，也能从该去的地方开始 */
  function firstUndone() {
    if (S.note) return 9;                 // 已经收到小结，默认就停在小结页
    const cap = Math.max(1, S.stage);
    for (let i = 1; i <= cap; i++) if (!stageDone(i)) return i;
    return cap;
  }

  let pollTimer = null;
  function pollMe() {
    if (pollTimer) return;
    pollTimer = setInterval(() => loadMe(true), 20000);
  }

  function connectSSE() {
    if (sse) sse.close();
    if (!S.token) return;
    sse = new EventSource('/api/live?token=' + encodeURIComponent(S.token));
    sse.addEventListener('hello', (e) => {
      const d = JSON.parse(e.data);
      setOnline(true);
      S.status = d.status;
      if (S.status === 'active') loadMe();
    });
    sse.addEventListener('approved', () => { toast('老师已放行，可以开始啦'); loadMe(); });
    sse.addEventListener('stage', (e) => {
      const d = JSON.parse(e.data);
      S.stage = d.stage;
      if (d.stage >= 1) {
        if (view < d.stage) {
          view = d.stage;
          toast('进入新环节：' + (S.stages[d.stage] || {}).name, 2600);
        } else if (view > d.stage && !(view === 9 && S.note)) {
          view = d.stage;                 // 老师退回上一环节，学生页也要跟着退（小结页除外）
        }
      } else {
        view = 1;
      }
      render();
    });
    sse.addEventListener('config', (e) => {
      S.config = JSON.parse(e.data).config;
      render();
    });
    sse.addEventListener('peer', () => { /* 轻量提示 */ });
    sse.addEventListener('closed', () => toast('课堂已结束，感谢参与', 4000));
    sse.addEventListener('note', (e) => {
      const d = JSON.parse(e.data);
      if (d.group !== S.group) return;             // 只认自己组那一条
      const had = !!S.note;
      S.note = d.note;
      if (S.note && !had) {
        view = 9;                                  // 第一次收到，翻到小结页
        toast('老师给你们组写了一段话', 3200);
      }
      render();
    });
    sse.addEventListener('kicked', () => { localStorage.clear(); location.reload(); });
    sse.onerror = () => setOnline(false);
  }

  /* ---------------------------------------------------------------- */
  /* 渲染                                                              */
  /* ---------------------------------------------------------------- */
  function render() {
    $('#grpTag').textContent = S.group || ('第' + '?' + '组');
    localStorage.setItem(LS.view, String(view));
    renderSteps();
    const main = $('#main');
    const html = ({
      1: stage1, 2: stage2, 3: stage3, 4: stage4,
      5: stage5, 6: stage6, 7: stage7, 8: stage8, 9: stage9
    }[view] || stage1)();
    main.innerHTML = `<div class="qwrap">${html}</div>`;
    bindStage(view);
    renderDock();
  }

  function renderSteps() {
    $('#steps').innerHTML = S.stages.filter((s) => s.id >= 1).map((s) => {
      const done = stageDone(s.id);
      const openable = s.id <= S.stage || (s.id === 9 && !!S.note);
      const cls = view === s.id ? 'now' : done ? 'done' : openable ? '' : 'lock';
      const locked = S.lockPast && s.id < S.stage;
      const open = s.id <= S.stage || (s.id === 9 && !!S.note);
      return `<button class="step ${cls}" data-step="${s.id}" ${open ? '' : 'disabled'}>
        <b>${s.id}</b>${esc(s.short || s.name)}${locked ? ' 🔒' : done && view !== s.id ? ' ✓' : ''}</button>`;
    }).join('');
    $$('#steps .step').forEach((b) => b.addEventListener('click', () => {
      const id = Number(b.dataset.step);
      const ok = id >= 1 && (id <= S.stage || (id === 9 && !!S.note));
      if (ok) { view = id; S._init = true; render(); window.scrollTo({ top: 0 }); }
    }));
  }

  function stageDone(id) {
    const has = (q) => !!S.answers[q];
    if (id === 1) return has('q1a') && has('q1b');
    if (id === 2) return has('q2a') && has('q2b') && has('q2c');
    if (id === 3) return S.points.length >= S.config.points;
    if (id === 4) return has('q4model');
    if (id === 5) return has('q5');
    if (id === 6) return has('q6');
    if (id === 7) return has('q7');
    if (id === 8) return has('q8');
    if (id === 9) return !!S.note;
    return false;
  }

  const hasData = () => S.points.length >= 3 || currentPoints().length >= 3;

  /* ---------- 底部按钮 ---------- */
  function renderDock() {
    const btn = $('#dockBtn'), note = $('#dockNote');
    if (S.lockPast && view < S.stage) {
      btn.disabled = true;
      btn.textContent = '该环节已锁定';
      note.innerHTML = '老师锁定了已讲环节，这一页只读，不能再改；你交过的内容还在大屏上。';
      btn.onclick = () => { };
      return;
    }
    const cfg = S.config;
    const A = S.answers;
    const set = (label, noteText, disabled, action) => {
      btn.textContent = label;
      btn.disabled = !!disabled;
      note.innerHTML = noteText;
      btn.onclick = action;
    };

    if (view === 1) {
      const ok = D1.temp.length && D1.factors.length;
      set(stageDone(1) ? '重新提交' : '提交', `${S.group} · 读懂情境再动手`, !ok, () => doSubmit1());
    } else if (view === 2) {
      set('继续', '三问逐题作答，答完即判', false, () => { if (S.stage >= 3) { view = 3; render(); window.scrollTo({ top: 0 }); } else toast('等老师推进到下一环节'); });
    } else if (view === 3) {
      const typed = currentPoints().length;
      const submitted = S.points.length >= cfg.points;
      if (dataDirty()) {
        set(`提交修改 ${typed}/${cfg.points}`, '改过了，提交后大屏才会更新', typed < 3, () => doSubmit3());
      } else if (submitted) {
        set('数据已提交 ✓', '六个点已经在大屏上了；要改就改上面的数字', true, () => { });
      } else {
        set(`提交 ${typed}/${cfg.points} 个点`, '每录一个点，右边图上就长出一个点', typed < 3, () => doSubmit3());
      }
    } else if (view === 4) {
      set('提交选模', '选完可以改，理由越具体越好', !D4.model, () => doSubmit4());
    } else if (view === 5) {
      if (!hasData()) set('去录数据', '先把实验数据补上，再来建模', false, () => { view = 3; render(); window.scrollTo({ top: 0 }); });
      else set('采用这个模型', '正下方"四个模型摆一起"是给你比较的', false, () => doSubmit5());
    } else if (view === 6) {
      if (!myModel()) set('回到上一步', '先在模型工坊里采用一个模型', false, () => { view = 5; render(); window.scrollTo({ top: 0 }); });
      else set('提交检验', '三条判据都要过一遍', !D6.verdict, () => doSubmit6());
    } else if (view === 7) {
      set('提交预测', '写清"你觉得差了多久、为什么"', false, () => doSubmit7());
    } else if (view === 8) {
      set('完成，交给老师', '评价不是打分，是让自己看清学会了什么', false, () => doSubmit8());
    } else if (view === 9) {
      set('回去看看我的曲线', '小结会一直在这里，随时能翻回来', false, () => { view = 5; render(); window.scrollTo({ top: 0 }); });
    }
  }


  /* ---------- 小结里的"数据清单"：把我们组交给服务端的每一条都摊开 ---------- */
  const QNAME = {
    q1a: 'Q1-1 哪些量在变', q1b: 'Q1-2 影响因素', q1c: 'Q1-3 研究方案',
    q2a: 'Q2-1 变化趋势', q2b: 'Q2-2 下降快慢', q2c: 'Q2-3 最终温度',
    q4model: 'Q4-1 选的模型', q4basis: 'Q4-2 选模依据', q4why: 'Q4-3 选模理由',
    q5: 'Q5 参数与偏差', q6: 'Q6 检验结论', q7: 'Q7 外推与归因', q8: 'Q8 过程评价'
  };
  const ANSWER_LABEL = {
    q1a: { temp: '水温', time: '放置时间', room: '室温', cup: '杯子容积', leaf: '茶叶质量' },
    q1b: { room: '室温高低', volume: '茶水量', cup: '杯体材质与厚薄', t0: '刚泡好的水温', wind: '开窗通风', sugar: '加不加糖' },
    q2a: { decrease: '一直下降', updown: '先降后升', flat: '基本不变', osc: '上下振荡' },
    q2b: { const: '匀速下降', fastslow: '先快后慢', slowfast: '先慢后快' },
    q2c: { zero: '一直降到 0℃', room: '停在室温附近', below: '比室温还低', never: '说不准' },
    q4model: { linear: '一次函数', quad: '二次函数', recip: '反比例型', exp: '指数型' },
    q4basis: { mono: '单调递减', slowslow: '先快后慢', asymptote: '室温为渐近线', allpts: '穿过每一个点', sym: '图象左右对称' }
  };
  const REASON_LABEL = {
    room: '室温取值', cup: '杯体吸热', evap: '蒸发散热', measure: '读数误差',
    few: '样本太少', model: '模型形式', stir: '搅拌或位置'
  };
  const VERDICT_LABEL = { use: '可以用，能预测', cond: '有条件地用', doubt: '存疑，还需改' };

  function fmtAnswer(qid, v) {
    if (v == null) return '—';
    if (Array.isArray(v)) return v.map((k) => (ANSWER_LABEL[qid] || {})[k] || k).join('、') || '（未选）';
    if (qid === 'q5') {
      const bits = [v.name, v.formula].filter(Boolean).join(' ');
      const tail = v.mad != null ? `（平均偏差 ${fmt(v.mad)}℃${v.t60 > 0 ? `，预测 ${fmt(v.t60, 1)} 分钟` : ''}）` : '';
      return bits + tail;
    }
    if (qid === 'q6') return (VERDICT_LABEL[v.verdict] || '—') + (v.note ? `：${v.note}` : '');
    if (qid === 'q7') {
      const m = v.minutes == null || v.minutes <= 0 ? '无解' : `${fmt(v.minutes, 1)} 分钟`;
      const rs = (v.reasons || []).map((r) => REASON_LABEL[r] || r).join('、');
      return `预测 ${m}${rs ? `；归因：${rs}` : ''}${v.text ? `；${v.text}` : ''}`;
    }
    if (qid === 'q8') return `会思考 ${v.think || '—'} · 会合作 ${v.coop || '—'} · 会表达 ${v.express || '—'}${v.note ? `；${v.note}` : ''}`;
    return (ANSWER_LABEL[qid] || {})[v] || String(v);
  }

  const hhmmss = (ts) => {
    const d = new Date(ts);
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  };

  function dataList(note) {
    const data = note && note.data;
    if (!data) return '';
    const rows = (data.answers || []).map((a) => `<tr>
      <td class="dn">${esc(QNAME[a.qid] || a.qid)}</td>
      <td class="dv">${esc(fmtAnswer(a.qid, a.value))}</td>
      <td class="dt">${hhmmss(a.ts)}</td>
    </tr>`).join('');
    const pts = data.points || [];
    const ptRow = pts.length ? `<tr>
      <td class="dn">Q3 实验数据（${pts.length} 点）</td>
      <td class="dv">${pts.map((p) => `${p.t}′ ${esc(p.T)}℃`).join('　')}</td>
      <td class="dt">—</td>
    </tr>` : '';
    const n = (data.answers || []).length + (pts.length ? 1 : 0);
    if (!n) return '';
    return `<details class="sum-data">
      <summary>你们组交给系统的全部数据 · ${n} 条</summary>
      <table>${rows}${ptRow}</table>
      <p class="sd-foot">这就是这节课你们交给系统的东西，一条不多、一条不少。课后可以照它复盘。</p>
    </details>`;
  }

  /* ---------------------------------------------------------------- */
  /* 环节 9：课堂小结（老师写给本组的话，每组不同）                    */
  /* ---------------------------------------------------------------- */
  function stage9() {
    const note = S.note;
    const q5 = S.answers.q5 && S.answers.q5.value;
    const picks = S.modelPicks || {};
    const total = Object.values(picks).reduce((a, b) => a + b, 0);
    const dist = Object.entries(picks).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({
      label: (MODELS[k] || {}).name || k, value: v,
      color: k === 'exp' ? '#1b6b58' : k === 'quad' ? '#a8543a' : '#c08428'
    }));

    if (!note) {
      return `<div class="qcard" style="text-align:center;padding:36px 24px">
        <div style="font-size:32px;margin-bottom:8px">✉️</div>
        <h2 style="font-size:20px">老师正在写给你们组的话</h2>
        <p class="small muted" style="margin:8px 0 0">发下来会出现在这一页，不用退出。</p>
      </div>
      ${q5 ? `<div class="qcard"><div class="eyebrow">你们组交出的答案</div>
        <div class="sum-model" style="margin-top:6px">${esc(q5.name || '')}</div>
        <div class="sum-formula">${esc(q5.formula || '')}</div>
        <div class="sum-stats">
          <div><b>${fmt(q5.mad)}</b><span>平均偏差 ℃</span></div>
          <div><b>${q5.t60 == null || q5.t60 <= 0 ? '无解' : fmt(q5.t60, 1)}</b><span>预测到 ${S.config.target}℃ / 分钟</span></div>
        </div></div>` : ''}`;
    }

    return `
    <div class="qcard">
      <div class="sec-label">课堂小结 · ${esc(S.group)}</div>
      <div class="sum-words">${esc(note.text).replace(/\n/g, '<br>')}</div>
      <p class="small muted" style="margin:12px 0 0">${note.at ? '发于 ' + hhmmss(note.at) : ''}</p>
    </div>

    ${q5 ? `<div class="qcard">
      <div class="eyebrow">你们组交出的答案</div>
      <div class="sum-model" style="margin-top:6px">${esc(q5.name || '')}</div>
      <div class="sum-formula">${esc(q5.formula || '')}</div>
      <div class="sum-stats">
        <div><b>${fmt(q5.mad)}</b><span>平均偏差 ℃</span></div>
        <div><b>${q5.t60 == null || q5.t60 <= 0 ? '无解' : fmt(q5.t60, 1)}</b><span>预测到 ${S.config.target}℃ / 分钟</span></div>
      </div>
    </div>` : ''}

    ${total ? `<div class="qcard">
      <div class="eyebrow">全班 ${total} 个组的选择</div>
      <div style="margin-top:10px">${Chart.bars(dist, { unit: ' 组' })}</div>
    </div>` : ''}

    ${dataList(note)}

    <p class="sum-foot" style="text-align:center;margin:18px 0 0">数据只在本教室，课后即清空 · 茶温实验台</p>`;
  }

  /* ---------------------------------------------------------------- */
  /* 环节 1：情境与问题                                                */
  /* ---------------------------------------------------------------- */
  const D1 = { temp: [], factors: [], plan: '' };

  function stage1() {
    const c = S.config;
    const a = S.answers;
    if (a.q1a && !a.q1a._restored) { D1.temp = Array.isArray(a.q1a.value) ? a.q1a.value.slice() : []; a.q1a._restored = 1; }
    if (a.q1b && !a.q1b._restored) { D1.factors = Array.isArray(a.q1b.value) ? a.q1b.value.slice() : []; a.q1b._restored = 1; }
    if (a.q1c && !a.q1c._restored) { D1.plan = String(a.q1c.value || ''); a.q1c._restored = 1; }

    const opts1 = [['temp', '水温'], ['time', '放置时间'], ['room', '室温'], ['cup', '杯子容积'], ['leaf', '茶叶质量']];
    const opts2 = [['room', '室温高低'], ['volume', '茶水量'], ['cup', '杯体材质与厚薄'], ['t0', '刚泡好的水温'], ['wind', '有没有开窗通风'], ['sugar', '加不加糖']];

    return `
    <div class="qcard">
      <div class="sec-label">情境</div>
      <h2 style="font-size:21px;line-height:1.5">刚泡好的一杯茶，等多久才好喝？</h2>
      <div class="scene">
        <div><b>${c.t0}℃</b><span>刚泡好</span></div>
        <div><b>${c.target}℃</b><span>口感最佳</span></div>
        <div><b>${c.roomTemp}℃</b><span>今天室温</span></div>
      </div>
      <p class="small muted" style="margin:12px 0 20px">用 ${c.t0}℃ 的水泡绿茶，降到 ${c.target}℃ 时饮用口感最佳。在室温 ${c.roomTemp}℃ 下，大约要放多久？</p>

      <div class="q-head"><span class="idx">Q1-1</span><span class="q-title">这个问题里，哪些量在变？</span></div>
      <p class="q-sub">可多选</p>
      <div class="pill-row" id="pickTemp">
        ${opts1.map(([k, v]) => `<button class="chip ${D1.temp.includes(k) ? 'on' : ''}" data-v="${k}">${v}</button>`).join('')}
      </div>

      <div class="q-head" style="margin-top:26px"><span class="idx">Q1-2</span><span class="q-title">哪些因素会影响茶凉得快慢？</span></div>
      <p class="q-sub">可多选——选你认为真正会影响降温速度的</p>
      <div class="pill-row" id="pickFactor">
        ${opts2.map(([k, v]) => `<button class="chip ${D1.factors.includes(k) ? 'on' : ''}" data-v="${k}">${v}</button>`).join('')}
      </div>

      <div class="q-head" style="margin-top:26px"><span class="idx">Q1-3</span><span class="q-title">你打算怎样研究"温度随时间的变化"？</span></div>
      <p class="q-sub">一句话就够，比如你要测什么、隔多久测一次</p>
      <textarea class="field" id="planInput" maxlength="120" placeholder="我会……">${esc(D1.plan)}</textarea>
      ${fbHTML(a.q1a)}
    </div>`;
  }

  function bindStage1() {
    const tem = $('#pickTemp'), fac = $('#pickFactor');
    tem.addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      b.classList.toggle('on'); toggle(D1.temp, b.dataset.v);
      renderDock();
    });
    fac.addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      b.classList.toggle('on'); toggle(D1.factors, b.dataset.v);
      renderDock();
    });
    $('#planInput').addEventListener('input', (e) => { D1.plan = e.target.value; });
  }

  function toggle(arr, v) {
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1); else arr.push(v);
  }

  async function doSubmit1() {
    try {
      await submit('q1a', D1.temp);
      await submit('q1b', D1.factors);
      if (D1.plan.trim()) await submit('q1c', D1.plan.trim());
      toast('已提交，全班的答案正在汇总');
      await loadMe(true);
      if (S.stage >= 2) { view = 2; render(); }
    } catch (e) { toast(e.message); }
  }

  /* ---------------------------------------------------------------- */
  /* 环节 2：三连问                                                    */
  /* ---------------------------------------------------------------- */
  const Q2 = [
    { qid: 'q2a', title: '温度随时间怎么变？', opts: [['decrease', '一直下降'], ['updown', '先降后升'], ['flat', '基本不变'], ['osc', '上下振荡']], why: '热水放在室温里，只会一路凉下去。' },
    { qid: 'q2b', title: '下降的速度一样快吗？', opts: [['const', '匀速下降'], ['fastslow', '先快后慢'], ['slowfast', '先慢后快']], why: '水越热，和周围温差越大，散热越快；越接近室温，凉得越慢。' },
    { qid: 'q2c', title: '最后会降到多少？', opts: [['zero', '一直降到 0℃'], ['room', `停在室温 ${S.config.roomTemp}℃ 附近`], ['below', '比室温还低'], ['never', '说不准']], why: '室温是"下限"：温差为零时就不再散热了，这条水平线就是模型的渐近线。' }
  ];

  function stage2() {
    return `<div class="qcard">
      <div class="sec-label">特征归纳</div>
      <h2 style="font-size:21px">看这三问，把散点的"性格"说清楚</h2>
      <p class="small muted" style="margin:6px 0 4px">三问的答案，就是我们后面挑模型的标尺。</p>
      ${Q2.map((q, i) => {
        const a = S.answers[q.qid];
        const picked = a ? a.value : null;
        const correct = correctOf(q.qid);
        return `<div style="margin-top:24px">
          <div class="q-head"><span class="idx">Q2-${i + 1}</span><span class="q-title">${q.title}</span></div>
          ${q.opts.map(([k, v], oi) => {
          let cls = '', mark = '';
          if (a) { cls = k === correct ? 'right' : (picked === k ? 'wrong' : ''); }
          else if (picked === k) cls = 'on';
          if (a && k === correct) mark = '<span class="mark ok">✓</span>';
          else if (a && picked === k) mark = '<span class="mark no">✗</span>';
          return `<button class="opt ${cls}" data-q="${q.qid}" data-v="${k}"><span class="k">${'ABCD'[oi]}</span><span class="olabel">${v}</span>${mark}</button>`;
        }).join('')}
          ${a ? `<div class="fb ${a.grade && a.grade.correct ? 'ok' : 'no'}">${a.grade && a.grade.correct ? '✓ 对了。' : '✗ 再想想：' }${q.why}</div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
  }
  const correctOf = (qid) => ({ q2a: 'decrease', q2b: 'fastslow', q2c: 'room' }[qid]);

  function bindStage2() {
    $$('#main .opt').forEach((b) => b.addEventListener('click', async () => {
      const qid = b.dataset.q, v = b.dataset.v;
      if (S.answers[qid]) return;                    // 已判分的不再改
      try {
        await submit(qid, v);
        await loadMe(true);
      } catch (e) { toast(e.message); }
    }));
  }

  /* ---------------------------------------------------------------- */
  /* 环节 3：数据录入                                                  */
  /* ---------------------------------------------------------------- */
  let DT = [];      // 当前表里的值

  function stage3() {
    const c = S.config;
    if (!DT.length) {
      DT = Array.from({ length: c.points }, (_, i) => {
        const p = S.points.find((q) => Math.abs(q.t - i * c.interval) < 1e-6);
        return p ? p.T : '';
      });
    }
    const rows = DT.map((v, i) => `
      <tr>
        <td class="tcell">${(i * c.interval).toFixed(0)} min</td>
        <td><input class="tin ${v !== '' ? 'filled' : ''}" data-i="${i}" inputmode="decimal" value="${v === '' ? '' : v}" placeholder="—"></td>
      </tr>`).join('');

    return `
    <div class="qcard">
      <div class="sec-label">实验数据</div>
      <h2 style="font-size:21px">把你们组测到的水温录进来</h2>
      <p class="small muted" style="margin:6px 0 14px">
        每隔 ${c.interval} 分钟读一次温度，共 ${c.points} 次。录一个，右边就长出一个点。
      </p>
      <div class="two-col">
        <div>
          <table class="dtable">
            <thead><tr><th>时间</th><th>水温 ℃</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          <div class="hstack" style="margin-top:10px">
            <button class="btn ghost sm" id="clearData">清空重录</button>
            <span class="small muted" id="dataHint">${S.points.length ? '已提交 ' + S.points.length + ' 个点' : '还没提交'}</span>
          </div>
        </div>
        <div>
          <div id="miniChart"></div>
          <div class="legend" style="margin-top:6px">
            <span><i style="background:#1b6b58"></i>我们组</span>
            <span><i style="background:#c9d6d0"></i>其他组</span>
          </div>
        </div>
      </div>
      <div id="warnBox" style="margin-top:12px"></div>
    </div>`;
  }

  function bindStage3() {
    $$('#main .tin').forEach((inp) => inp.addEventListener('input', (e) => {
      const i = Number(inp.dataset.i);
      const raw = e.target.value.replace(/[^\d.]/g, '');
      e.target.value = raw;
      DT[i] = raw === '' ? '' : Number(raw);
      e.target.classList.toggle('filled', raw !== '');
      drawMini();
      checkMono();
      renderDock();
    }));
    $('#clearData').addEventListener('click', () => {
      DT = DT.map(() => '');
      render();
    });
    drawMini();
    checkMono();
  }

  /** 输入框里的数，是否和已提交到大屏上的不一致 */
  function dataDirty() {
    const c = S.config;
    if (!S.points.length) return false;   // 一次都没提交过，谈不上"修改"
    for (let i = 0; i < c.points; i++) {
      const t = i * c.interval;
      const old = S.points.find((p) => Math.abs(p.t - t) < 1e-6);
      const raw = DT[i];
      const now = Number.isFinite(Number(raw)) && Number(raw) > 0 && Number(raw) < 120 ? Number(raw) : null;
      const before = old && Number.isFinite(old.T) ? old.T : null;
      if (now === null && before === null) continue;
      if (now === null || before === null) return true;
      if (Math.abs(now - before) > 1e-6) return true;
    }
    return false;
  }

  function currentPoints() {
    const c = S.config;
    return DT.map((v, i) => ({ t: i * c.interval, T: Number(v) }))
      .filter((p) => Number.isFinite(p.T) && p.T > 0 && p.T < 120);
  }

  function drawMini() {
    const c = S.config;
    const el = $('#miniChart');
    if (!el) return;
    const mine = currentPoints();
    const peerPts = S.peers.flatMap((p) => p.points.map(([x, y]) => [x, y]));
    el.innerHTML = Chart.plot({
      series: [
        { type: 'points', pts: peerPts, color: '#c9d6d0', r: 3, stroke: false },
        { type: 'points', pts: mine.map((p) => [p.t, p.T]), color: '#1b6b58', r: 5.5 }
      ],
      xDomain: [0, Math.max(4, (c.points - 1) * c.interval)],
      yDomain: [10, 90],
      xLabel: '时间 / min', yLabel: '温度 / ℃',
      height: 240, width: 420, ticksX: Math.max(4, c.points - 1), ticksY: 4,
      hlines: [{ y: c.roomTemp, color: '#c08428', label: '室温 ' + c.roomTemp + '℃', dash: '5 4' }]
    });
    const cs = el.querySelectorAll('circle');
    if (mine.length > lastPointCount && cs.length) cs[cs.length - 1].classList.add('pop');
    lastPointCount = mine.length;
  }

  function checkMono() {
    const box = $('#warnBox');
    if (!box) return;
    const pts = currentPoints();
    const bad = [];
    for (let i = 1; i < pts.length; i++) if (pts[i].T > pts[i - 1].T + 0.05) bad.push(i);
    if (!bad.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="note"><span>⚠</span><div>第 ${bad.map((i) => i + 1).join('、')} 个读数比前一个高，水温在室温环境里一般不会回升。<br>
      <b>要么读数记错了，要么温度计碰到了杯壁。</b>请全组核对一次——真实数据比"好看的数据"更重要。</div></div>`;
  }

  async function doSubmit3() {
    const pts = currentPoints();
    if (pts.length < 3) return toast('至少录 3 个点才能提交');
    try {
      await api('/api/points', { token: S.token, points: pts });
      setOnline(true);
      S.points = pts;
      toast('数据已上传，全班正在同步');
      await loadMe(true);
      if (S.stage >= 4) { view = 4; render(); window.scrollTo({ top: 0 }); }
    } catch (e) {
      pending.push({ t: 'points', points: pts, token: S.token });
      saveQueue();
      setOnline(false);
      toast('网络断了，数据已存好，恢复后自动补交');
    }
  }

  /* ---------------------------------------------------------------- */
  /* 环节 4：选模                                                      */
  /* ---------------------------------------------------------------- */
  const D4 = { model: null, basis: [], why: '' };
  const MODELS = {
    linear: { name: '一次函数', f: 'y = ax + b', glyph: 'M0 0 L100 40' },
    quad: { name: '二次函数', f: 'y = ax² + bx + c', glyph: 'M0 0 Q50 60 100 40' },
    recip: { name: '反比例型', f: 'y = k/(x + s) + b', glyph: 'M0 0 C30 30 40 40 100 45' },
    exp: { name: '指数型', f: 'y = b + A·aˣ', glyph: 'M0 0 C40 30 60 40 100 44' }
  };
  const BASIS = [['mono', '单调递减'], ['slowslow', '先快后慢'], ['asymptote', '以室温为水平渐近线'], ['allpts', '曲线要穿过每一个点'], ['sym', '图象左右对称']];

  function stage4() {
    const a = S.answers;
    if (a.q4model && D4.model == null) D4.model = a.q4model.value;
    if (a.q4basis && !D4.basis.length) D4.basis = (a.q4basis.value || []).slice();
    if (a.q4why && !D4.why) D4.why = String(a.q4why.value || '');

    const pts = S.points.length ? S.points : currentPoints();
    if (pts.length < 3) return notEnoughData();
    return `<div class="qcard">
      <div class="sec-label">选模</div>
      <h2 style="font-size:21px">四个候选，你选哪一个？</h2>
      <p class="small muted" style="margin:6px 0 14px">
        "先别问 AI，先问你自己"——先看图上 ${pts.length} 个点的形状，再选。
      </p>
      <div id="pickChart"></div>
      <div id="pickCap" class="small muted" style="margin:6px 0 16px;min-height:20px"></div>

      <div class="two-col" style="gap:10px">
        ${Object.entries(MODELS).map(([k, m]) => `
          <button class="mcard ${D4.model === k ? 'on' : ''}" data-m="${k}" style="text-align:left">
            <div class="mcard-head"><h4>${m.name}</h4><span class="mform">${m.f}</span></div>
            <svg viewBox="0 0 100 50" width="100%" height="46" preserveAspectRatio="none">
              <path d="${m.glyph}" fill="none" stroke="${D4.model === k ? '#1b6b58' : '#c3b9a6'}" stroke-width="3" stroke-linecap="round"/>
            </svg>
          </button>`).join('')}
      </div>

      <div class="q-head" style="margin-top:24px"><span class="idx">Q4-2</span><span class="q-title">你凭什么这样选？</span></div>
      <p class="q-sub">按你认定的模型特征勾选，可多选</p>
      <div class="pill-row" id="pickBasis">
        ${BASIS.map(([k, v]) => `<button class="chip ${D4.basis.includes(k) ? 'on' : ''}" data-v="${k}">${v}</button>`).join('')}
      </div>

      <div class="q-head" style="margin-top:24px"><span class="idx">Q4-3</span><span class="q-title">写一句理由</span></div>
      <textarea class="field" id="whyInput" maxlength="140" placeholder="我选它，是因为图中的点……">${esc(D4.why)}</textarea>
    </div>`;
  }

  function bindStage4() {
    drawPick();
    $$('#main .mcard').forEach((b) => b.addEventListener('click', () => {
      D4.model = b.dataset.m;
      $$('#main .mcard').forEach((x) => x.classList.toggle('on', x === b));
      drawPick();
      renderDock();
    }));
    $('#pickBasis').addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      b.classList.toggle('on'); toggle(D4.basis, b.dataset.v);
    });
    $('#whyInput').addEventListener('input', (e) => { D4.why = e.target.value; });
  }

  /** 散点 + 所选中模型的拟合曲线（同一张图上，选哪个叠哪个） */
  function drawPick() {
    const el = $('#pickChart');
    if (!el) return;
    const pts = (S.points.length ? S.points : currentPoints()).map((p) => [p.t, p.T]);
    const cfg = S.config;
    const xMax = Math.max(4, (cfg.points - 1) * cfg.interval);
    const series = [{ type: 'points', pts, color: '#1b6b58', r: 6 }];
    let cap = '';

    if (D4.model && pts.length >= 3) {
      const fit = Models.compareAll(pts, cfg).find((c) => c.type === D4.model);
      if (fit) {
        const f = Models.evalModel(fit.model);
        const curve = [];
        for (let x = 0; x <= xMax + 0.25; x += xMax / 160) {
          const y = f(x);
          if (Number.isFinite(y) && y > -40 && y < 200) curve.push([x, y]);
        }
        series.push({ type: 'line', pts: curve, color: '#c08428', w: 3 });
        cap = `橙线：按你们这 ${pts.length} 个点拟合的<b>${MODELS[D4.model].name}</b>。换一个模型，线就换一种弯法。`;
      }
    } else if (D4.model) {
      cap = '点还不够，先把数据补上再看曲线。';
    } else {
      cap = '先看这 ' + pts.length + ' 个点的形状：是一直往下，还是越往后越平？';
    }

    el.innerHTML = Chart.plot({
      series,
      xDomain: [0, xMax], yDomain: [10, 90],
      xLabel: '时间 / min', yLabel: '温度 / ℃',
      height: 260, width: 800, ticksX: Math.max(4, cfg.points - 1), ticksY: 4,
      hlines: [{ y: cfg.roomTemp, color: '#c08428', label: '室温 ' + cfg.roomTemp + '℃', dash: '5 4', right: true }]
    });
    const capEl = $('#pickCap');
    if (capEl) capEl.innerHTML = cap;
  }

  async function doSubmit4() {
    if (!D4.model) return toast('先选一个模型');
    try {
      await submit('q4model', D4.model);
      await submit('q4basis', D4.basis);
      if (D4.why.trim()) await submit('q4why', D4.why.trim());
      toast('已提交，等各组都说完我们就"摆在一起看"');
      await loadMe(true);
      if (S.stage >= 5) { view = 5; render(); window.scrollTo({ top: 0 }); }
    } catch (e) { toast(e.message); }
  }

  function notEnoughData() {
    return `<div class="qcard" style="text-align:center;padding:40px 22px">
      <div style="font-size:34px;margin-bottom:10px">🫖</div>
      <h2 style="font-size:20px">这一步需要先有实验数据</h2>
      <p class="small muted" style="margin:8px 0 18px">回到"实验数据录入"，把 ${S.config.points} 个温度点录进去，再回来建模。</p>
      <button class="btn ghost" data-goto="3">去录数据</button>
    </div>`;
  }

  /* ---------------------------------------------------------------- */
  /* 环节 5：参数与偏差（模型工坊）                                    */
  /* ---------------------------------------------------------------- */
  const W = { tab: null, manual: {}, method: 'ratio', attemptLog: 0 };

  /** 第 4 步选定的模型（用它来标注"我选的"，并作为工坊的默认页） */
  function chosenModel() {
    return (S.answers.q4model && S.answers.q4model.value) || D4.model || null;
  }

  function stage5() {
    const pts = S.points.length >= 3 ? S.points.map((p) => [p.t, p.T]) : currentPoints().map((p) => [p.t, p.T]);
    if (pts.length < 3) return notEnoughData();
    const mine = chosenModel();
    if (!W.tab) W.tab = mine && MODELS[mine] ? mine : 'exp';
    const cmps = Models.compareAll(pts, S.config);
    const auto = {};
    cmps.forEach((c) => (auto[c.type] = c.model.p));
    if (!W.manual[W.tab]) W.manual[W.tab] = { ...auto[W.tab] };
    const p = W.manual[W.tab];
    const model = { type: W.tab, p };
    const f = Models.evalModel(model);
    const madV = Models.mad(pts, f);
    const t60 = Models.timeToTarget(model, S.config.target);
    const diag = Models.diagnostics(model, S.config, pts);

    return `<div class="qcard">
      <div class="sec-label">模型工坊</div>
      <h2 style="font-size:21px">把参数拖一拖，看偏差怎么变</h2>
      <p class="small muted" style="margin:6px 0 16px">
        "算"交给工具，"判"留给你：偏差小就一定是好模型吗？
      </p>

      <div class="tabs" id="modelTabs">
        ${['exp', 'quad', 'linear', 'recip'].map((k) => `
          <button class="tab ${W.tab === k ? 'on' : ''} ${mine === k ? 'chosen' : ''}" data-t="${k}">
            ${MODELS[k].name}${mine === k ? '<span class="tab-mark">我选的</span>' : ''}
          </button>`).join('')}
      </div>

      <div style="margin-top:16px" id="workshopChart"></div>

      <div class="two-col" style="margin-top:14px">
        <div>
          <div class="kv"><span>当前解析式</span><span class="v" style="font-size:13.5px" id="formulaBox"></span></div>
          <div class="kv"><span>平均偏差</span><span class="v" id="madBox"></span></div>
          <div class="kv"><span>最大偏差</span><span class="v" id="maxBox"></span></div>
          <div class="kv"><span>预测降到 ${S.config.target}℃</span><span class="v" id="t60Box"></span></div>
        </div>
        <div id="diagBox"></div>
      </div>

      <div id="sliders" style="margin-top:14px"></div>
      <div id="extraBox" style="margin-top:12px"></div>
    </div>

    <div class="qcard">
      <div class="sec-label">横向比较</div>
      <h3 style="font-size:17px;margin-bottom:4px">四个模型摆在一起</h3>
      <p class="small muted" style="margin:0 0 12px">同一组数据，四种解法。别急着选偏差最小的那个。</p>
      <div id="cmpTable"></div>
    </div>`;
  }

  function bindStage5() {
    if (!$('#modelTabs')) return;
    $$('#modelTabs .tab').forEach((b) => b.addEventListener('click', () => {
      W.tab = b.dataset.t;
      render();
    }));
    buildWorkshop();
  }

  function sliderSpec(type, p) {
    const R = S.config.roomTemp;
    const S2 = (label, key, min, max, step, val) => ({ label, key, min: Math.min(min, val), max: Math.max(max, val), step, val });
    if (type === 'linear') return [S2('a 斜率', 'a', -7, -0.5, 0.01, p.a), S2('b 截距', 'b', 72, 92, 0.1, p.b)];
    if (type === 'quad') return [S2('a', 'a', 0, 0.5, 0.005, p.a), S2('b', 'b', -7, -1, 0.01, p.b), S2('c', 'c', 80, 92, 0.1, p.c)];
    if (type === 'recip') return [S2('k', 'k', 5, 45, 0.5, p.k), S2('偏移 s', 's', 0.2, 3, 0.1, p.s)];
    return [S2('A 初始有效温差', 'A', 30, 80, 0.1, p.A), S2('a 比值 r', 'r', 0.85, 0.995, 0.001, p.r)];
  }

  function buildWorkshop() {
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    const p = W.manual[W.tab];
    const model = { type: W.tab, p };
    const f = Models.evalModel(model);
    const cfg = S.config;

    // 图
    const curve = [];
    for (let x = 0; x <= 60; x += 0.25) {
      const y = f(x);
      if (Number.isFinite(y) && y > -60 && y < 200) curve.push([x, y]);
    }
    const el = $('#workshopChart');
    if (el) {
      el.innerHTML = Chart.plot({
        series: [
          { type: 'points', pts: pts.map((q) => [q[0], q[1]]), color: '#1b6b58', r: 5 },
          { type: 'line', pts: curve, color: '#c08428', w: 2.6 }
        ],
        xDomain: [0, 40], yDomain: [0, 100],
        xLabel: '时间 / min', yLabel: '温度 / ℃', height: 300, width: 800, ticksX: 4, ticksY: 5,
        hlines: [
          { y: cfg.target, color: '#a8543a', label: `目标 ${cfg.target}℃`, dash: '4 4' },
          { y: cfg.roomTemp, color: '#35607f', label: `室温 ${cfg.roomTemp}℃`, dash: '4 4', right: true }
        ],
        bands: W.tab === 'exp' ? [] : []
      });
    }

    const madV = Models.mad(pts, f), maxV = Models.maxDev(pts, f);
    const t60 = Models.timeToTarget(model, cfg.target);
    const diag = Models.diagnostics(model, cfg, pts);
    $('#formulaBox').textContent = Models.formula[W.tab](p);
    $('#madBox').textContent = fmt(madV) + ' ℃';
    $('#madBox').style.color = madV < 0.5 ? 'var(--ok)' : madV < 1.2 ? 'var(--amber)' : 'var(--bad)';
    $('#maxBox').textContent = fmt(maxV) + ' ℃';
    $('#t60Box').textContent = t60 == null || t60 < 0 ? '无解' : fmt(t60, 1) + ' min';

    const flags = [];
    if (!diag.monotone) flags.push(`<span class="pill clay">${fmt(diag.reboundAt, 0)} min 后温度回升</span>`);
    if (diag.plateau === -Infinity || diag.plateau === Infinity) flags.push('<span class="pill amber">没有水平渐近线</span>');
    else if (diag.plateau != null) flags.push(`<span class="pill ${diag.plateauOk ? 'jade' : 'amber'}">渐近线 ${fmt(diag.plateau, 1)}℃</span>`);
    if (!Number.isFinite(diag.f0)) flags.push('<span class="pill clay">x = 0 处无定义</span>');
    else if (!diag.f0ok) flags.push(`<span class="pill amber">初始 ${fmt(diag.f0, 1)}℃，与实测 ${cfg.t0}℃ 差 ${fmt(Math.abs(diag.f0 - cfg.t0), 1)}℃</span>`);
    if (t60 != null && t60 > 0) flags.push(`<span class="pill jade">预测 ${fmt(t60, 1)} min 到 ${cfg.target}℃</span>`);
    $('#diagBox').innerHTML = `<div class="pill-row" style="flex-direction:column;align-items:flex-start;gap:6px">${flags.join('') || '<span class="pill">—</span>'}</div>`;

    // 滑块
    $('#sliders').innerHTML = sliderSpec(W.tab, p).map((s) => `
      <div class="slider-row">
        <label>${s.label}</label>
        <input type="range" data-k="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.val}">
        <output>${Number(s.val).toFixed(3)}</output>
      </div>`).join('');

    $$('#sliders input').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const k = inp.dataset.k;
        p[k] = Number(e.target.value);
        inp.nextElementSibling.textContent = Number(e.target.value).toFixed(3);
        softUpdate();
      });
      inp.addEventListener('change', () => logAttempt());
    });

    // 额外：比值表 / 自动定参按钮
    const extra = $('#extraBox');
    if (W.tab === 'exp') {
      const rt = Models.ratioTable(pts, cfg.roomTemp);
      extra.innerHTML = `
        <div class="small muted" style="margin-bottom:6px">相邻"有效温差"之比（有效温差 = 水温 − 室温）</div>
        <table class="ratio-table"><thead><tr><th>t</th>${rt.map((o) => `<th>${o.i}</th>`).join('')}<th>均值</th></tr></thead>
        <tbody><tr><td>比值</td>${rt.map((o) => `<td>${o.ratio.toFixed(4)}</td>`).join('')}<td><b>${Models.mean(rt.map((o) => o.ratio)).toFixed(4)}</b></td></tr></tbody></table>
        <p class="small muted" style="margin:8px 0 0">比值近似是常数——这正是"指数衰减"的证据。</p>`;
    } else if (W.tab === 'quad') {
      const tv = -p.b / (2 * p.a);
      extra.innerHTML = `<div class="note ${tv < 60 ? 'clay' : ''}">
        <span>⌖</span><div>对称轴在 <b>${fmt(tv, 1)} min</b>。${tv < 60 ? '也就是说，' + fmt(tv, 1) + ' 分钟以后，这条曲线给出的水温会<b>回升</b>——这不科学。' : '在你观察的区间内暂未出现回升。'}</div></div>`;
    } else if (W.tab === 'recip') {
      extra.innerHTML = `<div class="note"><span>⌖</span><div>反比例型在 x = −s 处无定义；x 越大，曲线越贴近 <b>${fmt(p.b != null ? p.b : p.R, 1)}℃</b>。它真的能一路降到室温吗？</div></div>`;
    } else {
      extra.innerHTML = `<div class="small muted">一次函数没有水平渐近线：照它算下去，茶会一直凉到 0℃ 以下。</div>`;
    }

    renderCompareTable(pts);
  }

  function softUpdate() {
    // 只重画图与数字，不重建滑块（避免拖动手感丢失）
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    const p = W.manual[W.tab];
    const model = { type: W.tab, p };
    const f = Models.evalModel(model);
    const cfg = S.config;
    const curve = [];
    for (let x = 0; x <= 60; x += 0.25) {
      const y = f(x);
      if (Number.isFinite(y) && y > -60 && y < 200) curve.push([x, y]);
    }
    const el = $('#workshopChart');
    if (el) {
      el.innerHTML = Chart.plot({
        series: [
          { type: 'points', pts, color: '#1b6b58', r: 5 },
          { type: 'line', pts: curve, color: '#c08428', w: 2.6 }
        ],
        xDomain: [0, 40], yDomain: [0, 100], xLabel: '时间 / min', yLabel: '温度 / ℃',
        height: 300, width: 800, ticksX: 4, ticksY: 5,
        hlines: [
          { y: cfg.target, color: '#a8543a', label: `目标 ${cfg.target}℃`, dash: '4 4' },
          { y: cfg.roomTemp, color: '#35607f', label: `室温 ${cfg.roomTemp}℃`, dash: '4 4', right: true }
        ]
      });
    }
    const madV = Models.mad(pts, f), maxV = Models.maxDev(pts, f);
    const t60 = Models.timeToTarget(model, cfg.target);
    $('#formulaBox').textContent = Models.formula[W.tab](p);
    $('#madBox').textContent = fmt(madV) + ' ℃';
    $('#madBox').style.color = madV < 0.5 ? 'var(--ok)' : madV < 1.2 ? 'var(--amber)' : 'var(--bad)';
    $('#maxBox').textContent = fmt(maxV) + ' ℃';
    $('#t60Box').textContent = t60 == null || t60 < 0 ? '无解' : fmt(t60, 1) + ' min';
    renderCompareTable(pts);
  }

  function logAttempt() {
    const now = Date.now();
    if (now - W.attemptLog < 1500) return;
    W.attemptLog = now;
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    const f = Models.evalModel({ type: W.tab, p: W.manual[W.tab] });
    fetch('/api/attempt', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: S.token, model: W.tab, mad: Models.mad(pts, f) })
    }).catch(() => { });
  }

  function renderCompareTable(pts) {
    const el = $('#cmpTable');
    if (!el) return;
    const cmps = Models.compareAll(pts, S.config);
    el.innerHTML = `<table class="data" style="width:100%">
      <thead><tr><th>模型</th><th>平均偏差</th><th>预测到 ${S.config.target}℃</th><th>能不能用</th></tr></thead>
      <tbody>${cmps.map((c) => {
      const bad = [];
      if (!c.diag.monotone) bad.push('会回升');
      if (c.diag.plateau === -Infinity || c.diag.plateau === Infinity) bad.push('无渐近线');
      if (c.t60 == null || c.t60 < 0) bad.push('预测无解');
      const okAll = bad.length === 0;
      const isMine = c.type === chosenModel();
      return `<tr class="${isMine ? 'mine' : ''}">
          <td><b>${c.name}</b>${isMine ? ' <span class="tab-mark">我选的</span>' : ''}</td>
          <td class="num" style="color:${c.mad < 0.5 ? 'var(--ok)' : c.mad < 1.2 ? 'var(--amber)' : 'var(--bad)'}">${fmt(c.mad)}℃</td>
          <td class="num">${c.t60 == null || c.t60 < 0 ? '—' : fmt(c.t60, 1) + ' min'}</td>
          <td>${okAll ? '<span class="tag jade">可讨论</span>' : `<span class="tag clay">${bad.join('·')}</span>`}</td>
        </tr>`;
    }).join('')}</tbody></table>
    <p class="small muted" style="margin:8px 0 0">偏差最小的那个，往往不是最经得起追问的那个。</p>`;
  }

  async function doSubmit5() {
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    const p = W.manual[W.tab];
    const model = { type: W.tab, p };
    const f = Models.evalModel(model);
    const payload = {
      model: W.tab, name: MODELS[W.tab].name,
      formula: Models.formula[W.tab](p),
      params: cleanParams(p),
      mad: +Models.mad(pts, f).toFixed(3),
      t60: (() => { const t = Models.timeToTarget(model, S.config.target); return t == null ? null : +t.toFixed(2); })()
    };
    try {
      await submit('q5', payload);
      toast('已提交你组的模型');
      await loadMe(true);
      if (S.stage >= 6) { view = 6; render(); window.scrollTo({ top: 0 }); }
    } catch (e) { toast(e.message); }
  }
  const cleanParams = (p) => {
    const o = {};
    Object.keys(p).forEach((k) => { const v = p[k]; if (typeof v === 'number' && Number.isFinite(v)) o[k] = +v.toFixed(4); });
    return o;
  };

  /* ---------------------------------------------------------------- */
  /* 环节 6：三重判据                                                  */
  /* ---------------------------------------------------------------- */
  const D6 = { verdict: null, note: '' };

  function myModel() {
    const a = S.answers.q5;
    if (a && a.value && a.value.params) return { type: a.value.model, p: a.value.params };
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    if (pts.length < 3) return null;
    const c = Models.compareAll(pts, S.config).find((x) => x.type === W.tab);
    return c ? c.model : null;
  }

  function stage6() {
    const model = myModel();
    if (!model) return `<div class="qcard"><h2>还没定模型</h2><p class="muted">请回到上一环节先采用一个模型。</p></div>`;
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    const f = Models.evalModel(model);
    const d = Models.diagnostics(model, S.config, pts);
    const madV = Models.mad(pts, f);
    const a = S.answers.q6;
    if (a && D6.verdict == null) { D6.verdict = a.value && a.value.verdict; D6.note = (a.value && a.value.note) || ''; }

    const judge = (ok, txt) => `<span class="pill ${ok ? 'jade' : 'clay'}">${ok ? '✓' : '✗'} ${txt}</span>`;
    return `<div class="qcard">
      <div class="sec-label">检验</div>
      <h2 style="font-size:21px">你组的模型：${MODELS[model.type].name}</h2>
      <div class="pill-row" style="margin:8px 0 18px"><span class="pill">${esc(Models.formula[model.type](model.p))}</span></div>

      <div id="checkChart" style="margin-bottom:16px"></div>

      <div style="margin-top:6px">
        <div class="textline"><b>判据一 · 数值拟合</b>
          平均偏差 <b style="font-family:var(--mono)">${fmt(madV)}℃</b>
          ${madV < 0.5 ? '，贴得很好' : madV < 1.2 ? '，可以接受' : '，偏差偏大，要解释原因'}。
        </div>
        <div class="textline"><b>判据二 · 实际意义</b>
          ${judge(d.f0ok, `x=0 时 ${fmt(d.f0, 1)}℃（实测 ${S.config.t0}℃）`)}
          ${judge(d.monotone, d.monotone ? '全程单调下降' : `${fmt(d.reboundAt, 0)} min 起回升`)}
          ${d.plateau === -Infinity || d.plateau === Infinity ? judge(false, '没有水平渐近线') : judge(d.plateauOk, `渐近线 ${fmt(d.plateau, 1)}℃（室温 ${S.config.roomTemp}℃）`)}
        </div>
        <div class="textline"><b>判据三 · 外推预测</b>
          ${d.t60 != null && d.t60 > 0 ? judge(d.t60 < 120, `预测 ${fmt(d.t60, 1)} min 降到 ${S.config.target}℃`) : judge(false, '预测无解或为负')}
          ${judge(Number.isFinite(f(60)), `60 min 后 ${fmt(f(60), 1)}℃`)}
        </div>
      </div>

      <div class="q-head" style="margin-top:24px"><span class="idx">Q6</span><span class="q-title">综合三条，你组这个模型到底能不能用？</span></div>
      <div style="margin-top:8px">
        ${[['use', '可以用，能预测'], ['cond', '有条件地用，只在某段区间'], ['doubt', '存疑，还需要改']]
        .map(([k, v], oi) => `<button class="opt ${D6.verdict === k ? 'on' : ''}" data-v="${k}"><span class="k">${'ABC'[oi]}</span><span class="olabel">${v}</span></button>`).join('')}
      </div>
      <textarea class="field" id="note6" maxlength="140" placeholder="一句话说清理由，特别是模型哪里不可靠" style="margin-top:12px">${esc(D6.note)}</textarea>
    </div>`;
  }

  function bindStage6() {
    if (!$('#checkChart')) return;
    const model = myModel();
    if (model) {
      const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
      const f = Models.evalModel(model);
      const curve = [];
      for (let x = 0; x <= 60; x += 0.25) { const y = f(x); if (Number.isFinite(y) && y > -60 && y < 200) curve.push([x, y]); }
      const el = $('#checkChart');
      el.innerHTML = Chart.plot({
        series: [{ type: 'points', pts, color: '#1b6b58', r: 5 }, { type: 'line', pts: curve, color: '#c08428', w: 2.4 }],
        xDomain: [0, 60], yDomain: [0, 100], xLabel: '时间 / min', yLabel: '温度 / ℃',
        height: 280, width: 800, ticksX: 6, ticksY: 5,
        bands: [{ x0: 0, x1: 5, color: 'rgba(27,107,88,.06)', label: '实测区间' }],
        hlines: [{ y: S.config.target, color: '#a8543a', label: `${S.config.target}℃`, dash: '4 4' }]
      });
    }
    $$('#main .opt').forEach((b) => b.addEventListener('click', () => {
      D6.verdict = b.dataset.v;
      $$('#main .opt').forEach((x) => x.classList.toggle('on', x === b));
      renderDock();
    }));
    $('#note6').addEventListener('input', (e) => { D6.note = e.target.value; });
  }

  async function doSubmit6() {
    if (!D6.verdict) return toast('先选一个结论');
    const model = myModel();
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    const f = Models.evalModel(model);
    const d = Models.diagnostics(model, S.config, pts);
    try {
      await submit('q6', {
        verdict: D6.verdict, note: D6.note.trim(),
        model: model.type, mad: +Models.mad(pts, f).toFixed(3),
        monotone: d.monotone, plateau: d.plateau, t60: d.t60
      });
      toast('已提交检验结论');
      await loadMe(true);
      if (S.stage >= 7) { view = 7; render(); window.scrollTo({ top: 0 }); }
    } catch (e) { toast(e.message); }
  }

  /* ---------------------------------------------------------------- */
  /* 环节 7：外推与误差归因                                            */
  /* ---------------------------------------------------------------- */
  const D7 = { minutes: '', reasons: [], text: '' };

  function stage7() {
    const model = myModel();
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    const t60 = model ? Models.timeToTarget(model, S.config.target) : null;
    const a = S.answers.q7;
    if (a && D7.minutes === '') D7.minutes = a.value && a.value.minutes != null ? String(a.value.minutes) : '';
    if (a && !D7.reasons.length) D7.reasons = (a.value && a.value.reasons) || [];
    if (a && !D7.text) D7.text = (a.value && a.value.text) || '';
    if (D7.minutes === '' && t60 != null && t60 > 0) D7.minutes = fmt(t60, 1);

    const reasons = [['room', '室温取值（今天到底几度）'], ['cup', '杯体吸热、杯壁导热'], ['evap', '蒸发带走热量'],
    ['measure', '温度计读数误差'], ['few', '采样点太少、间隔太长'], ['model', '模型本身的形式不对'], ['stir', '搅拌/放置位置不同']];

    return `<div class="qcard">
      <div class="sec-label">回归应用</div>
      <h2 style="font-size:21px">那么，究竟要等多久？</h2>
      <p class="small muted" style="margin:6px 0 16px">用你组的模型算，再和实测比一比。</p>

      ${model ? `<div class="pill-row" style="margin-bottom:14px">
        <span class="pill">${MODELS[model.type].name}</span>
        <span class="pill jade">模型给出 ${t60 != null && t60 > 0 ? fmt(t60, 1) + ' min' : '无解'}</span>
      </div>` : ''}

      <label class="eyebrow">你组认为需要放多久（分钟）</label>
      <input class="field" id="minInput" inputmode="decimal" value="${esc(D7.minutes)}" style="margin-top:6px;font-size:22px;font-weight:700;text-align:center" placeholder="例如 8.5">

      <div class="q-head" style="margin-top:24px"><span class="idx">Q7-2</span><span class="q-title">模型和实测差在哪里？</span></div>
      <p class="q-sub">可多选——这是建模课最值钱的部分</p>
      <div class="pill-row" id="pickReason">
        ${reasons.map(([k, v]) => `<button class="chip ${D7.reasons.includes(k) ? 'on' : ''}" data-v="${k}">${v}</button>`).join('')}
      </div>
      <textarea class="field" id="text7" maxlength="160" placeholder="还有别的原因吗？写下来。" style="margin-top:14px">${esc(D7.text)}</textarea>
    </div>`;
  }

  function bindStage7() {
    if (!$('#minInput')) return;
    $('#minInput').addEventListener('input', (e) => { D7.minutes = e.target.value.replace(/[^\d.]/g, ''); e.target.value = D7.minutes; });
    $('#pickReason').addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      b.classList.toggle('on'); toggle(D7.reasons, b.dataset.v);
    });
    $('#text7').addEventListener('input', (e) => { D7.text = e.target.value; });
  }

  async function doSubmit7() {
    const model = myModel();
    const pts = (S.points.length ? S.points : currentPoints()).map((q) => [q.t, q.T]);
    const t60 = model ? Models.timeToTarget(model, S.config.target) : null;
    try {
      await submit('q7', {
        minutes: Number(D7.minutes) || null,
        reasons: D7.reasons, text: D7.text.trim(),
        modelT60: t60 == null ? null : +t60.toFixed(2),
        model: model ? model.type : null
      });
      toast('已提交');
      await loadMe(true);
      if (S.stage >= 8) { view = 8; render(); window.scrollTo({ top: 0 }); }
    } catch (e) { toast(e.message); }
  }

  /* ---------------------------------------------------------------- */
  /* 环节 8：过程评价                                                  */
  /* ---------------------------------------------------------------- */
  const D8 = { think: 0, coop: 0, express: 0, note: '' };

  function stage8() {
    const a = S.answers.q8;
    if (a && a.value) {
      D8.think = a.value.think || 0; D8.coop = a.value.coop || 0; D8.express = a.value.express || 0;
      if (!D8.note) D8.note = a.value.note || '';
    }
    const dims = [
      ['think', '会思考', '敢于推翻自己的模型，能说清"为什么"'],
      ['coop', '会合作', '分工读数、一起核对、互相补位'],
      ['express', '会表达', '敢上台讲，讲得让别的组听懂']
    ];
    return `<div class="qcard">
      <div class="sec-label">过程评价</div>
      <h2 style="font-size:21px">这节课，我们组做到哪一步？</h2>
      <p class="small muted" style="margin:6px 0 18px">不打分，只做一次诚实的回看。老师会看到全班的分布。</p>
      ${dims.map(([k, name, desc]) => `
        <div style="margin-bottom:20px">
          <div class="hstack" style="justify-content:space-between"><b>${name}</b><span class="small muted">${desc}</span></div>
          <div class="pill-row" style="margin-top:8px">
            ${[1, 2, 3, 4, 5].map((n) => `<button class="chip ${D8[k] === n ? 'on' : ''}" data-d="${k}" data-n="${n}" style="min-width:52px;justify-content:center">${n}</button>`).join('')}
          </div>
        </div>`).join('')}
      <textarea class="field" id="note8" maxlength="140" placeholder="这节课最大的收获，或者最想不通的地方">${esc(D8.note)}</textarea>
    </div>`;
  }

  function bindStage8() {
    $$('#main .chip[data-d]').forEach((b) => b.addEventListener('click', () => {
      const d = b.dataset.d;
      D8[d] = Number(b.dataset.n);
      $$(`#main .chip[data-d="${d}"]`).forEach((x) => x.classList.toggle('on', x === b));
    }));
    $('#note8').addEventListener('input', (e) => { D8.note = e.target.value; });
  }

  async function doSubmit8() {
    try {
      await submit('q8', { think: D8.think, coop: D8.coop, express: D8.express, note: D8.note.trim() });
      toast('谢谢！这节课到此完整闭环了', 3500);
      await loadMe(true);
    } catch (e) { toast(e.message); }
  }

  /* ---------------------------------------------------------------- */
  /* 反馈条                                                            */
  /* ---------------------------------------------------------------- */
  function fbHTML(a) {
    if (!a || !a.grade) return '';
    return `<div class="fb ${a.grade.correct ? 'ok' : 'no'}">
      ${a.grade.correct ? '✓ 全对。' : '✗ 漏了或者多了。'}
      “变化的量”是<b>水温</b>和<b>时间</b>；室温是这条曲线的“底板”，杯子、茶叶只影响快慢，不影响研究的主线。
    </div>`;
  }

  /* ---------------------------------------------------------------- */
  function bindCommon() {
    $$('#main [data-goto]').forEach((b) => b.addEventListener('click', () => {
      view = Number(b.dataset.goto); render(); window.scrollTo({ top: 0 });
    }));
  }

  function bindStage(n) {
    bindCommon();
    ({ 1: bindStage1, 2: bindStage2, 3: bindStage3, 4: bindStage4, 5: bindStage5, 6: bindStage6, 7: bindStage7, 8: bindStage8 }[n] || (() => { }))();
  }

  document.addEventListener('DOMContentLoaded', boot);
  window.addEventListener('online', () => { setOnline(true); flushQueue(); loadMe(true); });
  window.addEventListener('offline', () => setOnline(false));
})();
