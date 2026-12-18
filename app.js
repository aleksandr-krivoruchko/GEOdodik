const MODES = {
  m25: { kind: 'exam', count: 25, minutes: 20, title: '25 питань за 20 хвилин' },
  m50: { kind: 'exam', count: 50, minutes: 45, title: '50 питань за 45 хвилин' },
  mistakes: { kind: 'mistakes', title: 'Історія помилок' }
};
const PASS_SHARE = 0.9;           // допуск 10% помилок
const KEY_MISTAKES = 'geododik.mistakes';
const KEY_SESSION = 'geododik.session';
const KEY_HISTORY = 'geododik.history';
const HISTORY_LIMIT = 100;        // скільки останніх іспитів зберігати
const LETTERS = ['A', 'B', 'C', 'D'];

const app = document.getElementById('app');
let questions = [];
const byId = {};
let session = null;
let timerHandle = null;

/* ---------- helpers ---------- */
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  if (onClick) b.addEventListener('click', onClick);
  return b;
}
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch (e) {
    return fallback;
  }
}
function save(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch (e) { /* storage full or unavailable */ }
}
function getMistakes() {
  const m = load(KEY_MISTAKES, {});
  // прибрати id, яких уже немає в базі
  Object.keys(m).forEach((id) => { if (!byId[id]) delete m[id]; });
  return m;
}
const mistakesCount = () => Object.keys(getMistakes()).length;
function getHistory() {
  const h = load(KEY_HISTORY, []);
  return Array.isArray(h) ? h : [];
}
function fmtTime(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
function fmtDate(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const passMark = (total) => Math.ceil(total * PASS_SHARE - 1e-9);
function stopTimer() {
  if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
}
const scrollTop = () => window.scrollTo(0, 0);
function plural(n, one, few, many) {
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}
function stat(cls, value, label) {
  const s = el('div', 'card stat ' + cls);
  s.appendChild(el('div', 'n', String(value)));
  s.appendChild(el('div', 'l', label));
  return s;
}

/* ---------- home ---------- */
function renderHome() {
  stopTimer();
  app.innerHTML = '';
  const home = el('div', 'home');

  const head = el('div');
  head.appendChild(el('div', 'brand', 'Тренажер геодезиста · ' + questions.length + ' питань'));
  const h = el('h1', 'title');
  h.appendChild(document.createTextNode('Хто хоче стати '));
  h.appendChild(el('span', 'geo', 'ГЕО'));
  h.appendChild(document.createTextNode('додіком?'));
  head.appendChild(h);
  home.appendChild(head);

  const list = el('div', 'start-list');
  list.appendChild(startButton('25 питань', 'за 20 хвилин · допуск ≥ ' + passMark(25), true, () => startMode('m25')));
  list.appendChild(startButton('50 питань', 'за 45 хвилин · допуск ≥ ' + passMark(50), true, () => startMode('m50')));

  const mc = mistakesCount();
  const mb = startButton('Історія помилок',
    mc ? mc + ' ' + plural(mc, 'питання', 'питання', 'питань') + ' на повторення' : 'помилок поки немає',
    false, () => startMode('mistakes'));
  mb.disabled = mc === 0;
  list.appendChild(mb);

  const history = getHistory();
  const passed = history.filter((a) => a.passed).length;
  const hb = startButton('Історія іспитів',
    history.length
      ? history.length + ' ' + plural(history.length, 'спроба', 'спроби', 'спроб') + ' · складено ' + passed
      : 'іспитів поки немає',
    false, renderHistory);
  hb.disabled = history.length === 0;
  list.appendChild(hb);

  home.appendChild(list);
  home.appendChild(el('div', 'foot', 'Створено спеціально для Андрона де Ланжерона'));
  app.appendChild(home);
  scrollTop();
}
function startButton(big, small, primary, onClick) {
  const b = button('btn start-btn' + (primary ? ' btn-primary' : ''), null, onClick);
  b.appendChild(el('span', 'big', big));
  b.appendChild(el('span', 'small', small));
  return b;
}

/* ---------- session ---------- */
function startMode(mode) {
  const cfg = MODES[mode];
  let ids;
  if (cfg.kind === 'exam') {
    ids = shuffle(questions.map((q) => q.id)).slice(0, cfg.count);
  } else {
    // спершу питання з найбільшою кількістю помилок; однакові — у випадковому порядку
    const m = getMistakes();
    ids = shuffle(Object.keys(m).map(Number)).sort((a, b) => m[b] - m[a]);
    if (!ids.length) { renderHome(); return; }
  }
  session = {
    mode,
    ids,
    orders: ids.map(() => shuffle([0, 1, 2, 3])),
    answers: ids.map(() => null), // індекс оригінального варіанта
    index: 0,
    startedAt: Date.now(),
    endsAt: cfg.kind === 'exam' ? Date.now() + cfg.minutes * 60000 : null,
    revealed: false,
    finished: false
  };
  save(KEY_SESSION, session);
  renderQuestion();
}

function renderQuestion() {
  stopTimer();
  const cfg = MODES[session.mode];
  const i = session.index;
  const q = byId[session.ids[i]];
  const total = session.ids.length;
  const picked = session.answers[i];
  const isLast = i === total - 1;
  const practice = cfg.kind === 'mistakes';

  app.innerHTML = '';

  const top = el('div', 'topbar');
  const exit = button('icon-btn', '✕', confirmExit);
  exit.setAttribute('aria-label', 'Перервати');
  top.appendChild(exit);
  const counter = el('div', 'counter');
  counter.appendChild(el('b', null, String(i + 1)));
  counter.appendChild(document.createTextNode(' / ' + total));
  top.appendChild(counter);
  let timer = null;
  if (session.endsAt) {
    timer = el('div', 'timer', fmtTime(session.endsAt - Date.now()));
    top.appendChild(timer);
  } else {
    top.appendChild(el('div', 'timer', 'ПОВТОР'));
  }
  app.appendChild(top);

  const prog = el('div', 'progress');
  const bar = el('div');
  bar.style.width = (i / total * 100) + '%';
  prog.appendChild(bar);
  app.appendChild(prog);

  const card = el('div', 'card');
  let qid = 'ID ' + q.id;
  if (practice) {
    const errors = getMistakes()[q.id];
    if (errors) qid += ' · помилок: ' + errors;
  }
  card.appendChild(el('div', 'qid', qid));
  card.appendChild(el('p', 'qtext', q.question));
  app.appendChild(card);

  const opts = el('div', 'options');
  const nextBtn = button('btn btn-primary', isLast ? 'Завершити' : 'Далі');
  const feedback = el('div', 'feedback hidden');

  session.orders[i].forEach((orig, pos) => {
    const b = button('opt', null, () => {
      if (session.revealed) return;
      session.answers[i] = orig;
      save(KEY_SESSION, session);
      for (const c of opts.children) {
        c.classList.toggle('selected', Number(c.dataset.orig) === orig);
      }
      nextBtn.disabled = false;
    });
    b.appendChild(el('span', 'letter', LETTERS[pos]));
    b.appendChild(el('span', 'otext', q.options[orig]));
    b.dataset.orig = orig;
    if (picked === orig) b.classList.add('selected');
    opts.appendChild(b);
  });
  app.appendChild(opts);

  function reveal() {
    session.revealed = true;
    save(KEY_SESSION, session);
    const ans = session.answers[i];
    const ok = ans === q.correct;
    for (const c of opts.children) {
      const o = Number(c.dataset.orig);
      c.disabled = true;
      c.classList.remove('selected');
      if (o === q.correct) c.classList.add('correct');
      else if (o === ans) c.classList.add('wrong');
      else c.classList.add('dim');
    }
    feedback.textContent = ok ? '✓ ПРАВИЛЬНО' : '✕ НЕПРАВИЛЬНО';
    feedback.className = 'feedback ' + (ok ? 'ok' : 'bad');
    nextBtn.textContent = isLast ? 'Результат' : 'Далі';
  }

  const actions = el('div', 'exam-actions');
  actions.appendChild(feedback);
  if (practice) {
    nextBtn.textContent = 'Перевірити';
    if (session.revealed) reveal();
  }
  nextBtn.disabled = session.answers[i] == null;
  nextBtn.addEventListener('click', () => {
    if (session.answers[i] == null) return;
    if (practice && !session.revealed) { reveal(); return; }
    session.revealed = false;
    if (isLast) { finish(); return; }
    session.index++;
    save(KEY_SESSION, session);
    renderQuestion();
  });
  actions.appendChild(nextBtn);
  app.appendChild(actions);
  scrollTop();

  if (timer) {
    const tick = () => {
      const left = session.endsAt - Date.now();
      timer.textContent = fmtTime(left);
      timer.classList.toggle('low', left <= 60000);
      if (left <= 0) finish();
    };
    tick();
    if (!session.finished) timerHandle = setInterval(tick, 250);
  }
}

function confirmExit() {
  const ov = el('div', 'overlay');
  const c = el('div', 'card');
  c.appendChild(el('h3', null, 'Перервати?'));
  c.appendChild(el('p', 'muted', MODES[session.mode].kind === 'exam'
    ? 'Іспит не буде зараховано, відповіді не збережуться.'
    : 'Питання, на які ти вже відповів, оновлено в історії помилок.'));
  const row = el('div', 'row');
  row.appendChild(button('btn', 'Ні', () => ov.remove()));
  row.appendChild(button('btn btn-primary', 'Так', () => {
    ov.remove();
    if (MODES[session.mode].kind === 'mistakes') applyMistakes(session.index + (session.revealed ? 1 : 0));
    session = null;
    save(KEY_SESSION, null);
    renderHome();
  }));
  c.appendChild(row);
  ov.appendChild(c);
  ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}

// Оновити історію помилок за першими `upto` питаннями сесії.
function applyMistakes(upto) {
  const m = getMistakes();
  for (let k = 0; k < upto; k++) {
    const id = session.ids[k];
    if (session.answers[k] === byId[id].correct) delete m[id];
    else m[id] = (m[id] || 0) + 1;
  }
  save(KEY_MISTAKES, m);
}

function countRight(s) {
  return s.ids.filter((id, k) => s.answers[k] === byId[id].correct).length;
}

// Записати завершений іспит в історію іспитів.
function recordExam(s) {
  const total = s.ids.length;
  const right = countRight(s);
  const history = getHistory();
  history.unshift({
    mode: s.mode,
    at: s.finishedAt,
    right,
    total,
    passed: right >= passMark(total),
    timedOut: Boolean(s.endsAt && s.finishedAt >= s.endsAt),
    durationMs: s.finishedAt - s.startedAt
  });
  save(KEY_HISTORY, history.slice(0, HISTORY_LIMIT));
}

function finish() {
  if (!session || session.finished) return;
  stopTimer();
  session.finished = true;
  session.finishedAt = Math.min(Date.now(), session.endsAt || Infinity);
  applyMistakes(session.ids.length);
  if (MODES[session.mode].kind === 'exam') recordExam(session);
  save(KEY_SESSION, null);
  const overlay = document.querySelector('.overlay');
  if (overlay) overlay.remove();
  renderResult(session);
}

/* ---------- result ---------- */
function renderResult(s) {
  const cfg = MODES[s.mode];
  const total = s.ids.length;
  const wrong = [];
  s.ids.forEach((id, k) => {
    if (s.answers[k] !== byId[id].correct) wrong.push(k);
  });
  const right = total - wrong.length;

  app.innerHTML = '';
  let v;
  if (cfg.kind === 'exam') {
    const need = passMark(total);
    const passed = right >= need;
    v = el('div', 'card verdict ' + (passed ? 'pass' : 'fail'));
    v.appendChild(el('h1', null, passed ? 'Тепер ти справжній ГЕОдодік' : 'Поки що ти просто ДОДІК'));
    v.appendChild(el('div', 'score', right + ' / ' + total));
    const timeUsed = s.finishedAt - s.startedAt;
    const timedOut = s.endsAt && s.finishedAt >= s.endsAt;
    v.appendChild(el('div', 'muted mono',
      'Допуск ≥ ' + need + ' · ' + (timedOut ? 'час вийшов' : 'час ' + fmtTime(timeUsed))));
  } else {
    v = el('div', 'card verdict neutral');
    v.appendChild(el('h1', null, 'Повторення помилок'));
    v.appendChild(el('div', 'score', right + ' / ' + total));
    const left = mistakesCount();
    v.appendChild(el('div', 'muted mono', left ? 'В історії лишилось: ' + left : 'Історія помилок порожня'));
  }
  app.appendChild(v);

  const stats = el('div', 'stats');
  stats.appendChild(stat('ok', right, 'Правильних'));
  stats.appendChild(stat('bad', wrong.length, 'Неправильних'));
  app.appendChild(stats);

  const actions = el('div', 'result-actions');
  const again = button('btn btn-primary', 'Повторити', () => startMode(s.mode));
  if (cfg.kind === 'mistakes' && mistakesCount() === 0) again.disabled = true;
  actions.appendChild(again);
  actions.appendChild(button('btn', 'Головна', renderHome));
  app.appendChild(actions);

  if (!wrong.length) {
    app.appendChild(el('div', 'card perfect', 'Жодної помилки!'));
  } else {
    app.appendChild(el('div', 'section-title', 'Розбір неправильних'));
    const list = el('div', 'review');
    wrong.forEach((k) => {
      const q = byId[s.ids[k]];
      const ans = s.answers[k];
      const c = el('div', 'card');
      c.appendChild(el('div', 'qid', 'ID ' + q.id));
      c.appendChild(el('p', 'qtext', q.question));
      if (ans == null) c.appendChild(el('div', 'noanswer', 'БЕЗ ВІДПОВІДІ'));
      const opts = el('div', 'options static');
      s.orders[k].forEach((orig, pos) => {
        const cls = 'opt' + (orig === q.correct ? ' correct' : orig === ans ? ' wrong' : ' dim');
        const o = el('div', cls);
        o.appendChild(el('span', 'letter', LETTERS[pos]));
        o.appendChild(el('span', 'otext', q.options[orig]));
        opts.appendChild(o);
      });
      c.appendChild(opts);
      list.appendChild(c);
    });
    app.appendChild(list);
  }
  const up = button('to-top', '↑', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  up.setAttribute('aria-label', 'Нагору');
  app.appendChild(up);
  scrollTop();
  updateToTop();
}

// Кнопка «нагору» видна, лише коли сторінку прокручено вниз.
function updateToTop() {
  const up = document.querySelector('.to-top');
  if (up) up.classList.toggle('visible', window.scrollY > 300);
}
window.addEventListener('scroll', updateToTop, { passive: true });

/* ---------- exam history ---------- */
function renderHistory() {
  stopTimer();
  const history = getHistory();
  app.innerHTML = '';

  const top = el('div', 'topbar');
  const back = button('icon-btn', '←', renderHome);
  back.setAttribute('aria-label', 'Назад');
  top.appendChild(back);
  top.appendChild(el('h2', 'screen-title', 'Історія іспитів'));
  app.appendChild(top);

  const passed = history.filter((a) => a.passed).length;
  const avg = history.length
    ? Math.round(history.reduce((sum, a) => sum + a.right / a.total, 0) / history.length * 100)
    : 0;
  const summary = el('div', 'summary');
  summary.appendChild(stat('', history.length, 'Спроб'));
  summary.appendChild(stat('ok', passed, 'Складено'));
  summary.appendChild(stat('', avg + '%', 'Середній'));
  app.appendChild(summary);

  const list = el('div', 'history');
  history.forEach((a) => {
    const row = el('div', 'card attempt ' + (a.passed ? 'pass' : 'fail'));
    const info = el('div');
    info.appendChild(el('div', 'when', fmtDate(a.at)));
    const mode = MODES[a.mode];
    info.appendChild(el('div', 'what', mode ? mode.title : a.total + ' питань'));
    info.appendChild(el('div', 'when', a.timedOut ? 'час вийшов' : 'час ' + fmtTime(a.durationMs)));
    row.appendChild(info);
    const res = el('div', 'res');
    res.appendChild(el('div', 'pts', a.right + ' / ' + a.total));
    res.appendChild(el('div', 'tag', a.passed ? 'СКЛАДЕНО' : 'НЕ СКЛАДЕНО'));
    row.appendChild(res);
    list.appendChild(row);
  });
  app.appendChild(list);
  app.appendChild(button('btn', 'Головна', renderHome));
  scrollTop();
}

/* ---------- boot ---------- */
function resumeOrHome() {
  const s = load(KEY_SESSION, null);
  const valid = s && MODES[s.mode] && Array.isArray(s.ids) && s.ids.length &&
    s.ids.every((id) => byId[id]);
  if (!valid) { save(KEY_SESSION, null); renderHome(); return; }
  session = s;
  if (session.endsAt && Date.now() >= session.endsAt) { finish(); return; }
  renderQuestion();
}

fetch('questions.json', { cache: 'no-cache' })
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((data) => {
    questions = data;
    data.forEach((q) => { byId[q.id] = q; });
    resumeOrHome();
  })
  .catch(() => {
    app.innerHTML = '';
    const c = el('div', 'card');
    c.style.marginTop = '30vh';
    c.appendChild(el('p', null, 'Не вдалося завантажити питання. Перевір інтернет і онови сторінку.'));
    app.appendChild(c);
  });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
