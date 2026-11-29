// Bureau JARVIS HQ. Le code du fil vient du hash, jamais du dépôt.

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

const CONN = {
  connecting: 'Connexion…',
  live: 'En direct',
  retry: 'Reconnexion…',
  down: 'Hors ligne',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

const app = document.querySelector('#app');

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
let svgSeq = 0;
let hiddenAt = 0;

app.addEventListener('click', onClick);
window.addEventListener('hashchange', () => { boot(); });
document.addEventListener('visibilitychange', onVisible);
setInterval(tickTimes, 15000);
boot();

function boot() {
  const generation = ++token;
  closeSocket();
  seen = new Set();
  note = '';
  busy = false;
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
    const response = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}/json?poll=1&since=12h`, {
      cache: 'no-store',
    });
    if (generation !== token) return { ignored: true };
    if (!response.ok) return { ok: false, status: response.status, note: historyNote(response.status) };
    const text = await response.text();
    if (generation !== token) return { ignored: true };
    const next = createState();
    const nextSeen = new Set();
    for (const line of text.split(/\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        applyEnvelope(next, JSON.parse(trimmed), nextSeen);
      } catch {
        /* enveloppe illisible */
      }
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
    try {
      envelope = JSON.parse(event.data);
    } catch {
      return;
    }
    if (applyEnvelope(state, envelope, seen)) render();
  };
}

function openWs(topic, generation) {
  closeSocket();
  let socket;
  try {
    socket = new WebSocket(`wss://ntfy.sh/${encodeURIComponent(topic)}/ws`);
  } catch {
    conn = 'down';
    render();
    return;
  }
  live = { kind: 'ws', raw: socket, close: () => socket.close() };
  socket.onopen = () => {
    if (generation !== token) return;
    conn = 'live';
    render();
  };
  socket.onmessage = (event) => {
    if (generation !== token || typeof event.data !== 'string') return;
    try {
      if (applyEnvelope(state, JSON.parse(event.data), seen)) render();
    } catch {
      /* message illisible */
    }
  };
  socket.onerror = () => {
    if (generation !== token || conn === 'retry') return;
    conn = 'retry';
    render();
  };
  socket.onclose = () => {
    if (generation !== token) return;
    conn = 'retry';
    render();
    setTimeout(() => {
      if (generation !== token) return;
      openWs(topic, generation);
    }, 4000);
  };
}

function closeSocket() {
  if (!live) return;
  const current = live;
  live = null;
  try {
    current.close();
  } catch {
    /* déjà fermé */
  }
}

function socketOpen() {
  if (!live) return false;
  if (live.kind === 'sse') return live.raw.readyState === EventSource.OPEN;
  if (live.kind === 'ws') return live.raw.readyState === WebSocket.OPEN;
  return false;
}

function onVisible() {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  if (mode !== 'live' || !activeTopic || busy) return;
  const away = hiddenAt ? Date.now() - hiddenAt : 0;
  if (!socketOpen() || away > 60000) refresh();
}

function onClick(event) {
  const jump = event.target.closest('[data-jump]');
  if (jump) {
    const card = document.getElementById(jump.getAttribute('data-jump'));
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('is-flash');
    card.addEventListener('animationend', () => card.classList.remove('is-flash'), { once: true });
    return;
  }
  if (event.target.closest('[data-action="refresh"]')) refresh();
}

function tickTimes() {
  if (mode === 'gate') return;
  for (const node of app.querySelectorAll('[data-at]')) {
    const at = Number(node.getAttribute('data-at'));
    if (!at) continue;
    node.textContent = formatRelative(at);
  }
}

function enterGate(reason) {
  mode = 'gate';
  gateReason = reason;
  activeTopic = '';
  state = createState();
  document.body.dataset.mode = 'gate';
  render();
}

function historyNote(status) {
  if (status === 401 || status === 403) return 'Ce fil est réservé et refuse la lecture.';
  if (status === 404) return 'Ce fil est introuvable.';
  return `L’historique ne répond pas (${status}).`;
}

function render() {
  svgSeq = 0;
  document.title = mode === 'demo' ? 'JARVIS HQ — exemple' : 'JARVIS HQ';
  if (mode === 'gate') {
    app.replaceChildren(renderGate());
    return;
  }
  const view = viewModel(state);
  app.replaceChildren(h('main', { class: 'wrap' }, [
    renderTop(),
    mode === 'demo' ? renderBanner() : null,
    note ? h('p', { class: 'note', role: 'status' }, note) : null,
    renderAlerts(view),
    renderCheck(),
    h('div', { class: 'layout' }, [
      renderUsage(),
      renderOffice(view),
      renderRoutines(),
    ]),
    renderFoot(),
  ]));
}

function renderGate() {
  return h('main', { class: 'gate wrap' }, [
    h('p', { class: 'mark' }, ['JARVIS ', h('span', {}, 'HQ')]),
    h('h1', {}, 'Le bureau est privé'),
    h('p', { class: 'lede' }, 'Ouvrez le lien complet, celui qui se termine par un # et le code du fil. Ce code n’est pas enregistré dans la page.'),
    gateReason === 'invalid'
      ? h('p', { class: 'note' }, 'Ce lien ne contient pas un code de fil valable. Il faut 1 à 64 lettres, chiffres, tirets ou underscores.')
      : null,
    h('a', { class: 'link-btn', href: '#demo' }, 'Voir un bureau d’exemple'),
  ]);
}

function renderTop() {
  const label = mode === 'demo' ? 'Aperçu' : (CONN[conn] || 'Connexion…');
  const tone = mode === 'demo' ? 'conn conn-demo' : `conn conn-${conn}`;
  return h('header', { class: 'top' }, [
    h('div', { class: 'brand' }, [
      h('p', { class: 'mark' }, ['JARVIS ', h('span', {}, 'HQ')]),
      h('h1', {}, mode === 'demo' ? 'Bureau d’exemple' : 'Bureau des bots'),
    ]),
    h('div', { class: 'top-actions' }, [
      h('p', { class: tone }, [
        h('span', { class: 'live-dot', 'aria-hidden': 'true' }),
        label,
      ]),
      h('button', {
        type: 'button',
        class: 'refresh',
        'data-action': 'refresh',
        disabled: busy ? '' : false,
      }, busy ? 'Actualisation…' : 'Actualiser'),
    ]),
  ]);
}

function renderBanner() {
  return h('p', { class: 'banner', role: 'status' }, [
    h('strong', {}, 'Exemple. '),
    'Aucun bot réel n’est connecté. Les noms, les statuts et les chiffres sont fictifs.',
  ]);
}

function renderAlerts(view) {
  if (!view.alerts.length) return null;
  return h('section', { class: 'panel alerts-panel', 'aria-labelledby': 'alerts-title' }, [
    h('h2', { id: 'alerts-title' }, 'À traiter'),
    h('div', { class: 'alerts' }, view.alerts.map((name) => renderAlert(name))),
  ]);
}

function renderAlert(name) {
  const bot = state.bots[name] || {};
  const status = bot.status || 'idle';
  return h('button', {
    type: 'button',
    class: 'alert',
    'data-jump': botId(name),
    'data-tone': status,
  }, [
    h('span', { class: 'avatar avatar-sm' }, [drawAvatar(lookFor(state, name))]),
    h('span', { class: 'alert-copy' }, [
      h('span', { class: 'alert-top' }, [
        h('span', { class: 'alert-name' }, name),
        renderPill(status),
      ]),
      h('span', { class: 'alert-step' }, bot.step || 'Aucune étape récente'),
    ]),
  ]);
}

function renderCheck() {
  if (!state.check) return null;
  const who = joinFr(state.check.bots);
  return h('p', { class: 'check' }, [
    who ? `Vérification lancée pour ${who}` : 'Vérification lancée',
    ' · ',
    h('time', {
      'data-at': String(state.check.at),
      datetime: new Date(state.check.at).toISOString(),
    }, formatRelative(state.check.at)),
  ]);
}

function renderOffice(view) {
  const floors = view.floors.length
    ? view.floors.map(renderFloor)
    : [h('p', { class: 'empty panel' }, 'Aucun bot sur les 12 dernières heures.')];
  return h('div', { class: 'office' }, floors);
}

function renderFloor(floor) {
  const titleId = `floor-${floor.index}`;
  const count = floor.bots.length > 1 ? `${floor.bots.length} bots` : '1 bot';
  return h('section', { class: 'floor', 'aria-labelledby': titleId }, [
    h('div', { class: 'floor-head' }, [
      h('p', { class: 'kicker' }, `Étage ${String(floor.index).padStart(2, '0')}`),
      h('h2', { id: titleId }, floor.name),
      h('p', { class: 'count' }, count),
    ]),
    h('div', { class: 'bots' }, floor.bots.map((name) => renderBot(name))),
  ]);
}

function renderBot(name) {
  const bot = state.bots[name] || { status: 'idle', step: '', updatedAt: null };
  const status = STATUS[bot.status] ? bot.status : 'idle';
  const href = state.chat[name];
  return h('article', {
    class: 'bot',
    id: botId(name),
    'data-bot': name,
    'data-status': status,
  }, [
    h('div', { class: 'avatar' }, [drawAvatar(lookFor(state, name))]),
    h('div', { class: 'bot-body' }, [
      h('div', { class: 'bot-top' }, [
        h('h3', {}, name),
        renderPill(status),
      ]),
      h('p', { class: bot.step ? 'step' : 'step is-empty' }, bot.step || 'Aucune étape récente'),
      h('div', { class: 'bot-meta' }, [
        bot.updatedAt
          ? h('time', {
            'data-at': String(bot.updatedAt),
            datetime: new Date(bot.updatedAt).toISOString(),
          }, formatRelative(bot.updatedAt))
          : h('span', { class: 'quiet' }, 'aucun signal'),
        href ? h('a', { class: 'chat', href }, 'Ouvrir le chat') : null,
      ]),
    ]),
  ]);
}

function renderPill(status) {
  const tone = STATUS[status] ? status : 'idle';
  return h('span', { class: `pill pill-${tone}` }, [
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
    STATUS[tone],
  ]);
}

function renderUsage() {
  const usage = state.usage;
  const rows = usageRows(state);
  const total = usage && typeof usage.total === 'number' ? usage.total : null;
  const clamped = total == null ? 0 : Math.max(0, Math.min(100, total));
  const tone = total != null && total >= 90 ? 'is-hot' : (total != null && total >= 70 ? 'is-warm' : '');
  const max = rows.reduce((peak, row) => Math.max(peak, row.value), 0);
  return h('section', { class: 'panel usage', 'aria-labelledby': 'usage-title' }, [
    h('h2', { id: 'usage-title' }, 'Conso hebdomadaire'),
    total == null
      ? h('p', { class: 'empty' }, 'Pas encore de relevé.')
      : h('p', { class: 'usage-total' }, [
        h('span', {}, formatNumber(total)),
        h('span', { class: 'unit' }, '%'),
      ]),
    total == null ? null : h('p', { class: 'usage-caption' }, 'de la limite hebdo'),
    total == null ? null : h('div', {
      class: `gauge ${tone}`.trim(),
      role: 'meter',
      'aria-label': 'Limite hebdomadaire utilisée',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(Math.round(clamped)),
      'aria-valuetext': formatPct(total),
    }, [h('span', { style: `width:${clamped}%` })]),
    usage && usage.resetsAt ? h('p', { class: 'reset' }, [
      h('span', {}, 'Remise à zéro'),
      h('time', { datetime: usage.resetsAt }, formatWhen(usage.resetsAt)),
    ]) : null,
    rows.length ? h('ul', { class: 'shares' }, rows.map((row) => renderShare(row, max))) : null,
  ]);
}

function renderShare(row, max) {
  const width = max > 0 && row.value > 0 ? Math.max(6, (row.value / max) * 100) : 0;
  const color = lookFor(state, row.name).color;
  return h('li', {}, [
    h('span', { class: 'share-name' }, row.name),
    h('span', { class: 'share-bar', 'aria-hidden': 'true' }, [
      h('span', { style: `width:${width}%;background:${color}` }),
    ]),
    h('span', { class: 'share-pct' }, formatPct(row.value)),
  ]);
}

function renderRoutines() {
  const groups = routineGroups(state);
  return h('section', { class: 'panel routines', 'aria-labelledby': 'routines-title' }, [
    h('h2', { id: 'routines-title' }, 'Routines'),
    groups.length
      ? groups.map((group) => renderRoutineGroup(group))
      : h('p', { class: 'empty' }, 'Aucune routine publiée.'),
  ]);
}

function renderRoutineGroup(group) {
  return h('article', { class: 'routine' }, [
    h('div', { class: 'routine-head' }, [
      h('span', { class: 'avatar avatar-sm' }, [drawAvatar(lookFor(state, group.name))]),
      h('h3', {}, group.name),
    ]),
    h('ul', {}, group.items.map((item) => {
      const past = isPast(item.next_run);
      return h('li', {}, [
        h('p', { class: 'routine-name' }, item.name),
        item.schedule ? h('p', { class: 'routine-when' }, item.schedule) : null,
        h('p', { class: past ? 'routine-next is-past' : 'routine-next' }, [
          past ? 'Passée · ' : 'Prochaine · ',
          item.next_run ? formatWhen(item.next_run) : 'horaire non précisé',
        ]),
      ]);
    })),
  ]);
}

function renderFoot() {
  return h('p', { class: 'foot' }, mode === 'demo'
    ? 'Heure de Paris · données fictives'
    : 'Heure de Paris · 12 dernières heures');
}

function drawAvatar(look) {
  const id = `av${svgSeq += 1}`;
  const ink = inkFor(look.color);
  return svg('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true' }, [
    svg('defs', {}, [svg('clipPath', { id }, shapeNodes(look.shape, look.color))]),
    svg('g', {}, shapeNodes(look.shape, look.color)),
    svg('g', { 'clip-path': `url(#${id})` }, [
      svg('ellipse', { cx: '26', cy: '22', rx: '14', ry: '9', fill: '#fff', opacity: '0.22' }),
    ]),
    look.shape === 'flower'
      ? svg('circle', { cx: '32', cy: '32', r: '5', fill: 'rgba(0,0,0,0.22)' })
      : null,
    svg('g', {}, accessoryNodes(look.accessory, ink)),
  ]);
}

function shapeNodes(shape, color) {
  const paint = {
    fill: color,
    stroke: 'rgba(0,0,0,0.28)',
    'stroke-width': '1.2',
    'stroke-linejoin': 'round',
  };
  switch (shape) {
    case 'cloud':
      return [svg('path', { ...paint, d: 'M17 44h30a8 8 0 0 0 .8-16 11 11 0 0 0-20.6-4.6A9 9 0 0 0 16.5 34 7.5 7.5 0 0 0 17 44z' })];
    case 'rounded_square':
      return [svg('rect', { ...paint, x: '12', y: '12', width: '40', height: '40', rx: '14' })];
    case 'star4':
      return [svg('polygon', { ...paint, points: star(4, 24, 8.5) })];
    case 'star6':
      return [svg('polygon', { ...paint, points: star(6, 24, 13) })];
    case 'clover':
      return [0, 90, 180, 270].map((deg) => {
        const angle = ((deg - 90) * Math.PI) / 180;
        return svg('circle', {
          ...paint,
          cx: (32 + Math.cos(angle) * 11).toFixed(2),
          cy: (32 + Math.sin(angle) * 11).toFixed(2),
          r: '11',
        });
      });
    case 'bubble':
      return [
        svg('circle', { ...paint, cx: '33', cy: '28', r: '16' }),
        svg('path', { ...paint, d: 'M24 40c1 7-4 13-10 15 7-1 13-5 14-10z' }),
      ];
    case 'flower': {
      const petals = [];
      for (let i = 0; i < 6; i += 1) {
        petals.push(svg('ellipse', {
          ...paint,
          cx: '32',
          cy: '15',
          rx: '6.5',
          ry: '11',
          transform: `rotate(${i * 60} 32 32)`,
        }));
      }
      return petals;
    }
    case 'drop':
      return [svg('path', { ...paint, d: 'M32 8c8 12 18 20 18 32a18 18 0 0 1-36 0C14 28 24 20 32 8z' })];
    case 'pill':
      return [svg('rect', { ...paint, x: '20', y: '8', width: '24', height: '48', rx: '12' })];
    case 'triangle':
      return [svg('polygon', { ...paint, points: regular(3, 24) })];
    case 'pentagon':
      return [svg('polygon', { ...paint, points: regular(5, 24) })];
    case 'hexagon':
      return [svg('polygon', { ...paint, points: regular(6, 23, 0) })];
    case 'cone':
      return [
        svg('polygon', { ...paint, points: '32,9 53,44 11,44' }),
        svg('ellipse', { ...paint, cx: '32', cy: '44', rx: '21', ry: '7' }),
      ];
    case 'trio':
      return [
        svg('circle', { ...paint, cx: '23', cy: '40', r: '11' }),
        svg('circle', { ...paint, cx: '41', cy: '40', r: '11' }),
        svg('circle', { ...paint, cx: '32', cy: '24', r: '11' }),
      ];
    default:
      return [svg('circle', { ...paint, cx: '32', cy: '32', r: '22' })];
  }
}

function accessoryNodes(kind, ink) {
  if (kind === 'glasses') {
    return [
      svg('circle', { cx: '23', cy: '33', r: '7', fill: 'none', stroke: ink, 'stroke-width': '2' }),
      svg('circle', { cx: '41', cy: '33', r: '7', fill: 'none', stroke: ink, 'stroke-width': '2' }),
      svg('path', { d: 'M30 33h4', fill: 'none', stroke: ink, 'stroke-width': '2', 'stroke-linecap': 'round' }),
    ];
  }
  if (kind === 'antenna') {
    return [
      svg('path', { d: 'M32 16V5', fill: 'none', stroke: ink, 'stroke-width': '2', 'stroke-linecap': 'round' }),
      svg('circle', { cx: '32', cy: '4.5', r: '2.4', fill: ink }),
    ];
  }
  if (kind === 'stem') {
    return [
      svg('path', { d: 'M32 18V7', fill: 'none', stroke: ink, 'stroke-width': '2', 'stroke-linecap': 'round' }),
      svg('ellipse', { cx: '37', cy: '9', rx: '5', ry: '3', fill: ink, transform: 'rotate(-35 37 9)' }),
    ];
  }
  if (kind === 'bow') {
    return [
      svg('path', { d: 'M32 15c-4-7-14-6-13 2s9 6 13 1c4 5 12 3 13-1s-9-9-13-2z', fill: ink }),
      svg('circle', { cx: '32', cy: '16.5', r: '2', fill: ink === '#1C1915' ? '#F6F3EC' : '#1C1915' }),
    ];
  }
  return [];
}

function inkFor(hex) {
  const raw = hex.replace('#', '');
  const channel = (start) => {
    const value = parseInt(raw.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return luminance > 0.42 ? '#1C1915' : '#F6F3EC';
}

function regular(sides, radius, rotation = -Math.PI / 2) {
  const points = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = rotation + (i * 2 * Math.PI) / sides;
    points.push(`${(32 + radius * Math.cos(angle)).toFixed(2)},${(32 + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return points.join(' ');
}

function star(points, outer, inner) {
  const coords = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    coords.push(`${(32 + radius * Math.cos(angle)).toFixed(2)},${(32 + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return coords.join(' ');
}

function usageRows(current) {
  if (!current.usage) return [];
  return Object.entries(current.usage.bots)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'fr'));
}

function routineGroups(current) {
  const groups = Object.keys(current.routines).map((name) => {
    const items = [...current.routines[name]].sort((a, b) => compareRun(a.next_run, b.next_run));
    return { name, items, next: items[0]?.next_run || '' };
  });
  groups.sort((a, b) => compareRun(a.next, b.next) || a.name.localeCompare(b.name, 'fr'));
  return groups;
}

function compareRun(a, b) {
  const left = Date.parse(a);
  const right = Date.parse(b);
  const leftOk = Number.isFinite(left);
  const rightOk = Number.isFinite(right);
  if (leftOk && rightOk) return left - right;
  if (leftOk) return -1;
  if (rightOk) return 1;
  return 0;
}

function isPast(iso) {
  const time = Date.parse(iso);
  return Number.isFinite(time) && time < Date.now();
}

function joinFr(items) {
  if (!items || items.length === 0) return '';
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`;
}

function botId(name) {
  return `bot-${encodeURIComponent(name)}`;
}

function h(tag, attrs, children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    node.setAttribute(key, String(value));
  }
  appendChildren(node, children, false);
  return node;
}

function svg(tag, attrs, children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    node.setAttribute(key, String(value));
  }
  appendChildren(node, children, true);
  return node;
}

function appendChildren(node, children, svgOnly) {
  for (const child of toList(children)) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(node, child, svgOnly);
      continue;
    }
    if (child instanceof Node) node.append(child);
    else if (!svgOnly) node.append(document.createTextNode(String(child)));
  }
}

function toList(children) {
  if (children == null || children === false) return [];
  return Array.isArray(children) ? children : [children];
}
