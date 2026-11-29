// État du bureau : parse les messages ntfy et fusionne les fragments.
// Aucun secret ici. Le code du fil n'entre jamais dans ce fichier.

export const TOPIC_RE = /^[-_A-Za-z0-9]{1,64}$/;

export const STATUS = {
  working: 'En cours',
  done: 'Terminé',
  idle: 'En attente',
  waiting_user: 'Attend Manu',
  error: 'Erreur',
};

export const SHAPES = [
  'sphere', 'cloud', 'rounded_square', 'star4', 'star6', 'clover',
  'bubble', 'flower', 'drop', 'pill', 'triangle', 'pentagon', 'hexagon',
  'cone', 'trio',
];

export const ACCESSORIES = ['none', 'glasses', 'antenna', 'stem', 'bow'];

const STATUS_SET = new Set(Object.keys(STATUS));
const SHAPE_SET = new Set(SHAPES);
const ACCESSORY_SET = new Set(ACCESSORIES);
const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const FLOOR_ORDER = ['Famille', 'Perso', 'Air Glow', 'Ops'];
const TASK_STATUSES = new Set(['working', 'waiting_user', 'queued']);
const PALETTE = ['#E0C088', '#8EB7FF', '#8ED0AA', '#F0A297', '#C9A4E0', '#E7C36A', '#8FD0C6', '#E2A3B5'];

const paris = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const pctFormat = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 1,
  minimumFractionDigits: 0,
});

export function createState() {
  return {
    roster: null,
    bots: Object.create(null),
    groups: Object.create(null),
    chat: Object.create(null),
    looks: Object.create(null),
    routines: Object.create(null),
    tasks: Object.create(null),
    usage: null,
    check: null,
  };
}

export function normalizeHash(hash) {
  let value = String(hash || '');
  if (value.startsWith('#')) value = value.slice(1);
  try {
    value = decodeURIComponent(value);
  } catch {
    /* fragment déjà lisible */
  }
  return value.trim().replace(/^#+/, '');
}

export function isDemo(value) {
  return String(value || '').toLowerCase() === 'demo';
}

export function formatRelative(ts, now = Date.now()) {
  if (!ts) return '';
  const delta = Math.max(0, now - ts);
  const sec = Math.floor(delta / 1000);
  if (sec < 15) return 'à l’instant';
  if (sec < 60) return `il y a ${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `il y a ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  return `il y a ${days} j`;
}

export function formatWhen(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso).slice(0, 80);
  const parts = Object.create(null);
  for (const part of paris.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const tidy = (value) => String(value || '').replace(/\.$/, '');
  const hour = String(parts.hour || '').replace(/\s/g, '').padStart(2, '0');
  const minute = String(parts.minute || '').replace(/\s/g, '').padStart(2, '0');
  return `${tidy(parts.weekday)}. ${parts.day} ${tidy(parts.month)}. · ${hour}:${minute}`;
}

export function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return pctFormat.format(value);
}

export function formatPct(value) {
  const number = formatNumber(value);
  if (number === '—') return number;
  return `${number}\u00a0%`;
}

export function lookFor(state, name) {
  const raw = state.looks[name] || {};
  return {
    shape: raw.shape || 'sphere',
    color: raw.color || PALETTE[hashName(name) % PALETTE.length],
    accessory: raw.accessory || 'none',
  };
}

export function applyPayload(state, raw, timeMs) {
  const when = Number.isFinite(timeMs) ? timeMs : Date.now();
  const objects = parseObjects(raw);
  if (!objects.length) return state;

  let sawRoster = false;
  const rosterParts = [];
  const groups = Object.create(null);
  const chat = Object.create(null);
  const looks = Object.create(null);
  const routines = Object.create(null);
  let sawRoutines = false;
  const taskMap = Object.create(null);
  let sawTasks = false;
  const usage = { saw: false, total: null, resetsAt: null, bots: Object.create(null) };
  let check = null;

  for (const obj of objects) {
    readStatus(state, obj, when);
    if (Array.isArray(obj.roster)) {
      sawRoster = true;
      for (const name of obj.roster) {
        const key = safeKey(name);
        if (key) rosterParts.push(key);
      }
    }
    mergeGroups(groups, obj.groups);
    mergeChat(chat, obj.chat);
    mergeLooks(looks, obj.looks);
    if (readRoutines(routines, obj.routines)) sawRoutines = true;
    if (readTasks(taskMap, obj.tasks)) sawTasks = true;
    readUsage(usage, obj);
    const nextCheck = readCheck(obj, when);
    if (nextCheck) check = nextCheck;
  }

  if (sawRoster) {
    const seen = new Set();
    state.roster = [];
    for (const name of rosterParts) {
      if (seen.has(name)) continue;
      seen.add(name);
      state.roster.push(name);
      ensureBot(state, name);
    }
  }
  for (const name of Object.keys(groups)) state.groups[name] = groups[name];
  for (const name of Object.keys(chat)) state.chat[name] = chat[name];
  for (const name of Object.keys(looks)) {
    state.looks[name] = { ...(state.looks[name] || {}), ...looks[name] };
  }
  if (sawRoutines) {
    for (const name of Object.keys(routines)) state.routines[name] = routines[name];
  }
  if (sawTasks) {
    if (!state.tasks) state.tasks = Object.create(null);
    for (const name of Object.keys(taskMap)) state.tasks[name] = taskMap[name];
  }
  if (usage.saw) {
    if (!state.usage) {
      state.usage = { total: null, resetsAt: null, bots: Object.create(null) };
    }
    if (usage.total != null) state.usage.total = usage.total;
    if (usage.resetsAt) state.usage.resetsAt = usage.resetsAt;
    for (const name of Object.keys(usage.bots)) state.usage.bots[name] = usage.bots[name];
  }
  if (check) state.check = check;
  return state;
}

export function applyEnvelope(state, env, seen, now = Date.now()) {
  if (!env || typeof env !== 'object' || Array.isArray(env)) return false;
  if (env.event !== 'message') return false;
  if (typeof env.id === 'string' && env.id) {
    if (seen.has(env.id)) return false;
    seen.add(env.id);
  }
  if (typeof env.message !== 'string') return false;
  const time = typeof env.time === 'number' && Number.isFinite(env.time) ? env.time * 1000 : now;
  applyPayload(state, env.message, time);
  return true;
}

export function parseObjects(raw) {
  if (typeof raw !== 'string') return [];
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.trim() || text.length > 200000) return [];
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const direct = parseObject(trimmed);
    if (direct) {
      out.push(direct);
      if (out.length >= 500) break;
      continue;
    }
    for (const obj of extractObjects(trimmed)) {
      out.push(obj);
      if (out.length >= 500) return out;
    }
  }
  return out;
}

export function viewModel(state) {
  const names = new Set();
  if (Array.isArray(state.roster)) {
    for (const name of state.roster) names.add(name);
  }
  for (const source of [state.bots, state.groups, state.chat, state.looks, state.routines, state.tasks]) {
    if (!source) continue;
    for (const name of Object.keys(source)) names.add(name);
  }
  if (state.usage) {
    for (const name of Object.keys(state.usage.bots)) names.add(name);
  }

  const order = [];
  const placed = new Set();
  const push = (name) => {
    if (!names.has(name) || placed.has(name)) return;
    placed.add(name);
    order.push(name);
  };
  if (Array.isArray(state.roster)) {
    for (const name of state.roster) push(name);
  }
  const rest = [...names].filter((name) => !placed.has(name));
  rest.sort((a, b) => a.localeCompare(b, 'fr'));
  for (const name of rest) push(name);
  if (order.length > 300) order.length = 300;

  const byFloor = new Map();
  for (const name of order) {
    const team = state.groups[name] || 'Sans équipe';
    if (!byFloor.has(team)) byFloor.set(team, []);
    byFloor.get(team).push(name);
  }
  const floorNames = [...byFloor.keys()].sort(compareFloors);
  const floors = floorNames.map((name, index) => ({
    name,
    index: index + 1,
    number: index + 1,
    bots: byFloor.get(name),
  }));

  const alerts = order.filter((name) => {
    const status = state.bots[name]?.status;
    return status === 'waiting_user' || status === 'error';
  });
  alerts.sort((a, b) => rankAlert(state, a) - rankAlert(state, b));

  return { order, floors, alerts };
}

export function demoState(now = Date.now()) {
  const state = createState();
  const at = (age) => now - age;
  const minute = 60 * 1000;
  const hour = 60 * minute;

  applyPayload(state, [
    '{"roster":["JARVIS","Aria","POLA","BOBY"]}',
    '{"roster":["Prometheus","APEX","Famille","Riri"]}',
    'cette ligne est invalide et doit être ignorée',
  ].join('\n'), at(5 * hour));

  applyPayload(state, [
    '{"groups":{"JARVIS":"Ops"}}',
    '{"groups":{"Aria":"Air Glow","POLA":"Air Glow","BOBY":"Air Glow"}}',
    '{"groups":{"Prometheus":"Perso","APEX":"Perso"}}',
    '{"groups":{"Famille":"Famille","Riri":"Famille"}}',
  ].join('\n'), at(5 * hour));

  applyPayload(state, [
    '{"looks":{"Aria":{"shape":"sphere","color":"#E5484D","accessory":"glasses"}}}',
    '{"looks":{"POLA":{"shape":"rounded_square","color":"#E2B657","accessory":"glasses"},"BOBY":{"shape":"pill","color":"#1B2D4F","accessory":"none"}}}',
    '{"looks":{"Prometheus":{"shape":"cone","color":"#C4844A","accessory":"antenna"},"APEX":{"shape":"triangle","color":"#E6C88A","accessory":"none"}}}',
    '{"looks":{"JARVIS":{"shape":"hexagon","color":"#8AB4F8","accessory":"antenna"},"Famille":{"shape":"trio","color":"#3E9A62","accessory":"none"},"Riri":{"shape":"star4","color":"#F3A6C8","accessory":"none"}}}',
  ].join('\n'), at(5 * hour));

  applyPayload(state, JSON.stringify({
    chat: {
      Aria: 'grokbot://app/v1/agent?id=demo-aria',
      POLA: 'grokbot://app/v1/agent?id=demo-pola',
      BOBY: 'grokbot://app/v1/agent?id=demo-boby',
      Prometheus: 'grokbot://app/v1/agent?id=demo-prometheus',
      APEX: 'grokbot://app/v1/agent?id=demo-apex',
      JARVIS: 'grokbot://app/v1/agent?id=demo-jarvis',
      Famille: 'grokbot://app/v1/agent?id=demo-famille',
      Riri: 'grokbot://app/v1/agent?id=demo-riri',
    },
  }), at(5 * hour));

  const statuses = [
    ['APEX', 'idle', 'rien à signaler', 5 * hour],
    ['Famille', 'idle', 'prépare le dimanche', 2 * hour],
    ['Riri', 'done', 'a fini son dessin', 40 * minute],
    ['BOBY', 'done', 'a publié la story', 26 * minute],
    ['Prometheus', 'error', 'échec de synchro agenda', hour],
    ['POLA', 'waiting_user', 'attend la validation du menu', 12 * minute],
    ['JARVIS', 'working', 'surveille le bureau', 4 * minute],
    ['Aria', 'working', 'rédige un post', 3 * minute],
  ];
  for (const [bot, status, step, age] of statuses) {
    applyPayload(state, JSON.stringify({ bot, status, step }), at(age));
  }
  applyPayload(state, '{"bot":"Aria","status":"nope","step":"ignoré"}', at(minute));

  applyPayload(state, JSON.stringify({
    routines: {
      bot: 'JARVIS',
      items: [
        { name: 'Brief du matin', schedule: 'lun–ven · 07:30', next_run: '2026-11-30T06:30:00.000Z' },
        { name: 'Tour du fil', schedule: 'toutes les heures', next_run: new Date(now + 20 * minute).toISOString() },
      ],
    },
  }), at(4 * minute));
  applyPayload(state, JSON.stringify({
    routines: {
      bot: 'Aria',
      items: [
        { name: 'Brouillon du vendredi', schedule: 'ven · 18:00', next_run: '2026-12-04T17:00:00.000Z' },
      ],
    },
  }), at(3 * minute));
  applyPayload(state, JSON.stringify({
    routines: {
      bot: 'Famille',
      items: [
        { name: 'Déjeuner du dimanche', schedule: 'dim. · 12:00', next_run: '2026-12-06T11:00:00.000Z' },
      ],
    },
  }), at(8 * minute));

  applyPayload(state, JSON.stringify({
    tasks: {
      bot: 'Aria',
      items: [
        { title: 'Rédige un post', status: 'working' },
        { title: 'Relire le calendrier', status: 'queued' },
      ],
    },
  }), at(3 * minute));
  applyPayload(state, JSON.stringify({
    tasks: { bot: 'POLA', items: [{ title: 'Validation du menu', status: 'waiting_user' }] },
  }), at(12 * minute));
  applyPayload(state, JSON.stringify({
    tasks: { bot: 'JARVIS', items: [{ title: 'Surveille le bureau', status: 'working' }] },
  }), at(4 * minute));

  applyPayload(state, JSON.stringify({
    type: 'usage',
    total_used_pct: 30,
    resets_at: new Date(now + (3 * 24 + 14) * hour).toISOString(),
    bots: { Aria: 4.1, POLA: 8, BOBY: 3.2, JARVIS: 9.8 },
  }), at(6 * minute));
  applyPayload(state, JSON.stringify({
    type: 'usage',
    bots: { Prometheus: 2, APEX: 0.6, Famille: 1.4, Riri: 0.9 },
  }), at(5 * minute));

  applyPayload(state, '{"check":{"bots":["Aria","POLA","JARVIS"]}}', at(2 * minute));
  return state;
}

function readStatus(state, obj, when) {
  const name = safeKey(obj.bot);
  if (!name || typeof obj.status !== 'string' || !STATUS_SET.has(obj.status)) return;
  const bot = ensureBot(state, name);
  bot.status = obj.status;
  if (typeof obj.step === 'string') bot.step = cleanText(obj.step, 280);
  bot.updatedAt = when;
}

function mergeGroups(target, groups) {
  if (!groups || typeof groups !== 'object' || Array.isArray(groups)) return;
  for (const [name, team] of Object.entries(groups)) {
    const key = safeKey(name);
    const label = safeKey(team);
    if (key && label) target[key] = label;
  }
}

function mergeChat(target, chat) {
  if (!chat || typeof chat !== 'object' || Array.isArray(chat)) return;
  for (const [name, url] of Object.entries(chat)) {
    const key = safeKey(name);
    const safe = safeChat(url);
    if (key && safe) target[key] = safe;
  }
}

function mergeLooks(target, looks) {
  if (!looks || typeof looks !== 'object' || Array.isArray(looks)) return;
  for (const [name, look] of Object.entries(looks)) {
    const key = safeKey(name);
    if (!key || !look || typeof look !== 'object' || Array.isArray(look)) continue;
    const prev = target[key] || {};
    const next = { ...prev };
    if (typeof look.shape === 'string' && SHAPE_SET.has(look.shape)) next.shape = look.shape;
    const color = normalizeColor(look.color);
    if (color) next.color = color;
    if (typeof look.accessory === 'string' && ACCESSORY_SET.has(look.accessory)) {
      next.accessory = look.accessory;
    }
    target[key] = next;
  }
}

function readTasks(target, tasks) {
  if (!tasks || typeof tasks !== 'object' || Array.isArray(tasks)) return false;
  const name = safeKey(tasks.bot);
  if (!name || !Array.isArray(tasks.items)) return false;
  const items = [];
  for (const item of tasks.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const title = typeof item.title === 'string' ? cleanText(item.title, 160) : '';
    if (!title || !TASK_STATUSES.has(item.status)) continue;
    items.push({ title, status: item.status });
  }
  target[name] = items;
  return true;
}

function readRoutines(target, routines) {
  if (!routines || typeof routines !== 'object' || Array.isArray(routines)) return false;
  const name = safeKey(routines.bot);
  if (!name || !Array.isArray(routines.items)) return false;
  const items = [];
  for (const item of routines.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const label = safeKey(item.name);
    if (!label) continue;
    items.push({
      name: label,
      schedule: typeof item.schedule === 'string' ? cleanText(item.schedule, 120) : '',
      next_run: typeof item.next_run === 'string' ? item.next_run.trim().slice(0, 80) : '',
    });
  }
  if (!target[name]) target[name] = [];
  target[name].push(...items);
  return true;
}

function readUsage(usage, obj) {
  if (obj.type !== 'usage') return;
  let saw = false;
  if (typeof obj.total_used_pct === 'number' && Number.isFinite(obj.total_used_pct)) {
    usage.total = obj.total_used_pct;
    saw = true;
  }
  if (typeof obj.resets_at === 'string' && obj.resets_at.trim()) {
    usage.resetsAt = obj.resets_at.trim().slice(0, 80);
    saw = true;
  }
  if (obj.bots && typeof obj.bots === 'object' && !Array.isArray(obj.bots)) {
    for (const [name, value] of Object.entries(obj.bots)) {
      const key = safeKey(name);
      if (!key || typeof value !== 'number' || !Number.isFinite(value)) continue;
      usage.bots[key] = value;
      saw = true;
    }
  }
  if (saw) usage.saw = true;
}

function readCheck(obj, when) {
  if (!obj.check || typeof obj.check !== 'object' || Array.isArray(obj.check)) return null;
  const bots = [];
  if (Array.isArray(obj.check.bots)) {
    for (const name of obj.check.bots) {
      const key = safeKey(name);
      if (key) bots.push(key);
    }
  }
  return { bots, at: when };
}

function ensureBot(state, name) {
  if (!state.bots[name]) {
    state.bots[name] = { status: 'idle', step: '', updatedAt: null };
  }
  return state.bots[name];
}

function parseObject(text) {
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    /* fragment à recoller plus bas */
  }
  return null;
}

function extractObjects(text) {
  const found = [];
  let i = 0;
  while (i < text.length) {
    const start = text.indexOf('{', i);
    if (start === -1) break;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let j = start; j < text.length; j += 1) {
      const char = text[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end === -1) break;
    const parsed = parseObject(text.slice(start, end + 1));
    if (parsed) found.push(parsed);
    i = end + 1;
  }
  return found;
}

function safeKey(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 80);
  if (!cleaned || BAD_KEYS.has(cleaned)) return null;
  return cleaned;
}

function cleanText(value, max) {
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function safeChat(value) {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  if (!url || url.length > 500) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'grokbot:') return null;
    return url;
  } catch {
    return null;
  }
}

function normalizeColor(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(raw)) {
    const [r, g, b] = [raw[1], raw[2], raw[3]];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function hashName(name) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash;
}

function compareFloors(a, b) {
  if (a === 'Sans équipe') return 1;
  if (b === 'Sans équipe') return -1;
  const ia = FLOOR_ORDER.indexOf(a);
  const ib = FLOOR_ORDER.indexOf(b);
  if (ia !== -1 || ib !== -1) {
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  }
  return a.localeCompare(b, 'fr');
}

function rankAlert(state, name) {
  return state.bots[name]?.status === 'waiting_user' ? 0 : 1;
}
