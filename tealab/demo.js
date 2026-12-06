/*!
 * demo.js —— 纯前端演示后端（只在 ?demo=1 时接管）
 * ------------------------------------------------------------------
 * 目的：把「茶温实验台」放到 GitHub Pages / 任意静态托管上也能看、能点。
 * 做法：拦掉 /api/* 的 fetch 与 EventSource，用 localStorage 存状态、
 *      用 BroadcastChannel 在多个标签页之间实时同步（这就是"教师端 ↔ 学生端"）。
 * 真实课堂仍然走 server.mjs，本文件不参与。
 * 注意：演示数据只在本机浏览器里，不上传任何地方。
 */
(function () {
  'use strict';

  const isDemo = /(?:^|[?&])demo=1(?:&|$)/.test(location.search);
  if (!isDemo) return;
  window.__TEALAB_DEMO__ = true;

  const KEY = 'tealab.demo.v1';
  const PIN = '246810';
  const ROOM = '888888';
  const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('tealab-demo') : null;

  /* ---------------- 题目与判分（与 server.mjs 保持一致） ---------------- */
  const KEYS = {
    q1a: { kind: 'multi', correct: ['temp', 'time'] },
    q1b: { kind: 'multi', correct: ['room', 'volume', 'cup', 't0'] },
    q1c: { kind: 'text' },
    q2a: { kind: 'single', correct: 'decrease' },
    q2b: { kind: 'single', correct: 'fastslow' },
    q2c: { kind: 'single', correct: 'room' },
    q4model: { kind: 'choice' },
    q4basis: { kind: 'multi', correct: ['mono', 'slowslow', 'asymptote'] },
    q4why: { kind: 'text' },
    q5: { kind: 'model' },
    q6: { kind: 'triple' },
    q7: { kind: 'number' },
    q8: { kind: 'scale' }
  };
  const STAGE_OF = {
    q1a: 1, q1b: 1, q1c: 1,
    q2a: 2, q2b: 2, q2c: 2,
    q4model: 4, q4basis: 4, q4why: 4,
    q5: 5, q6: 6, q7: 7, q8: 8
  };
  const STAGES = [
    { id: 0, key: 'lobby', name: '候场', short: '候场', tip: '等待教师开始' },
    { id: 1, key: 'q1', name: '情境与问题', short: '情境', tip: '读懂 85→60 与室温' },
    { id: 2, key: 'q2', name: '特征三连问', short: '三连问', tip: '单调·快慢·渐近线' },
    { id: 3, key: 'q3', name: '实验数据录入', short: '录数据', tip: '每录一点，图上长一个点' },
    { id: 4, key: 'q4', name: '选模论证', short: '选模型', tip: '选哪个函数？凭什么' },
    { id: 5, key: 'q5', name: '参数与偏差', short: '调参数', tip: '拖动参数，看偏差怎么变' },
    { id: 6, key: 'q6', name: '检验与外推', short: '检验', tip: '三重判据，预测降到 60℃' },
    { id: 7, key: 'q7', name: '误差归因', short: '归因', tip: '和实测比一比' },
    { id: 8, key: 'q8', name: '过程评价', short: '评价', tip: '会思考·会合作·会表达' },
    { id: 9, key: 'note', name: '课堂小结', short: '小结', tip: '老师写给本组的话' }
  ];

  function grade(qid, value) {
    const k = KEYS[qid];
    if (!k) return null;
    if (k.kind === 'single') return { correct: value === k.correct ? 1 : 0, full: 1 };
    if (k.kind === 'multi') {
      const v = Array.isArray(value) ? value : [];
      const hit = v.filter((x) => k.correct.includes(x)).length;
      const wrong = v.filter((x) => !k.correct.includes(x)).length;
      return { correct: (hit === k.correct.length && wrong === 0) ? 1 : 0, partial: Math.max(0, (hit - wrong) / k.correct.length), full: 1 };
    }
    return null;
  }

  /* ---------------- 状态读写 ---------------- */
  const now = () => Date.now();
  const rid = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || s.room.code !== ROOM) return null;
      return s;
    } catch (e) { return null; }
  }
  function save(s) {
    localStorage.setItem(KEY, JSON.stringify(s));
    if (bc) bc.postMessage({ type: 'state', at: now() });
  }
  function fresh() {
    const s = {
      room: { code: ROOM, createdAt: now(), closed: false },
      teacherPin: PIN,
      config: { className: '《茶水的最佳饮用时间》· 在线演示', roomTemp: 25, t0: 85, target: 60, interval: 1, points: 6 },
      stage: 0,
      devices: {}, answers: [], points: {}, attempts: [], events: [],
      notes: {}, lockPast: false, seq: 0
    };
    seed(s);
    return s;
  }

  /** 预置 3 组完整数据，让教师端一打开就有东西看 */
  function seed(s) {
    const cfg = s.config;
    const sets = [
      { group: '第1组', data: [[0, 85.0], [1, 80.4], [2, 76.4], [3, 73.5], [4, 70.5], [5, 68.0]], model: 'exp', say: '隔一分钟读一次温度，测五分钟' },
      { group: '第2组', data: [[0, 85.0], [1, 81.0], [2, 77.6], [3, 74.8], [4, 72.0], [5, 69.6]], model: 'quad', say: '先假设是指数衰减再检验' },
      { group: '第3组', data: [[0, 85.0], [1, 80.2], [2, 76.0], [3, 73.8], [4, 70.2], [5, 67.8]], model: 'linear', say: '用温度计每隔一分钟读一次' }
    ];
    const event = (text) => s.events.push({ id: ++s.seq, ts: now(), kind: 'demo', text });

    sets.forEach((g, i) => {
      const id = 'seed' + i;
      s.devices[id] = {
        id, token: 'seed-token-' + i, group: g.group, nickname: '', ip: '192.168.1.' + (20 + i),
        status: 'active', joinedAt: now() - 600000, lastSeen: now(), ua: 'demo', answered: 0
      };
      const pts = g.data.map(([t, T]) => ({ t, T }));
      s.points[id] = pts.map((p) => ({ t: p.t, T: p.T, ts: now() - 500000 }));

      const push = (qid, value) => {
        s.answers.push({ id: ++s.seq, deviceId: id, qid, value, ts: now() - 480000, ms: 12000, grade: grade(qid, value) });
      };
      push('q1a', ['temp', 'time']);
      push('q1b', ['room', 'volume', 'cup', 't0']);
      push('q1c', g.say);
      push('q2a', 'decrease');
      push('q2b', i === 2 ? 'const' : 'fastslow');
      push('q2c', i === 1 ? 'zero' : 'room');
      push('q4model', g.model);
      push('q4basis', i === 1 ? ['mono', 'allpts'] : ['mono', 'slowslow', 'asymptote']);
      push('q4why', ['点越来越平，最后应该停在室温附近', '曲线形状弯得刚好，偏差最小', '直线最简单，误差也不大'][i]);

      const cmps = window.Models ? Models.compareAll(g.data.map(([t, T]) => [t, T]), cfg) : [];
      const c = cmps.find((x) => x.type === g.model);
      if (c) {
        push('q5', {
          model: c.type, name: c.name, formula: c.formula,
          params: Object.fromEntries(Object.entries(c.model.p).filter(([, v]) => typeof v === 'number')),
          mad: +c.mad.toFixed(3), t60: c.t60 == null ? null : +c.t60.toFixed(2)
        });
        push('q6', { verdict: i === 1 ? 'cond' : 'use', note: '', model: c.type, mad: +c.mad.toFixed(3), monotone: c.diag.monotone, plateau: c.diag.plateau, t60: c.diag.t60 });
        push('q7', { minutes: c.t60 == null ? null : +c.t60.toFixed(1), reasons: ['room', 'cup'], text: '', modelT60: c.t60, model: c.type });
        push('q8', { think: [5, 4, 3][i], coop: [4, 4, 3][i], express: [4, 3, 4][i], note: '' });
      }
      event(`${g.group} 请求进入`);
      event(`${g.group} 已放行`);
    });
    event('示例数据已载入：3 个组已完成 1–8 环节');
    s.stage = 8;   // 演示直接从"过程评价"开始，方便看模型战场与课堂小结
  }

  const state = () => {
    let s = load();
    if (!s) { s = fresh(); save(s); }
    return s;
  };

  /* ---------------- 视图构造（学生端） ---------------- */
  function transcriptFor(s, dev) {
    const ORDER = ['q1a', 'q1b', 'q1c', 'q2a', 'q2b', 'q2c', 'q4model', 'q4basis', 'q4why', 'q5', 'q6', 'q7', 'q8'];
    const latest = {};
    s.answers.forEach((a) => { if (a.deviceId === dev.id) latest[a.qid] = a; });
    const answers = ORDER.filter((q) => latest[q]).map((q) => ({ qid: q, value: latest[q].value, ts: latest[q].ts, ms: latest[q].ms, grade: latest[q].grade || null }));
    const points = (s.points[dev.id] || []).map((p) => ({ t: p.t, T: p.T, ts: p.ts }));
    return { answers, points };
  }

  function studentState(s, dev) {
    const mine = {};
    s.answers.forEach((a) => { if (a.deviceId === dev.id) mine[a.qid] = a; });
    const peers = [];
    Object.keys(s.points).forEach((id) => {
      if (id === dev.id) return;
      const d = s.devices[id];
      if (!d || d.status !== 'active') return;
      peers.push({ group: d.group, points: s.points[id].map((p) => [p.t, p.T]) });
    });
    const modelPicks = {};
    s.answers.forEach((a) => { if (a.qid === 'q4model') modelPicks[a.value] = (modelPicks[a.value] || 0) + 1; });
    const n = s.notes[dev.group];
    return {
      status: dev.status, group: dev.group, nickname: dev.nickname,
      config: s.config, stage: s.stage, stages: STAGES,
      answers: mine, points: s.points[dev.id] || [], peers, modelPicks,
      lockPast: s.lockPast,
      note: n && n.pushed ? { text: n.text, at: n.at, data: transcriptFor(s, dev) } : null,
      serverTime: now()
    };
  }

  /* ---------------- 视图构造（教师端） ---------------- */
  function snapshot(s) {
    const devices = Object.values(s.devices);
    const active = devices.filter((d) => d.status === 'active' || d.status === 'idle');
    const pending = devices.filter((d) => d.status === 'pending');

    const items = {};
    s.answers.forEach((a) => {
      const it = (items[a.qid] = items[a.qid] || { qid: a.qid, n: 0, correct: 0, options: {}, byDevice: {} });
      it.byDevice[a.deviceId] = a;
    });
    Object.keys(items).forEach((qid) => {
      const it = items[qid];
      const latest = Object.values(it.byDevice);
      it.n = latest.length;
      it.correct = latest.filter((a) => a.grade && a.grade.correct === 1).length;
      it.avgMs = Math.round(latest.reduce((x, a) => x + (a.ms || 0), 0) / (it.n || 1));
      const opts = {};
      latest.forEach((a) => {
        const v = a.value;
        if (Array.isArray(v)) v.forEach((x) => { opts[x] = (opts[x] || 0) + 1; });
        else if (typeof v === 'string' || typeof v === 'number') opts[String(v)] = (opts[String(v)] || 0) + 1;
      });
      it.options = opts;
    });

    const groups = active.map((d) => {
      const ps = (s.points[d.id] || []).slice().sort((a, b) => a.t - b.t);
      return { id: d.id, group: d.group, nickname: d.nickname, points: ps };
    });
    const nPts = s.config.points;
    const median = [];
    for (let i = 0; i < nPts; i++) {
      const vals = groups.map((g) => (g.points[i] ? g.points[i].T : null)).filter((v) => v !== null).sort((a, b) => a - b);
      if (!vals.length) { median.push(null); continue; }
      median.push(vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2);
    }
    groups.forEach((g) => {
      let dev = 0, cnt = 0, mono = 0;
      for (let i = 0; i < nPts; i++) {
        if (g.points[i] && median[i] != null) { dev += Math.abs(g.points[i].T - median[i]); cnt++; }
        if (i > 0 && g.points[i] && g.points[i - 1] && g.points[i].T > g.points[i - 1].T + 0.05) mono++;
      }
      g.meanDev = cnt ? +(dev / cnt).toFixed(2) : null;
      g.nonMonotone = mono;
      g.n = g.points.length;
    });

    const latestBy = (qid) => {
      const m = new Map();
      s.answers.forEach((a) => {
        if (a.qid !== qid) return;
        const d = s.devices[a.deviceId];
        if (d) m.set(a.deviceId, Object.assign({ deviceId: a.deviceId, group: d.group, ts: a.ts }, a.value));
      });
      return [...m.values()];
    };

    const q7 = latestBy('q7').map((q) => ({ group: q.group, minutes: q.minutes, reasons: q.reasons || [], text: q.text || '', modelT60: q.modelT60, model: q.model }));
    const texts = (qid) => {
      const seen = new Set(), out = [];
      s.answers.forEach((a) => {
        if (a.qid !== qid || seen.has(a.deviceId)) return;
        seen.add(a.deviceId);
        const d = s.devices[a.deviceId];
        if (d) out.push({ group: d.group, text: typeof a.value === 'string' ? a.value : JSON.stringify(a.value), ts: a.ts });
      });
      return out;
    };

    const progress = STAGES.filter((x) => x.id >= 1 && x.id <= 8).map((st) => {
      const done = active.filter((d) => {
        const has = (q) => s.answers.some((a) => a.deviceId === d.id && a.qid === q);
        if (st.id === 1) return has('q1a') && has('q1b');
        if (st.id === 2) return has('q2a') && has('q2b') && has('q2c');
        if (st.id === 3) return (s.points[d.id] || []).length >= s.config.points;
        if (st.id === 4) return has('q4model');
        if (st.id === 5) return has('q5');
        if (st.id === 6) return has('q6');
        if (st.id === 7) return has('q7');
        if (st.id === 8) return has('q8');
        return false;
      }).length;
      return { id: st.id, name: st.name, done, total: active.length };
    });

    const noteCount = Object.values(s.notes).filter((n) => n && n.pushed).length;
    // 演示里二维码指向本页，而不是局域网地址
    const base = location.href.split('?')[0].replace(/teacher\.html$/, 'student.html');
    const demoUrl = base + '?demo=1&r=' + s.room.code;

    return {
      room: { code: s.room.code, url: demoUrl, closed: s.room.closed },
      summary: null,
      notes: s.notes, lockPast: s.lockPast,
      config: s.config, stage: s.stage, stages: STAGES,
      devices: devices.map((d) => ({ id: d.id, group: d.group, nickname: d.nickname, status: d.status, joinedAt: d.joinedAt, lastSeen: d.lastSeen, ip: d.ip, answered: d.answered, points: (s.points[d.id] || []).length })),
      pending: pending.length, items, groups, median,
      models: latestBy('q5'), scales: latestBy('q8'),
      attemptsByGroup: [], texts: { q1c: texts('q1c'), q4why: texts('q4why') },
      q7, progress,
      events: s.events.slice(-60),
      demo: true, pinnedNotes: noteCount
    };
  }

  /* ---------------- 路由 ---------------- */
  function respond(code, obj) {
    return new Response(JSON.stringify(obj), { status: code, headers: { 'Content-Type': 'application/json' } });
  }
  const findDev = (s, token) => Object.values(s.devices).find((d) => d.token === token) || null;

  function logEvent(s, kind, text) {
    s.events.push({ id: ++s.seq, ts: now(), kind, text });
    if (s.events.length > 200) s.events.splice(0, s.events.length - 200);
  }

  async function handle(u, init) {
    const s = state();
    const p = u.pathname.slice(u.pathname.lastIndexOf('/api/') + 5);
    let body = {};
    if (init && init.body) { try { body = JSON.parse(init.body); } catch (e) { body = {}; } }
    const q = u.searchParams;

    if (p === 'join') {
      if (String(body.roomCode) !== s.room.code) return respond(403, { error: '房间码不对，请看一眼大屏（演示为 ' + s.room.code + '）' });
      const group = String(body.group || '').slice(0, 12);
      if (!group) return respond(400, { error: '请选择一个组号' });
      const id = rid(8);
      s.devices[id] = {
        id, token: rid(24), group, nickname: String(body.nickname || '').slice(0, 10),
        ip: '192.168.1.' + (30 + Object.keys(s.devices).length), status: 'pending',
        joinedAt: now(), lastSeen: now(), ua: 'demo', answered: 0
      };
      logEvent(s, 'join', `${group} 请求进入`);
      save(s);
      return respond(200, { token: s.devices[id].token, deviceId: id, status: 'pending' });
    }

    if (p === 'me') {
      const dev = findDev(s, q.get('token'));
      if (!dev) return respond(401, { error: '设备未登记' });
      dev.lastSeen = now();
      return respond(200, studentState(s, dev));
    }

    if (p === 'answer') {
      const dev = findDev(s, body.token);
      if (!dev) return respond(401, { error: '设备未登记' });
      if (dev.status !== 'active') return respond(403, { error: '尚未获得教师放行' });
      const qid = String(body.qid || '');
      if (!KEYS[qid]) return respond(400, { error: '未知题目' });
      const need = STAGE_OF[qid] || 0;
      if (need > s.stage) return respond(403, { error: `还没到「${STAGES[need].name}」` });
      if (s.lockPast && need < s.stage) return respond(403, { error: `「${STAGES[need].name}」已锁定，不能再改` });
      const rec = { id: ++s.seq, deviceId: dev.id, qid, value: body.value, ts: now(), ms: Number(body.ms) || 0, grade: grade(qid, body.value) };
      s.answers.push(rec);
      dev.answered++;
      save(s);
      return respond(200, { ok: 1, grade: rec.grade });
    }

    if (p === 'points') {
      const dev = findDev(s, body.token);
      if (!dev) return respond(401, { error: '设备未登记' });
      if (dev.status !== 'active') return respond(403, { error: '尚未获得教师放行' });
      if (s.stage < 3) return respond(403, { error: `还没到「${STAGES[3].name}」` });
      if (s.lockPast && s.stage > 3) return respond(403, { error: `「${STAGES[3].name}」已锁定，不能再改` });
      const clean = (Array.isArray(body.points) ? body.points : [])
        .map((x) => ({ t: Number(x.t), T: Number(x.T) }))
        .filter((x) => Number.isFinite(x.t) && Number.isFinite(x.T) && x.t >= 0 && x.t <= 240 && x.T > -20 && x.T < 120)
        .map((x) => ({ t: +x.t.toFixed(2), T: +x.T.toFixed(2), ts: now() }))
        .sort((a, b) => a.t - b.t);
      s.points[dev.id] = clean;
      save(s);
      return respond(200, { ok: 1, n: clean.length });
    }

    if (p === 'attempt') {
      const dev = findDev(s, body.token);
      if (!dev) return respond(401, { error: '未放行' });
      s.attempts.push({ deviceId: dev.id, model: body.model, mad: body.mad, ts: now() });
      return respond(200, { ok: 1 });
    }

    if (p === 't/login') {
      if (String(body.pin) !== s.teacherPin) return respond(403, { error: 'PIN 不正确（演示 PIN 见入口页）' });
      return respond(200, { token: 'demo-teacher' });
    }

    const isTeacher = (t) => t === 'demo-teacher' || t === 'demo';
    if (p === 't/snapshot') {
      if (!isTeacher(q.get('t'))) return respond(401, { error: 'unauthorized' });
      return respond(200, snapshot(s));
    }

    if (p === 't/act') {
      if (!isTeacher(body.t)) return respond(401, { error: 'unauthorized' });
      const act = String(body.action || '');

      if (act === 'approve') {
        const ids = body.all
          ? Object.values(s.devices).filter((d) => d.status === 'pending').map((d) => d.id)
          : [String(body.deviceId)];
        ids.forEach((id) => {
          const d = s.devices[id];
          if (!d) return;
          d.status = 'active';
          logEvent(s, 'approve', `${d.group} 已放行`);
        });
        save(s);
        return respond(200, { ok: 1, n: ids.length });
      }
      if (act === 'kick') {
        const d = s.devices[String(body.deviceId)];
        if (d) { d.status = 'kicked'; logEvent(s, 'kick', `${d.group} 被移出`); save(s); }
        return respond(200, { ok: 1 });
      }
      if (act === 'stage') {
        const st = Math.max(s.stage === 0 ? 0 : 1, Math.min(9, Number(body.stage)));
        s.stage = st;
        logEvent(s, 'stage', `推进到「${STAGES[st].name}」`);
        save(s);
        return respond(200, { ok: 1, stage: st });
      }
      if (act === 'config') {
        const patch = body.patch || {};
        Object.assign(s.config, {
          ...(patch.className != null ? { className: String(patch.className).slice(0, 40) } : {}),
          ...(patch.roomTemp != null ? { roomTemp: Math.max(0, Math.min(40, Number(patch.roomTemp))) } : {}),
          ...(patch.t0 != null ? { t0: Math.max(40, Math.min(100, Number(patch.t0))) } : {}),
          ...(patch.target != null ? { target: Math.max(20, Math.min(90, Number(patch.target))) } : {}),
          ...(patch.points != null ? { points: Math.max(3, Math.min(12, Number(patch.points))) } : {}),
          ...(patch.interval != null ? { interval: Math.max(0.5, Math.min(5, Number(patch.interval))) } : {})
        });
        save(s);
        return respond(200, { config: s.config });
      }
      if (act === 'lock') {
        s.lockPast = !!body.on;
        logEvent(s, 'lock', s.lockPast ? '已锁定讲完的环节（只读）' : '已解锁，允许回改');
        save(s);
        return respond(200, { ok: 1, lockPast: s.lockPast });
      }
      if (act === 'note') {
        const group = String(body.group || '');
        const text = String(body.text || '').slice(0, 800);
        const push = !!body.push;
        s.notes[group] = { text, pushed: push, at: now() };
        if (push) logEvent(s, 'note', `给${group}的小结已发送`);
        if (push && s.stage === 8) { s.stage = 9; logEvent(s, 'stage', '进入「课堂小结」'); }
        save(s);
        return respond(200, { ok: 1, group, note: s.notes[group] });
      }
      if (act === 'note_all') {
        const push = !!body.push;
        let n = 0;
        Object.keys(s.notes).forEach((g) => { if (s.notes[g] && s.notes[g].text) { s.notes[g].pushed = push; n++; } });
        if (push && s.stage === 8) { s.stage = 9; logEvent(s, 'stage', '进入「课堂小结」'); }
        logEvent(s, 'note', push ? `全班 ${n} 份小结已发送` : `撤回全班小结（${n} 份）`);
        save(s);
        return respond(200, { ok: 1, n });
      }
      if (act === 'note_edit') {
        (Array.isArray(body.notes) ? body.notes : []).forEach((it) => {
          const g = String(it.group || '');
          if (!g) return;
          const prev = s.notes[g] || {};
          s.notes[g] = { text: String(it.text || '').slice(0, 800), pushed: !!prev.pushed, at: now() };
        });
        save(s);
        return respond(200, { ok: 1 });
      }
      if (act === 'close') { s.room.closed = true; logEvent(s, 'close', '课堂已结束'); save(s); return respond(200, { ok: 1 }); }
      if (act === 'reopen') { s.room.closed = false; save(s); return respond(200, { ok: 1 }); }
      if (act === 'reset') {
        s.answers = []; s.points = {}; s.attempts = []; s.notes = {}; s.events = []; s.seq = 0;
        Object.values(s.devices).forEach((d) => { if (d.status !== 'pending') d.answered = 0; });
        logEvent(s, 'reset', '已清空本次作答');
        save(s);
        return respond(200, { ok: 1 });
      }
      return respond(400, { error: '未知操作' });
    }

    return respond(404, { error: 'not found' });
  }

  /* ---------------- 拦截 fetch 与 EventSource ---------------- */
  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('/api/') === -1) return realFetch(input, init);
    try {
      return handle(new URL(url, location.href), init || {});
    } catch (e) {
      return Promise.reject(e);
    }
  };

  /* 学生/教师的实时通道：用 BroadcastChannel 模拟 SSE */
  const RealES = window.EventSource;
  class DemoES {
    constructor(url) {
      this.url = String(url);
      this.handlers = {};
      this.dead = false;
      const s0 = state();
      this.token = (this.url.match(/token=([^&]+)/) || [])[1] || null;
      this.isTeacher = this.url.indexOf('/api/t/live') >= 0;
      const dev = this.token ? findDev(s0, decodeURIComponent(this.token)) : null;
      this.devId = dev ? dev.id : null;
      this.last = this.snap(s0);
      this.onmsg = () => this.tick();
      if (bc) bc.addEventListener('message', this.onmsg);
      window.addEventListener('storage', this.onmsg);
      setTimeout(() => this.fire('hello', this.isTeacher ? { ok: 1 } : { status: dev ? dev.status : 'pending', stage: s0.stage }), 30);
    }
    snap(s) {
      const dev = this.devId ? s.devices[this.devId] : null;
      const note = dev ? s.notes[dev.group] : null;
      return {
        stage: s.stage, lock: s.lockPast, status: dev ? dev.status : null,
        noteKey: note && note.pushed ? note.at + '|' + note.text : null
      };
    }
    tick() {
      if (this.dead) return;
      const s = state();
      const cur = this.snap(s);
      if (cur.stage !== this.last.stage) this.fire('stage', { stage: cur.stage });
      if (cur.lock !== this.last.lock) this.fire('lock', { lockPast: cur.lock });
      if (!this.isTeacher) {
        if (cur.status && cur.status !== this.last.status) {
          if (cur.status === 'active') this.fire('approved', { status: 'active' });
          if (cur.status === 'kicked') this.fire('kicked', {});
        }
        if (cur.noteKey !== this.last.noteKey) {
          const dev = s.devices[this.devId];
          const n = dev ? s.notes[dev.group] : null;
          this.fire('note', { group: dev ? dev.group : null, note: n && n.pushed ? { text: n.text, at: n.at, data: transcriptFor(s, dev) } : null });
        }
      } else {
        this.fire('event', { kind: 'poke', text: '' });
      }
      this.last = cur;
    }
    fire(type, data) {
      const list = this.handlers[type] || [];
      const ev = { type, data: JSON.stringify(data) };
      list.forEach((fn) => { try { fn(ev); } catch (e) { /* ignore */ } });
    }
    addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); }
    removeEventListener(type, fn) {
      const list = this.handlers[type] || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    }
    close() {
      this.dead = true;
      if (bc) bc.removeEventListener('message', this.onmsg);
      window.removeEventListener('storage', this.onmsg);
    }
  }
  window.EventSource = function (url) { return new DemoES(url); };
  window.EventSource.prototype = RealES ? RealES.prototype : Object.prototype;

  /* 演示环境没有服务端：导出按钮改成浏览器本地生成 */
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href*="/api/t/export"]');
    if (!a) return;
    e.preventDefault();
    const s = state();
    if (a.href.indexOf('fmt=json') >= 0) {
      const blob = new Blob(['\ufeff' + JSON.stringify(s, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = 'tealab-demo.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      return;
    }
    const rows = [['茶温实验台 · 演示导出'], ['组号', '题目', '作答', '提交时间']];
    s.answers.forEach((a) => {
      const d = s.devices[a.deviceId] || { group: '?' };
      const v = Array.isArray(a.value) ? a.value.join('|') : typeof a.value === 'object' ? JSON.stringify(a.value) : String(a.value);
      rows.push([d.group, a.qid, v, new Date(a.ts).toLocaleString('zh-CN')]);
    });
    const csv = '\ufeff' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'tealab-demo.csv'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  });
})();
