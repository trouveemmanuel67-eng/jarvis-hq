// Bureau 3D. Le code du fil vient du hash, jamais du dépôt.

import {
  STATUS,
  TOPIC_RE,
  applyEnvelope,
  createState,
  demoState,
  formatNumber,
  formatPct,
  formatRelative,
  formatWhen,
  isDemo,
  lookFor,
  normalizeHash,
  viewModel,
} from './hq.js';
import { AVATAR_NAMES } from './avatars.js';

const TASK_LABEL = { working: 'En cours', waiting_user: 'Attend Manu', queued: 'En file' };
const CONN = { connecting: 'Connexion', live: 'Direct', retry: 'Reconnexion', down: 'Hors ligne' };

const app = document.querySelector('#app');
const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

let mode = 'gate';
let gateReason = '';
let state = createState();
let conn = 'connecting';
let note = '';
let busy = false;
let activeTopic = '';
let seen = new Set();
let live = null;
let token = 0;
let hiddenAt = 0;
let theme = 'day';
let selected = null;
let visiting = false;
let visitTimer = 0;
let office = null;
let pendingFloor = null;
let known = new Map();
let activity = [];
let overCard = false;
let hideTimer = 0;
let reduced = reducedQuery.matches;
let nextAnimate = false;

const clockFmt = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

app.addEventListener('click', onClick);
window.addEventListener('hashchange', () => { boot(); });
window.addEventListener('keydown', onKey);
window.addEventListener('resize', () => office?.resize());
document.addEventListener('visibilitychange', onVisible);
reducedQuery.addEventListener?.('change', () => {
  reduced = reducedQuery.matches;
  office?.setReducedMotion(reduced);
});
setInterval(tickTimes, 15000);
boot();

function boot() {
  const generation = ++token;
  closeSocket();
  stopVisit();
  teardownOffice();
  seen = new Set();
  note = '';
  busy = false;
  known = new Map();
  activity = [];
  selected = null;
  const key = normalizeHash(location.hash);
  if (!key) {
    enterGate('');
    return;
  }
  if (isDemo(key)) {
    activeTopic = '';
    mode = 'demo';
    gateReason = '';
    state = demoState(Date.now());
    seedActivity();
    remember();
    document.body.dataset.mode = 'demo';
    render();
    return;
  }
  if (!TOPIC_RE.test(key)) {
    enterGate('invalid');
    return;
  }
  activeTopic = key;
  mode = 'live';
  document.body.dataset.mode = 'live';
  state = createState();
  conn = 'connecting';
  render();
  connect(key, generation);
}

async function connect(topic, generation) {
  const pulled = await pull(topic, generation);
  if (generation !== token || pulled.ignored) return;
  busy = false;
  if (pulled.ok) {
    state = pulled.state;
    seen = pulled.seen;
    note = '';
    seedActivity();
    remember();
    render();
    openSse(topic, generation);
    return;
  }
  note = pulled.note || 'Le fil ne répond pas.';
  conn = pulled.status === 401 || pulled.status === 403 ? 'down' : 'retry';
  render();
  if (conn !== 'down') openSse(topic, generation);
}

async function refresh() {
  if (busy) return;
  if (mode === 'demo') {
    state = demoState(Date.now());
    seedActivity();
    remember();
    render();
    return;
  }
  if (mode !== 'live' || !activeTopic) return;
  busy = true;
  conn = 'connecting';
  render();
  const generation = ++token;
  closeSocket();
  await connect(activeTopic, generation);
}

async function pull(topic, generation) {
  try {
    const response = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}/json?poll=1&since=12h`, { cache: 'no-store' });
    if (generation !== token) return { ignored: true };
    if (!response.ok) return { ok: false, status: response.status, note: historyNote(response.status) };
    const text = await response.text();
    if (generation !== token) return { ignored: true };
    const next = createState();
    const nextSeen = new Set();
    for (const line of text.split(/\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try { applyEnvelope(next, JSON.parse(trimmed), nextSeen); } catch { /* ignore */ }
    }
    return { ok: true, state: next, seen: nextSeen };
  } catch {
    return { ok: false, note: 'L’historique des 12 h n’a pas pu être chargé.' };
  }
}

function openSse(topic, generation) {
  closeSocket();
  if (typeof EventSource !== 'function') {
    openWs(topic, generation);
    return;
  }
  const source = new EventSource(`https://ntfy.sh/${encodeURIComponent(topic)}/sse`);
  live = { kind: 'sse', raw: source, close: () => source.close() };
  source.onopen = () => {
    if (generation !== token) return;
    conn = 'live';
    render();
  };
  source.onerror = () => {
    if (generation !== token) return;
    if (source.readyState === EventSource.CLOSED) {
      closeSocket();
      openWs(topic, generation);
      return;
    }
    if (conn !== 'retry') {
      conn = 'retry';
      render();
    }
  };
  source.onmessage = (event) => {
    if (generation !== token) return;
    let envelope;
    try { envelope = JSON.parse(event.data); } catch { return; }
    if (!applyEnvelope(state, envelope, seen)) return;
    noteChanges();
    render();
  };
}

function openWs(topic, generation) {
  closeSocket();
  let socket;
  try { socket = new WebSocket(`wss://ntfy.sh/${encodeURIComponent(topic)}/ws`); }
  catch { conn = 'down'; render(); return; }
  live = { kind: 'ws', raw: socket, close: () => socket.close() };
  socket.onopen = () => { if (generation === token) { conn = 'live'; render(); } };
  socket.onmessage = (event) => {
    if (generation !== token || typeof event.data !== 'string') return;
    try {
      if (!applyEnvelope(state, JSON.parse(event.data), seen)) return;
      noteChanges();
      render();
    } catch { /* ignore */ }
  };
  socket.onerror = () => { if (generation === token && conn !== 'retry') { conn = 'retry'; render(); } };
  socket.onclose = () => {
    if (generation !== token) return;
    conn = 'retry';
    render();
    setTimeout(() => { if (generation === token) openWs(topic, generation); }, 4000);
  };
}

function closeSocket() {
  if (!live) return;
  const current = live;
  live = null;
  try { current.close(); } catch { /* déjà fermé */ }
}

function socketOpen() {
  if (!live) return false;
  if (live.kind === 'sse') return live.raw.readyState === EventSource.OPEN;
  if (live.kind === 'ws') return live.raw.readyState === WebSocket.OPEN;
  return false;
}

function onVisible() {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  if (mode !== 'live' || !activeTopic || busy) return;
  const away = hiddenAt ? Date.now() - hiddenAt : 0;
  if (!socketOpen() || away > 60000) refresh();
}

function historyNote(status) {
  if (status === 401 || status === 403) return 'Ce fil est réservé et refuse la lecture.';
  if (status === 404) return 'Ce fil est introuvable.';
  return `L’historique ne répond pas (${status}).`;
}

function render() {
  document.title = mode === 'demo' ? 'Bureau des bots — exemple' : 'Bureau des bots';
  document.body.dataset.mode = mode;
  document.body.dataset.theme = theme;
  if (mode === 'gate') {
    teardownOffice();
    app.replaceChildren(renderGate());
    return;
  }
  if (!app.querySelector('.shell')) app.replaceChildren(renderShell());
  updateHud();
  if (!office && !app.querySelector('.viewport').dataset.ready) mountOffice();
}

function renderGate() {
  return h('main', { class: 'gate' }, [
    h('p', { class: 'mark' }, 'Bureau des bots'),
    h('h1', {}, 'Le bureau est privé'),
    h('p', { class: 'lede' }, 'Ouvrez le lien complet, celui qui se termine par un # et le code du fil. Ce code n’est pas enregistré dans la page.'),
    gateReason === 'invalid'
      ? h('p', { class: 'note' }, 'Ce lien ne contient pas un code de fil valable. Il faut 1 à 64 lettres, chiffres, tirets ou underscores.')
      : null,
    h('a', { class: 'btn', href: '#demo' }, 'Voir un bureau d’exemple'),
  ]);
}

function renderShell() {
  return h('div', { class: 'shell' }, [
    h('div', { class: 'stage' }, [
      h('div', { class: 'viewport' }),
      h('div', { class: 'fallback', hidden: '' }, 'WebGL est indisponible. La liste des bots reste lisible dans les panneaux.'),
      h('p', { class: 'loading' }, 'Ouverture du bureau…'),
    ]),
    h('header', { class: 'topbar' }, [
      h('div', { class: 'brand' }, [
        h('span', { class: 'logo', 'aria-hidden': 'true' }),
        h('div', {}, [
          h('p', { class: 'brand-name' }, 'Bureau des bots'),
          h('p', { class: 'live' }, [
            h('span', { class: 'live-dot', 'aria-hidden': 'true' }),
            h('span', { class: 'live-label' }, 'Direct'),
            ' ',
            h('time', { class: 'clock' }, parisClock()),
          ]),
        ]),
      ]),
      h('div', { class: 'seg' }, [
        seg('day', 'Jour'),
        seg('night', 'Nuit'),
        h('button', { type: 'button', class: 'seg-btn', 'data-action': 'visit' }, 'Visite'),
        h('button', { type: 'button', class: 'text-btn', 'data-action': 'refresh' }, 'Actualiser'),
      ]),
    ]),
    h('div', { class: 'pills' }),
    h('div', { class: 'banner-slot' }),
    h('div', { class: 'alert-slot' }),
    h('aside', { class: 'panel left' }),
    h('aside', { class: 'panel right' }),
    h('aside', { class: 'panel activity' }),
    h('aside', { class: 'panel usage' }),
    h('div', { class: 'help' }, [
      h('p', {}, 'Glisser pour tourner · clic droit pour déplacer · molette pour zoomer · ↑↓ pour changer d’étage'),
      h('div', { class: 'zooms' }, [
        h('button', { type: 'button', class: 'zoom', 'data-action': 'zoom', 'data-dir': '1', 'aria-label': 'Zoomer' }, '+'),
        h('button', { type: 'button', class: 'zoom', 'data-action': 'zoom', 'data-dir': '-1', 'aria-label': 'Dézoomer' }, '−'),
      ]),
    ]),
    h('aside', { class: 'hover-card', hidden: '' }),
    h('nav', { class: 'drawers' }, [
      drawer('left', 'Étages'),
      drawer('right', 'Bots'),
      drawer('activity', 'Activité'),
      drawer('usage', 'Conso'),
    ]),
  ]);
}

function seg(value, label) {
  return h('button', { type: 'button', class: 'seg-btn', 'data-action': 'theme', 'data-value': value }, label);
}

function drawer(id, label) {
  return h('button', { type: 'button', class: 'drawer', 'data-action': 'drawer', 'data-panel': id }, label);
}

async function mountOffice() {
  const viewport = app.querySelector('.viewport');
  if (!viewport || viewport.dataset.ready) return;
  viewport.dataset.ready = '1';
  try {
    const mod = await import('./office3d.js');
    if (!mod.supportsWebGL()) throw new Error('webgl');
    office = mod.createOffice(viewport, {
      reducedMotion: reduced,
      onHover: (info) => showCard(info, false),
      onTap: (info) => showCard(info, true),
    });
    office.setTheme(theme);
    office.setReducedMotion(reduced);
    if (pendingFloor) office.setFloor(pendingFloor, { animate: false });
    app.querySelector('.loading')?.remove();
    app.querySelector('.fallback').hidden = true;
  } catch {
    office = null;
    app.querySelector('.loading')?.remove();
    const fallback = app.querySelector('.fallback');
    if (fallback) fallback.hidden = false;
  }
}

function teardownOffice() {
  if (office) {
    office.dispose();
    office = null;
  }
  pendingFloor = null;
}

function updateHud() {
  const view = viewModel(state);
  const floor = chooseFloor(view);
  selected = floor ? floor.number : null;
  const liveLabel = app.querySelector('.live-label');
  if (liveLabel) liveLabel.textContent = mode === 'demo' ? 'Exemple' : (CONN[conn] || 'Direct');
  const clock = app.querySelector('.clock');
  if (clock) clock.textContent = parisClock();
  app.querySelectorAll('[data-action="theme"]').forEach((button) => {
    button.classList.toggle('is-on', button.getAttribute('data-value') === theme);
  });
  app.querySelector('[data-action="visit"]')?.classList.toggle('is-on', visiting);
  const refreshBtn = app.querySelector('[data-action="refresh"]');
  if (refreshBtn) {
    refreshBtn.textContent = busy ? 'Actualisation…' : 'Actualiser';
    refreshBtn.disabled = busy;
  }
  fill(app.querySelector('.pills'), renderPills(view));
  fill(app.querySelector('.banner-slot'), mode === 'demo' ? renderBanner() : (note ? h('p', { class: 'note' }, note) : null));
  fill(app.querySelector('.alert-slot'), renderAlert(view));
  fill(app.querySelector('.left'), renderFloors(view, floor));
  fill(app.querySelector('.right'), renderFloorPanel(floor));
  fill(app.querySelector('.activity'), renderActivity());
  fill(app.querySelector('.usage'), renderUsage());
  syncOffice(nextAnimate);
  nextAnimate = false;
}

function chooseFloor(view) {
  if (!view.floors.length) return null;
  const current = view.floors.find((floor) => floor.number === selected);
  if (current) return current;
  return [...view.floors].sort((a, b) => b.bots.length - a.bots.length || b.number - a.number)[0];
}

function renderPills(view) {
  const counts = { working: 0, waiting_user: 0, error: 0, idle: 0 };
  for (const name of view.order) {
    const status = state.bots[name]?.status || 'idle';
    if (counts[status] != null) counts[status] += 1;
  }
  const bits = [
    `${counts.working} en cours`,
    `${counts.waiting_user} en attente`,
    `${counts.error} ${counts.error > 1 ? 'erreurs' : 'erreur'}`,
    `${counts.idle} au repos`,
  ];
  return h('p', { class: 'pill-row' }, bits.join(' · '));
}

function renderBanner() {
  return h('p', { class: 'example', role: 'status' }, [
    h('strong', {}, 'Exemple. '),
    'Aucun bot réel n’est connecté. Les noms et les chiffres sont fictifs.',
  ]);
}

function renderAlert(view) {
  const waiting = view.alerts.filter((name) => state.bots[name]?.status === 'waiting_user');
  if (!waiting.length) return null;
  const name = waiting[0];
  const extra = waiting.length > 1 ? ` · +${waiting.length - 1}` : '';
  return h('div', { class: 'need' }, [
    h('p', {}, [h('strong', {}, name), ` a besoin de toi${extra}`]),
    h('div', { class: 'need-actions' }, [
      h('button', { type: 'button', class: 'btn tiny', 'data-action': 'focus', 'data-bot': name }, 'Voir'),
      state.chat[name]
        ? h('a', { class: 'btn tiny ghost', href: state.chat[name] }, 'Ouvrir le chat')
        : null,
    ]),
  ]);
}

function renderFloors(view, current) {
  const floors = [...view.floors].sort((a, b) => b.number - a.number);
  return h('div', {}, [
    h('h2', {}, 'Étages'),
    h('div', { class: 'floor-list' }, floors.map((floor) => {
      const active = floor.bots.filter((name) => (state.bots[name]?.status || 'idle') !== 'idle').length;
      return h('button', {
        type: 'button',
        class: floor.number === current?.number ? 'floor-btn is-on' : 'floor-btn',
        'data-action': 'floor',
        'data-number': String(floor.number),
      }, [
        h('span', { class: 'num' }, String(floor.number)),
        h('span', { class: 'floor-copy' }, [
          h('span', { class: 'floor-name' }, floor.name),
          h('span', { class: 'dots' }, floor.bots.map((name) => h('i', {
            style: `background:${lookFor(state, name).color}`,
            'aria-hidden': 'true',
          }))),
        ]),
        h('span', { class: 'ratio' }, `${active}/${floor.bots.length}`),
      ]);
    })),
    h('details', { class: 'fold' }, [
      h('summary', {}, 'En attente de moi'),
      listOrEmpty(view.order.filter((name) => state.bots[name]?.status === 'waiting_user'), 'Personne n’attend.'),
    ]),
    h('details', { class: 'fold' }, [
      h('summary', {}, 'Terminés'),
      listOrEmpty(view.order.filter((name) => state.bots[name]?.status === 'done'), 'Rien de terminé.'),
    ]),
    h('details', { class: 'fold', open: '' }, [
      h('summary', {}, 'Routines'),
      renderRoutineFold(),
    ]),
  ]);
}

function listOrEmpty(names, empty) {
  if (!names.length) return h('p', { class: 'muted' }, empty);
  return h('ul', { class: 'mini' }, names.map((name) => h('li', {}, [
    h('button', { type: 'button', class: 'linkish', 'data-action': 'focus', 'data-bot': name }, nameLabel(name)),
  ])));
}

function renderRoutineFold() {
  const names = Object.keys(state.routines);
  if (!names.length) return h('p', { class: 'muted' }, 'Aucune routine.');
  return h('div', {}, names.map((name) => h('div', { class: 'routine-block' }, [
    h('p', { class: 'who' }, name),
    h('ul', { class: 'mini' }, state.routines[name].map((item) => h('li', {}, [
      h('span', { class: 'who' }, item.name),
      item.schedule ? h('span', { class: 'muted' }, ` ${item.schedule}`) : null,
      item.next_run ? h('span', { class: 'muted' }, ` · ${formatWhen(item.next_run)}`) : null,
    ]))),
  ])));
}

function renderFloorPanel(floor) {
  if (!floor) return h('p', { class: 'muted' }, 'Aucun bot sur les 12 dernières heures.');
  const working = floor.bots.filter((name) => state.bots[name]?.status === 'working').length;
  return h('div', {}, [
    h('header', { class: 'floor-banner' }, [
      h('h2', {}, floor.name),
      h('p', {}, `${working} en cours`),
      h('p', { class: 'sub' }, `Étage ${floor.number} · ${floor.bots.length} ${floor.bots.length > 1 ? 'bots' : 'bot'}`),
    ]),
    h('ul', { class: 'bot-list' }, floor.bots.map((name) => {
      const bot = state.bots[name] || { status: 'idle', step: '' };
      const look = lookFor(state, name);
      return h('li', {}, [
        h('button', { type: 'button', class: 'bot-row', 'data-action': 'open-bot', 'data-bot': name }, [
          h('i', { class: 'swatch', style: `background:${look.color}`, 'aria-hidden': 'true' }),
          h('span', { class: 'bot-copy' }, [
            h('span', { class: 'bot-line' }, [
              h('span', { class: 'who' }, name),
              usageText(name) ? h('span', { class: 'pct' }, usageText(name)) : null,
            ]),
            h('span', { class: 'step-line' }, `${STATUS[bot.status] || 'Au repos'} · ${shortStep(bot.step)}`),
          ]),
        ]),
      ]);
    })),
  ]);
}

function renderActivity() {
  return h('div', {}, [
    h('h2', {}, 'Activité'),
    activity.length
      ? h('ul', { class: 'log' }, activity.slice(0, 8).map((item) => h('li', {}, [
        h('time', {}, parisClock(item.at)),
        h('span', {}, ` ${item.name} · ${STATUS[item.status] || 'Au repos'}${item.step ? ` · ${shortStep(item.step)}` : ''}`),
      ])))
      : h('p', { class: 'muted' }, 'Pas encore de mouvement.'),
  ]);
}

function renderUsage() {
  const usage = state.usage;
  const total = usage && typeof usage.total === 'number' ? usage.total : null;
  const rows = usage
    ? Object.entries(usage.bots).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 4)
    : [];
  const clamped = total == null ? 0 : Math.max(0, Math.min(100, total));
  return h('div', {}, [
    h('h2', {}, 'Limite hebdo'),
    total == null
      ? h('p', { class: 'muted' }, 'Pas encore de relevé.')
      : h('p', { class: 'big' }, [formatNumber(total), h('span', {}, ' %')]),
    total == null ? null : h('div', {
      class: 'gauge',
      role: 'meter',
      'aria-label': 'Limite hebdomadaire utilisée',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(Math.round(clamped)),
    }, [h('span', { style: `width:${clamped}%` })]),
    usage?.resetsAt ? h('p', { class: 'muted reset' }, resetLabel(usage.resetsAt)) : null,
    rows.length ? h('ul', { class: 'mini top' }, rows.map((row) => h('li', {}, [
      h('span', {}, row.name),
      h('span', { class: 'pct' }, formatPct(row.value)),
    ]))) : null,
  ]);
}

function syncOffice(animate) {
  const view = viewModel(state);
  const floor = view.floors.find((item) => item.number === selected);
  if (!floor) return;
  pendingFloor = {
    name: floor.name,
    number: floor.number,
    bots: floor.bots.map((name) => {
      const look = lookFor(state, name);
      return {
        name,
        status: state.bots[name]?.status || 'idle',
        shape: look.shape,
        color: look.color,
        accessory: look.accessory,
        label: nameLabel(name),
        useAvatar: mode !== 'demo' && AVATAR_NAMES.has(name),
      };
    }),
  };
  office?.setFloor(pendingFloor, { animate });
}

function showCard(info, toggle) {
  clearTimeout(hideTimer);
  const card = app.querySelector('.hover-card');
  if (!card) return;
  if (!info) {
    hideTimer = setTimeout(() => { if (!overCard) hideCard(); }, 160);
    return;
  }
  if (toggle && card.dataset.bot === info.name && !card.hidden) {
    hideCard();
    return;
  }
  card.hidden = false;
  card.dataset.bot = info.name;
  fill(card, renderCard(info.name));
  if (window.matchMedia('(max-width: 860px)').matches) {
    card.style.left = '12px';
    card.style.right = '12px';
    card.style.top = 'auto';
    card.style.bottom = '76px';
    return;
  }
  card.style.right = 'auto';
  card.style.bottom = 'auto';
  const width = 280;
  let x = info.x + 16;
  let y = info.y + 16;
  if (x + width > window.innerWidth - 8) x = info.x - width - 12;
  if (y + 280 > window.innerHeight - 8) y = Math.max(12, window.innerHeight - 300);
  card.style.left = `${x}px`;
  card.style.top = `${y}px`;
}

function hideCard() {
  const card = app.querySelector('.hover-card');
  if (!card) return;
  card.hidden = true;
  card.dataset.bot = '';
}

function renderCard(name) {
  const tasks = tasksFor(name);
  const routines = state.routines[name] || [];
  return h('div', {}, [
    h('h3', {}, nameLabel(name)),
    h('h4', {}, 'Tâches'),
    tasks.length
      ? h('ul', { class: 'mini' }, tasks.map((item) => h('li', {}, `${TASK_LABEL[item.status] || item.status} — ${item.title}`)))
      : h('p', { class: 'muted' }, 'Aucune tâche en cours.'),
    h('h4', {}, 'Routines'),
    routines.length
      ? h('ul', { class: 'mini' }, routines.map((item) => h('li', {}, [
        h('span', { class: 'who' }, item.name),
        item.schedule ? h('span', { class: 'muted' }, ` · ${item.schedule}`) : null,
        item.next_run ? h('span', { class: 'muted' }, ` · ${formatWhen(item.next_run)}`) : null,
      ])))
      : h('p', { class: 'muted' }, 'Aucune routine.'),
    state.chat[name] ? h('a', { class: 'btn tiny', href: state.chat[name] }, 'Ouvrir le chat') : null,
  ]);
}

function tasksFor(name) {
  const items = state.tasks?.[name];
  if (items && items.length) return items;
  const step = state.bots[name]?.step;
  if (!step) return [];
  const status = state.bots[name]?.status;
  const mapped = status === 'working' || status === 'waiting_user' ? status : 'queued';
  return [{ title: step, status: mapped }];
}

function onClick(event) {
  const card = event.target.closest('.hover-card');
  if (card) return;
  const action = event.target.closest('[data-action]');
  if (!action) return;
  const type = action.getAttribute('data-action');
  if (type === 'refresh') refresh();
  if (type === 'theme') {
    theme = action.getAttribute('data-value') === 'night' ? 'night' : 'day';
    office?.setTheme(theme);
    updateHud();
  }
  if (type === 'visit') {
    visiting ? stopVisit() : startVisit();
    updateHud();
  }
  if (type === 'floor') {
    stopVisit();
    selected = Number(action.getAttribute('data-number'));
    closeDrawers();
    nextAnimate = !reduced;
    updateHud();
  }
  if (type === 'zoom') office?.zoom(Number(action.getAttribute('data-dir')));
  if (type === 'focus') focusBot(action.getAttribute('data-bot'));
  if (type === 'open-bot') openBot(action.getAttribute('data-bot'));
  if (type === 'drawer') toggleDrawer(action.getAttribute('data-panel'), action);
}

function onKey(event) {
  if (mode === 'gate') return;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    stopVisit();
    stepFloor(event.key === 'ArrowUp' ? 1 : -1);
  }
  if (event.key === '+' || event.key === '=') office?.zoom(1);
  if (event.key === '-' || event.key === '_') office?.zoom(-1);
}

function stepFloor(direction) {
  const floors = viewModel(state).floors;
  const index = floors.findIndex((floor) => floor.number === selected);
  const next = floors[index + direction];
  if (!next) return;
  selected = next.number;
  nextAnimate = !reduced;
  updateHud();
}

function focusBot(name) {
  const view = viewModel(state);
  const floor = view.floors.find((item) => item.bots.includes(name));
  if (floor) selected = floor.number;
  stopVisit();
  nextAnimate = !reduced;
  updateHud();
  office?.focusBot(name);
}

function openBot(name) {
  const href = state.chat[name];
  if (href) {
    window.location.href = href;
    return;
  }
  focusBot(name);
}

function toggleDrawer(id, button) {
  const panel = app.querySelector(`.panel.${id}`);
  if (!panel) return;
  const open = !panel.classList.contains('is-open');
  closeDrawers();
  if (open) {
    panel.classList.add('is-open');
    button.classList.add('is-on');
  }
}

function closeDrawers() {
  app.querySelectorAll('.panel').forEach((panel) => panel.classList.remove('is-open'));
  app.querySelectorAll('.drawer').forEach((button) => button.classList.remove('is-on'));
}

function startVisit() {
  visiting = true;
  clearInterval(visitTimer);
  visitTimer = setInterval(() => {
    const floors = viewModel(state).floors;
    if (floors.length < 2) return;
    const index = floors.findIndex((floor) => floor.number === selected);
    const next = floors[(index + 1) % floors.length];
    selected = next.number;
    nextAnimate = !reduced;
    updateHud();
  }, reduced ? 8000 : 5200);
}

function stopVisit() {
  visiting = false;
  clearInterval(visitTimer);
  visitTimer = 0;
}

function tickTimes() {
  const clock = app.querySelector('.clock');
  if (clock) clock.textContent = parisClock();
  const reset = app.querySelector('.reset');
  if (reset && state.usage?.resetsAt) reset.textContent = resetLabel(state.usage.resetsAt);
}

function seedActivity() {
  activity = Object.keys(state.bots).map((name) => ({
    name,
    status: state.bots[name].status,
    step: state.bots[name].step,
    at: state.bots[name].updatedAt || Date.now(),
  })).sort((a, b) => b.at - a.at).slice(0, 12);
}

function remember() {
  known = new Map();
  for (const name of Object.keys(state.bots)) {
    const bot = state.bots[name];
    known.set(name, `${bot.status}|${bot.step}`);
  }
}

function noteChanges() {
  for (const name of Object.keys(state.bots)) {
    const bot = state.bots[name];
    const sig = `${bot.status}|${bot.step}`;
    if (known.has(name) && known.get(name) !== sig) {
      activity.unshift({ name, status: bot.status, step: bot.step, at: bot.updatedAt || Date.now() });
      if (bot.step) office?.showStep(name, bot.step);
    }
    known.set(name, sig);
  }
  activity = activity.slice(0, 12);
}

function nameLabel(name) {
  const value = state.usage?.bots?.[name];
  if (typeof value !== 'number') return name;
  return `${name} · ${formatPct(value)}`;
}

function usageText(name) {
  const value = state.usage?.bots?.[name];
  if (typeof value !== 'number') return '';
  return formatPct(value);
}

function shortStep(step) {
  if (!step) return 'aucune étape';
  return step.length > 60 ? `${step.slice(0, 59)}…` : step;
}

function resetLabel(iso) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return `Reset ${iso}`;
  let delta = time - Date.now();
  if (delta <= 0) return 'Reset passé';
  const days = Math.floor(delta / 86400000);
  delta -= days * 86400000;
  const hours = Math.floor(delta / 3600000);
  if (days > 0) return `Reset dans ${days}j ${hours}h`;
  const minutes = Math.floor((delta - hours * 3600000) / 60000);
  if (hours > 0) return `Reset dans ${hours}h ${minutes}min`;
  return `Reset dans ${minutes} min`;
}

function parisClock(date = new Date()) {
  const parts = Object.create(null);
  for (const part of clockFmt.formatToParts(date instanceof Date ? date : new Date(date))) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return `${String(parts.hour || '').padStart(2, '0')}:${String(parts.minute || '').padStart(2, '0')}`;
}

function enterGate(reason) {
  mode = 'gate';
  gateReason = reason;
  activeTopic = '';
  state = createState();
  document.body.dataset.mode = 'gate';
  render();
}

function fill(node, child) {
  if (!node) return;
  node.replaceChildren();
  if (child) node.append(child);
}

function h(tag, attrs, children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    node.setAttribute(key, String(value));
  }
  appendChildren(node, children);
  return node;
}

function appendChildren(node, children) {
  for (const child of toList(children)) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(node, child);
      continue;
    }
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

function toList(children) {
  if (children == null || children === false) return [];
  return Array.isArray(children) ? children : [children];
}

app.addEventListener('pointerenter', (event) => {
  if (event.target.closest('.hover-card')) overCard = true;
}, true);
app.addEventListener('pointerleave', (event) => {
  if (event.target.closest('.hover-card')) {
    overCard = false;
    showCard(null, false);
  }
}, true);
