/* 多益單字天天背 — vanilla JS PWA. All progress is stored in localStorage on this device. */
'use strict';
const WORDS = (window.WORDS || []).slice();
const BY_ID = new Map(WORDS.map(w => [w.id, w]));
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.random() * a.length | 0];
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ---------- dates ---------- */
const fmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => fmt(new Date());
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return fmt(new Date(y, m - 1, d + n)); };

/* ---------- storage ---------- */
const KEY = 'eng-vocab-v1';
const DEFAULT = () => ({
  settings: { perDay: 15, levels: [1, 2, 3, 4, 5], rate: 0.9, accent: 'en-US' },
  progress: {},   // id -> {box, due, seen, right, wrong}
  days: {},       // date -> {ids:[], quiz:{score,total}|null}
  mistakes: {},   // id -> {count, ok, last}
  streak: { n: 0, last: '' },
});
let S;
function load() {
  try { S = Object.assign(DEFAULT(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { S = DEFAULT(); }
  S.settings = Object.assign(DEFAULT().settings, S.settings);
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('無法儲存進度（瀏覽器儲存已被停用）'); } }
load();

let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }

/* ---------- speech ---------- */
const TTS = {
  ok: 'speechSynthesis' in window, voices: [],
  init() {
    if (!this.ok) return;
    const f = () => { this.voices = speechSynthesis.getVoices(); };
    f(); speechSynthesis.addEventListener?.('voiceschanged', f);
  },
  voice() {
    const lang = S.settings.accent, base = lang.slice(0, 2);
    const vs = this.voices.filter(v => v.lang.replace('_', '-').startsWith(lang));
    const good = v => /natural|online|google|aria|jenny|guy|samantha|daniel|serena|karen/i.test(v.name);
    return vs.find(good) || vs[0] || this.voices.find(v => v.lang.startsWith(base)) || null;
  },
  say(text, slow, btn) {
    if (!this.ok) { toast('這個瀏覽器不支援語音朗讀'); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = S.settings.accent; const v = this.voice(); if (v) u.voice = v;
    u.rate = slow ? Math.max(0.5, S.settings.rate - 0.35) : S.settings.rate;
    document.querySelectorAll('.speak.playing').forEach(b => b.classList.remove('playing'));
    if (btn) { btn.classList.add('playing'); u.onend = u.onerror = () => btn.classList.remove('playing'); }
    speechSynthesis.speak(u);
  },
};
TTS.init();
document.addEventListener('click', e => {
  const b = e.target.closest('[data-say]'); if (!b) return;
  e.stopPropagation();
  TTS.say(b.dataset.say, b.dataset.slow === '1', b);
});
const speakBtn = (txt, cls = '', slow = false) =>
  `<button class="speak ${cls}${slow ? ' slow' : ''}" data-say="${esc(txt)}" ${slow ? 'data-slow="1"' : ''} aria-label="${slow ? '慢速播放' : '播放發音'}">${slow ? '🐢' : '🔊'}</button>`;

/* ---------- word helpers ---------- */
const kkOf = w => w.k ? esc(w.k.replace(/`/g, 'ˈ')) : '';
const meaningOf = w => { const z = (w.p || []).map(x => x.z).filter(Boolean); return [...new Set(z)].join('；'); };
const posLabel = w => (w.p || []).map(x => x.p).join('/');
function hlRegex(w) { return new RegExp('\\b' + reEsc(w.w.replace(/\s+/g, ' ')).replace(/ /g, '\\s+') + '\\w*', 'i'); }
function hlExample(w) {
  const re = hlRegex(w), t = w.e || '';
  const m = t.match(re);
  if (!m) return esc(t);
  return esc(t.slice(0, m.index)) + '<mark>' + esc(m[0]) + '</mark>' + esc(t.slice(m.index + m[0].length));
}
function clozeOf(w) {
  const t = w.e || ''; const m = t.match(hlRegex(w)); if (!m) return null;
  return esc(t.slice(0, m.index)) + '<span class="blank"></span>' + esc(t.slice(m.index + m[0].length));
}
const pool = () => WORDS.filter(w => S.settings.levels.includes(w.l));

function wordCard(w, opts = {}) {
  const rel = (w.r || []).map(r => `<span class="chip">${esc(r)}</span>`).join('');
  return `<div class="card wc">
    <div class="head"><span class="word">${esc(w.w)}</span>${speakBtn(w.w)}${speakBtn(w.w, '', true)}</div>
    <div class="kk">${kkOf(w)}</div>
    ${(w.p || []).map(x => `<div class="pos"><span class="tag">${esc(x.p)}</span><span class="zh">${esc(x.z || (w.p.find(y => y.z) || {}).z || '')}</span></div>`).join('')}
    ${w.e ? `<div class="ex"><div class="row"><div class="en grow">${hlExample(w)}</div>${speakBtn(w.e, 'sm')}${speakBtn(w.e, 'sm', true)}</div>
      <div class="cn">${esc(w.z || '')}</div></div>` : ''}
    ${rel ? `<div class="chips">${rel}</div>` : ''}
    ${w.t ? `<div class="box note"><b>補充</b>${esc(w.t)}</div>` : ''}
    ${w.g ? `<div class="box"><b>文法重點</b>${esc(w.g)}</div>` : ''}
    ${opts.extra || ''}
  </div>`;
}

/* ---------- daily plan ---------- */
function usedIds() { const s = new Set(); Object.values(S.days).forEach(d => d.ids.forEach(i => s.add(i))); return s; }
function ensureToday() {
  const t = today();
  if (!S.days[t]) S.days[t] = { ids: [], quiz: null };
  if (!S.days[t].ids.length) addNew(S.settings.perDay);
  return S.days[t];
}
function addNew(n) {
  const t = today(), used = usedIds();
  const fresh = pool().filter(w => !used.has(w.id)).slice(0, n);
  S.days[t].ids.push(...fresh.map(w => w.id));
  save(); return fresh.length;
}
function dueIds(excl = new Set()) {
  const t = today();
  return Object.entries(S.progress).filter(([id, p]) => p.due <= t && !excl.has(id) && BY_ID.has(id)).map(([id]) => id)
    .sort((a, b) => S.progress[a].due.localeCompare(S.progress[b].due));
}

/* ---------- SRS ---------- */
const INTERVALS = [1, 1, 2, 4, 7, 15, 30];
function grade(id, correct) {
  const p = S.progress[id] || (S.progress[id] = { box: 0, due: today(), seen: 0, right: 0, wrong: 0 });
  p.seen++; correct ? p.right++ : p.wrong++;
  p.box = correct ? Math.min(p.box + 1, 6) : 0;
  p.due = addDays(today(), INTERVALS[p.box]);
  const m = S.mistakes[id];
  if (!correct) { const x = S.mistakes[id] || (S.mistakes[id] = { count: 0, ok: 0, last: '' }); x.count++; x.ok = 0; x.last = today(); }
  else if (m) { m.ok++; if (m.ok >= 2) delete S.mistakes[id]; }
}
function touchStreak() {
  const t = today();
  if (S.streak.last === t) return;
  S.streak.n = S.streak.last === addDays(t, -1) ? S.streak.n + 1 : 1;
  S.streak.last = t;
}

/* ---------- quiz engine ---------- */
let Q = null; // active quiz session
const TYPE_NAME = { en2zh: '看單字，選中文', zh2en: '看中文，選單字', listen: '聽發音，選單字', cloze: '例句填空，選單字', spell: '拼寫：聽發音／看中文，輸入單字' };

function distractors(w, n = 3, key = 'w') {
  const same = pool().filter(x => x.id !== w.id && x.w.toLowerCase() !== w.w.toLowerCase() && meaningOf(x) !== meaningOf(w));
  const p0 = w.p?.[0]?.p;
  const a = shuffle(same.filter(x => x.p?.[0]?.p === p0)), b = shuffle(same.filter(x => x.p?.[0]?.p !== p0));
  const out = []; const seen = new Set();
  for (const x of [...a, ...b]) { const v = key === 'w' ? x.w.toLowerCase() : meaningOf(x); if (seen.has(v)) continue; seen.add(v); out.push(x); if (out.length >= n) break; }
  return out;
}
function makeQ(id, type, retry = false) {
  const w = BY_ID.get(id); if (!w) return null;
  if (type === 'cloze' && !clozeOf(w)) type = 'listen';
  const q = { id, type, retry, w };
  if (type === 'en2zh') {
    const ds = distractors(w, 3, 'z');
    q.opts = shuffle([w, ...ds]).map(x => ({ id: x.id, t: meaningOf(x) }));
  } else if (type === 'zh2en' || type === 'listen' || type === 'cloze') {
    const ds = distractors(w, 3, 'w');
    q.opts = shuffle([w, ...ds]).map(x => ({ id: x.id, t: x.w }));
  }
  if (q.opts && q.opts.length < 2) return null;
  return q;
}
function startQuiz(mode) {
  const day = ensureToday(); const items = [];
  const hasCloze = id => !!clozeOf(BY_ID.get(id));
  if (mode === 'daily') {
    const newIds = day.ids.filter(id => BY_ID.has(id));
    const rev = dueIds(new Set(newIds)).slice(0, 12);
    newIds.forEach(id => { items.push([id, 'en2zh']); items.push([id, hasCloze(id) ? 'cloze' : 'listen']); });
    rev.forEach(id => items.push([id, pick(['zh2en', 'listen', hasCloze(id) ? 'cloze' : 'en2zh', 'en2zh'])]));
  } else if (mode === 'review') {
    dueIds().slice(0, 25).forEach(id => items.push([id, pick(['zh2en', 'listen', hasCloze(id) ? 'cloze' : 'en2zh', 'en2zh'])]));
  } else if (mode === 'mistakes') {
    Object.entries(S.mistakes).filter(([id]) => BY_ID.has(id)).sort((a, b) => b[1].count - a[1].count).slice(0, 20)
      .forEach(([id]) => items.push([id, pick(['spell', 'listen', 'zh2en', hasCloze(id) ? 'cloze' : 'en2zh', 'en2zh'])]));
  }
  if (!items.length) { toast(mode === 'mistakes' ? '目前沒有錯題，太棒了！' : '目前沒有可測驗的單字'); return; }
  let queue = shuffle(items);
  // avoid the same word twice in a row where possible
  for (let i = 1; i < queue.length; i++) if (queue[i][0] === queue[i - 1][0]) { const j = queue.findIndex((x, k) => k > i && x[0] !== queue[i - 1][0]); if (j > 0) [queue[i], queue[j]] = [queue[j], queue[i]]; }
  Q = { mode, queue, i: 0, total: queue.length, right: 0, graded: new Set(), wrongIds: [], answered: false, cur: null };
  nextQ();
}
function nextQ() {
  while (Q.i < Q.queue.length) {
    const [id, type, retry] = Q.queue[Q.i];
    const q = makeQ(id, type, retry);
    if (q) { Q.cur = q; Q.answered = false; Q.i++; renderQ(); return; }
    Q.i++; Q.total--;
  }
  finishQuiz();
}
function answer(choice) {
  if (!Q || Q.answered) return;
  const q = Q.cur; Q.answered = true;
  let correct;
  if (q.type === 'spell') correct = choice.trim().toLowerCase().replace(/\s+/g, ' ') === q.w.w.toLowerCase();
  else correct = q.opts[choice].id === q.id;
  q.chosen = choice; q.correct = correct;
  if (!q.retry) {
    if (!Q.graded.has(q.id)) { Q.graded.add(q.id); grade(q.id, correct); }
    else if (!correct) grade(q.id, false);
    if (correct) Q.right++; else { if (!Q.wrongIds.includes(q.id)) Q.wrongIds.push(q.id); const t = pick(['spell', 'listen', 'zh2en']); Q.queue.push([q.id, t, true]); Q.total++; }
    touchStreak(); save(); updateChrome();
  }
  renderQ();
}
function finishQuiz() {
  const day = ensureToday();
  const firstTry = [...Q.graded].length;
  const wrong = Q.wrongIds.length;
  if (Q.mode === 'daily') day.quiz = { score: firstTry - wrong, total: firstTry };
  touchStreak(); save(); updateChrome();
  const res = { mode: Q.mode, total: firstTry, right: firstTry - wrong, wrongIds: Q.wrongIds.slice() };
  Q = null; renderResult(res);
}

/* ---------- views ---------- */
let TAB = 'today', STUDY = null;
const app = $('#app');
function updateChrome() {
  $('#streak').textContent = '🔥 ' + (S.streak.last === today() || S.streak.last === addDays(today(), -1) ? S.streak.n : 0);
  const m = Object.keys(S.mistakes).filter(id => BY_ID.has(id)).length, b = $('#mbadge');
  b.hidden = !m; b.textContent = m;
}
function setTab(t) {
  TAB = t; STUDY = null; if (Q && t !== 'quiz') Q = null;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  render(); window.scrollTo(0, 0);
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });
function render() {
  updateChrome();
  if (!WORDS.length) { app.innerHTML = `<div class="card empty">尚未載入單字資料（data/words.js）。</div>`; return; }
  if (Q) return renderQ();
  ({ today: viewToday, quiz: viewQuiz, mistakes: viewMistakes, stats: viewStats })[TAB]();
}

function viewToday() {
  const day = ensureToday(); const ids = day.ids.filter(id => BY_ID.has(id));
  const due = dueIds(new Set(ids)).length;
  if (STUDY !== null) return renderStudy(ids);
  const remaining = pool().filter(w => !usedIds().has(w.id)).length;
  app.innerHTML = `
  <div class="card">
    <h2>${esc(new Date().toLocaleDateString('zh-TW', { month: 'long', day: 'numeric', weekday: 'long' }))}</h2>
    <div class="mute small">今日新單字 ${ids.length} 個 · 待複習 ${due} 個 · 題庫剩 ${remaining} 個新字</div>
    <div class="stats" style="margin-top:12px">
      <div><b>${ids.length}</b>今日新字</div><div><b>${due}</b>待複習</div>
      <div><b>${day.quiz ? day.quiz.score + '/' + day.quiz.total : '—'}</b>今日測驗</div>
    </div>
    <div class="nav"><button class="btn pri" data-act="study">📖 開始學習</button><button class="btn pri" data-act="quiz-daily">✏️ 今日測驗</button></div>
  </div>
  <div class="card"><h3>今天的單字（點一下展開詳細內容）</h3>
    ${ids.length ? ids.map((id, i) => { const w = BY_ID.get(id); return `<div class="wl"><div class="main" data-act="study" data-i="${i}">
      <div><span class="w">${esc(w.w)}</span> <span class="kk">${kkOf(w)}</span></div><div class="z">${esc(posLabel(w))} ${esc(meaningOf(w))}</div></div>${speakBtn(w.w, 'sm')}</div>`; }).join('')
      : '<div class="empty">沒有新單字了，已學完所選等級！可到「進度設定」調整等級。</div>'}
    <div class="nav"><button class="btn" data-act="more">＋ 再學 5 個</button></div>
  </div>`;
}
function renderStudy(ids) {
  const i = Math.min(STUDY, ids.length - 1), w = BY_ID.get(ids[i]);
  if (!w) { STUDY = null; return viewToday(); }
  app.innerHTML = `
  <div class="row small mute"><button class="btn ghost" data-act="back">← 返回</button><span class="grow"></span>${i + 1} / ${ids.length}</div>
  <div class="dots">${ids.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'done' : ''}"></i>`).join('')}</div>
  ${wordCard(w)}
  <div class="nav"><button class="btn" data-act="prev" ${i === 0 ? 'disabled' : ''}>← 上一個</button>
    ${i < ids.length - 1 ? '<button class="btn pri" data-act="next">下一個 →</button>' : '<button class="btn pri" data-act="quiz-daily">完成，去測驗 ✏️</button>'}</div>`;
  STUDY = i;
}

function viewQuiz() {
  const day = ensureToday(); const newN = day.ids.length, due = dueIds(new Set(day.ids)).length, mis = Object.keys(S.mistakes).length;
  app.innerHTML = `
  <div class="card"><h2>今日測驗</h2><p class="mute small">包含今天的 ${newN} 個新字（每字 2 題）＋ 最多 12 個到期複習字。答錯的字會自動加入錯題本，並在本回合結尾再考一次。</p>
    <button class="btn pri big" data-act="quiz-daily">開始今日測驗</button></div>
  <div class="card"><h2>複習測驗</h2><p class="mute small">依遺忘曲線（1、2、4、7、15、30 天）排程，目前有 ${due + (day.ids.length ? 0 : 0)} 個字到期。</p>
    <button class="btn big" data-act="quiz-review" ${due ? '' : 'disabled'}>複習到期單字</button></div>
  <div class="card"><h2>錯題加強</h2><p class="mute small">目前錯題 ${mis} 個。拼寫、聽力、填空混合練習；連續答對 2 次即移出錯題本。</p>
    <button class="btn big" data-act="quiz-mistakes" ${mis ? '' : 'disabled'}>錯題加強練習</button></div>`;
}
function renderQ() {
  const q = Q.cur, w = q.w; const pct = Math.round((Q.i - (Q.answered ? 0 : 1)) / Q.total * 100);
  let body = '';
  if (q.type === 'en2zh') body = `<div class="q-prompt row">${esc(w.w)} ${speakBtn(w.w)}</div><div class="kk" style="margin:-8px 0 12px">${kkOf(w)}</div>`;
  if (q.type === 'zh2en') body = `<div class="q-prompt">${esc(posLabel(w))} ${esc(meaningOf(w))}</div>`;
  if (q.type === 'listen') body = `<div class="q-prompt row">請聽發音 ${speakBtn(w.w)}${speakBtn(w.w, '', true)}</div>`;
  if (q.type === 'cloze') body = `<div class="q-prompt sent">${clozeOf(w)}</div><div class="mute small" style="margin:-6px 0 12px">${esc(w.z || '')}</div>`;
  if (q.type === 'spell') body = `<div class="q-prompt row">${esc(meaningOf(w))} ${speakBtn(w.w)}</div>
      <input class="spell" id="spellIn" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="輸入英文單字" ${Q.answered ? 'disabled' : ''} value="${Q.answered ? esc(q.chosen) : ''}">
      ${Q.answered ? '' : '<div class="nav"><button class="btn pri" data-act="spell-ok">送出</button><button class="btn" data-act="spell-skip">不會</button></div>'}`;
  let opts = '';
  if (q.opts) opts = `<div class="opts">${q.opts.map((o, k) => {
    let cls = ''; if (Q.answered) { if (o.id === q.id) cls = 'ok'; else if (k === q.chosen) cls = 'bad'; }
    return `<button class="opt ${cls}" data-act="pick" data-k="${k}" ${Q.answered ? 'disabled' : ''}><kbd>${k + 1}</kbd><span>${esc(o.t)}</span></button>`;
  }).join('')}</div>`;
  let fb = '';
  if (Q.answered) fb = `<div class="fb ${q.correct ? 'ok' : 'bad'}"><div class="t">${q.correct ? '✔ 答對了！' : '✘ 答錯了'}</div>
     <div style="margin-top:6px"><b style="font-size:20px">${esc(w.w)}</b> <span class="kk">${kkOf(w)}</span> ${speakBtn(w.w, 'sm')}</div>
     <div>${esc(posLabel(w))} ${esc(meaningOf(w))}</div>
     ${w.e ? `<div style="margin-top:6px" class="row"><div class="grow">${hlExample(w)}<div class="mute small">${esc(w.z || '')}</div></div>${speakBtn(w.e, 'sm')}</div>` : ''}</div>
     <div class="nav"><button class="btn pri" data-act="next-q" id="nextQ">${Q.i >= Q.queue.length ? '看結果' : '下一題 →'}</button></div>`;
  app.innerHTML = `<div class="card">
    <div class="row small mute"><button class="btn ghost" data-act="quit">✕ 結束</button><span class="grow"></span>${Math.min(Q.i, Q.total)} / ${Q.total}${q.retry ? ' · 重考' : ''}</div>
    <div class="bar" style="margin:6px 0 14px"><i style="width:${pct}%"></i></div>
    <div class="q-type">${TYPE_NAME[q.type]}</div>${body}${opts}${fb}</div>`;
  if (!Q.answered) {
    if (q.type === 'listen' || q.type === 'spell') setTimeout(() => Q && Q.cur === q && TTS.say(w.w, false), 250);
    if (q.type === 'spell') $('#spellIn')?.focus();
  } else $('#nextQ')?.focus();
}
function renderResult(r) {
  const pct = r.total ? Math.round(r.right / r.total * 100) : 0;
  const msg = pct >= 90 ? '太厲害了！🎉' : pct >= 70 ? '不錯喔，繼續保持 👍' : '多練幾次就會熟了 💪';
  app.innerHTML = `<div class="card"><div class="score">${r.right} / ${r.total}</div><div style="text-align:center" class="mute">${pct}% · ${msg}</div></div>
   ${r.wrongIds.length ? `<div class="card"><h3>這回答錯的單字（已加入錯題本）</h3>${r.wrongIds.map(id => { const w = BY_ID.get(id); return `<div class="wl"><div class="main"><span class="w">${esc(w.w)}</span> <span class="kk">${kkOf(w)}</span><div class="z">${esc(posLabel(w))} ${esc(meaningOf(w))}</div></div>${speakBtn(w.w, 'sm')}</div>`; }).join('')}</div>` : ''}
   <div class="nav"><button class="btn" data-act="home">回今日學習</button>${r.wrongIds.length ? '<button class="btn pri" data-act="quiz-mistakes">錯題加強</button>' : ''}</div>`;
}

function viewMistakes() {
  const list = Object.entries(S.mistakes).filter(([id]) => BY_ID.has(id)).sort((a, b) => b[1].count - a[1].count);
  app.innerHTML = `<div class="card"><h2>錯題本</h2><div class="mute small">答錯會加入；之後連續答對 2 次就畢業。越常錯的排越前面。</div>
    <div class="nav"><button class="btn pri" data-act="quiz-mistakes" ${list.length ? '' : 'disabled'}>🎯 錯題加強練習</button></div></div>
    ${list.length ? list.map(([id, m]) => { const w = BY_ID.get(id);
      return `<details class="card"><summary><span class="w" style="font-weight:700">${esc(w.w)}</span> <span class="kk">${kkOf(w)}</span> · 錯 ${m.count} 次</summary>
      <div style="margin-top:8px">${wordCard(w, { extra: `<div class="nav"><button class="btn danger" data-act="drop" data-id="${esc(id)}">移出錯題本</button></div>` })}</div></details>`; }).join('')
      : '<div class="card empty">🎉 目前沒有錯題。測驗答錯的單字會自動出現在這裡。</div>'}`;
}

function viewStats() {
  const st = S.settings, prog = Object.values(S.progress);
  const right = prog.reduce((a, p) => a + p.right, 0), seen = prog.reduce((a, p) => a + p.seen, 0);
  const mastered = prog.filter(p => p.box >= 4).length, used = usedIds().size;
  const lvCount = l => WORDS.filter(w => w.l === l).length;
  app.innerHTML = `
  <div class="card"><h2>學習進度</h2><div class="stats" style="margin-top:8px">
    <div><b>${used}</b>已學單字</div><div><b>${mastered}</b>已熟悉</div><div><b>${seen ? Math.round(right / seen * 100) : 0}%</b>答對率</div>
    <div><b>${S.streak.n}</b>連續天數</div><div><b>${Object.keys(S.mistakes).length}</b>錯題</div><div><b>${WORDS.length}</b>題庫總數</div></div></div>
  <div class="card"><h2>設定</h2>
    <div class="set"><span>每天新單字<br><span class="mute small">建議 10–20 個</span></span>
      <input type="range" id="perDay" min="10" max="20" value="${st.perDay}"><b id="perDayV">${st.perDay}</b></div>
    <div class="set"><span>學習等級</span><div class="lv">${[1, 2, 3, 4, 5].map(l => `<label><input type="checkbox" data-lv="${l}" ${st.levels.includes(l) ? 'checked' : ''}><span>Lv${l}${lvCount(l) ? ' (' + lvCount(l) + ')' : ' (無)'}</span></label>`).join('')}</div></div>
    <div class="set"><span>口音</span><select id="accent"><option value="en-US" ${st.accent === 'en-US' ? 'selected' : ''}>美式 (US)</option><option value="en-GB" ${st.accent === 'en-GB' ? 'selected' : ''}>英式 (UK)</option></select></div>
    <div class="set"><span>朗讀速度</span><input type="range" id="rate" min="0.5" max="1.3" step="0.1" value="${st.rate}"><b id="rateV">${st.rate}</b></div>
    <div class="set"><span>測試發音</span>${speakBtn('Hello! Let us learn English together.', '')}</div>
  </div>
  <div class="card"><h2>備份 / 換裝置</h2><p class="mute small">進度只存在這台裝置的瀏覽器。要在手機與電腦之間同步，請匯出後在另一台匯入。</p>
    <div class="nav"><button class="btn" data-act="export">匯出進度</button><button class="btn" data-act="import">匯入進度</button></div>
    <input type="file" id="file" accept="application/json" hidden>
    <div class="nav"><button class="btn danger" data-act="reset">清除全部進度</button></div></div>`;
}

/* ---------- events ---------- */
app.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, ids = ensureToday().ids.filter(id => BY_ID.has(id));
  switch (a) {
    case 'study': STUDY = +b.dataset.i || 0; render(); window.scrollTo(0, 0); break;
    case 'back': STUDY = null; render(); break;
    case 'next': STUDY++; render(); window.scrollTo(0, 0); break;
    case 'prev': STUDY = Math.max(0, STUDY - 1); render(); window.scrollTo(0, 0); break;
    case 'more': { const n = addNew(5); toast(n ? `已加入 ${n} 個新單字` : '沒有更多新單字了'); render(); break; }
    case 'quiz-daily': case 'quiz-review': case 'quiz-mistakes':
      TAB = 'quiz'; STUDY = null; document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'quiz'));
      startQuiz(a.slice(5)); window.scrollTo(0, 0); break;
    case 'pick': answer(+b.dataset.k); break;
    case 'spell-ok': { const v = $('#spellIn').value; if (!v.trim()) { toast('請先輸入答案'); return; } answer(v); break; }
    case 'spell-skip': answer('(不會)'); break;
    case 'next-q': nextQ(); window.scrollTo(0, 0); break;
    case 'quit': if (confirm('要結束這次測驗嗎？已作答的結果會保留。')) { Q = null; render(); } break;
    case 'home': setTab('today'); break;
    case 'drop': delete S.mistakes[b.dataset.id]; save(); render(); break;
    case 'export': {
      const blob = new Blob([JSON.stringify(S)], { type: 'application/json' }), el = document.createElement('a');
      el.href = URL.createObjectURL(blob); el.download = `vocab-progress-${today()}.json`; el.click(); break;
    }
    case 'import': $('#file').click(); break;
    case 'reset': if (confirm('確定要清除所有學習進度嗎？此動作無法復原。')) { localStorage.removeItem(KEY); load(); toast('已清除'); render(); } break;
  }
});
app.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'file') {
    const f = t.files[0]; if (!f) return;
    f.text().then(s => { const o = JSON.parse(s); if (!o.progress || !o.settings) throw 0; S = Object.assign(DEFAULT(), o); save(); toast('匯入成功'); render(); }).catch(() => toast('檔案格式不正確'));
  }
  if (t.dataset.lv) {
    const l = +t.dataset.lv, set = new Set(S.settings.levels); t.checked ? set.add(l) : set.delete(l);
    if (!set.size) { set.add(l); t.checked = true; toast('至少要選一個等級'); }
    S.settings.levels = [...set].sort(); save();
  }
  if (t.id === 'accent') { S.settings.accent = t.value; save(); }
});
app.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'perDay') { S.settings.perDay = +t.value; $('#perDayV').textContent = t.value; save(); }
  if (t.id === 'rate') { S.settings.rate = +t.value; $('#rateV').textContent = t.value; save(); }
});
document.addEventListener('keydown', e => {
  if (!Q) return;
  const inSpell = e.target.id === 'spellIn';
  if (Q.cur.type === 'spell' && !Q.answered && inSpell && e.key === 'Enter') { e.preventDefault(); const v = e.target.value; if (v.trim()) answer(v); return; }
  if (inSpell) return;
  if (!Q.answered && Q.cur.opts && /^[1-4]$/.test(e.key)) { if (Q.cur.opts[+e.key - 1]) answer(+e.key - 1); }
  else if (Q.answered && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); nextQ(); }
  else if (e.key === ' ' || e.key.toLowerCase() === 'p') { e.preventDefault(); TTS.say(Q.cur.w.w, false); }
});

/* ---------- boot ---------- */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
render();
