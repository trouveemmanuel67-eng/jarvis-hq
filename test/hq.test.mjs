import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TOPIC_RE,
  applyEnvelope,
  applyPayload,
  createState,
  demoState,
  formatPct,
  formatRelative,
  formatWhen,
  isDemo,
  normalizeHash,
  parseObjects,
  viewModel,
} from '../hq.js';

test('ignore les lignes invalides et recolle le JSON coupé', () => {
  const objects = parseObjects([
    'pas du json',
    '{"bot":"Aria","step":"a { b }","status":"done"}',
    'xx {"roster":["Aria"]} yy {"groups":{"Aria":"Air Glow"}}',
  ].join('\n'));
  assert.equal(objects.length, 3);
  assert.equal(objects[0].bot, 'Aria');
  assert.equal(objects[1].roster[0], 'Aria');
  assert.equal(objects[2].groups.Aria, 'Air Glow');
});

test('fusionne les lignes d’un même message, puis la dernière clé l’emporte', () => {
  const state = createState();
  applyPayload(state, [
    '{"roster":["Aria","POLA"]}',
    '{"roster":["Aria","JARVIS"]}',
    'ligne cassée',
  ].join('\n'), 1_000);
  assert.deepEqual(state.roster, ['Aria', 'POLA', 'JARVIS']);

  applyPayload(state, '{"roster":["Mila"]}', 2_000);
  assert.deepEqual(state.roster, ['Mila']);
  assert.equal(state.bots.Aria.status, 'idle');
});

test('statut : dernier message par bot, statut inconnu ignoré', () => {
  const state = createState();
  applyPayload(state, '{"bot":"POLA","status":"working","step":"rédige un post"}', 1_000);
  applyPayload(state, '{"bot":"Aria","status":"idle","step":"veille"}', 2_000);
  applyPayload(state, '{"bot":"POLA","status":"waiting_user","step":"attend le menu"}', 3_000);
  applyPayload(state, '{"bot":"POLA","status":"nope","step":"ignoré"}', 4_000);
  assert.equal(state.bots.POLA.status, 'waiting_user');
  assert.equal(state.bots.POLA.step, 'attend le menu');
  assert.equal(state.bots.POLA.updatedAt, 3_000);
  assert.equal(state.bots.Aria.status, 'idle');
});

test('groupes, liens et looks se fusionnent par clé', () => {
  const state = createState();
  applyPayload(state, [
    '{"groups":{"Aria":"Air Glow"}}',
    '{"groups":{"POLA":"Famille"}}',
  ].join('\n'), 1_000);
  applyPayload(state, '{"groups":{"Aria":"Ops"}}', 2_000);
  assert.equal(state.groups.Aria, 'Ops');
  assert.equal(state.groups.POLA, 'Famille');

  applyPayload(state, '{"looks":{"Aria":{"shape":"sphere","color":"#abc","accessory":"glasses"}}}', 3_000);
  assert.equal(state.looks.Aria.color, '#AABBCC');
  applyPayload(state, '{"looks":{"Aria":{"shape":"banana","color":"#112233"}}}', 4_000);
  assert.equal(state.looks.Aria.shape, 'sphere');
  assert.equal(state.looks.Aria.color, '#112233');
  assert.equal(state.looks.Aria.accessory, 'glasses');

  applyPayload(state, '{"chat":{"Aria":"javascript:alert(1)","POLA":"grokbot://app/v1/agent?id=demo"}}', 5_000);
  assert.equal(state.chat.Aria, undefined);
  assert.equal(state.chat.POLA, 'grokbot://app/v1/agent?id=demo');
});

test('routines et conso : fragments fusionnés, dernière valeur par clé', () => {
  const state = createState();
  applyPayload(state, [
    '{"routines":{"bot":"JARVIS","items":[{"name":"Brief","schedule":"07:30","next_run":"2026-11-30T06:30:00.000Z"}]}}',
    '{"routines":{"bot":"JARVIS","items":[{"name":"Tour","schedule":"1 h","next_run":"2026-11-30T07:30:00.000Z"}]}}',
    '{"routines":{"bot":"Aria","items":[{"name":"Post","schedule":"ven","next_run":"2026-12-04T17:00:00.000Z"}]}}',
  ].join('\n'), 1_000);
  assert.equal(state.routines.JARVIS.length, 2);
  assert.equal(state.routines.Aria.length, 1);

  applyPayload(state, '{"routines":{"bot":"JARVIS","items":[{"name":"Seul","schedule":"nuit","next_run":"2026-12-01T03:00:00.000Z"}]}}', 2_000);
  assert.equal(state.routines.JARVIS.length, 1);
  assert.equal(state.routines.JARVIS[0].name, 'Seul');
  assert.equal(state.routines.Aria[0].name, 'Post');

  applyPayload(state, '{"type":"usage","total_used_pct":37,"resets_at":"2026-11-30T08:00:00.000Z","bots":{"Aria":4.1}}', 3_000);
  applyPayload(state, '{"type":"usage","bots":{"POLA":8}}', 4_000);
  assert.equal(state.usage.total, 37);
  assert.equal(state.usage.resetsAt, '2026-11-30T08:00:00.000Z');
  assert.equal(state.usage.bots.Aria, 4.1);
  assert.equal(state.usage.bots.POLA, 8);
});

test('vérification, pollution de prototype et horodatage ntfy', () => {
  const state = createState();
  const seen = new Set();
  applyEnvelope(state, { id: 'a', time: 100, event: 'message', message: '{"bot":"POLA","status":"working","step":"rédige"}' }, seen);
  applyEnvelope(state, { id: 'a', time: 200, event: 'message', message: '{"bot":"POLA","status":"error","step":"non"}' }, seen);
  applyEnvelope(state, { id: 'k', time: 300, event: 'keepalive', message: '{"bot":"POLA","status":"error","step":"non"}' }, seen);
  applyEnvelope(state, { id: 'c', time: 400, event: 'message', message: '{"check":{"bots":["POLA"]}}' }, seen);
  applyPayload(state, '{"bot":"__proto__","status":"error","step":"x"}', 500);
  applyPayload(state, '{"groups":{"constructor":"Air Glow"}}', 600);
  assert.equal(state.bots.POLA.status, 'working');
  assert.equal(state.bots.POLA.updatedAt, 100_000);
  assert.deepEqual(state.check.bots, ['POLA']);
  assert.equal(state.bots['__proto__'], undefined);
  assert.equal(Object.prototype.step, undefined);
  assert.equal(state.groups.constructor, undefined);
});

test('heures relatives, pourcentages et heure de Paris', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  assert.equal(formatRelative(now - 3_000, now), 'à l’instant');
  assert.equal(formatRelative(now - 30_000, now), 'il y a 30 s');
  assert.equal(formatRelative(now - 3 * 60 * 1000, now), 'il y a 3 min');
  assert.equal(formatRelative(now - 2 * 3600 * 1000, now), 'il y a 2 h');
  assert.equal(formatRelative(now - 3 * 86400 * 1000, now), 'il y a 3 j');
  assert.equal(formatPct(37), '37\u00a0%');
  assert.equal(formatPct(4.1), '4,1\u00a0%');
  const label = formatWhen('2026-11-30T08:00:00.000Z');
  assert.match(label, /30/);
  assert.match(label, /09:00/);
});

test('le bureau d’exemple a quatre étages et les alertes en tête', () => {
  const state = demoState(Date.parse('2026-11-29T12:00:00Z'));
  const view = viewModel(state);
  assert.deepEqual(view.floors.map((floor) => `${floor.number} ${floor.name}`), [
    '1 Famille', '2 Perso', '3 Air Glow', '4 Ops',
  ]);
  assert.deepEqual(view.floors.map((floor) => floor.bots.join(',')), [
    'Famille,Riri', 'Prometheus,APEX', 'Aria,POLA,BOBY', 'JARVIS',
  ]);
  assert.deepEqual(view.alerts, ['POLA', 'Prometheus']);
  assert.equal(state.bots.Aria.status, 'working');
  assert.equal(state.bots.Aria.step, 'rédige un post');
  assert.equal(state.looks.Aria.shape, 'sphere');
  assert.equal(state.looks.Aria.accessory, 'glasses');
  assert.equal(state.usage.total, 30);
  assert.equal(state.usage.bots.Aria, 4.1);
  assert.equal(state.tasks.Aria.length, 2);
  assert.equal(state.tasks.Aria[0].status, 'working');
  assert.equal(state.routines.JARVIS.length, 2);
  assert.equal(state.chat.POLA.startsWith('grokbot://'), true);
});

test('tâches : le dernier message par bot remplace la liste', () => {
  const state = createState();
  applyPayload(state, '{"tasks":{"bot":"Aria","items":[{"title":"Brouillon","status":"working"},{"title":"","status":"working"},{"title":"mauvais","status":"nope"}]}}', 1_000);
  applyPayload(state, [
    '{"tasks":{"bot":"Aria","items":[{"title":"Relecture","status":"queued"}]}}',
    '{"tasks":{"bot":"POLA","items":[{"title":"Menu","status":"waiting_user"}]}}',
  ].join('\n'), 2_000);
  applyPayload(state, '{"tasks":{"bot":"Aria","items":[{"title":"Publication","status":"working"}]}}', 3_000);
  assert.equal(state.tasks.Aria.length, 1);
  assert.equal(state.tasks.Aria[0].title, 'Publication');
  assert.equal(state.tasks.POLA[0].title, 'Menu');
  assert.equal(state.tasks.POLA[0].status, 'waiting_user');
});

test('ordre des étages : prévus, puis les autres, puis sans équipe', () => {
  const state = createState();
  applyPayload(state, JSON.stringify({
    roster: ['Zoé', 'Aria', 'Ken'],
    groups: { Zoé: 'Atelier', Aria: 'Ops' },
  }), 1);
  const names = viewModel(state).floors.map((floor) => floor.name);
  assert.deepEqual(names, ['Ops', 'Atelier', 'Sans équipe']);
});

test('hash et code de fil', () => {
  assert.equal(normalizeHash('#demo'), 'demo');
  assert.equal(normalizeHash('#%23hq-test'), 'hq-test');
  assert.equal(isDemo('Demo'), true);
  assert.equal(TOPIC_RE.test('hq-xxxxx'), true);
  assert.equal(TOPIC_RE.test('demo'), true);
  assert.equal(TOPIC_RE.test('../secret'), false);
  assert.equal(TOPIC_RE.test('a'.repeat(65)), false);
});
