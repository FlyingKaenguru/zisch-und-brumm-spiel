import * as THREE from 'three';

const COLS = 33, ROWS = 25, CELL = 4, H = CELL / 2;
// Aeltere Welten und die Vorlagen sind kleiner. Sie liegen unten in der Mitte, genau wie frueher zur Drehscheibe;
// neu ist nur die Wiese links, rechts und darueber. w = gespeicherte Breite, ohne Angabe 9x7
const placeOf = w => !w ? [12, 15] : w === 17 ? [8, 12] : [0, 0];
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // N O S W
const opp = d => (d + 2) % 4;
const key = (x, y) => x + ',' + y;
const $ = id => document.getElementById(id);
const wx = x => (x - (COLS - 1) / 2) * CELL;
const wz = y => (y - (ROWS - 1) / 2) * CELL;

/* ---------- Zustand ---------- */
let tracks = new Map();   // "x,y" -> {x,y,links:Set}
let things = new Map();   // "x,y" -> {x,y,type,variant}
let water = new Set();    // Flussfelder "x,y"; ein Gleis darauf wird zur Bruecke
let roads = new Set();    // Strassenfelder "x,y"; nur auf freier Wiese
let mode = 'start', tool = 'track', camMode = 1, running = false, speed = 4;
let riders = 0, lastPlaced = null, slot = null;
const settings = { sound: true, voice: true, minutes: 0 };
let playedSec = 0;

/* ---------- Ton & Sprache ---------- */
let ac = null;
function audio() {
  if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (C) ac = new C(); }
  if (ac && ac.state !== 'running') ac.resume().catch(() => {});
  return ac;
}
function tone(freq, dur = .2, type = 'sine', vol = .2, delay = 0, endFreq) {
  if (!settings.sound || !audio()) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(vol, t + .02);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + .05);
}
// hohe, leicht schiefe Toene plus Dampfrauschen
function whistle(delay, dur, loud = 1) {
  if (!settings.sound || !audio()) return;
  const t = ac.currentTime + delay, out = ac.createGain();
  out.gain.setValueAtTime(.001, t); out.gain.linearRampToValueAtTime(loud, t + .05);
  out.gain.setValueAtTime(loud, t + dur - .08); out.gain.linearRampToValueAtTime(.001, t + dur);
  out.connect(ac.destination);
  for (const [f, v] of [[880, .09], [1109, .08], [1318, .06]]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(f * .93, t); o.frequency.exponentialRampToValueAtTime(f, t + .09);
    g.gain.value = v; o.connect(g).connect(out); o.start(t); o.stop(t + dur);
  }
  const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ac.createBufferSource(), filter = ac.createBiquadFilter(), ng = ac.createGain();
  noise.buffer = buf; filter.type = 'bandpass'; filter.frequency.value = 1800; filter.Q.value = 1.2; ng.gain.value = .12;
  noise.connect(filter).connect(ng).connect(out); noise.start(t);
}
const sfx = {
  pop: () => tone(300, .14, 'triangle', .25, 0, 700),
  off: () => tone(500, .18, 'triangle', .2, 0, 150),
  no: () => tone(220, .2, 'sine', .15),
  horn: (echo) => { // Dampfpfeife: "tuut tuuuut", im Tunnel mit Echo
    whistle(0, .25); whistle(.36, .8);
    if (echo) whistle(1.4, .6, .35);
  },
  chuff: () => tone(90 + Math.random() * 20, .09, 'square', .05),
  yay: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, .25, 'triangle', .2, i * .13)),
  roar: () => { tone(130, .7, 'sawtooth', .16, 0, 60); tone(98, .8, 'square', .07, .05, 45); },
  hoot: () => { tone(170, .5, 'sine', .22, 0, 260); tone(260, .7, 'sine', .18, .45, 150); },
  moo: () => tone(160, .8, 'sawtooth', .12, 0, 110),
  maeh: () => [0, .09, .18, .27, .36].forEach(d => tone(420, .08, 'sawtooth', .08, d)),
  grunz: () => { tone(210, .14, 'sawtooth', .13, 0, 120); tone(230, .2, 'sawtooth', .13, .2, 110); },
  crash: () => { tone(120, .5, 'square', .2, 0, 40); tone(90, .7, 'sawtooth', .18, .05, 30); [0, .08, .17].forEach(d => tone(300 + Math.random() * 300, .09, 'square', .08, d, 90)); },
  miau: () => { tone(520, .2, 'triangle', .16, 0, 880); tone(880, .45, 'triangle', .14, .18, 420); },
  wuff: () => [0, .22].forEach(d => tone(330, .13, 'square', .09, d, 170)),
  wieher: () => [900, 1000, 860, 760, 640, 520].forEach((f, i) => tone(f, .12, 'sawtooth', .08, i * .09, f * .85)),
  gack: () => { [0, .14, .28].forEach(d => tone(640, .07, 'square', .06, d, 480)); tone(700, .25, 'square', .07, .44, 900); },
  hops: () => [0, .16, .32].forEach(d => tone(300, .1, 'sine', .18, d, 650)),
};
const ANIMAL_CALLS = [sfx.moo, sfx.maeh, sfx.grunz, sfx.roar, sfx.hoot, sfx.miau, sfx.wuff, sfx.wieher, sfx.gack, sfx.hops];
function say(text) {
  api.lastSaid = text;
  if (!settings.voice || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE'; u.rate = .9; u.pitch = 1.1;
  const v = speechSynthesis.getVoices().find(v => v.lang.startsWith('de'));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

/* ---------- Szene ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xaee0ff);
scene.fog = new THREE.Fog(0xaee0ff, 70, 190);
const camera = new THREE.PerspectiveCamera(45, 1, .1, 300);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6a8f4a, 1.6));
const sun = new THREE.DirectionalLight(0xfff2d6, 1.8);
sun.position.set(20, 40, 15); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25 });
scene.add(sun, sun.target);

const mats = new Map();
const mat = c => mats.get(c) || mats.set(c, new THREE.MeshLambertMaterial({ color: c })).get(c);
const geos = new Map();
const geo = (k, make) => geos.get(k) || geos.set(k, make()).get(k);
function mesh(g, color, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(g, mat(color));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
const box = (p, w, h, d, c, x, y, z) => mesh(geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), c, x, y, z, p);
const cyl = (p, r, h, c, x, y, z, r2 = r, n = 16) => mesh(geo(`c${r},${h},${r2},${n}`, () => new THREE.CylinderGeometry(r2, r, h, n)), c, x, y, z, p);
const ball = (p, r, c, x, y, z) => mesh(geo(`s${r}`, () => new THREE.SphereGeometry(r, 14, 10)), c, x, y, z, p);
const stud = (p, x, y, z, c) => cyl(p, .17, .12, c, x, y + .06, z, .17, 10);

// Viele Kleinteile zu einem Netz zusammenfassen: deutlich weniger Zeichenaufrufe (aeltere Tablets)
const bakedMat = new THREE.MeshLambertMaterial({ vertexColors: true });
function bake(group, shadow = true) {
  group.updateMatrixWorld(true);
  const back = group.matrixWorld.clone().invert(), parts = [];
  group.traverse(m => { if (m.isMesh && !m.userData.baked && m.material.isMeshLambertMaterial && !m.material.map && !m.material.transparent) parts.push(m); });
  if (parts.length < 2) return;
  const pos = [], nor = [], col = [];
  for (const m of parts) {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(back.clone().multiply(m.matrixWorld));
    const c = m.material.color, p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c.r, c.g, c.b); }
    g.dispose(); m.removeFromParent();
  }
  const all = new THREE.BufferGeometry();
  all.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  all.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  all.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const out = new THREE.Mesh(all, bakedMat);
  out.castShadow = shadow; out.receiveShadow = shadow; out.userData.baked = true;
  group.add(out);
}
const drop = root => root.traverse(o => { if (o.userData.baked) o.geometry.dispose(); });

// Boden mit Bauplatte
const BW = COLS * CELL / 2, BH = ROWS * CELL / 2; // Wiese rund um die Bauplatte (vier Streifen)
for (const [w, h, x, z] of [[400, 200 - BH, 0, -(200 + BH) / 2], [400, 200 - BH, 0, (200 + BH) / 2], [200 - BW, 2 * BH, -(200 + BW) / 2, 0], [200 - BW, 2 * BH, (200 + BW) / 2, 0]]) {
  const m = mesh(new THREE.PlaneGeometry(w, h), 0x7cc355, x, -.06, z, scene);
  m.rotation.x = -Math.PI / 2; m.castShadow = false;
}
const tiles = document.createElement('canvas'); tiles.width = COLS * 64; tiles.height = ROWS * 64;
const tc = tiles.getContext('2d');
tc.fillStyle = '#7cc355'; tc.fillRect(0, 0, tiles.width, tiles.height);
for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) { tc.fillStyle = (x + y) % 2 ? '#8fd163' : '#99d96c'; tc.fillRect(x * 64 + 1, y * 64 + 1, 62, 62); }
const tex = new THREE.CanvasTexture(tiles); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
const board = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ map: tex }));
board.position.y = -.01; board.receiveShadow = true; scene.add(board);
let boardStamp = null;
function cutBoard(wet) { // Bauplatte ohne die Wasserfelder
  const stamp = [...wet].join(';');
  if (stamp === boardStamp) return;
  boardStamp = stamp;
  const pos = [], uv = [], nor = [];
  for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) {
    if (wet.has(x + ',' + y)) continue;
    const c = [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]];
    for (const [i, j] of c) { pos.push(-BW + (x + i) * CELL, 0, -BH + (y + j) * CELL); uv.push((x + i) / COLS, 1 - (y + j) / ROWS); nor.push(0, 1, 0); }
  }
  board.geometry.dispose(); board.geometry = new THREE.BufferGeometry();
  board.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  board.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  board.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
}
// Deko rundherum
const deko = new THREE.Group(), clouds = new THREE.Group(); scene.add(deko, clouds);
for (let i = 0; i < 130; i++) {
  const a = i / 130 * Math.PI * 2, r = (i * 7) % 17; // Oval ausserhalb der Ecken
  const t = tree((i % 3)); t.position.set(Math.cos(a) * (BW * 1.48 + r * 1.15), 0, Math.sin(a) * (BH * 1.48 + r * .85));
  if (Math.abs(t.position.x) < 16 && t.position.z > 20) continue; // Platz fuer den Abstellbahnhof
  t.position.set(t.position.x, 0, t.position.z); t.scale.setScalar(1 + (i % 4) * .2); deko.add(t);
}
for (let i = 0; i < 6; i++) {
  const c = new THREE.Group();
  [[0, 0, 2.4], [2.4, -.4, 1.7], [-2.3, -.5, 1.6]].forEach(([x, y, r]) => ball(c, r, 0xffffff, x, y, 0).castShadow = false);
  c.position.set(-60 + i * 24, 18 + (i % 3) * 3, -BH - 44 - (i % 2) * 15); clouds.add(c);
}
{ const parts = Array.from({ length: 8 }, () => new THREE.Group());
  for (const t of [...deko.children]) parts[Math.floor((Math.atan2(t.position.z, t.position.x) / Math.PI + 1) * 4) % 8].add(t);
  parts.forEach(q => { deko.add(q); bake(q, false); }); }
bake(clouds, false);

/* ---------- Dinge ---------- */
function tree(v) {
  const g = new THREE.Group();
  cyl(g, .25, 1, 0x8a5a33, 0, .5, 0);
  if (v >= 3) { // 3 Apfel, 4 Kirsche, 5 Schokolade: runde Krone mit etwas zum Pfluecken
    const leaf = [0x57ad3f, 0x3f9b3c, 0x6b3f22][v - 3], puffs = [[0, 1.95, 0, 1.1], [.55, 2.4, .2, .65], [-.55, 2.3, -.15, .65]];
    for (const [x, y, z, r] of puffs) ball(g, r, leaf, x, y, z);
    for (let i = 0; i < 14; i++) { // rundum auf der Krone verteilt, auch oben (Blick von oben)
      const up = 1 - (i + .5) / 14 * 1.5, a = i * 2.4, flat = Math.sqrt(1 - up * up), R = 1.13;
      const x = Math.cos(a) * flat * R, y = 1.95 + up * R, z = Math.sin(a) * flat * R;
      if (v === 3) { ball(g, .19, 0xe3262f, x, y, z); box(g, .04, .14, .04, 0x5a3a1c, x, y + .2, z); }
      if (v === 4) { for (const d of [-.11, .11]) ball(g, .12, 0xb3123f, x + d, y - .05, z); box(g, .24, .03, .03, 0x3f7a2a, x, y + .11, z); }
      if (v === 5) { const t = new THREE.Group(); box(t, .3, .42, .1, 0x8a4f26); for (const dx of [-.07, .07]) for (const dy of [-.11, 0, .11]) box(t, .09, .07, .04, 0xa9693a, dx, dy, .06); box(t, .32, .16, .13, 0xd93a5c, 0, -.16, 0); t.position.set(x, y, z); t.lookAt(x * 2, 1.95 + up * R * 2, z * 2); g.add(t); }
    }
  }
  else if (v === 1) { ball(g, 1.05, 0x3f9b3c, 0, 1.8, 0); ball(g, .7, 0x4fb34a, .5, 2.3, .2); }
  else [[1.2, 1.4, 1.5], [.95, 1.2, 2.2], [.65, 1, 2.9]].forEach(([r, h, y]) => cyl(g, r, h, v === 2 ? 0x2f7d4f : 0x3c9447, 0, y, 0, 0, 10));
  return g;
}
// Palme (Variante 6): gibt es nur am Wasser, mit Strand drumherum
const atWater = (x, y) => DIRS.some(([dx, dy]) => water.has(key(x + dx, y + dy)));
function palm(dry) {
  const g = new THREE.Group(), SAND = 0xf2d98d;
  box(g, 3.96, .03, 3.96, SAND, 0, .02, 0);
  for (const [dx, dz] of dry) for (const [off, r] of [[-1.15, .55], [.05, .8], [1.2, .5]]) cyl(g, r, .022, SAND, dx * 1.9 + dz * off, .012, dz * 1.9 + dx * off, r, 14); // Sand laeuft ins Gras aus
  for (let i = 0; i < 6; i++) cyl(g, .25 - i * .014, .55, i % 2 ? 0x9a6b3c : 0xb07d47, i * i * .022, .27 + i * .5, 0, .2 - i * .014, 9).rotation.z = -i * .075; // krummer Stamm
  const top = new THREE.Group(); top.position.set(.62, 3.05, 0); g.add(top);
  for (let i = 0; i < 7; i++) { const w = new THREE.Group(); w.rotation.y = i / 7 * Math.PI * 2; top.add(w); // Wedel: innen hoch, aussen haengend
    ball(w, .5, i % 2 ? 0x2f9e44 : 0x46b552, .55, .12, 0).scale.set(1.4, .16, .55); const tip = ball(w, .45, i % 2 ? 0x2f9e44 : 0x46b552, 1.45, -.12, 0); tip.scale.set(1.3, .13, .4); tip.rotation.z = -.5; }
  for (const [x, z] of [[.2, .2], [-.22, .1], [.02, -.24]]) ball(top, .19, 0x6b4322, x, -.18, z); // Kokosnuesse
  ball(g, .28, 0xffffff, -1.1, .3, 1); ball(g, .2, 0xe8443a, -1.1, .42, 1.02); // Wasserball
  for (const [x, z] of [[1.2, 1.1], [-.9, -1.2], [1.4, -.6]]) ball(g, .13, 0xff9a8a, x, .06, z).scale.set(1, .4, 1); // Muscheln
  return g;
}
// Haut und Frisur gehoeren zur Kleiderfarbe: so erkennt man dieselbe Figur ueberall wieder
const LOOKS = { 0xe8443a: [0xffd2a8, 0x7a4a22, 'kurz'], 0x2f7fe0: [0xc98e62, 0x2b2320, 'locken'], 0x35a852: [0xf6c6a0, 0xf2b632, 'zoepfe'] };
const people = new Map(); // fertige Vorlage je Farbe und Haltung, wird nur kopiert
function person(color, sits = false) { // sits: Beine angewinkelt, Haende auf den Knien
  const id = color + (sits ? 's' : '');
  if (people.has(id)) return people.get(id).clone();
  const [skin, hair, cut] = LOOKS[color], g = new THREE.Group(), body = new THREE.Group(), Y = 1.45;
  for (const x of [-.14, .14]) if (sits) { cyl(body, .1, .36, 0x34496b, x, .6, .26).rotation.x = Math.PI / 2; cyl(body, .1, .28, 0x34496b, x, .47, .42); box(body, .2, .11, .3, 0x4a3426, x, .31, .47); }
  else { cyl(body, .1, .5, 0x34496b, x, .3, 0); box(body, .2, .11, .3, 0x4a3426, x, .055, .05); }
  cyl(body, .34, .62, color, 0, .82, 0, .22); ball(body, .22, color, 0, 1.11, 0); // Rumpf mit runden Schultern
  cyl(body, .09, .1, skin, 0, 1.19, 0);
  ball(body, .3, skin, 0, Y, 0);
  for (const x of [-.29, .29]) ball(body, .06, skin, x, Y, 0); // Ohren
  for (const x of [-.11, .11]) { ball(body, .048, 0x222222, x, Y + .04, .275); ball(body, .038, 0xffa8a0, x * 1.6, Y - .07, .245).scale.set(1, .7, .5); }
  const smile = mesh(geo('smile', () => new THREE.TorusGeometry(.07, .015, 6, 14, Math.PI)), 0xa0503f, 0, Y - .07, .287, body);
  smile.rotation.z = Math.PI; // lacht
  const cap = mesh(geo('hair', () => new THREE.SphereGeometry(.325, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2)), hair, 0, Y + .02, -.01, body);
  cap.rotation.x = -.42;
  ball(body, .27, hair, 0, Y - .01, -.09); // Hinterkopf
  if (cut === 'locken') for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; ball(body, .12, hair, Math.cos(a) * .22, Y + .24 - Math.max(0, -Math.sin(a)) * .08, Math.sin(a) * .2 - .05); }
  if (cut === 'zoepfe') for (const x of [-.36, .36]) { ball(body, .12, hair, x, Y - .04, -.06); ball(body, .09, hair, x * 1.12, Y - .2, -.06); ball(body, .05, color, x, Y + .08, -.06); }
  if (cut === 'kurz') ball(body, .11, hair, .08, Y + .27, .09).scale.set(1.5, .7, 1);
  bake(body); g.add(body);
  for (const side of [-1, 1]) { // Arme haengen an der Schulter, zum Winken
    const arm = new THREE.Group(); arm.name = 'arm'; arm.userData.side = side;
    arm.position.set(side * .27, 1.07, 0); arm.rotation.z = side * .3; if (sits) arm.rotation.x = -.7;
    cyl(arm, .08, .46, color, 0, -.22, 0); ball(arm, .09, skin, 0, -.5, 0);
    bake(arm); g.add(arm);
  }
  people.set(id, g);
  return g.clone();
}
const raiseArms = (p, happy, t) => p.traverse(o => { if (o.name === 'arm') o.rotation.z = o.userData.side * (happy ? 2.5 + Math.sin(t * 10 + o.userData.side) * .35 : .3); });
const HOUSE = [0xe8443a, 0x2f7fe0, 0xffc928];
// Dinos: 3 Tyrannosaurus Rex (zwei Beine, grosses Maul), 4 Langhals, frisst Blaetter
function dino(v) {
  const g = new THREE.Group(), body = new THREE.Group(), legs = [], head = new THREE.Group();
  const skin = v === 3 ? 0x5e8c31 : 0x4fa3a5, dark = v === 3 ? 0x3f6322 : 0x357a7c, belly = v === 3 ? 0xd9cf8a : 0xcfe8d8;
  const leg = (x, y, z, w, h) => { const hip = new THREE.Group(); hip.position.set(x, y, z); box(hip, w, h, w, dark, 0, -h / 2, 0); box(hip, w * 1.5, .14, w * 1.1, dark, w * .25, -h + .07, 0); body.add(hip); legs.push(hip); };
  const tail = (x, y, r, len, drop) => { for (let i = 0; i < 6; i++) ball(body, r * (1 - i * .14), skin, x - i * len, y - i * drop, 0); };
  if (v === 3) {
    ball(body, .68, skin, 0, 1.45, 0).scale.set(1.3, 1, .9); ball(body, .48, belly, .28, 1.3, 0).scale.set(1.2, 1, .95);
    tail(-.8, 1.4, .42, .3, .08);
    leg(-.1, 1.2, -.42, .34, 1.2); leg(-.1, 1.2, .42, .34, 1.2);
    for (const z of [-.45, .45]) { box(body, .42, .13, .13, skin, .85, 1.38, z); box(body, .12, .24, .12, skin, 1.02, 1.28, z); } // winzige Arme
    head.position.set(.6, 1.85, 0);
    ball(head, .4, skin, .12, .18, 0); box(head, .55, .55, .62, skin, .4, .55, 0);
    box(head, .55, .26, .5, skin, .9, .55, 0); box(head, .7, .14, .46, belly, .78, .22, 0); // Maul offen
    for (let i = 0; i < 4; i++) for (const z of [-.2, .2]) { box(head, .07, .13, .06, 0xffffff, .72 + i * .13, .37, z); box(head, .06, .09, .05, 0xffffff, .76 + i * .12, .33, z * .9); }
    for (const z of [-.33, .33]) { ball(head, .1, 0xffd93b, .52, .68, z * .96); ball(head, .055, 0x222222, .58, .69, z * 1.14); }
    for (const [x, y] of [[-.55, 2.02], [-.15, 2.14], [.25, 2.06]]) cyl(body, .14, .26, 0xe8772e, x, y, 0, 0, 8); // Zacken
  } else {
    ball(body, .8, skin, 0, 1.45, 0).scale.set(1.35, .9, .95); ball(body, .6, belly, 0, 1.2, 0).scale.set(1.3, .75, 1.05);
    tail(-1.1, 1.45, .4, .3, .14);
    for (const x of [-.62, .62]) for (const z of [-.42, .42]) leg(x, 1.05, z, .34, 1.05);
    for (const [x, y] of [[-.5, 2.02], [0, 2.14], [.5, 2.02]]) ball(body, .13, 0x2f6c6e, x, y, 0);
    head.position.set(.85, 1.65, 0);
    for (let i = 0; i < 7; i++) ball(head, .34 - i * .022, skin, i * .14, i * .27, 0); // langer Hals
    ball(head, .3, skin, 1.08, 1.92, 0).scale.set(1.35, .9, 1);
    for (const z of [-.24, .24]) { ball(head, .07, 0x222222, 1.2, 2, z); }
    ball(head, .17, 0x6fbf3f, 1.5, 1.8, 0).scale.set(1, .4, .9); // ein Blatt im Maul
  }
  body.add(head); g.add(body); g.userData = { body, head, legs };
  return g;
}
// 5 Katze, 6 Hund, 7 Pferd, 8 Huhn, 9 Hase
function pet(v) {
  const g = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), legs = [];
  const leg = (x, y, z, w, c, paw) => { const hip = new THREE.Group(); hip.position.set(x, y, z); box(hip, w, y, w, c, 0, -y / 2, 0); box(hip, w * 1.3, .12, w * 1.15, paw, w * .15, -y + .06, 0); body.add(hip); legs.push(hip); };
  const four = (dx, y, dz, w, c, paw = c) => { for (const x of [-dx, dx]) for (const z of [-dz, dz]) leg(x, y, z, w, c, paw); };
  const eyes = (x, y, z, r, c = 0x222222) => { for (const s of [-z, z]) ball(head, r, c, x, y, s); };
  if (v === 5) { // Katze
    const fur = 0xf29a3d, dark = 0xc96f1c, white = 0xfff4e0;
    box(body, 1.05, .55, .55, fur, 0, .68, 0); for (const x of [-.25, .1]) box(body, .14, .58, .58, dark, x, .68, 0);
    four(.36, .45, .18, .17, fur, white);
    head.position.set(.55, .95, 0); box(head, .55, .52, .66, fur, .15, .12, 0); box(head, .12, .2, .34, white, .44, -.02, 0);
    for (const z of [-.2, .2]) cyl(head, .16, .28, dark, .1, .52, z, 0, 4);
    eyes(.43, .2, .16, .075, 0x3f8f3a); eyes(.49, .2, .16, .035); ball(head, .05, 0xf06c8a, .51, .06, 0);
    for (let i = 0; i < 6; i++) ball(body, .11, i > 4 ? white : fur, -.56 - Math.sin(i * .5) * .18, .8 + i * .15, 0);
  } else if (v === 6) { // Hund
    const fur = 0xb9793f, dark = 0x6b4221, white = 0xfff4e0;
    box(body, 1.25, .65, .65, fur, 0, .85, 0); box(body, .5, .4, .68, white, .4, .73, 0);
    four(.43, .58, .22, .2, fur, white);
    head.position.set(.65, 1.15, 0); box(head, .6, .6, .65, fur, .18, .18, 0); box(head, .38, .28, .38, white, .6, .03, 0);
    ball(head, .09, 0x222222, .8, .14, 0); box(head, .12, .2, .18, 0xf06c8a, .68, -.18, 0);
    for (const z of [-.38, .38]) box(head, .3, .55, .12, dark, .1, .12, z);
    eyes(.5, .32, .18, .065);
    for (let i = 0; i < 4; i++) ball(body, .12 - i * .012, i > 2 ? white : fur, -.68 - i * .1, 1.05 + i * .14, 0);
  } else if (v === 7) { // Pferd
    const coat = 0x8a5230, mane = 0x2e1d12;
    box(body, 1.8, .85, .8, coat, 0, 1.5, 0);
    four(.65, 1.15, .27, .24, coat, mane);
    head.position.set(.75, 1.75, 0);
    for (let i = 0; i < 4; i++) { ball(head, .32 - i * .02, coat, i * .15, i * .24, 0); ball(head, .17, mane, i * .15 - .25, i * .24 + .12, 0); }
    box(head, .8, .45, .48, coat, .72, .86, 0); box(head, .25, .42, .5, 0xd9b08c, 1.08, .82, 0); box(head, .2, .16, .2, mane, .45, 1.15, 0);
    for (const z of [-.17, .17]) cyl(head, .09, .3, coat, .42, 1.25, z, 0, 6);
    eyes(.75, .95, .24, .07);
    for (let i = 0; i < 6; i++) ball(body, .2 - i * .012, mane, -.95 - i * .1, 1.75 - i * .19, 0);
  } else if (v === 8) { // Huhn
    const white = 0xfdfdf8, red = 0xe0362c, yellow = 0xf5b731;
    ball(body, .46, white, 0, .75, 0).scale.set(1.2, 1, .95);
    for (const z of [-.18, .18]) leg(0, .45, z, .09, yellow, yellow);
    for (const z of [-.42, .42]) ball(body, .24, 0xe8e4d8, -.08, .75, z).scale.set(1.3, .8, .4);
    for (let i = 0; i < 3; i++) ball(body, .18 - i * .03, white, -.5 - i * .08, .95 + i * .15, 0);
    head.position.set(.38, .95, 0); ball(head, .27, white, .12, .25, 0);
    for (let i = 0; i < 3; i++) ball(head, .09, red, .02 + i * .11, .53, 0);
    cyl(head, .1, .26, yellow, .45, .25, 0, 0, 6).rotation.z = -Math.PI / 2; ball(head, .08, red, .34, .08, 0);
    eyes(.28, .32, .2, .05);
  } else { // Hase
    const fur = 0xb8ada3, pink = 0xf4a6b4, white = 0xffffff;
    ball(body, .45, fur, -.05, .65, 0).scale.set(1.2, 1, .95);
    four(.28, .35, .2, .18, fur, white);
    head.position.set(.42, .9, 0); ball(head, .34, fur, .14, .18, 0);
    for (const z of [-.15, .15]) { box(head, .14, .75, .2, fur, 0, .75, z); box(head, .08, .55, .1, pink, .05, .76, z); }
    eyes(.42, .28, .15, .06); ball(head, .07, pink, .48, .12, 0); box(head, .05, .14, .12, white, .45, -.02, 0);
    ball(body, .19, white, -.62, .75, 0);
  }
  body.add(head); g.add(body); g.userData = { body, head, legs };
  return g;
}
// Am Ufer: 0 Sprungsteg, 1 Bootssteg, 2 Angelsteg, 3 Enten im Schilf. +z zeigt ins Wasser, das Ufer liegt bei z = -2
function dock(v) {
  const g = new THREE.Group(), still = new THREE.Group(), moving = [], W = 0x9a6a3c, D = 0x6e4a28;
  g.add(still); g.userData.scene = moving;
  const add = (kind, o, phase = 0) => { g.add(o); moving.push({ o, kind, phase, y: o.position.y }); return o; };
  const ring = (x, z) => { const r = new THREE.Mesh(new THREE.TorusGeometry(.4, .06, 6, 20), new THREE.MeshLambertMaterial({ color: 0xffffff })); r.rotation.x = Math.PI / 2; const h = new THREE.Group(); h.add(r); h.position.set(x, WATER + .08, z); h.visible = false; return h; };
  const kid = c => { const p = person([0xe8443a, 0x2f7fe0, 0x35a852][c]); p.scale.setScalar(.65); return p; };
  if (v < 3) {
    for (let i = 0; i < 9; i++) box(still, 1.05, .09, .2, i % 2 ? W : 0xb07c48, 0, .18, -2.35 + i * .23);
    for (const x of [-.45, .45]) for (const z of [-1.5, -.5]) cyl(still, .09, 1.1, D, x, -.35, z);
  }
  if (v === 0) { // Sprungsteg: einer springt ins Wasser, einer schaut zu
    const jumper = kid(1); add('dive', jumper);
    const friend = kid(2); friend.position.set(-.3, .23, -1.7); still.add(friend);
    add('splash', ring(0, .65));
  } else if (v === 1) { // Bootssteg: einer steigt ins Ruderboot
    const boat = new THREE.Group();
    cyl(boat, .42, .26, 0xd6453d, 0, .14, 0, .48, 20).scale.set(1, 1, 1.7); cyl(boat, .34, .06, 0xb5783f, 0, .28, 0, .34, 20).scale.set(1, 1, 1.7);
    box(boat, .7, .07, .2, D, 0, .34, -.25);
    for (const x of [-.62, .62]) { box(boat, .5, .05, .07, D, x * .9, .32, .1); box(boat, .22, .03, .16, W, x * 1.35, .3, .1); }
    boat.position.set(1.02, WATER - .02, -.55); add('rock', boat);
    add('board', kid(0));
    cyl(still, .07, .5, D, .48, .4, -.15); ball(still, .1, 0xf2d98d, .48, .68, -.15); // Poller
  } else if (v === 2) { // Angelsteg
    const angler = kid(2); angler.position.set(0, -.02, -.55); still.add(angler);
    box(still, .34, .3, .3, 0xd9a441, -.34, .36, -.9); // Eimer
    const rod = new THREE.Group(); rod.position.set(.12, .75, -.4);
    box(rod, .05, .05, 1.5, D, 0, .28, .7).rotation.x = -.4; box(rod, .012, 1.35, .012, 0xffffff, 0, -.1, 1.38);
    add('rod', rod);
    const float = new THREE.Group(); ball(float, .1, 0xe0362c, 0, 0, 0); ball(float, .07, 0xffffff, 0, .09, 0); float.position.set(.12, WATER + .08, .98); add('float', float);
    const catchFish = new THREE.Group(); ball(catchFish, .17, 0xff8c1a, 0, 0, 0).scale.set(.6, 1.6, 1); box(catchFish, .06, .14, .2, 0xffb347, 0, -.32, 0);
    catchFish.position.set(.12, WATER, .98); catchFish.visible = false; add('catch', catchFish);
  } else { // Schilf, Seerosen und Enten
    for (let i = 0; i < 16; i++) { const x = -1.7 + (i * 7 % 16) * .22, z = -1.85 + (i % 3) * .18, h = .6 + (i % 4) * .18; cyl(still, .035, h, 0x4f8a2f, x, WATER + h / 2, z); if (i % 2) cyl(still, .09, .26, 0x7a4a22, x, WATER + h + .08, z); }
    for (const [x, z] of [[1.2, .9], [-1.3, .4], [.9, -.6]]) { cyl(still, .33, .04, 0x3f9a46, x, WATER + .06, z, .33, 16); ball(still, .1, 0xf6a5c8, x + .08, WATER + .13, z); }
    [[0xfdfdf8, .42], [0xffd93b, .3], [0xffd93b, .3]].forEach(([c, r], i) => {
      const duck = new THREE.Group();
      ball(duck, r, c, 0, r * .55, 0).scale.set(1, .75, 1.35); ball(duck, r * .55, c, 0, r * 1.35, r * .95);
      box(duck, r * .35, r * .14, r * .45, 0xf08a1c, 0, r * 1.25, r * 1.55);
      for (const x of [-r * .25, r * .25]) ball(duck, r * .09, 0x222222, x, r * 1.5, r * 1.4);
      duck.position.y = WATER; add('paddle', duck, -i * .75);
    });
  }
  bake(still);
  return g;
}
/* ---------- Ware und Ladestationen ---------- */
// Jede Ware hat ihren Wagen. slots: wo die Stuecke im Wagen liegen; fertig: Satz beim Beladen und beim Abladen
const GOODS = {
  stein: { wagon: 'lore', slots: [[-.27, 1.12, -.45], [.27, 1.12, .4], [-.25, 1.14, .35], [.25, 1.14, -.4], [0, 1.45, 0]], load: 'Steine! Die Lore wird voll.', drop: 'Die Steine werden abgeladen.', need: 'Hier gibt es Steine. Dafür brauchst du eine Lore.' },
  holz: { wagon: 'holz', slots: [[-.3, 1.18, 0], [.3, 1.18, 0], [0, 1.64, 0]], load: 'Baumstämme! Der Holzwagen wird beladen.', drop: 'Das Holz wird abgeladen.', need: 'Hier gibt es Holz. Dafür brauchst du einen Holzwagen.' },
  ernte: { wagon: 'gueter', slots: [[-.52, 1.1, -.17], [.52, 1.1, -.17], [-.52, 1.52, -.17], [.52, 1.52, -.17]], load: 'Obst und Gemüse vom Bauernhof! Der Güterwagen wird beladen.', drop: 'Obst und Gemüse werden abgeladen.', need: 'Der Bauernhof hat Obst und Gemüse. Dafür brauchst du einen Güterwagen.' },
  oel: { wagon: 'tank', slots: [[0, 1.08, 0], [0, 1.27, 0], [0, 1.46, 0], [0, 1.65, 0]], load: 'Öl! Der Kesselwagen wird voll.', drop: 'Das Öl wird abgeladen.', need: 'Hier gibt es Öl. Dafür brauchst du einen Kesselwagen.' },
  kiste: { wagon: 'container', slots: [[0, 1.4, 0]], load: 'Der Kran stellt einen Container auf den Wagen.', drop: 'Der Container wird abgeladen.', need: 'Hier gibt es Container. Dafür brauchst du einen Containerwagen.' },
};
const goodOf = wagon => Object.keys(GOODS).find(w => GOODS[w].wagon === wagon); // undefined: Personenwagen
const SOURCES = ['stein', 'holz', 'oel', 'kiste']; // Sorten der Ladestation; danach kommt das Lagerhaus
const HALL = SOURCES.length;
const givesAt = o => o?.type === 'farm' ? 'ernte' : o?.type === 'cargo' ? SOURCES[o.variant] : undefined; // welche Ware gibt es hier?
const takesAt = (o, good) => o?.type === 'cargo' && o.variant === HALL && !!good; // welche Ware wird hier gebraucht?
function goodPiece(good, i = 0) { // ein Stueck Ware, Mitte im Ursprung
  const g = new THREE.Group();
  if (good === 'stein') { const m = mesh(geo('stein', () => new THREE.DodecahedronGeometry(.36, 0)), [0x9aa0a8, 0xb9bfc6, 0x858c96][i % 3], 0, 0, 0, g); m.rotation.set(i * 1.7, i * 2.3, i); }
  else if (good === 'holz') {
    cyl(g, .28, 1.75, 0x9a6a3c, 0, 0, 0).rotation.x = Math.PI / 2;
    for (const z of [-.89, .89]) cyl(g, .2, .03, 0xe2bd86, 0, 0, z).rotation.x = Math.PI / 2;
  } else if (good === 'ernte') {
    box(g, .42, .28, .5, 0xc98b4b, 0, 0, 0);
    for (const [x, z] of [[-.1, -.13], [.1, -.1], [-.09, .12], [.1, .13]]) ball(g, .11, [0xe3262f, 0xff8c1a, 0x6cb545, 0xffd029][i % 4], x, .16, z);
  } else if (good === 'oel') { ball(g, .2, 0x22262c, 0, 0, 0); mesh(geo('tropfen', () => new THREE.ConeGeometry(.17, .3, 12)), 0x22262c, 0, .2, 0, g); }
  else { box(g, 1.25, .95, 1.7, 0xf08a24, 0, 0, 0); for (const z of [-.6, -.3, 0, .3, .6]) box(g, 1.29, .85, .06, 0xffe0b8, 0, 0, z); }
  return g;
}
function stockPiece(good) { // so liegt die Ware am Lagerhaus
  const g = new THREE.Group(), add = (x, y, z, i, k) => { const p = goodPiece(good, i); p.position.set(x, y, z); p.scale.setScalar(k); g.add(p); };
  if (good === 'stein') [[-.2, .2, 0], [.22, .2, .1], [0, .2, -.25], [0, .52, 0]].forEach(([x, y, z], i) => add(x, y, z, i, .8));
  else if (good === 'holz') [[-.17, .17], [.17, .17], [0, .45]].forEach(([x, y], i) => add(x, y, 0, i, .55));
  else if (good === 'ernte') { add(0, .17, 0, 0, 1.15); add(0, .53, 0, 1, 1.05); }
  else if (good === 'oel') { cyl(g, .3, .75, 0x22262c, 0, .38, 0); for (const y of [.2, .56]) cyl(g, .32, .06, 0xffc928, 0, y, 0); }
  else add(0, .22, 0, 0, .45);
  return g;
}
const STOCK = [[-1.4, .3], [-.6, .3], [.2, .3], [-1.4, 1.15], [-.6, 1.15], [.2, 1.15]]; // Stellplaetze vor dem Lagerhaus
function cargoPlace(v) { // vorne (+z) ist die Seite zum Gleis
  const g = new THREE.Group(), still = new THREE.Group(), moving = []; g.add(still);
  g.userData.scene = moving; g.userData.from = [0, 1, .9];
  const move = (o, kind, phase = 0) => { g.add(o); moving.push({ o, kind, phase, y: o.position.y }); return o; };
  const rock = (x, y, z, r, c, i) => { const m = mesh(geo(`rock${r}`, () => new THREE.DodecahedronGeometry(r, 0)), c, x, y, z, still); m.rotation.set(i * 1.7, i * 2.3, i * .9); };
  const worker = (c, x, z, face) => { const p = person([0xe8443a, 0x2f7fe0, 0x35a852][c]); p.scale.setScalar(.72); p.position.set(x, 0, z); p.rotation.y = face; return p; };
  const helmet = p => { cyl(p, .36, .2, 0xffd029, 0, 1.78, 0, .2, 14); cyl(p, .46, .05, 0xffd029, 0, 1.68, 0, .46, 14); return p; };
  if (v === 0) { // Steinbruch: Felswand in Stufen, Bagger mit beweglichem Arm
    box(still, 3.7, .06, 3.6, 0xcfc4b0, 0, .03, 0);
    box(still, 3.6, 1.1, 1.2, 0x9aa0a8, 0, .55, -1.2); box(still, 2.7, 1.1, .8, 0xaab0b7, -.35, 1.6, -1.4); box(still, 1.4, .8, .6, 0x8b929b, -.8, 2.5, -1.5);
    [[-1.5, .5, -.6, .55], [-.5, .4, -.55, .42], [1.5, .6, -.7, .6], [1.2, 1.4, -1.2, .6], [.6, 2.1, -1.3, .5], [-1.6, 1.5, -1, .5], [-.2, 1.3, -1, .42], [-1.3, 3, -1.5, .5], [-.3, 2.9, -1.4, .38]].forEach(([x, y, z, r], i) => rock(x, y, z, r, [0x9aa0a8, 0xc3c8ce, 0x777e88][i % 3], i));
    [[1.1, .25, 1.1, .36], [1.55, .2, .8, .3], [1.45, .2, 1.45, .3], [1.25, .6, 1.15, .3]].forEach(([x, y, z, r], i) => rock(x, y, z, r, [0xc3c8ce, 0x9aa0a8][i % 2], i + 3));
    for (const z of [.35, 1.05]) box(still, 1.3, .32, .3, 0x333a44, -.9, .2, z);
    const top = new THREE.Group(); top.position.set(-.9, .36, .7);
    box(top, 1.05, .5, .8, 0xffc21a, -.1, .28, 0); box(top, .5, .6, .6, 0xffc21a, -.2, .8, 0); box(top, .52, .36, .62, 0xbfe6ff, -.18, .84, 0);
    const arm = box(top, 1.1, .17, .17, 0xe89a10, .75, .85, 0); arm.rotation.z = .5;
    const low = box(top, .15, .75, .15, 0xe89a10, 1.2, .8, 0); low.rotation.z = .15; box(top, .38, .3, .42, 0x555f6b, 1.22, .38, 0);
    bake(top); move(top, 'dig'); g.userData.from = [1.25, .9, 1.1];
  } else if (v === 1) { // Wald: Baeume, gestapelte Staemme, Baumstumpf
    for (const [k, x, z, s] of [[0, -1.25, -1.2, .95], [1, .05, -1.25, .8], [0, 1.3, -1.1, 1.05], [0, -1.5, .25, .65]]) { const t = tree(k); t.position.set(x, 0, z); t.scale.setScalar(s); still.add(t); }
    for (const [x, y] of [[.1, .3], [.68, .3], [1.26, .3], [.39, .78], [.97, .78], [.68, 1.24]]) { const l = goodPiece('holz'); l.position.set(y > 1 ? x : x, y, .75); l.scale.set(1, 1, .9); still.add(l); }
    cyl(still, .3, .4, 0x8a5a33, -.75, .2, 1.35); cyl(still, .26, .03, 0xe2bd86, -.75, .41, 1.35);
    move(helmet(worker(0, -.95, .6, .5)), 'stir'); g.userData.from = [.68, 1.3, .75];
  } else if (v === 2) { // Oelpumpe: der Balken nickt auf und ab
    box(still, 3.4, .14, 2.6, 0xbfb7a8, 0, .07, -.2);
    for (const x of [-.35, .35]) for (const z of [-.3, .3]) { const b = box(still, .14, 1.95, .14, 0x2f7fe0, x * .75, 1.05, z - .4); b.rotation.z = Math.sign(x) * .22; }
    box(still, .8, .7, .7, 0x3d4550, -1.25, .48, -.4); cyl(still, .16, .7, 0x555f6b, 1.35, .48, -.4);
    const beam = new THREE.Group(); beam.position.set(0, 2.05, -.4);
    box(beam, 2.7, .24, .26, 0xffc21a, 0, 0, 0); box(beam, .36, .85, .34, 0xe8443a, 1.38, -.1, 0); box(beam, .5, .5, .42, 0x333a44, -1.25, -.1, 0); bake(beam); move(beam, 'nod');
    for (const [x, z] of [[-1.2, .8], [-.5, 1], [1.2, .9]]) { cyl(still, .3, .8, 0x22262c, x, .54, z); for (const y of [.36, .72]) cyl(still, .32, .06, 0xffc928, x, y, z); }
    g.userData.from = [.4, .9, .9];
  } else if (v === 3) { // Containerkran: die Katze faehrt hin und her
    box(still, 3.7, .12, 3.4, 0xa9b0b8, 0, .06, 0);
    for (const x of [-1.65, 1.65]) { for (const z of [-1.1, 1.1]) box(still, .2, 3.3, .2, 0xe8443a, x, 1.7, z); box(still, .2, .2, 2.4, 0xe8443a, x, 3.3, 0); }
    for (const z of [-.3, .3]) box(still, 3.5, .2, .16, 0xffc21a, 0, 3.45, z);
    [[-.75, .6, -.95, 0x2f7fe0], [.75, .6, -.95, 0x35a852], [-.75, 1.5, -.95, 0xe8443a], [-.3, .6, .75, 0xf08a24]].forEach(([x, y, z, c]) => { box(still, 1.35, .85, .95, c, x, y, z); for (const d of [-.5, -.25, 0, .25, .5]) box(still, .06, .75, .99, 0xffffff, x + d, y, z); });
    const cat = new THREE.Group(); box(cat, .6, .26, .8, 0x3d4550, 0, 3.55, 0); for (const z of [-.2, .2]) box(cat, .04, 1, .04, 0x222222, 0, 2.95, z); box(cat, 1, .1, .7, 0x555f6b, 0, 2.45, 0); bake(cat); move(cat, 'trolley');
    g.userData.from = [0, 2.2, .3];
  } else { // Lagerhaus: offene Front, volle Kistenregale, grosse Kiste auf dem Dach, Gabelstapler
    box(still, 3.8, .3, 3.7, 0xbfc5cc, 0, .15, 0); for (let i = 0; i < 8; i++) box(still, .3, .04, .18, i % 2 ? 0x333a44 : 0xffd029, -1.58 + i * .45, .31, 1.72);
    box(still, 3.6, 2, .12, 0xb9763a, 0, 1.3, -1.75); for (const x of [-1.75, 1.75]) box(still, .12, 2, 1.5, 0xb9763a, x, 1.3, -1.05);
    for (const x of [-1.75, 0, 1.75]) box(still, .18, 2, .18, 0xf4ead6, x, 1.3, -.3);
    for (const side of [-1, 1]) box(still, 3.9, .16, 1.05, 0x2f6fb8, 0, 2.5, -1.03 + side * .44).rotation.x = side * .42;
    const crate = (x, y, z, k, c) => { box(still, k, k, k, c, x, y, z); for (const d of [-1, 1]) { box(still, k * 1.04, k * .16, k * 1.04, 0x8a5a2b, x, y + d * k * .44, z); box(still, k * .16, k * .9, k * 1.05, 0x8a5a2b, x + d * k * .44, y, z); } };
    for (const y of [.98, 1.62]) box(still, 3.4, .08, .8, 0x555f6b, 0, y, -1.2);
    [.58, 1.27, 1.9].forEach((y, row) => [-1.35, -.8, -.27, .27, .8, 1.35].forEach((x, i) => { if ((i + row) % 5 !== 4) crate(x, y, -1.15, .46, [0xe2ab62, 0xe8443a, 0xffc928, 0x35a852, 0x2f7fe0][(i * 2 + row) % 5]); }));
    crate(0, 3.1, -1, .85, 0xe2ab62); // Wahrzeichen, auch von oben zu sehen
    const lift = new THREE.Group(); lift.position.set(1.2, .3, .55); // Gabelstapler mit Kiste
    box(lift, .6, .36, .8, 0xff8c1a, 0, .34, -.1); box(lift, .5, .1, .5, 0x333a44, 0, 1.12, -.15); for (const x of [-.22, .22]) for (const z of [-.36, .06]) box(lift, .05, .6, .05, 0x333a44, x, .82, z);
    for (const x of [-.2, .2]) { box(lift, .06, 1.1, .06, 0x555f6b, x, .6, .36); box(lift, .1, .05, .5, 0x555f6b, x, .2, .6); } box(lift, .42, .36, .42, 0xe2ab62, 0, .41, .62); box(lift, .44, .07, .44, 0x8a5a2b, 0, .41, .62);
    for (const x of [-.3, .3]) for (const z of [-.35, .2]) cyl(lift, .15, .1, 0x222222, x, .15, z).rotation.z = Math.PI / 2;
    bake(lift); move(lift, 'fork');
    g.userData.stock = new THREE.Group(); g.add(g.userData.stock); g.userData.from = [-.4, .9, .8];
  }
  bake(still);
  return g;
}
const BUILD = {
  cargo: v => cargoPlace(Math.max(0, v)),
  dock: v => dock(v),
  balloon: v => { // auf der Wiese nur der Landeplatz; der Ballon selbst fliegt (siehe flyStep). Als Knopfbild: ganzer Ballon
    const g = new THREE.Group();
    if (v < 0) { const b = balloonModel(0); b.scale.setScalar(.55); g.add(b); }
    else cyl(g, 1.5, .08, 0xd9c3a0, 0, .06, 0, 1.5, 28);
    return g;
  },
  tree: v => tree(v),
  farm: v => { // Scheune, Wohnhaus mit Silo, Stall mit Heu und Huehnern
    const g = new THREE.Group(), roof = (r, h, y, x = 0, c = 0x6b2f22) => { const m = cyl(g, r, h, c, x, y, 0, 0, 4); m.rotation.y = Math.PI / 4; };
    const bale = (x, y, z) => { const m = cyl(g, .35, .55, 0xe8c050, x, y, z, .35, 10); m.rotation.z = Math.PI / 2; };
    if (v === 0) {
      box(g, 2.8, 1.8, 2.3, 0xb8322a, 0, .9, 0); roof(2.25, 1.3, 2.45);
      box(g, 1.2, 1.3, .08, 0xf4ead6, 0, .65, 1.17); box(g, 1, 1.15, .1, 0x8a4a28, 0, .58, 1.18);
      for (const a of [-.72, .72]) box(g, .09, 1.4, .06, 0xf4ead6, 0, .6, 1.24).rotation.z = a;
      bale(1.6, .35, 1.3); bale(-1.6, .35, 1.4);
    } else if (v === 1) {
      box(g, 2, 1.5, 1.9, 0xf4ead6, -.55, .75, 0); roof(1.65, 1, 2, -.55, 0xa8432f);
      box(g, .45, .8, .08, 0x6b4226, -.55, .4, .97); for (const x of [-1.15, .05]) box(g, .4, .4, .06, 0x8fd0ff, x, .9, .96);
      cyl(g, .65, 2.8, 0xb9c2c9, 1.2, 1.4, -.2, .65, 16); ball(g, .65, 0x8f9aa3, 1.2, 2.8, -.2);
    } else {
      box(g, 2.9, 1.1, 1.7, 0xa9713d, 0, .55, -.5); const d = box(g, 3.2, .18, 2.2, 0x6b2f22, 0, 1.4, -.4); d.rotation.x = .2;
      for (const x of [-.8, 0, .8]) box(g, .45, .6, .06, 0x3b2a1a, x, .4, .36);
      bale(-1.2, .35, 1.1); bale(-.6, .35, 1.2); bale(-.9, .9, 1.15);
      for (const [x, z] of [[.5, 1], [1.2, 1.4]]) { ball(g, .22, 0xffffff, x, .28, z); ball(g, .13, 0xffffff, x + .17, .52, z); box(g, .14, .07, .07, 0xffa020, x + .33, .5, z); box(g, .06, .12, .05, 0xe8362f, x + .17, .68, z); }
    }
    return g;
  },
  field: v => {
    const g = new THREE.Group();
    box(g, 3.7, .08, 3.7, 0x8a5a33, 0, .04, 0);
    const lump = (r, c, x, y, z) => mesh(geo(`f${r}`, () => new THREE.IcosahedronGeometry(r, 1)), c, x, y, z, g);
    const stick = (r, h, c, x, z, top = r) => cyl(g, r, h, c, x, h / 2 + .08, z, top, 6);
    const rows = (n, plant) => { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) plant(-1.45 + i * 2.9 / (n - 1), -1.45 + j * 2.9 / (n - 1), i + j); };
    for (const z of [-1.2, -.4, .4, 1.2]) box(g, 3.5, .06, .18, 0x6e4424, 0, .1, z); // Furchen
    [ // Kartoffel, Mais, Zwiebel, Weizen, Karotte, Kuerbis, Sonnenblume, Erdbeere, Salat
      () => rows(4, (x, z, n) => { lump(.3, 0x3f8f36, x, .3, z); lump(.07, 0xf4f0ff, x, .6, z); if (n % 2) { lump(.17, 0xd9a860, x + .34, .18, z + .2).scale.set(1.3, .8, 1); } }),
      () => rows(4, (x, z) => { stick(.07, 1.3, 0x4f9a35, x, z, .03); for (const s of [-1, 1]) box(g, .5, .05, .14, 0x6cb545, x + s * .22, .65, z).rotation.z = s * .7; lump(.13, 0xffd029, x, .92, z + .1).scale.set(.8, 1.8, .8); lump(.09, 0xe8d98a, x, 1.42, z); }),
      () => rows(4, (x, z) => { lump(.23, 0xd8933c, x, .24, z); lump(.12, 0xf0c98a, x, .42, z); for (const s of [-.5, 0, .5]) stick(.035, .55, 0x57a83c, x + s * .14, z).rotation.z = -s * .6; }),
      () => rows(7, (x, z) => { stick(.035, .7, 0xd9b44a, x, z); lump(.09, 0xf2cf55, x, .86, z).scale.set(.8, 1.9, .8); }),
      () => rows(5, (x, z) => { lump(.14, 0xff7a1a, x, .16, z); for (const s of [-1, 0, 1]) stick(.04, .42, 0x45a03a, x + s * .07, z, .01).rotation.z = -s * .5; }),
      () => rows(3, (x, z, n) => { lump(.46, n % 2 ? 0xff8c1a : 0xf07010, x, .4, z).scale.set(1, .8, 1); stick(.06, .25, 0x4f7a2a, x, z).position.y = .83; lump(.2, 0x3f8f36, x + .45, .16, z + .3).scale.set(1.5, .4, 1); }),
      () => rows(3, (x, z) => { stick(.06, 1.3, 0x4f9a35, x, z); lump(.36, 0xffc91f, x, 1.45, z).scale.set(1, 1, .3); lump(.18, 0x6b3f1c, x, 1.45, z + .1).scale.set(1, 1, .4); lump(.2, 0x57a83c, x + .22, .7, z).scale.set(1.4, .3, .8); }),
      () => rows(4, (x, z) => { lump(.28, 0x3c9447, x, .18, z).scale.set(1, .55, 1); for (const [a, b] of [[.2, .16], [-.2, .2], [.04, -.24]]) lump(.09, 0xe8262f, x + a, .24, z + b); }),
      () => rows(4, (x, z) => { lump(.3, 0x8fd45a, x, .27, z).scale.set(1, .75, 1); lump(.17, 0xc5ee8a, x, .46, z); }),
    ][v]();
    return g;
  },
  house: v => {
    const g = new THREE.Group(), c = HOUSE[v];
    box(g, 2.4, 1.7, 2, c, 0, .85, 0);
    const roof = cyl(g, 1.9, 1.2, 0x8b3a2b, 0, 2.3, 0, 0, 4); roof.rotation.y = Math.PI / 4;
    box(g, .55, .9, .1, 0x6b4226, 0, .45, 1.02);
    box(g, .45, .45, .1, 0xdff4ff, -.72, 1.05, 1.02); box(g, .45, .45, .1, 0xdff4ff, .72, 1.05, 1.02);
    return g;
  },
  station: () => {
    const g = new THREE.Group();
    box(g, 3.4, .4, 2.6, 0xbfc5cc, 0, .2, 0);
    box(g, 2.6, 1.5, 1.4, 0xf2e3c2, 0, 1.15, -.4);
    box(g, 3.4, .25, 1.7, 0xd6453d, 0, 2.03, -.4); // Dach nur ueber dem Haus, der Bahnsteig bleibt frei
    const clock = cyl(g, .35, .1, 0xffffff, 0, 1.55, .32); clock.rotation.x = Math.PI / 2;
    box(g, .06, .28, .05, 0x222222, 0, 1.65, .39); box(g, .2, .06, .05, 0x222222, .07, 1.55, .39);
    for (let i = -1; i <= 1; i++) stud(g, i, 2.15, -.4, 0xd6453d);
    return g;
  },
  wagon: (v = -1) => { // Bauwagen wie im Waldkindergarten; v = Szene davor, -1 = nur der Wagen
    const all = new THREE.Group(), g = new THREE.Group(); all.add(g);
    if (v >= 0) { g.position.z = -.9; g.scale.setScalar(.85); }
    queueMicrotask(() => bake(g)); // der Wagen selbst steht still
    const moving = [];
    const kid = (color, x, z, face, kind, phase) => {
      const p = person(color); p.scale.setScalar(.75); p.position.set(x, 0, z); p.rotation.y = face;
      all.add(p); moving.push({ o: p, kind, phase, y: 0 });
    };
    if (v === 0) { // Lagerfeuer
      for (let i = 0; i < 6; i++) ball(all, .14, 0x8a8f98, Math.cos(i) * .42, .08, .85 + Math.sin(i) * .42);
      for (const a of [.5, -.5]) { const log = cyl(all, .09, .75, 0x6b4226, 0, .12, .85); log.rotation.set(Math.PI / 2, 0, a); }
      [[0xff8c1a, .25, .4], [0xffd43b, .15, .5], [0xe8443a, .17, .3]].forEach(([c, size, y], i) => {
        const f = ball(all, size, c, (i - 1) * .12, y, .85); f.scale.y = 1.6; f.material = new THREE.MeshBasicMaterial({ color: c });
        moving.push({ o: f, kind: 'flame', phase: i * 2, y });
      });
      kid(0xe8443a, -1.05, .85, Math.PI / 2, 'sway', 0); kid(0x2f7fe0, 1.05, .85, -Math.PI / 2, 'sway', 2); kid(0x35a852, -.85, 1.6, Math.PI * .75, 'sway', 4);
    } else if (v === 1) { // Kinder spielen Ball
      kid(0x2f7fe0, -1.2, 1.1, Math.PI / 2, 'jump', 0); kid(0xe8443a, 1.2, 1.1, -Math.PI / 2, 'jump', Math.PI);
      moving.push({ o: ball(all, .22, 0xffd43b, 0, 1, 1.1), kind: 'ball', phase: 0, y: .9 });
    } else if (v === 2) { // Matschkueche
      box(all, 1.4, .12, .7, 0xa9713d, 0, .65, .9);
      for (const x of [-.6, .6]) box(all, .12, .65, .6, 0x6b4226, x, .32, .9);
      cyl(all, .22, .26, 0x8a8f98, -.3, .85, .9); cyl(all, .17, .12, 0x6b4226, .3, .78, .9);
      kid(0x35a852, -.45, 1.55, Math.PI, 'stir', 0); kid(0xe8443a, 1.15, .9, -Math.PI / 2, 'stir', 2);
    }
    all.userData.scene = moving;
    box(g, 2.6, 1.4, 1.6, 0xb9804a, 0, 1.2, 0);
    const r = cyl(g, .85, 2.7, 0x3c7d4a, 0, 1.9, 0); r.rotation.z = Math.PI / 2; r.scale.x = .65;
    box(g, .6, 1, .1, 0x6b4226, -.5, 1.05, .82); box(g, .55, .45, .1, 0xdff4ff, .6, 1.4, .82);
    for (const x of [-.85, .85]) for (const z of [-.75, .75]) { const w = cyl(g, .4, .2, 0x333333, x, .4, z); w.rotation.x = Math.PI / 2; }
    return all;
  },
  animal: v => {
    const g = new THREE.Group(), body = new THREE.Group();
    if (v === 3 || v === 4) return dino(v);
    if (v > 4) return pet(v);
    if (v === 2) { // Schwein
      const pink = 0xf4a6b4, dark = 0xd9788c;
      box(body, 1.6, .95, 1, pink, 0, .9, 0);
      const legs = [];
      for (const x of [-.55, .55]) for (const z of [-.3, .3]) {
        const hip = new THREE.Group(); hip.position.set(x, .45, z); box(hip, .26, .45, .26, dark, 0, -.22, 0); body.add(hip); legs.push(hip);
      }
      const head = new THREE.Group(); head.position.set(.75, 1.1, 0); body.add(head);
      box(head, .65, .7, .75, pink, .25, .05, 0); box(head, .22, .32, .42, dark, .66, -.08, 0);
      for (const z of [-.1, .1]) ball(head, .05, 0x7a3b48, .78, -.08, z);
      for (const z of [-.23, .23]) { ball(head, .07, 0x222222, .58, .2, z); box(head, .18, .3, .24, dark, .12, .48, z * 1.2); }
      ball(body, .12, dark, -.86, 1.15, 0); ball(body, .09, dark, -.96, 1.3, .06);
      g.add(body); g.userData = { body, head, legs };
      return g;
    }
    const coat = v === 0 ? 0xffffff : 0xf4f0e6, skin = v === 0 ? 0xffffff : 0x4a4038;
    box(body, 1.7, .95, .95, coat, 0, 1, 0);
    const legs = [];
    for (const x of [-.6, .6]) for (const z of [-.3, .3]) {
      const hip = new THREE.Group(); hip.position.set(x, .6, z); box(hip, .24, .6, .24, skin, 0, -.3, 0); body.add(hip); legs.push(hip);
    }
    const head = new THREE.Group(); head.position.set(.75, 1.35, 0); body.add(head);
    box(head, .7, .7, .7, skin, .3, .1, 0);
    for (const z of [-.2, .2]) ball(head, .07, v === 0 ? 0x222222 : 0xffffff, .67, .2, z);
    if (v === 0) { box(body, .6, .5, 1, 0x333333, -.2, 1.1, 0); box(head, .25, .3, .55, 0xffa8a8, .7, -.1, 0); }
    else for (const [x, y] of [[-.5, 1.5], [.1, 1.55], [.5, 1.45], [-.1, 1.5]]) ball(body, .36, coat, x, y, 0);
    g.add(body); g.userData = { body, head, legs };
    return g;
  },
  fence: (v, sides = []) => {
    const g = new THREE.Group(), wood = 0xa9713d;
    box(g, .3, 1.15, .3, wood, 0, .57, 0);
    const list = sides.length ? sides : [1, 3];
    for (const d of list) {
      const [dx, dy] = DIRS[d], x = dx * H / 2, z = dy * H / 2;
      for (const y of [.5, .9]) box(g, dx ? H : .14, .16, dx ? .14 : H, wood, x, y, z);
      box(g, .24, 1, .24, wood, dx * H * .66, .5, dy * H * .66);
    }
    return g;
  },
  person: v => { const g = person([0xe8443a, 0x2f7fe0, 0x35a852][v]); g.scale.setScalar(.8); return g; },
  tunnel: (v, plus = false, minus = false, openZ = [], low = false) => { // low: oben fuehrt die Bruecke drueber
    const g = new THREE.Group(); // Gleis laeuft entlang x; plus/minus: dort schliesst ein weiterer Tunnel an
    const from = minus ? -H : -1.65, to = plus ? H : 1.65, [rock, light, dark, top] = ROCKS[v % ROCKS.length];
    // Fels mit rundem Bogen; side = dort zweigt ein Gleis ab (die Wand bleibt unten offen)
    const slice = (x0, x1, open) => {
      if (x1 - x0 < .05) return;
      const s = new THREE.Shape(), R = 1.3, O = 2.15, Y = 2.3;
      const left = open.includes(-1), right = open.includes(1); // Form-x zeigt nach -z
      s.moveTo(-O, left ? 3 : 0);
      if (low) { s.lineTo(-O, 3.2); s.quadraticCurveTo(-O, 3.85, -1.4, 3.85); s.lineTo(1.4, 3.85); s.quadraticCurveTo(O, 3.85, O, 3.2); }
      else { s.lineTo(-O, Y); s.quadraticCurveTo(-O, 4.35, -.9, 4.5); s.quadraticCurveTo(0, 4.95, .9, 4.45); s.quadraticCurveTo(O, 4.25, O, Y); }
      s.lineTo(O, right ? 3 : 0);
      if (right) s.lineTo(R * .7, 3.2); else { s.lineTo(R, 0); s.lineTo(R, Y); }
      if (!right) s.absarc(0, Y, R, 0, left ? Math.PI * .75 : Math.PI, false);
      else s.absarc(0, Y, R, Math.PI * .25, left ? Math.PI * .75 : Math.PI, false);
      if (left) s.lineTo(-O, 3); else { s.lineTo(-R, 0); s.lineTo(-O, 0); }
      const geom = new THREE.ExtrudeGeometry(s, { depth: x1 - x0, bevelEnabled: false, curveSegments: 5 });
      geom.rotateY(Math.PI / 2);
      mesh(geom, rock, x0, 0, 0, g);
    };
    const open = openZ.map(z => -z);
    if (open.length) { slice(from, -1.3, []); slice(-1.3, 1.3, open); slice(1.3, to, []); } else slice(from, to, []);
    // ein Stein, immer gleich "zufaellig" gedreht
    const stone = (x, y, z, r, c, i) => {
      const m = mesh(geo(`rock${r}`, () => new THREE.DodecahedronGeometry(r, 0)), c, x, y, z, g);
      m.rotation.set(i * 1.7, i * 2.3, i * .9);
      return m;
    };
    // Portale aus einzelnen Steinen
    for (const [x, end] of [[from, minus], [to, plus]]) {
      if (end) continue;
      let i = 0;
      for (const y of [.3, .95, 1.6, 2.25]) for (const z of [-1.62, 1.62]) stone(x, y, z, .42, i++ % 3 ? light : dark, i);
      for (let k = 1; k < 8; k++) { const w = Math.PI * k / 8; stone(x, 2.3 + Math.sin(w) * (low ? 1.25 : 1.62), Math.cos(w) * 1.62, .4, k % 2 ? light : dark, k + 3); }
    }
    for (const s of openZ) { let i = 0; for (const x of [-1.45, 1.45]) for (const y of [.35, 1.1, 1.85, 2.6]) stone(x, y, s * 2, .4, i++ % 2 ? light : dark, i); for (const x of [-.75, 0, .75]) stone(x, 3.15, s * 2.05, .42, x ? dark : light, x * 4 + 5); }
    // Felsbrocken an den Flanken und obendrauf Gruen
    [[-.8, .35, -2.1, .6], [.9, .25, 2.15, .5], [.2, .2, -2.2, .38], [-.5, .3, 2.15, .45], [.7, 4.35, -1.1, .55], [-.9, 4.3, 1.15, .45]].forEach(([x, y, z, r], i) => {
      if (low ? y < 1 : y > 1 || !openZ.includes(Math.sign(z))) stone(x, y, z, r, i % 2 ? rock : dark, i + 11);
    });
    // Buckel im Fels, damit es wie ein Berg aussieht und nicht wie eine Tonne
    [[-.7, 1.5, 1, .75], [.6, 2.6, 1, .85], [-.3, 3.55, 1, .7], [.8, .9, 1, .55], [.5, 1.7, -1, .8], [-.6, 2.8, -1, .85], [.4, 3.6, -1, .65], [-.9, .8, -1, .5]]
      .forEach(([x, y, s, r], i) => { if (!openZ.includes(s) && !(low && y > 3)) stone(x, y, s * (y > 3 ? 1.6 : 1.9), r, i % 3 ? rock : i % 2 ? light : dark, i + 2); });
    if (low) return g;
    for (const [x, z, r] of [[-.6, .5, .8], [.7, -.6, .7]]) stone(x, 4.35, z, r, rock, x * 7 + 9);
    ball(g, 1, top, -.2, 4.75, .1).scale.set(1.35, .45, 1.2);
    ball(g, .55, top, .8, 4.75, -.5); ball(g, .4, top, -1, 4.7, .8);
    return g;
  },
};
// Gesteinsarten: Fels, helle Steine, dunkle Steine, Bewuchs
const ROCKS = [
  [0x9aa0a8, 0xc3c8ce, 0x777e88, 0x5aa845], // grauer Granit
  [0xd9b56f, 0xeed49a, 0xb8904c, 0x86b04a], // Sandstein
  [0xb5523b, 0xd0745a, 0x8c3b2a, 0x5aa845], // roter Fels
  [0x6f6a66, 0x8e8781, 0x55504d, 0xf4f8fb], // dunkler Fels mit Schnee
];
const TREES = ['Ein Tannenbaum.', 'Ein Laubbaum.', 'Eine dunkle Tanne.', 'Ein Apfelbaum.', 'Ein Kirschbaum.', 'Ein Schokoladenbaum! Mmmh.', 'Eine Palme am Strand!'];
const VARIANTS = { tree: 6, house: 3, station: 1, wagon: 3, animal: 10, dock: 4, person: 3, tunnel: 4, fence: 1, balloon: 3, farm: 3, field: 9, cargo: 5 };
const CROPS = ['Ein Kartoffelfeld.', 'Ein Maisfeld.', 'Ein Zwiebelfeld.', 'Ein Weizenfeld.', 'Karotten.', 'Kürbisse.', 'Sonnenblumen.', 'Erdbeeren.', 'Salat.'];
let crop = 0; // zuletzt gewaehlte Sorte: beim Ziehen wird damit weitergemalt
const hasFarm = () => [...things.values()].some(o => o.type === 'farm');

/* ---------- Fluss und Bruecke ---------- */
const BRIDGE = 0; // Bruecken bleiben eben, dafuer liegt das Wasser tiefer
const WATER = -.75;
const smooth = u => u * u * (3 - 2 * u);
/* Kreuzung am Tunnel: unten durch, oben drueber. cross = Achse unten (0 Nord-Sued, 1 Ost-West) */
const RISE = 4.2, RAMP = 11;
let rampEdges = new Map(), rampSig = ''; // Feld:Seite -> Weg bis zur Tunnelmitte, fuer die Auffahrten
function ramps() {
  const edge = new Map(), todo = [];
  for (const t of tracks.values()) if (t.cross !== undefined) for (const d of t.links) if (d % 2 !== t.cross) { edge.set(key(t.x, t.y) + ':' + d, H); todo.push([t.x + DIRS[d][0], t.y + DIRS[d][1], opp(d), H]); }
  while (todo.length) {
    const [x, y, i, d] = todo.pop(), k = key(x, y), t = tracks.get(k);
    if (!t || t.cross !== undefined || d >= (edge.get(k + ':' + i) ?? Infinity) || d > H + RAMP) continue;
    edge.set(k + ':' + i, d);
    const out = !t.sw ? [exitFor(t, i)] : i === t.sw.stem ? [...t.links].filter(o => o !== i) : [t.sw.stem];
    for (const o of out) if (o !== null && t.links.has(o)) {
      const d2 = d + segLen(i, o);
      if (d2 < (edge.get(k + ':' + o) ?? Infinity)) edge.set(k + ':' + o, d2);
      todo.push([x + DIRS[o][0], y + DIRS[o][1], opp(o), d2]);
    }
  }
  rampEdges = edge;
  const sig = [...edge].sort().join(';'), changed = sig !== rampSig;
  rampSig = sig; return changed;
}
function lift(seg, t) { // Hoehe des Gleises; ueber mehrere Wasserfelder bleibt die Bruecke oben
  const k = key(seg.x, seg.y), at = tracks.get(k);
  if (at?.cross !== undefined && seg.in !== null) return seg.in % 2 === at.cross ? 0 : RISE;
  const len = segLen(seg.in, seg.out), far = Math.min((rampEdges.get(k + ':' + seg.in) ?? Infinity) + t * len, (rampEdges.get(k + ':' + seg.out) ?? Infinity) + (1 - t) * len);
  if (far < H + RAMP) { const u = Math.min(1, (H + RAMP - far) / RAMP); return RISE * (u + smooth(u)) / 2; }
  if (!water.has(key(seg.x, seg.y))) return 0;
  const edge = d => {
    if (d === null) return 0;
    const k = key(seg.x + DIRS[d][0], seg.y + DIRS[d][1]);
    return water.has(k) && tracks.get(k)?.links.has(opp(d)) ? BRIDGE : 0;
  };
  const a = edge(seg.in), b = edge(seg.out);
  return t < .5 ? a + (BRIDGE - a) * smooth(t * 2) : BRIDGE + (b - BRIDGE) * smooth((t - .5) * 2);
}
function waterMesh(x, y) {
  const wet = d => water.has(key(x + DIRS[d][0], y + DIRS[d][1]));
  const g = new THREE.Group();
  box(g, CELL, .08, CELL, 0x3fa9e8, 0, WATER, 0).castShadow = false;
  box(g, .7, .03, .14, 0xcdeeff, -.6, WATER + .06, .5).castShadow = false; box(g, .6, .03, .14, 0xcdeeff, .7, WATER + .06, -.7).castShadow = false;
  const tall = -WATER - .02;
  DIRS.forEach(([dx, dy], d) => {
    if (wet(d)) return;
    box(g, dx ? .14 : CELL, tall, dx ? CELL : .14, 0xa9743f, dx * (H - .07), WATER + tall / 2, dy * (H - .07)).castShadow = false;
  });
  g.position.set(wx(x), 0, wz(y));
  return g;
}

/* ---------- Gleise ---------- */
function segPoint(seg, t) { // lokal zur Zellmitte, t 0..1
  const a = seg.in === null ? [0, 0] : DIRS[seg.in], b = seg.out === null ? [0, 0] : DIRS[seg.out];
  if (seg.in !== null && seg.out !== null && seg.in !== opp(seg.out)) {
    const c = Math.cos(t * Math.PI / 2), s = Math.sin(t * Math.PI / 2);
    return [H * (a[0] + b[0] - b[0] * c - a[0] * s), H * (a[1] + b[1] - b[1] * c - a[1] * s)];
  }
  return [H * (a[0] * (1 - t) + b[0] * t), H * (a[1] * (1 - t) + b[1] * t)];
}
function segLen(i, o) {
  if (i === null || o === null) return H;
  return i === opp(o) ? CELL : Math.PI * H / 2;
}
// ex = eigene Ausgaenge (z.B. geradeaus und Abzweig), sonst links und rechts vom Stamm
const branches = sw => sw.ex || [(sw.stem + 1) % 4, (sw.stem + 3) % 4];
// Kann an dieser Seite noch ein Gleis andocken?
/* Bahnuebergang: nur ein gerades Gleis quer zur Strasse, nie Kurve oder Weiche, nie laengs */
const roadAt = (c, d, n = 1) => roads.has(key(c.x + DIRS[d][0] * n, c.y + DIRS[d][1] * n));
const flat = (c, d) => !roads.has(key(c.x, c.y)) || (!roadAt(c, d) && !roadAt(c, opp(d)) && [...c.links].every(l => l === opp(d)));
function roadFits(k) { // darf hier Strasse hin?
  const [x, y] = k.split(',').map(Number), c = { x, y }, t = tracks.get(k);
  // neben einem Uebergang in Gleisrichtung liegt keine Strasse
  if (!t) return ![0, 1, 2, 3].some(d => { const n = key(x + DIRS[d][0], y + DIRS[d][1]); return roads.has(n) && tracks.get(n)?.links.has(opp(d)); });
  if (!isStraight(t)) return false;
  const a = [...t.links][0];
  return (roadAt(c, (a + 1) % 4) || roadAt(c, (a + 3) % 4)) // die Strasse kommt von der Seite
    && ![a, opp(a)].some(d => roadAt(c, d) || (roadAt(c, d, 2) && tracks.has(key(x + DIRS[d][0] * 2, y + DIRS[d][1] * 2))));
}
function mendRoads() { // schon Gebautes aufraeumen: falsche Uebergaenge verlieren die Strasse
  const crossings = () => [...tracks.values()].filter(t => roads.has(key(t.x, t.y)));
  const bad = crossings().filter(t => {
    const l = [...t.links];
    if (t.sw || t.cross !== undefined || l.some(d => d % 2 !== l[0] % 2)) return true; // Weiche oder Kurve
    if (!l.length) return true;
    const along = roadAt(t, l[0]) || roadAt(t, opp(l[0])), through = roadAt(t, (l[0] + 1) % 4) && roadAt(t, (l[0] + 3) % 4);
    return along && !through;
  });
  bad.forEach(t => roads.delete(key(t.x, t.y)));
  for (const t of crossings()) { // zwei Uebergaenge hintereinander: einer reicht
    const a = [...t.links][0];
    if (roads.has(key(t.x, t.y)) && [a, opp(a)].some(d => roadAt(t, d) && tracks.has(key(t.x + DIRS[d][0], t.y + DIRS[d][1])))) roads.delete(key(t.x, t.y));
  }
}
const canLink = (c, d) => !c.links.has(d) && flat(c, d) && (c.sw ? d === c.sw.stem || branches(c.sw).includes(d) : c.links.size < 2);
// Wohin geht es, wenn der Zug von Seite "from" kommt? null = Ende
function exitFor(c, from) {
  if (c.cross !== undefined) return c.links.has(opp(from)) ? opp(from) : null;
  if (!c.sw) { const o = [...c.links].find(d => d !== from); return o === undefined ? null : o; }
  if (c.depot !== undefined && c.links.size === 3) {
    const main = [...c.links].filter(d => d !== c.depot);
    if (from !== c.depot) return main.find(d => d !== from) ?? null;
    return main.includes(c.sw.to) ? c.sw.to : main[0];
  }
  if (from !== c.sw.stem) return c.links.has(c.sw.stem) ? c.sw.stem : null;
  if (c.links.has(c.sw.to)) return c.sw.to;
  return branches(c.sw).find(d => c.links.has(d)) ?? null;
}
function switchMesh(t) {
  const g = new THREE.Group(), depotSwitch = t.depot !== undefined && t.links.size === 3;
  const main = depotSwitch ? [...t.links].filter(d => d !== t.depot) : [];
  const paths = depotSwitch ? [[main[0], main[1], true], [t.depot, main[0], false], [t.depot, main[1], false]] : branches(t.sw).map(b => [t.sw.stem, b, b === t.sw.to]);
  if (depotSwitch) {
    const to = main.includes(t.sw.to) ? t.sw.to : main[0];
    cyl(g, .42, .14, 0xffc928, DIRS[to][0] * 1.1 + DIRS[t.depot][0] * .9, .2, DIRS[to][1] * 1.1 + DIRS[t.depot][1] * .9);
  }
  for (const [from, b, active] of paths) {
    const seg = { in: from, out: b, x: t.x, y: t.y };
    const n = 6;
    for (let k = 0; k < n; k++) {
      const u = (k + .5) / n, p = segPoint(seg, u), q = segPoint(seg, u + .05), r = segPoint(seg, u - .05), part = new THREE.Group();
      part.position.set(p[0], lift(seg, u), p[1]); part.rotation.y = Math.atan2(q[0] - r[0], q[1] - r[1]);
      box(part, 1.7, .1, .3, 0x9a6a3c, 0, .07 + (active ? .005 : 0), 0);
      for (const x of [-.55, .55]) box(part, .14, .14, .6, active ? 0xffc928 : 0x5c6470, x, active ? .23 : .19, 0);
      g.add(part);
    }
    const end = DIRS[b]; // gelber Punkt zeigt, wohin die Weiche gestellt ist
    if (active && !depotSwitch) cyl(g, .42, .14, 0xffc928, end[0] * 1.1 + DIRS[t.sw.stem][0] * .9, .2, end[1] * 1.1 + DIRS[t.sw.stem][1] * .9);
  }
  if (water.has(key(t.x, t.y))) { // Weiche ueber dem Wasser: jeder Weg bekommt Fahrbahn und, wo Platz ist, Gelaender
    const rails = hasStraight(t);
    paths.forEach(([from, b], i) => { const deck = new THREE.Group(); deck.position.y = -.004 * i; bridge(deck, { in: from, out: b, x: t.x, y: t.y }, 8, t.br || 0, rails); g.add(deck); });
  }
  g.position.set(wx(t.x), 0, wz(t.y));
  return g;
}
const threeWay = t => t?.sw && t.links.size >= 3;
function turnSwitch(t) {
  if (isDepot(t)) {
    const main = mainSides(t), now = main.includes(t.sw.to) ? t.sw.to : main[0], to = main.find(d => d !== now);
    t.sw = { stem: t.depot, to, ex: main };
    redraw(key(t.x, t.y)); tone(500, .08, 'square', .12); tone(750, .1, 'square', .12, .1);
    say('Vom Lokwechsel fährt der Zug jetzt andersherum.'); save(); return;
  }
  const sides = [0, 1, 2, 3].filter(d => t.links.has(d));
  const stem = sides[(sides.indexOf(t.sw.stem) + 1) % 3], to = sides[(sides.indexOf(stem) + 1) % 3];
  t.sw = { stem, to, ex: [to, sides.find(d => d !== stem && d !== to)] };
  auto = null; redraw(key(t.x, t.y)); tone(500, .08, 'square', .12); tone(750, .1, 'square', .12, .1);
  say('Weiche gedreht. Der Zug fährt den gelben Weg.'); save();
}
function toggleSwitch(t) {
  t.sw.to = branches(t.sw).find(d => d !== t.sw.to);
  redraw(key(t.x, t.y)); tone(500, .08, 'square', .12); tone(750, .1, 'square', .12, .1);
  say('Weiche umgestellt!'); save();
}

// Bruecken: 0 Stein und Stahl, 1 Stahl-Fachwerk, 2 Steinbogen, 3 Holz
const BRIDGES = ['Eine Brücke aus Stein und Stahl.', 'Eine Fachwerk-Brücke aus Stahl.', 'Eine Bogenbrücke aus Steinen.', 'Eine Holzbrücke.'];
const STONES = [0xc4bbae, 0xa89f93, 0xd8d0c2];
function pier(seg, type) { // senkrecht; bei geraden Stuecken bleibt die Mitte frei fuer das Boot
  const g = new THREE.Group(), straight = seg.out !== null && seg.in === opp(seg.out);
  const color = [0xc9c0b2, 0x2b6fc4, 0xb3a283, 0x8a5a33][type];
  for (const u of straight ? [.24, .76] : [.5]) {
    const p = segPoint(seg, u), tall = lift(seg, u) - WATER - .1;
    cyl(g, straight ? .26 : .45, tall, color, p[0], WATER + tall / 2, p[1]);
  }
  return g;
}
const DECK = [0x6b7480, 0x4b86cf, 0xd3c3a0, 0xc98b4b];
function beam(p, a, b, w, h, color) { // Balken von Punkt a nach Punkt b
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], flat = Math.hypot(dx, dz), len = Math.round((Math.hypot(flat, dy) + .06) * 20) / 20;
  const m = box(p, w, h, len, color, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.rotation.order = 'YXZ'; m.rotation.set(-Math.atan2(dy, flat), Math.atan2(dx, dz), 0);
  return m;
}
// Hat dieses Brueckenstueck irgendwo ein gerades Teil? Dann bekommen auch die Kurven Gelaender
function hasStraight(t) {
  const todo = [t], seen = new Set(todo);
  for (const c of todo) {
    const [a, b] = [...c.links];
    if (c.links.size === 2 && a === opp(b)) return true;
    for (const d of c.links) { const n = nb(c, d); if (n && !seen.has(n) && water.has(key(n.x, n.y))) { seen.add(n); todo.push(n); } }
  }
  return false;
}
function bridge(g, seg, n, type, rails) {
  const N = n + n % 2; // gerade Anzahl, damit die Pfosten an den Enden sitzen
  const at = (i, side, up) => {
    const u = i / N, p = segPoint(seg, u), q = segPoint(seg, Math.min(1, u + .01)), o = segPoint(seg, Math.max(0, u - .01));
    const tx = q[0] - o[0], tz = q[1] - o[1], l = Math.hypot(tx, tz) || 1;
    return [p[0] - tz / l * side, lift(seg, u) + up, p[1] + tx / l * side];
  };
  // Fahrbahn als ein Band: keine faecherfoermigen Bretter mehr in Kurve und Rampe
  const v = [], quad = (a, b, c, d) => v.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < N; i++) {
    const w = 1.2, T = .04, B = -.14;
    quad(at(i, -w, T), at(i, w, T), at(i + 1, w, T), at(i + 1, -w, T));
    quad(at(i, w, B), at(i, -w, B), at(i + 1, -w, B), at(i + 1, w, B));
    quad(at(i, -w, B), at(i, -w, T), at(i + 1, -w, T), at(i + 1, -w, B));
    quad(at(i, w, T), at(i, w, B), at(i + 1, w, B), at(i + 1, w, T));
  }
  const deck = new THREE.BufferGeometry();
  deck.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); deck.computeVertexNormals();
  const m = mesh(deck, DECK[type], 0, 0, 0, g);
  m.material.side = THREE.DoubleSide;
  for (const s of [-.55, .55]) for (let i = 0; i < N; i++) beam(g, at(i, s, .2), at(i + 1, s, .2), .14, .14, 0x5c6470);
  if (!rails) return;
  // Wo auf diesem Feld ein zweites Gleis abzweigt oder einmuendet, bleibt das Gelaender offen
  const t = tracks.get(key(seg.x, seg.y)), dirs = t?.cross !== undefined ? [] : [...(t?.links || [])], cross = [];
  if (feederAt?.k === key(seg.x, seg.y)) dirs.push(feederAt.from);
  for (const a of dirs) for (const b of dirs) {
    if (a >= b || (a === seg.in && b === seg.out) || (b === seg.in && a === seg.out) || dirs.length < 3) continue;
    for (let i = 0; i <= 16; i++) cross.push(segPoint({ in: a, out: b, x: seg.x, y: seg.y }, i / 16));
  }
  const free = (...pts) => { const x = pts.reduce((s, p) => s + p[0], 0) / pts.length, z = pts.reduce((s, p) => s + p[2], 0) / pts.length; return !cross.some(c => Math.hypot(c[0] - x, c[1] - z) < 1); };
  for (const s of [-1.2, 1.2]) {
    for (let i = 0; i < N; i++) {
      const rail = (up, w, h, c) => free(at(i, s, up), at(i + 1, s, up)) && beam(g, at(i, s, up), at(i + 1, s, up), w, h, c);
      if (type === 3) rail(.72, .14, .14, 0xe8443a);
      else if (type === 2) rail(.24, .26, .42, 0xc4bbae);
      else if (type === 0) { rail(.82, .12, .12, 0x3f4a56); rail(.46, .07, .07, 0x3f4a56); }
    }
    for (let i = 0; i <= N; i += 2) {
      if (!free(at(i, s, 0))) continue;
      const post = (up, w, c) => beam(g, at(i, s, 0), at(i, s, up), w, w, c);
      if (type === 3) post(.72, .14, 0xe8443a);
      else if (type === 2) { const p = at(i, s, .55); box(g, .34, .16, .34, 0xd8d0c2, ...p); }
      else if (type === 0) post(.82, .12, 0x3f4a56);
    }
    if (type === 1) { // blaues Fachwerk, waechst an den Rampen mit
      const top = () => 1.6, c = 0x2b6fc4;
      for (let i = 0; i < N; i += 2) {
        const j = i + 2, up = i % 4 === 0;
        if (!free(at(i, s, 0), at(j, s, 0)) || !free(at(i, s, 0)) || !free(at(j, s, 0))) continue;
        beam(g, at(i, s, top(i)), at(j, s, top(j)), .18, .18, c);
        beam(g, at(i, s, .08), at(j, s, .08), .14, .2, c);
        beam(g, at(i, s, up ? .08 : top(i)), at(j, s, up ? top(j) : .08), .1, .1, c);
        beam(g, at(i, s, 0), at(i, s, top(i)), .16, .16, c);
      }
      if (free(at(N, s, 0))) beam(g, at(N, s, 0), at(N, s, top(N)), .16, .16, c);
    }
  }
}
// Antippen: die ganze Bruecke bekommt die naechste Bauart
function nextBridge(t) {
  const type = ((t.br || 0) + 1) % BRIDGES.length, todo = [t], seen = new Set(todo);
  for (const c of todo) {
    c.br = type;
    for (const d of c.links) { const n = nb(c, d); if (n && !seen.has(n) && water.has(key(n.x, n.y))) { seen.add(n); todo.push(n); } }
  }
  todo.forEach(c => redrawAround(c.x, c.y)); sfx.pop(); say(BRIDGES[type]); save();
}
const onBridge = t => t && !t.sw && water.has(key(t.x, t.y));
function segMesh(seg) {
  const g = new THREE.Group(), wet = water.has(key(seg.x, seg.y)), len = segLen(seg.in, seg.out), n = Math.ceil(len / .55);
  const high = Math.max(lift(seg, 0), lift(seg, .5), lift(seg, 1)) > .03, deck = wet || high;
  for (let k = 0; k < n; k++) {
    const p = segPoint(seg, (k + .5) / n), q = segPoint(seg, Math.min(1, (k + .6) / n));
    const r = segPoint(seg, Math.max(0, (k + .4) / n));
    const part = new THREE.Group();
    const u = (k + .5) / n, h = lift(seg, u);
    part.position.set(p[0], h, p[1]);
    part.rotation.order = 'YXZ';
    part.rotation.x = -Math.atan((lift(seg, Math.min(1, u + .05)) - lift(seg, Math.max(0, u - .05))) / (.1 * len));
    part.rotation.y = Math.atan2(q[0] - r[0], q[1] - r[1]);
    box(part, 1.7, .12, .3, 0x9a6a3c, 0, .08, 0);
    if (!deck) for (const x of [-.55, .55]) box(part, .14, .14, len / n + .06, 0x5c6470, x, .2, 0);
    g.add(part);
  }
  const t = tracks.get(key(seg.x, seg.y));
  if (deck) bridge(g, seg, n, t?.br || 0, high || seg.out === null || seg.in === opp(seg.out) || (t && hasStraight(t)));
  const mid = lift(seg, .5);
  if (high && !wet && t?.cross === undefined && mid > 1) { const p = segPoint(seg, .5); cyl(g, .42, mid - .14, 0xc9c0b2, p[0], (mid - .14) / 2, p[1]); }
  if (water.has(key(seg.x, seg.y))) g.add(pier(seg, tracks.get(key(seg.x, seg.y))?.br || 0));
  return g;
}
function trackMesh(t) {
  const g = new THREE.Group();
  if (t.cross !== undefined) {
    for (const d of [t.cross, 1 - t.cross]) g.add(segMesh({ in: d, out: d + 2, x: t.x, y: t.y }));
    g.position.set(wx(t.x), 0, wz(t.y)); return g;
  }
  const l = [...t.links];
  const [i, o] = l.length === 2 ? l : l.length === 1 ? [l[0], null] : [3, 1];
  const seg = { in: i, out: o, x: t.x, y: t.y };
  g.add(segMesh(seg));
  if (!l.length) { // loses Stueck: kurz, mit zwei Prellboecken
    g.scale.set(.6, 1, .6);
    for (const x of [-1.8, 1.8]) box(g, .35, .7, 1.7, 0xe8443a, x, .45, 0);
  }
  if (l.length === 1 && feederAt?.k !== key(t.x, t.y) && egg?.k !== key(t.x, t.y)) { // Prellbock
    const d = DIRS[l[0]], b = box(g, d[0] ? .35 : 1.7, .7, d[0] ? 1.7 : .35, 0xe8443a, -d[0] * .25, .45, -d[1] * .25);
    b.position.y += lift(seg, 1); stud(g, b.position.x, .8 + lift(seg, 1), b.position.z, 0xe8443a);
  }
  g.position.set(wx(t.x), 0, wz(t.y));
  return g;
}

const world = new THREE.Group(); scene.add(world);
let linksDirty = true, feederAt = null; // wo das Anschlussgleis in die Strecke muendet
const objMap = new Map();
function facing(o) { // Richtung zum naechsten Gleis, sonst Sueden
  for (const n of [1, 2]) {
    const d = [2, 0, 1, 3].find(d => tracks.has(key(o.x + DIRS[d][0] * n, o.y + DIRS[d][1] * n)));
    if (d !== undefined) return d;
  }
  return 2;
}
// Auf welcher Seite liegt das Ufer? Am liebsten ohne Gleis oder Strasse
function landSide(x, y) {
  const dry = [2, 0, 1, 3].filter(d => { const a = x + DIRS[d][0], b = y + DIRS[d][1]; return a >= 0 && b >= 0 && a < COLS && b < ROWS && !water.has(key(a, b)); });
  return dry.find(d => { const k = key(x + DIRS[d][0], y + DIRS[d][1]); return !tracks.has(k) && !roads.has(k); }) ?? dry[0];
}
const turned = d => [Math.PI, Math.PI / 2, 0, -Math.PI / 2][d];
function redraw(k) {
  linksDirty = true;
  if (objMap.has(k)) { drop(objMap.get(k)); world.remove(objMap.get(k)); objMap.delete(k); }
  const t = tracks.get(k), o = things.get(k), wet = water.has(k);
  if (!t && !o && !wet && !roads.has(k)) return;
  const g = new THREE.Group();
  if (wet) { const w = waterMesh(...k.split(',').map(Number)); bake(w, false); g.add(w); }
  if (roads.has(k)) { const r = roadMesh(...k.split(',').map(Number)); bake(r, false); r.children.forEach(m => m.receiveShadow = true); g.add(r); }
  if (t) { const rail = t.sw ? switchMesh(t) : trackMesh(t); bake(rail); g.add(rail); }
  if (o) {
    let m, upright = false;
    if (o.type === 'tunnel') {
      upright = !!t && (t.cross !== undefined ? t.cross === 0 : t.links.has(0) || t.links.has(2));
      const [a, b] = upright ? [0, 2] : [1, 3];
      const side = upright ? [[1, 1], [3, -1]] : [[2, 1], [0, -1]];
      const open = side.filter(([d]) => (t?.cross === undefined && t?.links.has(d)) || (feederAt?.k === k && feederAt.from === d)).map(e => e[1]);
      m = BUILD.tunnel(o.variant, joins(o, a), joins(o, b), open, t?.cross !== undefined);
      m.userData.open = open;
    } else if (o.type === 'fence') {
      m = BUILD.fence(0, [0, 1, 2, 3].filter(d => things.get(key(o.x + DIRS[d][0], o.y + DIRS[d][1]))?.type === 'fence'));
    } else if (o.type === 'tree' && o.variant === 6) m = atWater(o.x, o.y) ? palm(DIRS.filter(([dx, dy]) => !water.has(key(o.x + dx, o.y + dy)))) : tree(1);
    else m = BUILD[o.type](o.variant);
    m.position.set(wx(o.x), 0, wz(o.y));
    if (upright) m.rotation.y = Math.PI / 2;
    if (o.type === 'dock') m.rotation.y = turned(opp(landSide(o.x, o.y) ?? 0)); // Ufer hinten, Wasser vorne
    if (['house', 'wagon', 'station', 'farm', 'cargo'].includes(o.type)) m.rotation.y = turned(facing(o));
    if (o.type === 'station') {
      // Bahnsteig dreht sich zum Gleis; drei Plaetze fuer wartende Figuren
      m.userData.people = [0, 1, 2].map(i => { const p = anyPerson(.85); p.position.set((i - 1) * 1.05, .4, .85); dress(p, waitingList(k, o)[i]); m.add(p); return p; });
    }
    if (['tree', 'house', 'fence', 'tunnel', 'farm', 'field'].includes(o.type)) bake(m);
    if (m.userData.stock) showStock(k, m);
    if (o.climb !== undefined) { // erst nach dem Backen: das Kind bewegt sich
      const kid = person([0xe8443a, 0x2f7fe0, 0x35a852][o.climb]); kid.scale.setScalar(.7); m.add(kid);
      // Weg nach oben als [Hoehe, Abstand von der Mitte]; am Tunnel auf der Seite ohne Gleis-Abzweig
      const rock = o.type === 'tunnel', side = rock && m.userData.open?.includes(1) ? -1 : 1;
      const way = rock ? [[0, 2.95], [2.6, 2.85], [4.2, 2.1], [5, .7]] : o.type === 'tree' && o.variant === 6 ? [[0, .8], [2.6, .75]] : [[0, 1.35], [2.4, .9]];
      const beach = o.type === 'tree' && o.variant === 6 && atWater(o.x, o.y), castle = beach ? sandcastle() : null;
      if (castle) m.add(castle);
      const fruit = o.type === 'tree' && o.variant >= 3 && o.variant <= 5 ? harvest(o.variant) : null;
      if (fruit) m.add(fruit.g);
      m.userData.climber = { kid, way, side, castle, fruit, t: beach ? 0 : (o.x * 3 + o.y * 5) % 11 }; climb(m.userData.climber, 0);
    }
    if (o.type === 'field') { // auch erst nach dem Backen: auf jedem Feld arbeitet jemand
      m.userData.worker = makeWorker(o); m.add(m.userData.worker.man); work(m.userData.worker, 0);
    }
    g.add(m); g.userData.model = m;
  }
  world.add(g); objMap.set(k, g);
}
// Korb neben dem Baum; das Gepflueckte landet Stueck fuer Stueck darin
function harvest(v) {
  const g = new THREE.Group(), color = [0xe3262f, 0xb3123f, 0x8a4f26][v - 3];
  const piece = () => { const p = new THREE.Group(); if (v === 3) ball(p, .17, color, 0, 0, 0); else if (v === 4) for (const d of [-.09, .09]) ball(p, .11, color, d, 0, 0); else box(p, .24, .32, .09, color, 0, 0, 0); bake(p); g.add(p); return p; };
  const basket = new THREE.Group(); cyl(basket, .28, .34, 0x9a6a35, .7, .17, 1.45, .4, 12); bake(basket); g.add(basket);
  const full = [[-.16, -.08], [.16, -.08], [0, .14], [-.18, .14], [.18, .15], [0, -.02]].map(([x, z], i) => { const p = piece(); p.position.set(.7 + x, i < 5 ? .38 : .5, 1.45 + z); return p; });
  return { g, full, hand: piece() };
}
function pick(c) { // nach oben greifen, pfluecken, in den Korb legen; sechs Mal, dann ist er voll
  const t = c.t % 3, round = Math.floor(c.t / 3), reach = t < 1.4, u = reach ? 0 : Math.min(1, (t - 1.4) / 1.1);
  c.kid.position.set(-.1, reach ? Math.abs(Math.sin(t * 6)) * .12 : 0, 1.3); c.kid.rotation.order = 'YXZ';
  c.kid.rotation.set(reach ? 0 : Math.sin(u * Math.PI) * .45, reach ? Math.PI : Math.PI / 2, 0); // erst zum Baum, dann zum Korb
  c.fruit.full.forEach((p, i) => p.visible = i < round + (u >= 1 ? 1 : 0));
  const h = c.fruit.hand; h.visible = t > .7 && u < 1;
  h.position.set(-.1 + u * .8, 1.6 - u * 1.1 + Math.sin(u * Math.PI) * .3, .95 + u * .5);
  c.kid.traverse(o => { if (o.name !== 'arm') return; const s = o.userData.side; o.rotation.x = reach ? 0 : -1.1; o.rotation.z = reach ? s * (2.7 + Math.sin(t * 8 + s) * .25) : s * .25; });
}
function sandcastle() {
  const g = new THREE.Group(), SAND = 0xd9b366;
  const part = fill => { const p = new THREE.Group(); fill(p); bake(p); g.add(p); }; // Teile erscheinen nacheinander
  part(p => box(p, .95, .22, .95, SAND, 0, .14, 0));
  for (const [x, z] of [[-.42, -.42], [.42, -.42], [-.42, .42], [.42, .42]]) part(p => { cyl(p, .17, .46, SAND, x, .26, z, .14, 10); cyl(p, .19, .18, 0xc99a4c, x, .57, z, 0, 10); });
  part(p => { cyl(p, .28, .62, SAND, 0, .55, 0, .23, 12); box(p, .14, .2, .05, 0x8a6a35, 0, .14, .49); });
  part(p => { cyl(p, .025, .5, 0x6b4226, 0, 1.1, 0, .025, 6); box(p, .34, .2, .03, 0xe8443a, .17, 1.24, 0); });
  g.position.set(.75, 0, 1.25);
  return g;
}
function build(c) { // kniet daneben und klopft den Sand fest
  const t = c.t, n = c.castle.children.length;
  c.castle.children.forEach((p, i) => p.visible = t >= (i + .5) * 11 / n);
  const busy = t < 11;
  c.kid.position.set(-.3, busy ? -.12 : Math.abs(Math.sin(t * 7)) * .25, 1.25); // fertig: Freudenhuepfer
  c.kid.rotation.set(busy ? .22 + Math.sin(t * 6) * .12 : 0, busy ? Math.PI / 2 : 0, 0);
  c.kid.rotation.order = 'YXZ';
  c.kid.traverse(o => { if (o.name !== 'arm') return; const s = o.userData.side; o.rotation.z = s * (busy ? .25 : 2.5); o.rotation.x = busy ? -1.15 - Math.sin(t * 8 + s) * .45 : 0; });
}
// Hochklettern, oben umdrehen und winken, wieder herunter, kurz verschnaufen
function climb(c, dt) {
  c.t = (c.t + dt) % (c.fruit ? 18 : c.castle ? 26 : 12);
  if (c.fruit) return pick(c); // Obstbaum: gepflueckt wird von unten
  if (c.castle && c.t < 14) return build(c); // am Strand: erst eine Sandburg, dann auf die Palme
  const t = c.castle ? c.t - 14 : c.t, u = t < 5 ? t / 5 : t < 8 ? 1 : t < 11 ? (11 - t) / 3 : 0, top = t >= 5 && t < 8;
  const n = c.way.length - 1, i = Math.min(n - 1, Math.floor(u * n)), f = u * n - i, [a, b] = [c.way[i], c.way[i + 1]];
  c.kid.position.set(0, a[0] + (b[0] - a[0]) * f, c.side * (a[1] + (b[1] - a[1]) * f));
  const out = c.side > 0 ? 0 : Math.PI, moving = t < 5 || (t >= 8 && t < 11);
  c.kid.rotation.set(0, moving ? out + Math.PI : out, 0); // beim Klettern schaut es zum Baum oder Fels
  c.kid.traverse(o => { if (o.name === 'arm') { o.rotation.x = 0; o.rotation.z = o.userData.side * (moving ? 2.5 + Math.sin(t * 9) * .4 * o.userData.side : top ? 2.5 + Math.sin(t * 10) * .35 : .3); } });
}
// Feldarbeit: mit Strohhut in einer Furche hin und her, abwechselnd ernten, hacken, saeen
function makeWorker(o) {
  const man = person([0xe8443a, 0x2f7fe0, 0x35a852][(o.x + 2 * o.y) % 3]); man.scale.setScalar(.8); man.rotation.order = 'YXZ';
  const hat = new THREE.Group(); cyl(hat, .5, .06, 0xe8c872, 0, 1.73, 0, .5, 16); cyl(hat, .28, .24, 0xe8c872, 0, 1.87, 0, .2, 16); bake(hat); man.add(hat);
  const basket = new THREE.Group(); cyl(basket, .2, .28, 0x9a6a35, 0, .72, .48, .28, 10); // Ernte
  for (const [x, z] of [[-.1, .42], [.1, .5], [0, .58]]) ball(basket, .1, 0xff8c1a, x, .9, z);
  const hoe = new THREE.Group(), stiel = cyl(hoe, .04, 1.3, 0x7a4f28, .2, .68, .52, .04, 6); stiel.rotation.x = -.6; // Hacke
  box(hoe, .34, .07, .22, 0x6d7580, .2, .12, .93);
  const seeds = new THREE.Group(); box(seeds, .34, .34, .24, 0xd9c28f, -.3, .72, .3); // Saatbeutel
  const corns = new THREE.Group(); for (let i = 0; i < 7; i++) ball(corns, .055, 0xffe27a, (i % 3 - 1) * .14, 0, (i % 4) * .11);
  bake(basket); bake(hoe); bake(seeds); seeds.add(corns); man.add(basket, hoe, seeds);
  const gap = [.97, .97, .97, 1.21, 1.09, .72, .72, .97, .97][o.variant]; // zwischen den Pflanzenreihen
  return { man, jobs: [basket, hoe, seeds], corns, gap, t: (o.x * 7 + o.y * 13) % 54 };
}
function work(w, dt) {
  w.t = (w.t + dt) % 54;
  const job = Math.floor(w.t / 6) % 3, leg = w.t % 6, forth = Math.floor(w.t / 6) % 2 === 0;
  const walking = leg % 2 < 1.1, done = Math.floor(leg / 2) * 1.1 + Math.min(leg % 2, 1.1), u = done / 3.3; // gehen, arbeiten, gehen ...
  w.man.position.set((forth ? u : 1 - u) * 2.8 - 1.4, .08 + (walking ? Math.abs(Math.sin(w.t * 9)) * .07 : 0), w.gap);
  const busy = walking ? 0 : Math.sin((leg % 2 - 1.1) / .9 * Math.PI);
  w.man.rotation.set(busy * [.7, .3, .1][job], forth ? Math.PI / 2 : -Math.PI / 2, 0);
  w.jobs.forEach((j, i) => j.visible = i === job);
  w.corns.visible = job === 2 && !walking;
  w.corns.position.set(.3, .9 - (leg % 2 - 1.1) % .45 * 1.8, .45);
  w.man.traverse(o => {
    if (o.name !== 'arm') return;
    const side = o.userData.side;
    o.rotation.z = side * .25;
    o.rotation.x = job === 2 ? (side > 0 && !walking ? -1.3 - Math.sin(w.t * 11) * .7 : -.2) : job === 1 ? -.9 - busy * Math.sin(w.t * 12) * .5 : -1.1 - busy * .5;
  });
}
// Liegt in Richtung d ein verbundenes Gleis mit Tunnel?
function joins(o, d) {
  const t = tracks.get(key(o.x, o.y)), k = key(o.x + DIRS[d][0], o.y + DIRS[d][1]);
  return !!t && (t.cross === undefined || d % 2 === t.cross) && t.links.has(d) && things.get(k)?.type === 'tunnel';
}
const redrawAround = (x, y) => {
  if (rings()) [...roads].forEach(redraw);
  if (ramps()) [...tracks.keys()].forEach(redraw); // Auffahrten reichen weiter als die Nachbarfelder
  [[0, 0], ...DIRS, ...DIRS.map(([a, b]) => [a * 2, b * 2])].forEach(([dx, dy]) => redraw(key(x + dx, y + dy)));
};
function redrawAll() { ramps(); rings(); linksDirty = true; drop(world); world.clear(); objMap.clear(); new Set([...tracks.keys(), ...things.keys(), ...water, ...roads]).forEach(redraw); }

const nb = (c, d) => tracks.get(key(c.x + DIRS[d][0], c.y + DIRS[d][1]));
const dirTo = (a, b) => DIRS.findIndex(d => a.x + d[0] === b.x && a.y + d[1] === b.y);

// Laeuft eine Linie in ein volles Gleis, wird dort von selbst eine Weiche daraus.
let auto = null; // zuletzt automatisch gebaute Weiche
function deadEnd(from, d) { // fuehrt dieser Weg nur zu einem Prellbock?
  let t = nb(from, d), i = opp(d);
  for (let guard = 0; t && guard < 300; guard++) {
    if (t === from) return false;
    if (t.sw) return false;
    const o = exitFor(t, i);
    if (o === null) return true;
    i = opp(o); t = nb(t, o);
  }
  return !t;
}
function junction(c) {
  if (c.links.size >= 2) return false;
  const ahead = c.links.size ? opp([...c.links][0]) : null;
  const sides = [0, 1, 2, 3].filter(d => { const n = nb(c, d); return !c.links.has(d) && n && flat(c, d) && !roads.has(key(n.x, n.y)) && !n.sw && n.links.size === 2 && !n.links.has(opp(d)) && !things.has(key(n.x, n.y)); });
  if (!sides.length) return false;
  const d = sides.includes(ahead) ? ahead : sides[0], n = nb(c, d), third = opp(d), old = [...n.links];
  auto = { c: key(c.x, c.y), n: key(n.x, n.y), d, old, single: c.links.size === 1 };
  c.links.add(d);
  // Stamm ist ein altes Ende (die alte Strecke bleibt), am besten eines, das nicht am Prellbock endet
  const stem = deadEnd(n, old[0]) && !deadEnd(n, old[1]) ? old[1] : old[0];
  const ex = [old.find(o => o !== stem), third];
  if (deadEnd(n, ex[0])) ex.reverse(); // die Weiche steht zuerst auf den Weg, der weiterfuehrt
  n.sw = { stem, to: ex[0], ex }; n.links.add(third);
  return true;
}
// Wird die Linie doch weitergebaut, verschwindet die vorlaeufige Weiche wieder.
function undoJunction(x, y) {
  const a = auto; auto = null;
  const c = a && tracks.get(a.c), n = a && tracks.get(a.n);
  if (!c || !n || !a.single || Math.abs(c.x - x) + Math.abs(c.y - y) !== 1 || c.links.size < 2) return;
  n.links = new Set(a.old); delete n.sw; c.links.delete(a.d);
  redrawAround(c.x, c.y); redrawAround(n.x, n.y);
}

// Liegen am Tunnel auch quer zwei Gleisenden, fuehrt dort eine Bruecke drueber
function tryCross(k) {
  const t = tracks.get(k), o = things.get(k);
  if (o?.type !== 'tunnel' || !t || water.has(k) || roads.has(k) || !isStraight(t) || t.cross !== undefined) return false;
  const axis = [...t.links][0] % 2, sides = [1 - axis, 3 - axis];
  if (!sides.every(d => { const n = nb(t, d); return n && !n.sw && n.cross === undefined && n.links.size < 2; })) return false;
  for (const d of sides) { t.links.add(d); nb(t, d).links.add(opp(d)); }
  t.cross = axis; delete o.climb;
  redrawAll(); sfx.pop(); say('Eine Brücke über den Tunnel!');
  return true;
}
function uncross(t) {
  for (const d of [1 - t.cross, 3 - t.cross]) { nb(t, d)?.links.delete(opp(d)); t.links.delete(d); }
  delete t.cross;
}
// Neues Gleis verbindet sich selbst mit Nachbarn, die noch ein freies Ende haben.
function addTrack(x, y) {
  const k = key(x, y);
  if (tracks.has(k)) return false;
  undoJunction(x, y);
  const c = { x, y, links: new Set() };
  tracks.set(k, c);
  const cand = [0, 1, 2, 3].map(d => ({ d, n: nb(c, d) })).filter(e => e.n && canLink(e.n, opp(e.d)));
  const score = e => (lastPlaced === key(e.n.x, e.n.y) ? 10 : 0) + e.n.links.size;
  cand.sort((a, b) => score(b) - score(a));
  for (const e of cand) if (c.links.size < 2 && flat(c, e.d)) { c.links.add(e.d); e.n.links.add(opp(e.d)); }
  if (roads.has(k) && !c.links.size) { tracks.delete(k); return false; } // laengs auf der Strasse oder lose: gar nicht
  lastPlaced = k;
  if (water.has(k)) c.br = [...c.links].map(d => nb(c, d)).find(n => n && water.has(key(n.x, n.y)))?.br;
  for (const [dx, dy] of DIRS) tryCross(key(x + dx, y + dy));
  if (junction(c)) { const n = tracks.get(auto.n); redrawAround(n.x, n.y); say('Da ist jetzt eine Weiche!'); }
  redrawAround(x, y); cand.forEach(e => redrawAround(e.n.x, e.n.y));
  return true;
}
function erase(x, y) {
  const k = key(x, y);
  const thing = things.get(k);
  if (thing?.climb !== undefined) { delete thing.climb; redraw(k); return true; } // erst das Kind, beim naechsten Mal der Baum
  if (thing?.people) { if (!--thing.people) delete thing.people; waitingAt.delete(k); redraw(k); return true; } // Fahrgaeste einzeln
  if (tracks.get(k)?.cross !== undefined) { uncross(tracks.get(k)); redrawAll(); return true; } // erst die Bruecke, dann der Tunnel
  if (things.delete(k)) { delivered.delete(k); redrawAround(x, y); return true; }
  const c = tracks.get(k);
  if (c && roads.delete(k)) { redrawAround(x, y); return true; } // am Bahnuebergang geht zuerst die Strasse weg
  if (!c) {
    if (!roads.delete(k) && !water.delete(k)) return false;
    redrawAround(x, y); return true;
  }
  tracks.delete(k); auto = null;
  for (const d of c.links) { const n = nb(c, d); if (n) { n.links.delete(opp(d)); if (n.sw?.ex && n.links.size < 3) delete n.sw; if (n.cross !== undefined) { n.links.delete(opp(d)); uncross(n); } redrawAround(n.x, n.y); } }
  redrawAround(x, y);
  return true;
}
function isStraight(t) { if (t.sw || t.cross !== undefined) return false; const l = [...t.links]; return l.length === 2 && l[0] === opp(l[1]); }

/* ---------- Vorlagen ---------- */
function layPath(cells, closed) {
  cells.forEach(([x, y]) => tracks.set(key(x, y), { x, y, links: new Set() }));
  const n = closed ? cells.length : cells.length - 1;
  for (let i = 0; i < n; i++) {
    const a = tracks.get(key(...cells[i])), b = tracks.get(key(...cells[(i + 1) % cells.length])), d = dirTo(a, b);
    a.links.add(d); b.links.add(opp(d));
  }
}
function ring(x0, y0, x1, y1) {
  const p = [];
  for (let x = x0; x <= x1; x++) p.push([x, y0]);
  for (let y = y0 + 1; y <= y1; y++) p.push([x1, y]);
  for (let x = x1 - 1; x >= x0; x--) p.push([x, y1]);
  for (let y = y1 - 1; y > y0; y--) p.push([x0, y]);
  return p;
}
const put = (x, y, type, variant = 0) => things.set(key(x, y), { x, y, type, variant });
const PRESETS = {
  oval: { say: 'Die lange Bahn!', make() {
    layPath(ring(1, 1, 7, 5), true);
    put(4, 0, 'station'); put(1, 3, 'tunnel'); put(3, 3, 'house', 0); put(5, 3, 'house', 1); put(4, 2, 'tree');
    put(8, 2, 'animal', 0); put(0, 1, 'tree', 1); put(8, 5, 'tree', 2); put(2, 6, 'person', 0); put(6, 4, 'person', 1); put(4, 4, 'animal', 2);
    put(0, 4, 'cargo', 1); put(6, 0, 'farm', 0); put(8, 3, 'cargo', 0); put(4, 6, 'cargo', HALL);
  } },
  empty: { say: 'Jetzt baust du selbst! Such dir unten ein Gleis aus.', make() {} },
};

/* ---------- Kampagne: fertige Karten, auf denen nur die Schienen fehlen ---------- */
const thing = (x, y, type, variant = 0) => ({ x, y, type, variant });
// goal: so viele Wagenladungen muessen ins Lagerhaus; train: der Zug dieses Levels
const LEVELS = [
  { say: 'Bring die Steine zum Lagerhaus! Bau Schienen vom Steinbruch bis dorthin.', goal: { stein: 1 }, train: { loco: 'dampf', color: 0, wagons: ['lore'] },
    world: { w: COLS, tracks: [], things: [thing(10, 9, 'cargo', 0), thing(22, 15, 'cargo', HALL), thing(16, 9, 'house', 0), thing(17, 8, 'tree'), thing(13, 14, 'animal', 0), thing(12, 16, 'tree', 3), thing(11, 15, 'tree'), thing(20, 9, 'animal', 7), thing(21, 8, 'tree', 1), thing(18, 16, 'house', 1)] } },
  { say: 'Bring zwei Wagen Holz zum Lagerhaus! Bau eine Brücke über den Fluss.', goal: { holz: 2 }, train: { loco: 'diesel', color: 2, wagons: ['holz', 'holz'] },
    world: { w: COLS, tracks: [], things: [thing(9, 15, 'cargo', 1), thing(24, 9, 'cargo', HALL), thing(9, 8, 'house', 1), thing(10, 9, 'tree', 1), thing(8, 11, 'animal', 1), thing(11, 16, 'tree'), thing(23, 15, 'tree', 4), thing(22, 16, 'tree', 3), thing(21, 8, 'house', 2), thing(21, 14, 'animal', 2)],
      water: Array.from({ length: ROWS }, (_, y) => [16, y]) } },
  { say: 'Bring Steine und Öl zum Lagerhaus! Verbinde alle drei Orte.', goal: { stein: 1, oel: 1 }, train: { loco: 'elok', color: 3, wagons: ['lore', 'tank'] },
    world: { w: COLS, tracks: [], things: [thing(8, 7, 'cargo', 0), thing(24, 7, 'cargo', 2), thing(16, 17, 'cargo', HALL), thing(16, 11, 'house', 2), thing(15, 12, 'house', 0), thing(17, 12, 'tree'), thing(8, 15, 'farm', 1), thing(10, 16, 'field', 1), thing(24, 15, 'animal', 7), thing(22, 13, 'tree', 1), thing(10, 12, 'tree', 3)] } },
];
// Die Orte der Aufgabe und ihr Fluss bleiben, alles andere darf umgebaut werden
const isTarget = k => !!level && LEVELS[level.n].world.things.some(o => o.type === 'cargo' && key(o.x, o.y) === k);
const isGiven = k => isTarget(k) || (!!level && (LEVELS[level.n].world.water || []).some(([x, y]) => key(x, y) === k));
// passt ein gespeicherter Stand noch zur Aufgabe? (Orte koennen mit einem Update umziehen)
const levelWorld = n => { const w = campaign().worlds[n], at = o => w.things.some(q => q.type === o.type && q.variant === o.variant && q.x === o.x && q.y === o.y); return w && LEVELS[n].world.things.every(o => o.type !== 'cargo' || at(o)) ? w : LEVELS[n].world; };
let level = null; // { n, got: { Ware: Ladungen }, won } oder null im freien Spiel
function campaign() { try { const c = JSON.parse(localStorage.getItem('bahn-kampagne')); if (Array.isArray(c?.done) && c.worlds) return c; } catch {} return { done: [], worlds: {} }; }
function saveCampaign(c) { try { localStorage.setItem('bahn-kampagne', JSON.stringify(c)); } catch {} }

/* ---------- Zug ---------- */
const COLORS = [0xe8443a, 0x2f7fe0, 0x35a852, 0xffc928, 0x9b59d0];
const COLOR_NAMES = ['Rot', 'Blau', 'Grün', 'Gelb', 'Lila'];
const LOCOS = { dampf: 'Die Dampflok', elok: 'Die E-Lok', diesel: 'Die Diesellok' };
const WAGONS = { offen: 'Der Personenwagen', lore: 'Die Lore', gueter: 'Der Güterwagen', holz: 'Der Holzwagen', tank: 'Der Kesselwagen', container: 'Der Containerwagen' };
const places = () => 3 * zug.wagons.filter(w => w === 'offen').length; // Plaetze im Zug: drei je Personenwagen
const MAX_WAGONS = 4;

function wheels(body) {
  box(body, 1.35, .28, 1.9, 0x333a44, 0, .62, 0);
  for (const x of [-.62, .62]) for (const z of [-.6, .6]) {
    const w = cyl(body, .32, .18, 0x222222, x, .5, z); w.rotation.z = Math.PI / 2;
    const n = cyl(body, .12, .2, 0xffd43b, x, .5, z); n.rotation.z = Math.PI / 2;
  }
}
const glass = new THREE.MeshLambertMaterial({ color: 0xdff4ff, transparent: true, opacity: .16, depthWrite: false });
function pane(p, w, h, d, x, y, z) { const m = new THREE.Mesh(geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), glass); m.position.set(x, y, z); p.add(m); }
const SEAT_Z = [.44, -.11, -.66], SEAT_Y = .62, SEATED = .74; // drei Baenke hintereinander, Hoehe und Groesse der Sitzenden
function makeCar(type, color, loaded = true) { // loaded: mit Ladung (Knopfbilder zeigen immer den vollen Wagen)
  const g = new THREE.Group(), body = new THREE.Group(), cab = new THREE.Group();
  g.add(body); body.add(cab); g.userData.cab = cab; // cab wird in der Lokfuehrersicht ausgeblendet
  wheels(body);
  if (type === 'dampf') {
    const boiler = cyl(body, .55, 1.15, color, 0, 1.3, .35); boiler.rotation.x = Math.PI / 2;
    cyl(body, .2, .55, 0x333a44, 0, 2.05, .62, .28);
    box(cab, 1.3, 1.45, .7, color, 0, 1.45, -.58);
    box(cab, 1.5, .18, .95, 0xffc928, 0, 2.26, -.58);
    box(cab, 1.32, .45, .4, 0xdff4ff, 0, 1.8, -.58);
    ball(body, .16, 0xfff3a0, 0, 1.3, .98);
    stud(cab, -.35, 2.35, -.58, 0xffc928); stud(cab, .35, 2.35, -.58, 0xffc928); stud(body, 0, 1.83, .1, color);
  } else if (type === 'diesel') {
    box(body, 1.05, .8, 1.15, color, 0, 1.16, .38);
    box(body, 1.08, .14, 1.16, 0xffc928, 0, 1.1, .38);
    box(cab, 1.3, 1.45, .7, color, 0, 1.45, -.58);
    box(cab, 1.32, .45, .72, 0xdff4ff, 0, 1.75, -.58);
    box(cab, 1.45, .16, .85, 0x333a44, 0, 2.25, -.58);
    for (const x of [-.35, .35]) ball(body, .12, 0xfff3a0, x, 1.25, .97);
    for (const z of [.1, .6]) stud(body, 0, 1.56, z, color);
  } else if (type === 'elok') {
    box(body, 1.3, .6, 1.95, color, 0, 1.06, 0);
    box(cab, 1.3, .6, 1.7, color, 0, 1.66, 0);
    box(cab, 1.32, .34, 1.4, 0xdff4ff, 0, 1.68, 0);
    box(cab, 1.2, .16, 1.55, 0xbfc5cc, 0, 2.04, 0);
    for (const [z, a] of [[-.22, .7], [.22, -.7]]) box(cab, .08, .75, .08, 0x333a44, 0, 2.4, z).rotation.x = a;
    box(cab, 1, .08, .14, 0x333a44, 0, 2.72, 0);
    for (const x of [-.35, .35]) ball(body, .12, 0xfff3a0, x, 1.1, 1);
  } else if (type === 'offen') {
    box(body, 1.3, .12, 1.8, color, 0, .82, 0);
    for (const x of [-.6, .6]) { box(body, .12, .36, 1.84, color, x, 1.02, 0); box(body, .16, .08, 1.9, 0xf1f3f5, x, 1.2, 0); }
    for (const z of [-.86, .86]) { box(body, 1.3, .36, .12, color, 0, 1.02, z); box(body, 1.34, .08, .16, 0xf1f3f5, 0, 1.2, z); }
    for (const x of [-.6, .6]) for (const z of [-.87, .87]) box(body, .1, 1.3, .1, color, x, 1.8, z); // nur an den Ecken Pfosten, dazwischen grosse Fenster
    for (const x of [-.6, .6]) pane(body, .02, 1.16, 1.66, x, 1.82, 0);
    for (const z of [-.87, .87]) pane(body, 1.12, 1.16, .02, 0, 1.82, z);
    box(body, 1.36, .1, 1.9, color, 0, 2.43, 0); box(body, 1.3, .1, 1.98, 0xf1f3f5, 0, 2.52, 0); // hohes, schmales Dach: auch schraeg von oben sieht man die Gesichter
    for (const z of [-.55, .55]) stud(body, 0, 2.57, z, 0xf1f3f5);
    for (const z of SEAT_Z) box(body, 1.06, .1, .34, 0xb9793f, 0, .94, z); // Baenke
  } else if (type === 'gueter') {
    box(body, 1.3, 1.15, 1.8, color, 0, 1.33, 0);
    box(body, 1.42, .16, 1.9, 0x555f6b, 0, 1.98, 0);
    box(body, 1.33, .95, .62, 0x3b2a22, 0, 1.3, -.17); box(body, 1.37, .98, .62, 0x8b3a2b, 0, 1.3, .5); // Tuer steht offen
    for (const z of [-.55, .55]) stud(body, 0, 2.06, z, 0x555f6b);
  } else if (type === 'holz') {
    box(body, 1.3, .14, 1.85, color, 0, .83, 0);
    for (const x of [-.6, .6]) for (const z of [-.7, .7]) box(body, .12, .7, .12, color, x, 1.25, z);
  } else if (type === 'lore') { // offene Kippmulde mit schraegen Waenden
    box(body, 1.1, .12, 1.7, 0x555f6b, 0, .84, 0);
    for (const side of [-1, 1]) { box(body, .1, .6, 1.75, color, side * .62, 1.15, 0).rotation.z = -side * .3; box(body, .14, .1, 1.85, 0xf1f3f5, side * .72, 1.43, 0); }
    for (const z of [-.86, .86]) { box(body, 1.24, .58, .1, color, 0, 1.14, z); box(body, 1.5, .1, .12, 0xf1f3f5, 0, 1.43, z); }
  } else if (type === 'tank') {
    const t = cyl(body, .6, 1.7, color, 0, 1.36, 0); t.rotation.x = Math.PI / 2;
    for (const z of [-.5, .5]) box(body, 1.28, .5, .12, 0x333a44, 0, .95, z);
    cyl(body, .22, .25, 0x333a44, 0, 2.02, 0);
    for (const x of [-.58, .58]) box(body, .1, .86, .4, 0xf1f3f5, x, 1.365, 0); // Schauglas
  } else { // container
    box(body, 1.3, .14, 1.85, color, 0, .83, 0);
    for (const x of [-.58, .58]) for (const z of [-.86, .86]) box(body, .14, .22, .14, 0x333a44, x, 1, z); // Halter an den Ecken
  }
  const good = goodOf(type);
  if (good) { // die Ladung haengt Stueck fuer Stueck am Wagen und laesst sich ein- und ausblenden
    const cargo = new THREE.Group(); body.add(cargo); g.userData.cargo = cargo;
    GOODS[good].slots.forEach(([x, y, z], i) => {
      let p;
      if (good === 'oel') { // Fuellstand im Schauglas; ganz voll: schwarzer Deckel
        p = new THREE.Group(); for (const side of [-.61, .61]) box(p, .08, .19, .3, 0x22262c, side, 0, 0);
        if (i === 3) cyl(p, .17, .04, 0x22262c, 0, .52, 0);
      } else p = goodPiece(good, i);
      p.position.set(x, y, z); p.visible = loaded; cargo.add(p);
    });
  }
  return g;
}

const MAX_TRAINS = 4; // je Zug ein Abstellgleis
const valid = z => z && LOCOS[z.loco] && COLORS[z.color] !== undefined && Array.isArray(z.wagons);
// load[i]: ist Wagen i beladen? Aeltere gespeicherte Zuege kennen das noch nicht und fahren leer los
const clean = z => {
  const list = z.wagons.map((w, i) => [w, z.load?.[i] && goodOf(w) ? 1 : 0]).filter(([w]) => WAGONS[w]).slice(0, MAX_WAGONS);
  return { loco: z.loco, color: z.color, wagons: list.map(e => e[0]), load: list.map(e => e[1]) };
};
let fleet = { active: 0, trains: [
  { loco: 'dampf', color: 0, wagons: ['offen', 'offen'], load: [0, 0] },
  { loco: 'diesel', color: 1, wagons: ['lore', 'holz', 'gueter'], load: [0, 0, 0] },
] };
try {
  const f = JSON.parse(localStorage.getItem('bahn-zuege')), old = JSON.parse(localStorage.getItem('bahn-zug'));
  if (f?.trains?.length >= 2 && f.trains.every(valid)) fleet = { active: f.trains[f.active] ? f.active : 0, trains: f.trains.slice(0, MAX_TRAINS).map(clean) };
  else if (valid(old)) fleet.trains[0] = clean(old); // bisheriger Zug bleibt Zug 1
} catch {}
let zug = fleet.trains[fleet.active];
function saveFleet() { try { localStorage.setItem('bahn-zuege', JSON.stringify(fleet)); } catch {} }

const train = new THREE.Group(); scene.add(train);
let cars = [];
// Jeder Platz und jeder Bahnsteig-Platz kann rot, blau oder gruen sein: dieselbe Figur wie auf der Wiese
const PEOPLE = [0xe8443a, 0x2f7fe0, 0x35a852];
function anyPerson(scale, sits) {
  const g = new THREE.Group();
  for (const color of PEOPLE) g.add(person(color, sits));
  g.scale.setScalar(scale);
  return g;
}
const dress = (g, c) => { g.visible = c !== undefined; g.children.forEach((p, i) => p.visible = i === c); };
const seats = [];
for (let i = 0; i < 12; i++) { const p = anyPerson(SEATED, true); p.visible = false; seats.push(p); }
let riding = []; // wer im Zug sitzt: { c: Farbe, station: am Bahnhof eingestiegen }
function seatRiders(n = riding.length) { seats.forEach((p, i) => dress(p, i < n ? riding[i]?.c : undefined)); riders = riding.length; showRiders(); }
function buildTrain() {
  train.clear();
  cars = [makeCar(zug.loco, COLORS[zug.color]), ...zug.wagons.map((w, i) => makeCar(w, COLORS[zug.color], !!zug.load[i]))];
  cars.forEach(c => train.add(c));
  const coaches = cars.filter((c, i) => i && zug.wagons[i - 1] === 'offen'), n = coaches.length;
  seats.forEach((p, i) => { // Fahrgaeste sitzen nur in Personenwagen, je drei
    p.removeFromParent();
    if (i >= n * 3) return;
    p.position.set(0, SEAT_Y, SEAT_Z[Math.floor(i / n)]);
    coaches[i % n].add(p);
  });
}
buildTrain();

const GAP = 2.15;
const tailLen = () => GAP * (cars.length - 1) + 1;
let path = [], s = 0, dir = 1, pause = 0, chuffT = 0, visited = null;
const total = () => path.reduce((a, p) => a + p.len, 0);
const mkSeg = (c, i, o) => ({ x: c.x, y: c.y, in: i, out: o, len: segLen(i, o) });
function extendFront() {
  const last = path[path.length - 1];
  if (last.out === null) return false;
  const n = nb(last, last.out);
  if (!n || !n.links.has(opp(last.out))) return false;
  const i = opp(last.out);
  path.push(mkSeg(n, i, exitFor(n, i)));
  return true;
}
function extendBack() {
  const first = path[0];
  if (first.in === null) return false;
  const n = nb(first, first.in);
  if (!n || !n.links.has(opp(first.in))) return false;
  const o = opp(first.in);
  const seg = mkSeg(n, exitFor(n, o), o);
  path.unshift(seg); s += seg.len;
  return true;
}
function longest() {
  const seen = new Set(); let best = [];
  for (const t of [...tracks.values()].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (seen.has(t) || !t.links.size) continue;
    const part = [t]; seen.add(t);
    for (const c of part) for (const d of c.links) { const n = nb(c, d); if (n && !seen.has(n)) { seen.add(n); part.push(n); } }
    if (part.length > best.length) best = part;
  }
  return best;
}
function placeTrain() {
  endEgg();
  const part = longest(), start = part.find(t => !t.sw && t.cross === undefined) || part[0];
  train.visible = !!start; path = [];
  if (!start) return false;
  const l = [...start.links];
  path = [l.length === 2 ? mkSeg(start, l[1], l[0]) : mkSeg(start, null, l[0])];
  if (l.length === 2 && l[0] === 3) path = [mkSeg(start, l[0], l[1])];
  s = path[0].len; dir = 1; pause = 0; visited = null;
  let guard = 40;
  const need = () => Math.min(tailLen(), total() / 2);
  while (s < tailLen() && guard-- && extendBack());
  while (total() < tailLen() && guard-- && extendFront());
  s = Math.max(s, need());
  poseCars();
  return true;
}
function sample(d) {
  d = Math.max(0, Math.min(total() - .001, d));
  for (const seg of path) {
    if (d <= seg.len) {
      const t = d / seg.len, p = segPoint(seg, t);
      const a = segPoint(seg, Math.max(0, t - .04)), b = segPoint(seg, Math.min(1, t + .04));
      const dy = lift(seg, Math.min(1, t + .08)) - lift(seg, Math.max(0, t - .08));
      return { x: wx(seg.x) + p[0], y: lift(seg, t), pitch: -Math.atan(dy / (.16 * seg.len)), z: wz(seg.y) + p[1], ang: Math.atan2(b[0] - a[0], b[1] - a[1]), seg, t };
    }
    d -= seg.len;
  }
}
function poseCars() {
  cars.forEach((c, i) => {
    const d = s - i * GAP;
    c.visible = d >= -.2 || egg?.end === 'back';
    const p = sample(d);
    if (egg) { // im Bauernhof geht es ueber das Gleisende hinaus geradeaus weiter
      const over = egg.end === 'front' ? d - total() : -d;
      if (over > 0) { p.x += DIRS[egg.d][0] * over; p.z += DIRS[egg.d][1] * over; }
    }
    c.position.set(p.x, p.y, p.z); c.rotation.order = 'YXZ'; c.rotation.set(p.pitch, p.ang, 0);
  });
}
/* Osterei: ein Prellbock, direkt dahinter ein Bauernhof.
   Der Zug kracht hinein, Huehner und Chicken Nuggets fliegen raus, er setzt zurueck. Der Hof bleibt ganz. */
let egg = null, debris = [], eggs = 0, eggView = null; // eggView: die Kamera schaut kurz auf den Hof
const EGG_DEPTH = 2.9;
function farmAtEnd(end) {
  const seg = end === 'front' ? path[path.length - 1] : path[0], k = key(seg.x, seg.y), t = tracks.get(k);
  if (!t || t.sw || t.cross !== undefined || t.links.size !== 1) return null;
  const back = [...t.links][0], d = opp(back), farm = key(t.x + DIRS[d][0], t.y + DIRS[d][1]);
  if (things.get(farm)?.type !== 'farm') return null; // jeder Prellbock mit Hof dahinter, mit oder ohne Weiche
  return { end, k, d, farm };
}
function crash(end) {
  const found = farmAtEnd(end);
  if (!found) return false;
  egg = { ...found, base: s, x: 0, phase: 'in', t: 0 };
  redraw(egg.k); // der Prellbock ist kurz weg
  const [fx, fz] = found.farm.split(',').map(Number);
  eggView = { x: wx(fx), z: wz(fz), d: DIRS[found.d], t: 6.5 };
  sfx.horn();
  return true;
}
function burst() {
  const [fx, fy] = egg.farm.split(',').map(Number), rnd = (a, b) => a + Math.random() * (b - a);
  const add = (mesh, chicken) => {
    const a = Math.random() * Math.PI * 2, v = rnd(2, 6);
    mesh.position.set(wx(fx), rnd(1.6, 2.6), wz(fy)); scene.add(mesh);
    debris.push({ mesh, chicken, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(7, 12), spin: rnd(-7, 7), life: rnd(5, 6.5) });
  };
  for (let i = 0; i < 9; i++) add(BUILD.animal(8), true);
  for (let i = 0; i < 24; i++) {
    const g = new THREE.Group(), c = i % 3 ? 0xd9932f : 0xc47a1e;
    ball(g, .28, c, 0, 0, 0).scale.set(1.35, .7, 1); ball(g, .17, c, .22, .03, .12).scale.set(1, .8, 1); ball(g, .08, 0xf0bc55, -.1, .17, -.05);
    add(g, false);
  }
  bounce.set(egg.farm, 0);
  eggs++;
  sfx.crash(); [.15, .7, 1.3].forEach(t => later(t, sfx.gack)); later(.9, sfx.yay);
  say('Rumms! Hühner und Chicken Nuggets!');
}
function debrisStep(dt) {
  debris = debris.filter(q => {
    const m = q.mesh, floor = q.chicken ? 0 : .2;
    q.life -= dt; q.vy -= 14 * dt;
    m.position.x += q.vx * dt; m.position.y += q.vy * dt; m.position.z += q.vz * dt;
    if (m.position.y <= floor) { // gelandet: Huehner hopsen weiter, Nuggets bleiben liegen
      m.position.y = floor; q.vy = q.chicken && q.life > 1.5 ? 2 + Math.random() * 2 : 0; q.vx *= .8; q.vz *= .8; q.spin = 0;
      if (q.chicken) m.rotation.set(0, Math.atan2(-q.vz, q.vx), 0);
    } else if (q.spin) { m.rotation.z += q.spin * dt; m.rotation.x += q.spin * .6 * dt; }
    if (q.life < .5) m.scale.setScalar(Math.max(.01, q.life * 2));
    if (q.life > 0) return true;
    scene.remove(m); drop(m); return false;
  });
}
function eggStep(dt) {
  const sign = egg.end === 'front' ? 1 : -1;
  if (egg.phase === 'in') {
    egg.x = Math.min(EGG_DEPTH, egg.x + Math.max(speed, 5) * dt);
    if (egg.x === EGG_DEPTH) { egg.phase = 'stay'; egg.t = 2.2; burst(); }
  } else if (egg.phase === 'stay') {
    if ((egg.t -= dt) <= 0) egg.phase = 'out';
  } else egg.x = Math.max(0, egg.x - 3 * dt);
  s = egg.base + sign * egg.x;
  poseCars();
  if (egg.phase === 'out' && egg.x === 0) { dir = -sign; closeEgg(); }
}
function closeEgg() { // Prellbock wieder hinstellen
  if (!egg) return;
  const { k, base } = egg;
  s = base; egg = null; redraw(k);
}
function endEgg() {
  closeEgg(); eggView = null;
  for (const q of debris) { scene.remove(q.mesh); drop(q.mesh); }
  debris = [];
}
function step(dt) {
  walkStep(dt);
  debrisStep(dt);
  if (eggView && (eggView.t -= dt) <= 0) eggView = null;
  if (shunt) return shuntStep(dt);
  if (!running || !path.length) return;
  if (egg) return eggStep(dt);
  if (pause > 0) { pause -= dt; return; }
  const v = speed * dt;
  if (dir > 0) {
    s += v;
    while (s > total()) if (!extendFront()) { s = total(); if (!crash('front')) { dir = -1; sfx.horn(); cargoAtEnd(); } break; }
    while (path.length > 1 && s - tailLen() - path[0].len > CELL) s -= path.shift().len;
  } else {
    s -= v;
    let tail = Math.min(tailLen(), total() / 2);
    while (s - tail < 0) if (!extendBack()) { s = tail; if (!crash('back')) { dir = 1; sfx.horn(); cargoAtEnd(); } break; }
    let t = total();
    while (path.length > 1 && t - path[path.length - 1].len > s + CELL) t -= path.pop().len;
  }
  poseCars();
  if (egg) return;
  chuffT -= dt; if (chuffT <= 0) { if (zug.loco === 'dampf') { sfx.chuff(); puff(); } chuffT = 1.6 / speed; }
  if (pause <= 0) arrive();
  if (pause <= 0) cargoStops();
}

/* ---------- Beladen und Abladen ---------- */
// Der Zug haelt, sobald ein passender Wagen vor der Ladestation steht, und macht einen Wagen nach dem anderen
let delivered = new Map(); // Lagerhaus -> was dort liegt, das Neueste hinten; gilt bis zum naechsten Laden der Bahn
let hinted = new Set();    // hier wurde schon gesagt, welcher Wagen fehlt
const cargoSides = seg => { // Ladestationen neben diesem Feld; in Tunnel und auf Bruecken wird nicht geladen
  const k = key(seg.x, seg.y);
  return things.get(k)?.type === 'tunnel' || water.has(k) ? [] : DIRS.map(([dx, dy]) => key(seg.x + dx, seg.y + dy)).filter(n => givesAt(things.get(n)) || things.get(n)?.type === 'cargo');
};
function cargoStops() {
  for (let i = 0; i < cars.length; i++) {
    const d = s - i * GAP; if (d < 0) break;
    const p = sample(d); if (p.t < .4 || p.t > .65 || lift(p.seg, p.t) > .3) continue;
    for (const k of cargoSides(p.seg)) {
      if (i && serve([i - 1], k).length) return;
      const give = givesAt(things.get(k));
      if (!i && give && !hinted.has(k) && !zug.wagons.includes(GOODS[give].wagon)) { hinted.add(k); say(GOODS[give].need); }
    }
  }
}
function cargoAtEnd() { // am Gleisende kommen die hinteren Wagen nicht bis zur Station: dann alle auf einmal
  const seen = new Set(); let todo = zug.wagons.map((w, i) => i);
  for (let d = Math.max(0, s - tailLen()); d <= s; d += .5) {
    const p = sample(d), here = key(p.seg.x, p.seg.y);
    if (seen.has(here) || lift(p.seg, p.t) > .3) continue;
    seen.add(here);
    for (const k of cargoSides(p.seg)) { const done = serve(todo, k); todo = todo.filter(i => !done.includes(i)); }
  }
}
function serve(list, k) { // liefert die Wagen, die hier beladen oder abgeladen werden
  const o = things.get(k), give = givesAt(o), m = objMap.get(k)?.userData.model;
  const jobs = m ? list.filter(i => { const good = goodOf(zug.wagons[i]); return good && (give ? good === give && !zug.load[i] : zug.load[i] && takesAt(o, good)); }) : [];
  if (!jobs.length) return jobs;
  m.updateMatrixWorld(true);
  const place = m.localToWorld(new THREE.Vector3(...m.userData.from || [0, 1, 1.4]));
  let longest = 0;
  jobs.forEach(i => {
    const good = goodOf(zug.wagons[i]), pieces = cars[i + 1].userData.cargo.children;
    zug.load[i] = give ? 1 : 0;
    pieces.forEach((p, j) => {
      const inWagon = () => { train.updateMatrixWorld(true); return p.getWorldPosition(new THREE.Vector3()); };
      const fly = goodPiece(good, j), last = j === pieces.length - 1; fly.visible = false; fly.rotation.y = cars[i + 1].rotation.y; scene.add(fly);
      const from = give ? place : inWagon(), to = give ? inWagon : () => place;
      walkers.push({ p: fly, cargo: true, from: from.clone(), to, fromScale: give ? .6 : 1, toScale: give ? 1 : .6, t: -j * .35,
        start: give ? null : () => p.visible = false,
        done: () => { if (give) p.visible = true; else if (last) { delivered.set(k, [...delivered.get(k) || [], good]); showStock(k, objMap.get(k)?.userData.model); levelStep(good); } } });
    });
    longest = Math.max(longest, (pieces.length - 1) * .35 + 1.3);
  });
  pause = Math.max(pause, longest); watchBoarding(o.x, o.y, longest); saveFleet();
  const text = GOODS[goodOf(zug.wagons[jobs[0]])]; say(give ? text.load : text.drop); if (!give) sfx.yay();
  return jobs;
}
function showStock(k, m) { // vor dem Lagerhaus liegen die letzten Lieferungen
  const shelf = m?.userData.stock; if (!shelf) return;
  shelf.clear();
  (delivered.get(k) || []).slice(-STOCK.length).forEach((good, i) => { const p = stockPiece(good); p.position.set(STOCK[i][0], .3, STOCK[i][1]); shelf.add(p); });
}
function showCargo() { cars.forEach((c, i) => c.userData.cargo?.children.forEach(p => p.visible = !!zug.load[i - 1])); }

// Halt an Bahnhof und bei wartenden Leuten
let tunnelAt = -1e9;
let peek = 0, peekMix = 0;
const peekAt = new THREE.Vector3(), cabPos = new THREE.Vector3(), cabLook = new THREE.Vector3();
function watchBoarding(x, y, seconds) {
  if (camMode !== 0) return;
  peek = seconds; peekAt.set(wx(x), 0, wz(y));
}
function arrive() {
  const p = sample(s);
  if (!p || p.t < .4 || p.t > .65) return;
  const here = key(p.seg.x, p.seg.y);
  if (visited === here) return;
  visited = here;
  if (lift(p.seg, p.t) > .3) return; // oben auf der Bruecke
  if (things.get(here)?.type === 'tunnel') {
    if (performance.now() - tunnelAt > 4000) sfx.horn(true); // im langen Tunnel nur einmal pfeifen
    tunnelAt = performance.now(); return;
  }
  if (water.has(here)) return; // auf der Bruecke steigt niemand ein oder aus
  // Der Bahnhof geht vor: sonst faehrt der Zug vorbei, nur weil gegenueber noch jemand auf der Wiese wartet
  const near = DIRS.map(([dx, dy]) => key(p.seg.x + dx, p.seg.y + dy)).sort((a, b) => (things.get(b)?.type === 'station') - (things.get(a)?.type === 'station'));
  for (const k of near) {
    const o = things.get(k);
    if (!o) continue;
    const g = objMap.get(k)?.userData.model;
    if (o.type === 'person' && g?.visible && places() && riders >= places()) { say('Der Zug ist voll!'); continue; }
    if (o.type === 'person' && g?.visible && riders < places()) {
      g.visible = false; riding.push({ c: o.variant, station: false }); riders = riding.length;
      const seat = riders - 1;
      pause = 1.8; sfx.pop(); showRiders(); watchBoarding(o.x, o.y, 2.4);
      walk(o.variant, new THREE.Vector3(wx(o.x), 0, wz(o.y)), .8, () => seatPos(seat), SEATED, 0, () => seatRiders());
      const n = ['Ein', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun', 'Zehn', 'Elf', 'Zwölf'][riders - 1];
      say(`Der ${['rote', 'blaue', 'grüne'][o.variant]} Fahrgast steigt ein. ${n} ${riders === 1 ? 'Fahrgast' : 'Fahrgäste'} im Zug!`);
      return;
    }
    if (o.type === 'station') {
      pause = 1.8;
      // Niemand entsteht neu: wer am Bahnhof eingestiegen ist, ist weg, bis er wieder aussteigt
      const figures = g?.userData.people || [], waiting = waitingList(k, o), out = riding;
      const board = waiting.slice(0, places()), stay = waiting.slice(board.length);
      if (out.length || board.length) {
        const guests = out.filter(q => q.station).map(q => q.c), after = stay.concat(guests);
        waitingAt.set(k, after);
        riding = board.map(c => ({ c, station: true })); riders = riding.length; showRiders();
        const spot = i => { g.updateMatrixWorld(true); return figures[Math.min(2, i)].getWorldPosition(new THREE.Vector3()); };
        const home = out.some(q => !q.station);
        // erst steigen alle aus, dann die Wartenden ein, einer nach dem anderen
        let delay = 0;
        figures.forEach((p, i) => dress(p, i < stay.length ? stay[i] : i < stay.length + board.length ? board[i - stay.length] : undefined));
        out.forEach((q, i) => {
          const from = seatPos(i), slot = q.station ? stay.length + guests.indexOf(q.c) : i;
          seats[i].visible = false;
          walk(q.c, from, SEATED, () => spot(slot), .85, delay, () => { if (q.station) dress(figures[Math.min(2, slot)], q.c); });
          delay += out.length > 6 ? .25 : .45;
        });
        if (out.length) delay += .7;
        board.forEach((c, i) => {
          const at = stay.length + i;
          walk(c, spot(at), .85, () => seatPos(i), SEATED, delay, () => seatRiders(i + 1), () => dress(figures[Math.min(2, at)], undefined));
          delay += board.length > 6 ? .25 : .45;
        });
        const last = () => { seatRiders(); figures.forEach((p, i) => dress(p, after[i])); };
        later(delay + 1.3, last);
        pause = delay + 1.6; watchBoarding(...k.split(',').map(Number), delay + 1.6);
        if (out.length) sfx.yay(); else sfx.pop();
        say(out.length && board.length ? 'Bahnhof! Aussteigen und einsteigen.' : out.length ? 'Bahnhof! Alle aussteigen. Danke, Lokführer!' : 'Bahnhof! Alle einsteigen!');
        if (home) later(6, showWiese); // Fahrgaeste von der Wiese gehen wieder heim
      } else { tone(880, .3, 'triangle', .2); tone(660, .5, 'triangle', .2, .3); continue; }
      return;
    }
  }
}
const waitingAt = new Map(); // wer steht gerade an welchem Bahnhof (Farben)
const waitingList = (k, o) => waitingAt.get(k) ?? [0, 1, 2].slice(0, o.people || 0);
function showWiese() { objMap.forEach((g, k) => { if (things.get(k)?.type === 'person') g.userData.model.visible = true; }); }
function showWaiting() { // alles auf Anfang
  waitingAt.clear(); showWiese();
  objMap.forEach((g, k) => g.userData.model?.userData.people?.forEach((p, i) => dress(p, waitingList(k, things.get(k))[i])));
}
// Figuren laufen sichtbar zwischen Wiese, Bahnsteig und Wagen
let walkers = [], timers = [];
const later = (wait, run) => timers.push({ wait, run });
function seatPos(i) { train.updateMatrixWorld(true); seats[i].parent?.updateMatrixWorld(true); return seats[i].getWorldPosition(new THREE.Vector3()); }
function walk(c, from, fromScale, to, toScale, delay, done, start) {
  const p = anyPerson(fromScale); dress(p, c); p.position.copy(from); p.visible = false; scene.add(p);
  walkers.push({ p, from: from.clone(), to, fromScale, toScale, t: -delay, done, start });
}
// Wartende Figuren wippen ein bisschen; kommt der Zug, huepfen sie vor Freude
let joy = 0;
function cheer(dt) {
  joy += dt;
  const head = mode === 'drive' && train.visible && cars.length ? cars[0].position : null, at = new THREE.Vector3();
  const move = (p, x, z, base, phase) => {
    const happy = head && Math.hypot(head.x - x, head.z - z) < 15;
    p.position.y = base + (happy ? Math.abs(Math.sin(joy * 7 + phase)) * .55 : Math.max(0, Math.sin(joy * 2.2 + phase)) * .08);
    p.rotation.z = Math.sin(joy * (happy ? 9 : 1.6) + phase) * (happy ? .22 : .05);
    raiseArms(p, happy, joy);
  };
  objMap.forEach((g, k) => {
    const o = things.get(k), m = g.userData.model;
    if (o?.type === 'person' && m) move(m, m.position.x, m.position.z, 0, o.x + o.y * 2);
    m?.userData.people?.forEach((p, i) => { if (p.visible) move(p, wx(o.x), wz(o.y), .4, i * 2.1); });
  });
}
// Tiere: stehen, grasen, am Baum knabbern, herumlaufen (im Zaun von Feld zu Feld)
const herd = new Map(); // Zustand je Tier, Schluessel = sein Heimatfeld
let lastCall = 0;
const cellOf = (x, z) => ({ x: Math.round(x / CELL + (COLS - 1) / 2), y: Math.round(z / CELL + (ROWS - 1) / 2) });
function pen(start) { // Felder innerhalb eines geschlossenen Zauns, sonst null
  const seen = new Set([key(start.x, start.y)]), list = [start];
  for (const c of list) for (const [dx, dy] of DIRS) {
    const x = c.x + dx, y = c.y + dy, k = key(x, y);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS || list.length > 60) return null;
    if (seen.has(k) || things.get(k)?.type === 'fence') continue;
    seen.add(k); list.push({ x, y });
  }
  return new Set(list.filter(c => { const k = key(c.x, c.y); return !tracks.has(k) && !water.has(k) && !roads.has(k) && (!things.has(k) || k === key(start.x, start.y)); }).map(c => key(c.x, c.y)));
}
const strayAt = k => { for (const [home, a] of herd) { const c = cellOf(a.x, a.z); if (key(c.x, c.y) === k) return things.get(home); } };
function plan(a, o) {
  const here = cellOf(a.x, a.z), inside = pen(o), rnd = s => (Math.random() - .5) * s;
  const tree = DIRS.map(([dx, dy]) => [dx, dy]).find(([dx, dy]) => things.get(key(here.x + dx, here.y + dy))?.type === 'tree');
  const dice = Math.random();
  if (tree && dice < .4) return Object.assign(a, { doing: 'walk', next: 'nibble', tx: wx(here.x) + tree[0] * 1.3, tz: wz(here.y) + tree[1] * 1.3, look: [tree[0], tree[1]] });
  if (dice < .55) return Object.assign(a, { doing: Math.random() < .6 ? 'graze' : 'stand', wait: 2 + Math.random() * 3 });
  let cell = here;
  if (inside) {
    const near = DIRS.map(([dx, dy]) => ({ x: here.x + dx, y: here.y + dy })).filter(c => inside.has(key(c.x, c.y)));
    if (near.length && dice < .9) cell = near[Math.floor(Math.random() * near.length)];
    if (!inside.has(key(cell.x, cell.y))) cell = o;
  } else cell = o;
  Object.assign(a, { doing: 'walk', next: 'stand', tx: wx(cell.x) + rnd(1.6), tz: wz(cell.y) + rnd(1.6), look: null });
}
function graze(dt) {
  const head = mode === 'drive' && train.visible && cars.length ? cars[0].position : null;
  lastCall -= dt;
  for (const home of herd.keys()) if (things.get(home)?.type !== 'animal') herd.delete(home);
  objMap.forEach((g, k) => {
    const o = things.get(k), m = g.userData.model;
    if (o?.type !== 'animal' || !m) return;
    let a = herd.get(k);
    if (!a || a.v !== o.variant) herd.set(k, a = { v: o.variant, x: wx(o.x), z: wz(o.y), doing: 'stand', wait: Math.random() * 2, rot: 0, t: Math.random() * 9, call: 0 });
    const { body, head: neck, legs } = m.userData;
    a.t += dt; a.call -= dt;
    let nod = 0, hop = 0, step = 0;
    if (a.doing === 'walk') {
      const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz), v = 1.4 * dt;
      if (d <= v) { a.x = a.tx; a.z = a.tz; a.doing = a.next; a.wait = 2 + Math.random() * 3; if (a.look) a.rot = Math.atan2(-a.look[1], a.look[0]); }
      else { a.x += dx / d * v; a.z += dz / d * v; a.rot = Math.atan2(-dz, dx); step = Math.sin(a.t * 9) * .5; }
    } else {
      if (a.doing === 'graze') nod = -1 + Math.sin(a.t * 7) * .12;
      if (a.doing === 'nibble') nod = .35 + Math.sin(a.t * 9) * .18;
      if ((a.wait -= dt) <= 0) plan(a, o);
    }
    m.position.set(a.x, 0, a.z); m.rotation.y = a.rot;
    // Zug faehrt vorbei: Kopf hoch, Freudenhuepfer, Muh / Maeh / Grunz
    if (head && Math.hypot(head.x - m.position.x, head.z - m.position.z) < 9) {
      if (a.call <= 0 && lastCall <= 0) { a.call = 9; lastCall = 2.5; a.hop = 1; ANIMAL_CALLS[o.variant](); }
    }
    if (a.hop > 0) { a.hop -= dt; hop = Math.abs(Math.sin(a.hop * Math.PI * 3)) * .4; nod = .45; }
    body.position.y = Math.abs(step) * .08 + hop;
    neck.rotation.z = THREE.MathUtils.damp(neck.rotation.z, nod, 8, dt);
    legs.forEach((leg, i) => leg.rotation.z = i === 1 || i === 2 ? -step : step);
  });
}
// Ab und zu springt ein kleiner Fisch aus dem Fluss
/* Boote: ab 4 Wasserfeldern eines, auf grossen Seen mehr (etwa eins je 12 Felder, hoechstens 6) */
const boats = [], MAX_BOATS = 9;
const boatsFor = body => Math.min(6, Math.max(1, Math.round(body.size / 12)));
function waterBodies() {
  const seen = new Set(), bodies = [];
  for (const start of water) {
    if (seen.has(start)) continue;
    const body = new Set([start]), todo = [start]; seen.add(start);
    while (todo.length) {
      const [x, y] = todo.pop().split(',').map(Number);
      for (const [dx, dy] of DIRS) {
        const k = key(x + dx, y + dy);
        if (water.has(k) && !seen.has(k)) { seen.add(k); body.add(k); todo.push(k); }
      }
    }
    if (body.size >= 4) bodies.push(body);
  }
  return bodies.sort((a, b) => b.size - a.size);
}
function makeBoat(i) {
  const g = new THREE.Group(), c = [0xd6453d, 0xffc928, 0x2f7fe0, 0xffffff][i % 4];
  cyl(g, .4, .24, c, 0, .18, 0, .44, 24).scale.set(1, 1, 1.55); // runder Rumpf, vorne und hinten gleich
  cyl(g, .33, .06, 0xb5783f, 0, .31, 0, .33, 24).scale.set(1, 1, 1.55);
  box(g, .34, .18, .3, 0xffffff, 0, .42, .12); box(g, .4, .05, .36, 0xd6453d, 0, .53, .12); // Haeuschen
  box(g, .26, .12, .18, 0x35a852, 0, .39, -.35);
  ball(g, .12, 0xffcf9e, 0, .52, -.35);
  bake(g);
  const arm = new THREE.Group(); arm.position.set(.13, .42, -.35); box(arm, .06, .2, .06, 0x35a852, 0, .09, 0); ball(arm, .045, 0xffcf9e, 0, .2, 0);
  g.add(arm); g.userData.arm = arm;
  return g;
}
const waterStep = (k, body) => DIRS.map(([dx, dy]) => { const [x, y] = k.split(',').map(Number); return key(x + dx, y + dy); }).filter(n => body.has(n));
const duckPond = k => { const o = things.get(k); return o?.type === 'dock' && o.variant === 3; };
function canSail(k, d) { // Feld k in Richtung d befahrbar?
  if (duckPond(k)) return false; // Boote lassen die Enten in Ruhe
  const t = tracks.get(k);
  if (!t) return true;
  const [a, b] = [...t.links];
  return !t.sw && t.links.size === 2 && a === opp(b) && a % 2 !== d % 2 && feederAt?.k !== k;
}
function underRoad(k, d) { // unter einer Strasse nur durch, wenn sie dort gerade und quer verlaeuft
  if (!roads.has(k)) return true;
  const [x, y] = k.split(',').map(Number), has = e => roads.has(key(x + DIRS[e][0], y + DIRS[e][1]));
  const alongX = has(1) || has(3), alongY = has(0) || has(2);
  return alongX !== alongY && (alongX ? d % 2 === 0 : d % 2 === 1);
}
function boatMoves(k, body) { // Nachbarfelder, die das Boot von k aus anfahren darf
  const [x, y] = k.split(',').map(Number), out = [];
  DIRS.forEach(([dx, dy], d) => { const n = key(x + dx, y + dy); if (body.has(n) && canSail(n, d) && canSail(k, d) && underRoad(n, d) && underRoad(k, d)) out.push(n); });
  return out;
}
function boatPoint(k) { const [x, y] = k.split(',').map(Number); return { x: wx(x), z: wz(y) }; }
let boatStamp = '';
function sail(dt) {
  const stamp = [...water].filter(duckPond).join(';') + '!' + [...water].join(';') + '|' + [...water].map(k => [...(tracks.get(k)?.links || [])].join('')).join(',') + '|' + [...roads].sort().join(';');
  if (stamp !== boatStamp) { // Wasser geaendert: je Gewaesser ein Boot (vorhandene bleiben)
    boatStamp = stamp;
    const old = boats.splice(0);
    for (const body of waterBodies()) {
      for (let i = 0; i < boatsFor(body) && boats.length < MAX_BOATS; i++) {
        let b = old.find(o => body.has(o.from) && body.has(o.to) && boatMoves(o.from, body).includes(o.to));
        if (b) old.splice(old.indexOf(b), 1);
        else {
          const open = [...body].filter(k => !tracks.has(k) && !roads.has(k) && boatMoves(k, body).length);
          // das erste an einem Ende, jedes weitere moeglichst weit weg von den anderen
          const gap = k => Math.min(...boats.filter(o => o.body === body).map(o => { const p = boatPoint(k), q = boatPoint(o.from); return Math.hypot(p.x - q.x, p.z - q.z); }));
          const from = i ? open.sort((a, c) => gap(c) - gap(a))[0] : open.find(k => boatMoves(k, body).length === 1) || open[0];
          if (!from || (i && gap(from) < CELL)) break;
          b = { g: makeBoat(boats.length), from, to: boatMoves(from, body)[0], u: 0, x: null };
          scene.add(b.g);
        }
        b.body = body; boats.push(b);
      }
    }
    old.forEach(o => { drop(o.g); scene.remove(o.g); });
  }
  for (const b of boats) {
    b.u += dt * .28;
    if (b.u >= 1) { // weiter geradeaus oder abbiegen, umkehren nur am Ende
      // Felder, auf denen schon ein anderes Boot ist oder hinfaehrt, wenn moeglich meiden
      const taken = n => boats.some(o => o !== b && (o.to === n || o.from === n));
      const all = boatMoves(b.to, b.body).filter(n => n !== b.from), free = all.filter(n => !taken(n));
      const next = free.length ? free : all;
      const ahead = next.find(n => { const p = boatPoint(b.from), q = boatPoint(b.to), m = boatPoint(n); return Math.abs(m.x - 2 * q.x + p.x) < .1 && Math.abs(m.z - 2 * q.z + p.z) < .1; });
      const to = ahead && Math.random() < .7 ? ahead : next[Math.floor(Math.random() * next.length)] || b.from;
      b.from = b.to; b.to = to; b.u -= 1;
    }
    const p = boatPoint(b.from), q = boatPoint(b.to), dx = (q.x - p.x) / CELL, dz = (q.z - p.z) / CELL;
    // durch die Mitte (die Pfeiler stehen seitlich), Kurven weich
    const tx = p.x + (q.x - p.x) * b.u, tz = p.z + (q.z - p.z) * b.u;
    if (b.x === null) { b.x = tx; b.z = tz; b.yaw = Math.atan2(dx, dz); }
    const ease = 1 - Math.exp(-dt * 2.5);
    b.x += (tx - b.x) * ease; b.z += (tz - b.z) * ease;
    const want = Math.atan2(dx, dz);
    b.yaw += Math.atan2(Math.sin(want - b.yaw), Math.cos(want - b.yaw)) * ease;
    b.g.userData.arm.rotation.z = -.7 + Math.sin(joy * 6) * .5;
    b.g.position.set(b.x, WATER + Math.sin(joy * 2.2 + b.body.size) * .03, b.z); b.g.rotation.y = b.yaw;
  }
}
let fish = null, fishWait = 2;
function splash(dt) {
  if (!fish) {
    if (!water.size || (fishWait -= dt) > 0) return;
    // am liebsten dort, wo man gerade hinschaut; nicht durch eine Bruecke hindurch
    // auch Strassenbruecken und das Anschlussgleis zaehlen; und Abstand halten, sonst sieht es wie "hindurch" aus
    const under = new Set([...tracks.keys(), ...roads, ...[...things].filter(([, o]) => o.type === 'dock').map(([n]) => n), ...(feederRoute()?.cells.map(c => key(c.x, c.y)) || [])]);
    const clear = k => { const [x, y] = k.split(',').map(Number); return !under.has(k) && DIRS.every(([dx, dy]) => !(water.has(key(x + dx, y + dy)) && under.has(key(x + dx, y + dy)))); };
    const spots = [...water].filter(clear).map(k => k.split(',').map(Number)).map(([x, y]) => ({ x: wx(x), z: wz(y) }));
    if (!spots.length) return;
    spots.sort((a, b) => Math.hypot(a.x - look.x, a.z - look.z) - Math.hypot(b.x - look.x, b.z - look.z));
    const spot = spots[Math.floor(Math.random() * Math.min(6, spots.length))], g = new THREE.Group();
    ball(g, .32, 0xff8c1a, 0, 0, 0).scale.set(1.6, 1, .6);
    box(g, .28, .4, .08, 0xffb347, -.6, 0, 0);
    for (const z of [-.2, .2]) ball(g, .06, 0x222222, .32, .08, z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.45, .65, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(spot.x, WATER + .15, spot.z);
    scene.add(g, ring);
    fish = { g, ring, spot, t: 0, turn: Math.random() * Math.PI * 2 };
    tone(500, .1, 'sine', .08, 0, 900);
  }
  fish.t += dt;
  const at = cellOf(fish.spot.x, fish.spot.z); // gerade wurde hier gebaut: Fisch weg
  if (tracks.has(key(at.x, at.y)) || roads.has(key(at.x, at.y))) fish.t = 9;
  const u = Math.min(1, fish.t / 1.1), { g, ring, spot, turn } = fish, far = (u - .5) * 1.6;
  g.position.set(spot.x + Math.cos(turn) * far, Math.sin(u * Math.PI) * 1.8 - .15 + WATER, spot.z - Math.sin(turn) * far);
  g.rotation.set(0, turn, Math.cos(u * Math.PI) * 1.1);
  ring.scale.setScalar(1 + fish.t); ring.material.opacity = Math.max(0, 1 - fish.t / 1.4);
  if (fish.t > 1.4) { scene.remove(g, ring); fish = null; fishWait = 3 + Math.random() * 4; }
  else if (u >= 1) g.visible = false;
}
const mix = (a, b, u) => a + (b - a) * Math.min(1, Math.max(0, u));
function shore(o, kind, phase) { // Bewegungen an den Stegen
  if (kind === 'dive' || kind === 'splash') { // warten, Anlauf, Sprung mit Salto, platsch, wieder oben
    const t = (joy + phase) % 6;
    if (kind === 'splash') { o.visible = t > 3 && t < 4.1; o.scale.setScalar(1 + Math.max(0, t - 3) * 1.6); return; }
    const u = (t - 2) / 1;
    o.visible = t < 3 || t > 4.3;
    if (t < 1.4) { o.position.set(.15, .23 + Math.abs(Math.sin(t * 7)) * .12, -1.2); o.rotation.x = 0; }
    else if (t < 2) { o.position.set(.15, .23, mix(-1.2, -.4, (t - 1.4) / .6)); o.rotation.x = 0; }
    else if (t < 3) { o.position.set(.15, mix(.23, WATER - .9, u * u) + Math.sin(Math.min(1, u) * Math.PI) * 1.3, mix(-.4, .65, u)); o.rotation.x = u * Math.PI * 2; }
    else { o.position.set(.15, mix(-.6, .23, (t - 4.3) / .5), -1.2); o.rotation.x = 0; }
  } else if (kind === 'board') { // zum Boot laufen, hineinhuepfen, schaukeln, wieder aussteigen
    const t = (joy + phase) % 10, go = t < 5 ? t : 10 - t; // vor und zurueck
    if (go < 2) { o.position.set(.1, .23, mix(-1.9, -.55, go / 2)); o.rotation.y = 0; }
    else { const u = Math.min(1, (go - 2) / .8); o.position.set(mix(.1, 1.02, u), mix(.23, WATER, u) + Math.sin(u * Math.PI) * .7, -.55); o.rotation.y = u < 1 ? Math.PI / 2 : 0; }
  } else if (kind === 'rock') { o.rotation.z = Math.sin(joy * 2) * .06; }
  else if (kind === 'rod' || kind === 'float' || kind === 'catch') { // alle paar Sekunden beisst einer
    const t = (joy + phase) % 8, bite = t > 6;
    if (kind === 'rod') o.rotation.x = bite ? -.45 * Math.sin((t - 6) / 2 * Math.PI) : Math.sin(joy * 1.3) * .02;
    else if (kind === 'float') { o.visible = !bite; o.position.y = WATER + .08 + Math.sin(joy * 3) * .04 - (t > 5.4 ? Math.abs(Math.sin(joy * 14)) * .12 : 0); }
    else { o.visible = bite; o.position.y = WATER + Math.sin((t - 6) / 2 * Math.PI) * 1.5; o.rotation.z = Math.sin(joy * 18) * .5; }
  } else if (kind === 'paddle') { const a = joy * .45 + phase; o.position.set(Math.cos(a) * .9, WATER + Math.sin(joy * 3 + phase * 5) * .02, Math.sin(a) * .75); o.rotation.y = -a; }
}
function playtime() { // am Bauwagen ist immer etwas los
  objMap.forEach(g => g.userData.model?.userData.scene?.forEach(({ o, kind, phase, y }) => {
    const t = joy + phase;
    if (['dive', 'splash', 'board', 'rock', 'rod', 'float', 'catch', 'paddle'].includes(kind)) shore(o, kind, phase);
    else if (kind === 'flame') { o.scale.y = 1.6 + Math.sin(t * 11) * .45; o.position.y = y + Math.sin(t * 7) * .05; }
    else if (kind === 'ball') { const u = Math.sin(joy * 2); o.position.x = u * .85; o.position.y = y + (1 - u * u) * 1.1; }
    else if (kind === 'dig') o.rotation.y = -.5 + Math.sin(t * .9) * .75;
    else if (kind === 'nod') o.rotation.z = Math.sin(t * 1.6) * .22;
    else if (kind === 'fork') o.position.z = .55 + Math.sin(t * .9) * .4;
    else if (kind === 'trolley') o.position.x = Math.sin(t * .7) * 1.05;
    else if (kind === 'jump') o.position.y = Math.max(0, Math.sin(joy * 4 + phase)) * .25;
    else if (kind === 'stir') { o.rotation.z = Math.sin(t * 5) * .12; o.position.y = Math.abs(Math.sin(t * 2.5)) * .05; }
    else o.rotation.z = Math.sin(t * 1.8) * .1;
  }));
}
function walkStep(dt) {
  playtime();
  graze(dt);
  splash(dt);
  sail(dt); traffic(dt);
  cheer(dt);
  for (const w of [...walkers]) {
    w.t += dt;
    if (w.t < 0) continue;
    if (!w.p.visible) { w.p.visible = true; w.start?.(); sfx.pop(); }
    const u = Math.min(1, w.t / 1.1), end = w.to();
    w.p.position.lerpVectors(w.from, end, smooth(u)); w.p.position.y += (w.cargo ? 0 : Math.abs(Math.sin(u * Math.PI * 4)) * .45) + Math.sin(u * Math.PI) * 1.2;
    w.p.scale.setScalar(THREE.MathUtils.lerp(w.fromScale, w.toScale, u));
    if (!w.cargo) w.p.rotation.y = Math.atan2(end.x - w.from.x, end.z - w.from.z);
    if (u >= 1) { scene.remove(w.p); walkers.splice(walkers.indexOf(w), 1); w.done?.(); }
  }
  for (const m of [...timers]) if ((m.wait -= dt) <= 0) { timers.splice(timers.indexOf(m), 1); m.run(); }
}
const RIDER = c => { const [skin, hair] = LOOKS[parseInt(c.slice(1), 16)].map(n => typeof n === 'number' ? '#' + n.toString(16).padStart(6, '0') : n); return `<svg viewBox="0 0 40 52"><g fill="#34496b"><path d="M12 36h6v14h-6zM22 36h6v14h-6z"/></g><path fill="${c}" d="M10 22h20l2 16H8z"/><path stroke="${c}" stroke-width="5" stroke-linecap="round" d="M11 24L5 34"/><path class="arm" stroke="${c}" stroke-width="5" stroke-linecap="round" d="M31 24l5 10"/><circle cx="20" cy="12" r="10" fill="${skin}"/><path fill="${hair}" d="M9 12Q8 1 20 1t11 11q-5-2-7-6-5 5-15 6z"/><g fill="#222"><circle cx="16.5" cy="12" r="1.8"/><circle cx="23.5" cy="12" r="1.8"/></g><path d="M15.500 16q4.500 4 9 0" fill="none" stroke="#a3302a" stroke-width="1.8" stroke-linecap="round"/></svg>`; };
function showRiders() { $('riders').classList.toggle('many', riders > 6); $('riders').innerHTML = riding.slice(0, riders).map((q, i) => `<span style="animation-delay:${-i * .23}s">${RIDER(['#e8443a', '#2f7fe0', '#35a852'][q.c])}</span>`).join(''); }
function resetRiders() { const flying = walkers; walkers = []; flying.forEach(w => { scene.remove(w.p); if (w.cargo) w.done(); }); // unterwegs befindliche Ware kommt noch an
  timers = []; riding = []; seatRiders(); showWaiting(); showCargo(); hinted.clear(); }

const puffs = [];
function puff() {
  const p = cars[0];
  const m = ball(scene, .18, 0xffffff, p.position.x + Math.sin(p.rotation.y) * .62, 2.45 + p.position.y, p.position.z + Math.cos(p.rotation.y) * .62);
  m.castShadow = false; m.visible = camMode !== 0; puffs.push({ m, life: 1.4 });
}

/* ---------- Kamera ---------- */
const CAMS = [{ icon: '👀', say: 'Du bist der Lokführer!' }, { icon: '↔️', say: 'Von der Seite!' }, { icon: '🦅', say: 'Von oben, wie ein Vogel!' }];
const look = new THREE.Vector3(), want = new THREE.Vector3(), wantLook = new THREE.Vector3();
let snapCam = true;
const pan = new THREE.Vector3();
function shadowArea(r) { // von weit weg gesehen braucht auch der Rand Schatten
  const c = sun.shadow.camera; if (Math.abs(c.right - r) < 1) return;
  Object.assign(c, { left: -r, right: r, top: r, bottom: -r }); c.updateProjectionMatrix();
}
function overview() {
  const w = innerWidth, h = innerHeight, portrait = h > w;
  // freie Flaeche neben/ueber den Knoepfen
  const bar = $('build').getBoundingClientRect();
  const bottom = portrait && bar.height ? h - bar.top + 8 : 100;
  const side = !portrait && bar.width ? w - bar.left + 8 : 0;
  const freeW = portrait ? w : w - (side || 20) - 10, head = portrait ? level ? 150 : 84 : level ? 90 : 0; // oben liegen Knoepfe und in der Kampagne das Ziel
  const freeH = portrait ? h - head - bottom : h - 20 - head - (side ? 0 : 90);
  const spots = level && LEVELS[level.n].world.things.filter(o => o.type === 'cargo'), span = k => Math.max(...spots.map(o => o[k])) - Math.min(...spots.map(o => o[k]));
  const [across, down] = (level ? [span('x') + 3.5, span('y') + 4] : [9, 7]).map(n => n * buildZooms()[buildZoom]);
  const needW = (portrait ? down : across) * CELL + 1, needH = (portrait ? across : down) * CELL * .94 + 1;
  const tan = Math.tan(camera.fov * Math.PI / 360);
  const dist = Math.min(Math.max(needH * h / freeH, needW * h / freeW) / (2 * tan), h * CELL / (2 * tan * 20)); // ein Feld bleibt mindestens 20 Pixel gross
  const far = Math.max(1, dist / 60); scene.fog.near = 70 * far; scene.fog.far = 190 * far;
  shadowArea(THREE.MathUtils.clamp(dist * .5, 25, 60));
  const tilt = .34;
  if (portrait) { want.set(Math.sin(tilt) * dist, Math.cos(tilt) * dist, 0); camera.up.set(0, 1, 0); }
  else want.set(0, Math.cos(tilt) * dist, Math.sin(tilt) * dist);
  want.add(pan); wantLook.copy(pan);
  const offX = portrait ? 0 : side / 2, offY = ((portrait ? bottom : 0) - head) / 2;
  camera.setViewOffset(w, h, offX, offY, w, h);
}
const ZOOMS = [1, 1.5, 2.1, 2.8, 3.8]; let zoom = 0; // 0 = so nah wie bisher
// Beim Bauen, von weit weg bis nah. In der Aufgabe: 1 = alle Orte im Bild; im freien Spiel: 1 = 9x7 Felder
const buildZooms = () => level ? [1, .7, .45, .3] : [3.2, 2, 1.4, 1]; let buildZoom = 3;
function homeView() { pan.set(0, 0, wz(18)); buildZoom = 3; } // unten in der Mitte, nahe der Drehscheibe
function setZoom(step) {
  if (mode === 'build') { const next = THREE.MathUtils.clamp(buildZoom - step, 0, buildZooms().length - 1); if (next !== buildZoom) { buildZoom = next; sfx.pop(); } return; }
  const next = THREE.MathUtils.clamp(zoom + step, 0, ZOOMS.length - 1);
  if (next === zoom) return;
  zoom = next; sfx.pop();
}
$('bOut').onclick = () => setZoom(1);
$('bIn').onclick = () => setZoom(-1);
let camYaw = null, camYawMode = 1;
// Punkt auf dem Gleis weit vor der Lok, ohne die Fahrstrecke zu veraendern
const LOOK_AHEAD = 7; // knapp zwei Felder
function focusAhead() {
  const keep = path.slice(), at = s;
  for (let i = 0; i < 12 && total() < s + LOOK_AHEAD && extendFront(); i++);
  const p = sample(s + LOOK_AHEAD);
  path = keep; s = at;
  return p;
}
// Von oben darf man sich beim Fahren umschauen: Verschiebung weg von der Lok
const roam = new THREE.Vector3(); // angeschauter Ort
let free = false;
const mayRoam = () => mode === 'drive' && camMode === 2 && !shunt && path.length > 0;
function followButton() {
  const b = $('bFollow'), away = mayRoam() && free;
  if (away && b.hidden) {
    b.replaceChildren(picture(zug.loco, zug.color));
    b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 40" stroke="#5b4200" stroke-width="4" stroke-linecap="round"><path d="M4 9h16M8 20h14M4 31h16"/></svg>');
  }
  b.hidden = !away;
  if (away) $('hand').classList.add('hidden'); // der Zeige-Finger läge sonst auf dem Knopf
}
function updateCamera(dt) {
  if (!mayRoam()) free = false;
  followButton();
  const outside = mode === 'drive' && camMode !== 0 && !shunt, k = outside ? ZOOMS[zoom] : 1;
  const plan = mode === 'build';
  $('zoom').classList.toggle('hidden', !outside && !plan); $('zoom').classList.toggle('plan', plan);
  $('bIn').disabled = plan ? buildZoom === buildZooms().length - 1 : zoom === 0; $('bOut').disabled = plan ? buildZoom === 0 : zoom === ZOOMS.length - 1;
  scene.fog.near = 70 * k; scene.fog.far = 190 * k;
  if (shunt) {
    camera.clearViewOffset(); if (camera.fov !== 45) { camera.fov = 45; camera.updateProjectionMatrix(); }
    const c = cars[0].position, far = innerHeight > innerWidth ? 1.35 : 1;
    const fx = shunt.table ? TX : c.x, fz = shunt.table ? TZ + 4 : c.z, high = shunt.table ? 1.35 : 1;
    want.set(fx, 26 * far * high, fz + 17 * far * high); wantLook.set(fx, 0, fz);
  } else   if (mode === 'drive' && path.length) {
    camera.clearViewOffset();
    const l = cars[0], fx = Math.sin(l.rotation.y), fz = Math.cos(l.rotation.y), x = l.position.x, z = l.position.z;
    const far = innerHeight > innerWidth ? 1.4 : 1;
    // Die Kamera schaut entlang der Strecke (ein Stueck zurueck bis ein Stueck voraus) und dreht sich weich mit
    // Auch beim Rueckwaertsfahren bleibt der Blick in Richtung Lok-Nase: der Lokfuehrer dreht sich nicht um
    const from = sample(s - 5), to = sample(s + 8);
    let target = Math.hypot(to.x - from.x, to.z - from.z) > 2 ? Math.atan2(to.x - from.x, to.z - from.z) : l.rotation.y;
    let focus = null;
    if (camMode === 0) { // wie ein Kurvenlicht: der Lokfuehrer schaut dorthin, wo der Zug gleich faehrt
      focus = focusAhead();
      const fromX = x - fx * 1.2, fromZ = z - fz * 1.2, head = l.rotation.y;
      target = Math.hypot(focus.x - fromX, focus.z - fromZ) > 3 ? Math.atan2(focus.x - fromX, focus.z - fromZ) : head; // Gleisende: geradeaus
      target = head + THREE.MathUtils.clamp(Math.atan2(Math.sin(target - head), Math.cos(target - head)), -.6, .6); // Gleis bleibt im Bild
    }
    if (camYaw === null || snapCam || camYawMode !== camMode) camYaw = target;
    else {
      const turn = Math.atan2(Math.sin(target - camYaw), Math.cos(target - camYaw)), limit = (camMode === 0 ? 2.2 : .9) * dt;
      camYaw += THREE.MathUtils.clamp(turn * (1 - Math.exp(-dt * (camMode === 0 ? 3 : 1.3))), -limit, limit);
    }
    camYawMode = camMode;
    const cx = Math.sin(camYaw), cz = Math.cos(camYaw);
    if (camMode === 0) {
      const px = x - fx * 1.2, pz = z - fz * 1.2;
      want.set(px, 3.3 + l.position.y, pz); wantLook.set(px + cx * 10, 1.2 + l.position.y, pz + cz * 10); // leicht nach unten: Gleis ueber den Knoepfen
    }
    else if (camMode === 1) { want.set(x - (cz * 9 + cx * 5) * far * k, 6.5 * far * k, z + (cx * 9 - cz * 5) * far * k); wantLook.set(x, 1, z); }
    else {
      if (free) roam.set(THREE.MathUtils.clamp(roam.x, -COLS / 2 * CELL, COLS / 2 * CELL), 0, THREE.MathUtils.clamp(roam.z, -ROWS / 2 * CELL, TZ)); // am Rand der Wiese ist Schluss
      const lx = free ? roam.x : x, lz = free ? roam.z : z;
      want.set(lx, 30 * k, lz + 12 * k); wantLook.set(lx, 0, lz);
    }
  } else overview();
  if (mode === 'drive') shadowArea(25);
  // Uebergang Fuehrerstand <-> Blick von aussen (weich)
  if (peek > 0) peek -= dt;
  const inCab = mode === 'drive' && camMode === 0 && !shunt && path.length > 0;
  if (!inCab) { peek = 0; peekMix = 0; }
  else {
    peekMix = THREE.MathUtils.clamp(peekMix + (peek > 0 ? dt : -dt) / .6, 0, 1);
    if (peekMix > 0) {
      const l = cars[0].position;
      let nx = peekAt.x - l.x, nz = peekAt.z - l.z; const n = Math.hypot(nx, nz) || 1; nx /= n; nz /= n;
      const mx = (l.x + peekAt.x) / 2, mz = (l.z + peekAt.z) / 2, m = smooth(peekMix);
      cabPos.copy(want); cabLook.copy(wantLook);
      // schraeg von oben, ueber das Gleis hinweg auf die Wartenden
      want.set(mx - nx * 11 - nz * 6, 13, mz - nz * 11 + nx * 6); wantLook.set(mx, .8, mz);
      want.lerpVectors(cabPos, want, m); wantLook.lerpVectors(cabLook, wantLook, m);
    }
  }
  if (eggView && mode === 'drive') { // von der Seite auf Gleisende und Hof
    const { x, z, d: [dx, dz] } = eggView, side = dx > 0 ? 1 : dx < 0 ? -1 : dz > 0 ? -1 : 1, far = innerHeight > innerWidth ? 1.45 : 1;
    want.set(x - dx * 3 - dz * side * 15 * far, 12 * far, z - dz * 3 + dx * side * 15 * far); wantLook.set(x - dx * 2, 1, z - dz * 2);
  }
  sun.position.set(wantLook.x + 20, 40, wantLook.z + 15); sun.target.position.set(wantLook.x, 0, wantLook.z);
  const fov = mode === 'drive' && camMode === 0 && !eggView ? 65 - 20 * peekMix : 45;
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  cars[0].userData.cab.visible = !(mode === 'drive' && camMode === 0) || peekMix > .3 || !!eggView;
  const a = snapCam || (mode === 'drive' && camMode === 0 && !eggView) ? 1 : 1 - Math.exp(-dt * 4);
  snapCam = false;
  camera.position.lerp(want, a); look.lerp(wantLook, a);
  camera.lookAt(look);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); snapCam = true;
  frameStage();
}
addEventListener('resize', resize);

/* ---------- Strassen und Autos: fahren wie die Schiffe, rechts, ohne sich in die Quere zu kommen ---------- */
/* Kreisel: vier Strassenfelder im Quadrat; herum geht es gegen den Uhrzeigersinn, wie bei uns */
let ringMap = new Map(), ringSig = ''; // Feld -> { x, y (Feld links oben), next }
function rings() {
  const map = new Map(), plain = (x, y) => { const k = key(x, y); return roads.has(k) && !tracks.has(k) && !water.has(k) && !map.has(k); };
  for (let y = 0; y < ROWS - 1; y++) for (let x = 0; x < COLS - 1; x++) {
    const order = [[x, y], [x, y + 1], [x + 1, y + 1], [x + 1, y]]; // links oben, links unten, rechts unten, rechts oben
    if (!order.every(c => plain(...c))) continue;
    order.forEach((c, i) => map.set(key(...c), { x, y, next: key(...order[(i + 1) % 4]) }));
  }
  ringMap = map;
  const sig = [...map.keys()].join(';'), changed = sig !== ringSig;
  ringSig = sig; return changed;
}
const sameRing = (a, b) => { const p = ringMap.get(a), q = ringMap.get(b); return !!p && !!q && p.x === q.x && p.y === q.y; };
// Wohin darf man von "to" weiter, wenn man von "from" kommt? Im Kreisel nie gegen die Richtung
function turns(from, to) {
  const all = roadNext(to), ring = ringMap.get(to);
  if (!ring) return all.filter(n => n !== from);
  if (!sameRing(from, to)) return [ring.next]; // gerade hineingefahren: erst ein Stueck herum
  return all.filter(n => n === ring.next || (!sameRing(n, to) && n !== from));
}
function ringMesh(x, y, ring) {
  const g = new THREE.Group(), cx = wx(ring.x) + CELL / 2, cz = wz(ring.y) + CELL / 2, W = 2.6;
  const px = wx(x), pz = wz(y);
  DIRS.forEach(([dx, dy]) => { // Zufahrten nach draussen
    const n = key(x + dx, y + dy);
    if (!roads.has(n) || sameRing(n, key(x, y))) return;
    box(g, dx ? 2 : W, .055, dx ? W : 2, 0x6b7078, px + dx, .028, pz + dy);
  });
  if (x === ring.x && y === ring.y) { // die runde Mitte zeichnet nur das erste Feld
    cyl(g, 4, .06, 0x6b7078, cx, .03, cz, 4, 40);
    cyl(g, 1.75, .14, 0xf4f4f4, cx, .08, cz, 1.75, 32); cyl(g, 1.45, .2, 0x8fcf5a, cx, .11, cz, 1.45, 32);
    ball(g, .6, 0x3f9b3c, cx, .55, cz);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ball(g, .16, i % 2 ? 0xff5d8f : 0xffc928, cx + Math.cos(a), .27, cz + Math.sin(a)); }
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; box(g, .12, .02, .55, 0xffffff, cx + Math.cos(a) * 2.45, .07, cz + Math.sin(a) * 2.45).rotation.y = -a; }
  }
  return g;
}
function roadMesh(x, y) {
  const round = ringMap.get(key(x, y));
  if (round) return ringMesh(x, y, round);
  const g = new THREE.Group(), has = d => roads.has(key(x + DIRS[d][0], y + DIRS[d][1])), H = CELL / 2, W = 2.6;
  const px = wx(x), pz = wz(y), edge = (H - W / 2);
  if (tracks.has(key(x, y)) || feederCross.has(key(x, y))) { // Bahnuebergang: Belag zwischen und neben den Schienen, quer zum Gleis
    const alongX = feederCross.get(key(x, y)) ?? canSail(key(x, y), 1); // Autos fahren in x-Richtung
    if (feederCross.has(key(x, y)) || alongX || canSail(key(x, y), 0)) {
      for (const [at, w] of [[0, .9], [-1.3, 1.4], [1.3, 1.4]]) box(g, alongX ? w : W, .18, alongX ? W : w, 0x6b7078, px + (alongX ? at : 0), .09, pz + (alongX ? 0 : at));
      return g;
    }
  }
  if (water.has(key(x, y))) { // Bruecke: dicke Fahrbahn, Gelaender an den offenen Seiten, Pfeiler am Rand
    box(g, W + .2, .14, W + .2, 0x8d877c, px, -.07, pz);
    DIRS.forEach(([dx, dy], d) => {
      if (has(d)) {
        box(g, dx ? edge : W + .2, .14, dx ? W + .2 : edge, 0x8d877c, px + dx * (W / 2 + edge / 2), -.07, pz + dy * (W / 2 + edge / 2));
        cyl(g, .2, -WATER, 0xc9c0b2, px + dx * 1.55, WATER / 2, pz + dy * 1.55);
        return;
      }
      // Gelaender
      box(g, dx ? .12 : W + .2, .12, dx ? W + .2 : .12, 0xa9743f, px + dx * 1.38, .55, pz + dy * 1.38);
      for (const u of [-1.3, 0, 1.3]) box(g, .14, .55, .14, 0xa9743f, px + (dx ? dx * 1.38 : u), .27, pz + (dy ? dy * 1.38 : u));
    });
  }
  box(g, W, .06, W, 0x6b7078, px, .03, pz);
  DIRS.forEach(([dx, dy], d) => {
    if (!has(d)) return;
    box(g, dx ? edge : W, .06, dx ? W : edge, 0x6b7078, px + dx * (W / 2 + edge / 2), .03, pz + dy * (W / 2 + edge / 2));
    for (const s of [.45, 1.45]) box(g, dx ? .5 : .12, .02, dx ? .12 : .5, 0xffffff, px + dx * s, .07, pz + dy * s);
  });
  return g;
}
const cabs = [], MAX_CABS = 16;
let roadStamp = '';
const roadNext = k => { const [x, y] = k.split(',').map(Number); return DIRS.map(([dx, dy], d) => ({ n: key(x + dx, y + dy), d })).filter(e => roads.has(e.n) && canSail(k, e.d) && canSail(e.n, e.d) && throughRoad(e.n)).map(e => e.n); };
function throughRoad(k) { // auf Gleisen nur fahren, wenn es drueben weitergeht (sonst muesste man dort wenden)
  if (!tracks.has(k)) return true;
  const [x, y] = k.split(',').map(Number);
  return canSail(k, 1) ? roads.has(key(x - 1, y)) && roads.has(key(x + 1, y)) : roads.has(key(x, y - 1)) && roads.has(key(x, y + 1));
}
const ON_CROSSING = 2.39; // so nah an der Mitte ist ein Auto schon drin und faehrt raus
const inside = (c, p) => c.tx !== undefined && Math.abs(c.tx - p.x) < ON_CROSSING && Math.abs(c.tz - p.z) < ON_CROSSING;
// Schranken: an jedem Uebergang zwei Baeume, die sich senken, solange ein Zug kommt oder darauf steht
const gates = new Map();
function gateModel(alongX) {
  const g = new THREE.Group(), arms = [];
  for (const side of [-1, 1]) { // vor und hinter dem Gleis, jeweils ueber die ganze Fahrbahn
    const post = new THREE.Group(); post.position.set(side * 1.45, 0, -side * 1.5);
    box(post, .28, 1.1, .28, 0x5c6470, 0, .55, 0);
    const lamp = ball(post, .16, 0x661111, 0, 1.3, 0);
    const arm = new THREE.Group(); arm.position.set(0, 1, 0);
    for (let i = 0; i < 6; i++) box(arm, .14, .16, .46, i % 2 ? 0xffffff : 0xe8362f, 0, 0, side * (.23 + i * .46));
    post.add(arm); g.add(post); arms.push({ arm, lamp, side });
  }
  if (!alongX) g.rotation.y = -Math.PI / 2;
  g.userData.arms = arms;
  return g;
}
function trainTiles() { // Felder unter dem Zug und bis zwei Felder in Fahrtrichtung davor
  const tiles = new Set();
  if (mode !== 'drive' || !train.visible || !cars.length || !path.length || shunt) return tiles;
  const head = s + 1.2, tail = s - GAP * (cars.length - 1) - 1.2, far = 2 * CELL;
  const from = dir > 0 ? tail : tail - far, to = dir > 0 ? head + far : head;
  let at = 0;
  for (const seg of path) { if (at + seg.len > from && at < to) tiles.add(key(seg.x, seg.y)); at += seg.len; }
  // reicht der bekannte Weg nicht so weit, den Gleisen (mit Weichenstellung) weiter folgen
  let left = dir > 0 ? to - at : -from, seg = dir > 0 ? path[path.length - 1] : path[0];
  for (let i = 0; left > 0 && i < 4; i++) {
    const out = dir > 0 ? seg.out : seg.in;
    const n = out === null ? null : nb(seg, out);
    if (!n || !n.links.has(opp(out))) break;
    const inn = opp(out), ex = exitFor(n, inn);
    seg = dir > 0 ? mkSeg(n, inn, ex) : mkSeg(n, ex, inn);
    tiles.add(key(seg.x, seg.y)); left -= seg.len;
  }
  return tiles;
}
function crossings(dt) {
  const seen = new Set(), ahead = trainTiles();
  for (const k of roads) {
    if (!tracks.has(k) && !feederCross.has(k)) continue;
    const alongX = feederCross.get(k) ?? canSail(k, 1);
    if (!feederCross.has(k) && !alongX && !canSail(k, 0)) continue;
    seen.add(k);
    let c = gates.get(k);
    if (c && c.alongX !== alongX) { scene.remove(c.g); c = null; }
    if (!c) { const p = boatPoint(k); c = { g: gateModel(alongX), alongX, p, open: 1, far: Infinity, closed: false }; c.g.position.set(p.x, 0, p.z); scene.add(c.g); gates.set(k, c); }
    // zu, solange der Zug darauf steht oder hoechstens zwei Felder davor ist: entlang der Gleise gemessen, nicht im Umkreis
    const on = ahead.has(k) || (mode === 'drive' && train.visible && cars.some(q => Math.abs(q.position.x - c.p.x) < CELL / 2 + 1 && Math.abs(q.position.z - c.p.z) < CELL / 2 + 1));
    c.hold = on ? .8 : Math.max(0, (c.hold || 0) - dt); // kurz nachhalten, damit nichts flackert
    c.closed = c.hold > 0;
    const busy = cabs.some(q => inside(q, c.p)); // erst senken, wenn kein Auto mehr drauf ist
    c.open += ((c.closed && !busy ? 0 : 1) - c.open) * (1 - Math.exp(-dt * 4));
    for (const a of c.g.userData.arms) {
      a.arm.rotation.x = -a.side * c.open * 1.45;
      a.lamp.material = mat(c.closed && Math.sin(joy * 9 + a.side) > 0 ? 0xff2a1f : 0x661111);
    }
  }
  for (const [k, c] of gates) { c.g.visible = mode !== 'start'; if (!seen.has(k)) { scene.remove(c.g); gates.delete(k); } }
}
function roadNets() {
  const seen = new Set(), nets = [];
  for (const start of roads) {
    if (seen.has(start)) continue;
    const net = [start]; seen.add(start);
    for (let i = 0; i < net.length; i++) for (const n of roadNext(net[i])) if (!seen.has(n)) { seen.add(n); net.push(n); }
    if (net.length >= 3) nets.push(net);
  }
  return nets.sort((a, b) => b.length - a.length);
}
function makeAuto(i) {
  const g = new THREE.Group(), c = [0xe8443a, 0x2f7fe0, 0xffc928, 0x9b59d0, 0x35a852, 0xff8c2a][i % 6];
  box(g, .8, .34, 1.45, c, 0, .42, 0); box(g, .72, .36, .7, c, 0, .76, -.15);
  box(g, .75, .2, .5, 0xdff4ff, 0, .8, -.15); box(g, .6, .2, .72, 0xdff4ff, 0, .8, -.15);
  for (const x of [-.4, .4]) { for (const z of [-.45, .45]) { const w = cyl(g, .22, .16, 0x222222, x, .25, z); w.rotation.z = Math.PI / 2; } ball(g, .08, 0xfff3a0, x * .6, .45, .73); }
  bake(g);
  return g;
}
function makeTractor(i) { // mit jemandem am Steuer
  const g = new THREE.Group(), body = new THREE.Group(), c = [0x2e9e44, 0xe8443a, 0x2f7fe0][i % 3];
  const wheel = (r, x, z) => { for (const [rr, w, col] of [[r, .22, 0x222222], [r * .45, .24, 0xffc928]]) cyl(body, rr, w, col, x, r, z, rr, 14).rotation.z = Math.PI / 2; };
  for (const x of [-.52, .52]) { wheel(.46, x, -.4); wheel(.26, x, .62); box(body, .24, .08, .7, c, x, .98, -.4); }
  box(body, .7, .3, 1.55, c, 0, .55, .05); box(body, .56, .36, .72, c, 0, .84, .52); box(body, .4, .2, .06, 0x333333, 0, .82, .9);
  cyl(body, .06, .55, 0x333333, .2, 1.25, .66); box(body, .5, .1, .35, 0x333333, 0, .74, -.55);
  for (const x of [-.38, .38]) for (const z of [-.72, .05]) box(body, .05, 1.05, .05, 0x333333, x, 1.55, z);
  box(body, .95, .1, 1.05, c, 0, 2.12, -.33);
  const w = cyl(body, .17, .05, 0x333333, 0, 1.12, .1, .17, 14); w.rotation.x = -.7;
  bake(body); g.add(body);
  const driver = person([0x2f7fe0, 0x35a852, 0xe8443a][i % 3]); driver.scale.setScalar(.72); driver.position.set(0, .42, -.32);
  driver.traverse(o => { if (o.name === 'arm') o.rotation.x = -1.2; }); g.add(driver);
  return g;
}
function traffic(dt) {
  crossings(dt);
  const farm = hasFarm(), stamp = farm + [...roads].sort().map(k => k + ':' + [...(tracks.get(k)?.links || [])].join('')).join(';');
  if (stamp !== roadStamp) { // Strasse geaendert: je laenger das Netz, desto mehr Fahrzeuge
    roadStamp = stamp;
    const old = cabs.splice(0);
    let nr = 0;
    for (const net of roadNets()) {
      const want = Math.min(10, Math.ceil(net.length / 2));
      for (let i = 0; i < want && cabs.length < MAX_CABS; i++, nr++) {
        const tractor = farm && i % 2 === 0; // mit Bauernhof ist jedes zweite Fahrzeug ein Traktor
        let c = old.find(o => o.tractor === tractor && net.includes(o.from) && net.includes(o.to) && roadNext(o.from).includes(o.to) && (!sameRing(o.from, o.to) || ringMap.get(o.from).next === o.to));
        if (c) old.splice(old.indexOf(c), 1);
        else {
          // verteilt ueber das Netz starten, nie dort, wo schon eins faehrt
          const taken = [...cabs, ...old].flatMap(o => [o.from, o.to]);
          const free = net.filter(k => !tracks.has(k) && roadNext(k).length && !taken.includes(k));
          const from = free[Math.floor((i + .5) / want * free.length)];
          if (!from) continue;
          c = { g: tractor ? makeTractor(nr) : makeAuto(nr), tractor, from, to: ringMap.get(from)?.next ?? roadNext(from)[i % roadNext(from).length], u: 0, x: null, wait: 0 };
          scene.add(c.g);
        }
        cabs.push(c);
      }
    }
    old.forEach(o => { drop(o.g); scene.remove(o.g); });
  }
  cabs.forEach((c, i) => {
    const p = boatPoint(c.from), q = boatPoint(c.to), dx = (q.x - p.x) / CELL, dz = (q.z - p.z) / CELL;
    let tx = p.x + (q.x - p.x) * c.u - dz * .6, tz = p.z + (q.z - p.z) * c.u + dx * .6, heading = Math.atan2(dx, dz); // rechte Spur
    if (sameRing(c.from, c.to)) { // im Kreisel auf dem Bogen fahren
      const r = ringMap.get(c.from), cx = wx(r.x) + CELL / 2, cz = wz(r.y) + CELL / 2;
      const a = Math.atan2(p.z - cz, p.x - cx), b = Math.atan2(q.z - cz, q.x - cx), turn = Math.atan2(Math.sin(b - a), Math.cos(b - a)), w = a + turn * c.u;
      tx = cx + Math.cos(w) * 3.1; tz = cz + Math.sin(w) * 3.1; heading = Math.atan2(-Math.sin(w) * turn, Math.cos(w) * turn);
    }
    if (c.x === null) { c.x = tx; c.z = tz; c.yaw = heading; }
    // Faehrt ein anderes dicht davor in dieselbe Richtung oder ist es gerade an der Kreuzung? Dann warten
    const blocked = cabs.some((o, j) => {
      if (o === c || o.x === null) return false;
      const ox = o.x - c.x, oz = o.z - c.z, far = Math.hypot(ox, oz);
      if (far > 2.4 || ox * dx + oz * dz <= 0) return false;
      if (sameRing(c.from, c.to) && !sameRing(o.from, o.to)) return false; // wer im Kreisel ist, hat Vorfahrt
      return Math.cos(o.yaw - c.yaw) > -.5 && (j < i || Math.cos(o.yaw - c.yaw) > .5);
    });
    c.wait = blocked || (ringMap.has(c.to) && !sameRing(c.from, c.to) && c.u >= .29 && c.u <= .3) ? c.wait + dt : 0;
    // nicht auffahren: hinter einem in gleicher Richtung wird immer gewartet, nur Kreuzungs-Patt loest sich auf
    const queued = blocked && cabs.some(o => o !== c && o.x !== null && Math.hypot(o.x - c.x, o.z - c.z) < 2.4 && (o.x - c.x) * dx + (o.z - c.z) * dz > 0 && Math.cos(o.yaw - c.yaw) > .5);
    const onRails = [...gates.values()].find(q => inside(c, q.p));
    if (onRails || !blocked || (c.wait > 3 && !queued) || c.wait > 8) { // auf den Schienen wird nie gewartet
      const enter = ringMap.has(c.to) && !sameRing(c.from, c.to) && c.u <= .3 && c.wait < 6 // vor dem Kreisel: wer drin ist, faehrt zuerst
        && cabs.some(o => o !== c && o.x !== null && sameRing(o.to, c.to) && sameRing(o.from, c.to) && Math.hypot(o.x - q.x, o.z - q.z) < 3.4);
      if (enter) c.wait += dt;
      const stop = enter || (!onRails && gates.get(c.to)?.closed && c.u <= .41); // vor der Schranke halten
      const pace = dt * (c.tractor ? .34 : .45) * (onRails?.closed ? 3.5 : 1); // Zug kommt: zuegig raeumen
      c.u = stop ? Math.min(enter ? .3 : .4, c.u + pace) : c.u + pace;
      if (c.u >= 1) { // abbiegen, wo es abzweigt; umkehren nur am Ende
        const next = turns(c.from, c.to);
        const to = next[Math.floor(Math.random() * next.length)] || c.from;
        c.from = c.to; c.to = to; c.u -= 1;
      }
    }
    c.tx = tx; c.tz = tz;
    const ease = 1 - Math.exp(-dt * (onRails?.closed ? 12 : 4));
    c.x += (tx - c.x) * ease; c.z += (tz - c.z) * ease;
    const want = heading;
    c.yaw += Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw)) * ease;
    c.g.position.set(c.x, (k => tracks.has(k) || feederCross.has(k))(Math.hypot(tx - p.x, tz - p.z) < CELL / 2 ? c.from : c.to) ? .17 : .02, c.z); c.g.rotation.y = c.yaw;
  });
}

/* ---------- Speichern ---------- */
function snapshot() {
  return { w: COLS, slot, tracks: [...tracks.values()].map(t => [t.x, t.y, [...t.links], ...(t.cross !== undefined ? [0, t.br || 0, 0, t.cross] : t.br || t.flip ? [t.sw ? { ...t.sw } : 0, t.br || 0, ...(t.flip ? [1] : [])] : t.sw ? [{ ...t.sw }] : [])]), things: [...things.values()], water: [...water].map(k => k.split(',').map(Number)), roads: [...roads].map(k => k.split(',').map(Number)) };
}
const store = id => 'bahn-' + id;
// Alles speichert sich selbst. Ein Eintrag entsteht erst, wenn an einer Bahn etwas veraendert wurde.
let base = '', saveTimer = 0, undos = [];
const worldJson = () => JSON.stringify({ ...snapshot(), slot: 0 });
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 400); }
function persist() {
  clearTimeout(saveTimer);
  if (level && mode !== 'start') { const c = campaign(); c.worlds[level.n] = snapshot(); return saveCampaign(c); } // Gebautes bleibt auch nach dem Schaffen
  if (mode === 'start' || !slot) return;
  const now = worldJson(); if (now === base) return;
  const id = slot.startsWith('v') ? slot : 'v' + Date.now(), list = variants().filter(v => v.id !== id); // zuletzt Benutzte steht hinten
  if (tracks.size || things.size || water.size || roads.size) list.push({ id, world: { ...snapshot(), slot: id } }); // leer geputzt: kein Eintrag
  if (!writeVariants(list)) { sfx.no(); say('Der Speicher ist voll. Frag Mama oder Papa.'); return; }
  slot = id; base = now;
}
addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
function undoButton() { $('bUndo').disabled = !undos.length; }
function undo() {
  const d = undos.pop(); if (!d) return;
  const stock = delivered; load(JSON.parse(d)); delivered = stock; auto = null; lastPlaced = null; redrawAll(); resetRiders(); sfx.pop(); undoButton(); save();
}
function stored(id) { try { return JSON.parse(localStorage.getItem(store(id))); } catch { return null; } }
function load(d) {
  const [dx, dy] = placeOf(d.w);
  tracks = new Map(d.tracks.map(([x, y, l, sw, br, flip, cross]) => [key(x + dx, y + dy), { x: x + dx, y: y + dy, links: new Set(l), ...(sw && { sw: { ...sw } }), ...(br && { br }), ...(flip && { flip: true }), ...(cross !== undefined && cross !== null && { cross }) }]));
  things = new Map(d.things.map(o => [key(o.x + dx, o.y + dy), { ...o, x: o.x + dx, y: o.y + dy }]));
  water = new Set((d.water || []).map(([x, y]) => key(x + dx, y + dy)));
  roads = new Set((d.roads || []).map(([x, y]) => key(x + dx, y + dy)));
  walkers = walkers.filter(w => { if (w.cargo) scene.remove(w.p); return !w.cargo; }); // gehoert zur vorigen Bahn
  mendRoads(); delivered = new Map();
}
function loadPreset(id) {
  tracks = new Map(); things = new Map(); water = new Set(); roads = new Set(); PRESETS[id].make();
  const d = snapshot(); delete d.w; load(d);
}

/* ---------- Oberflaeche ---------- */
const TOOLS = [
  ['track', '🛤️', 'Gleise. Tippe auf die Wiese.'],
  ['house', '🏡', 'Häuser.'], ['station', '🚉', 'Der Bahnhof. Stell ihn neben die Gleise.'],
  ['tree', '🌲', 'Bäume.'], ['animal', '🐮', 'Tiere.'], ['person', '🧒', 'Fahrgäste. Stell sie neben die Gleise oder auf den Bahnhof, dann steigen sie ein. Auf einem Baum oder Tunnel klettern sie hoch.'],
  ['wagon', '🛖', 'Der Bauwagen. Nochmal tippen, dann spielen die Kinder etwas anderes.'], ['tunnel', '🚇', 'Der Tunnel. Tippe auf ein gerades Gleis. Nochmal tippen ändert den Stein.'],
  ['cargo', '⛏️', 'Ladestationen für Güterwagen. Stell sie neben die Gleise. Im Lagerhaus wird wieder abgeladen.'],
  ['farm', '🚜', 'Der Bauernhof. Hier wird der Güterwagen beladen. Mit einem Hof fahren Traktoren auf den Straßen.'], ['field', '🌽', 'Felder. Nochmal tippen, dann wächst etwas anderes.'],
  ['fence', '<svg viewBox="0 0 64 64" fill="#a9713d"><path d="M9 14l5-7 5 7v43H9zM27 14l5-7 5 7v43H27zM45 14l5-7 5 7v43H45z"/><path d="M4 23h56v7H4zM4 41h56v7H4z"/></svg>', 'Der Zaun. Male ihn rund um die Tiere, dann laufen sie darin herum.'],
  ['balloon', '🎈', 'Der Heißluftballon. Stell ihn auf die Wiese. Beim Fahren fliegt er herum und besucht den Zug.'],
  ['water', '🌊', 'Der Fluss. Male Wasser. Ein Gleis über dem Wasser wird eine Brücke. Tippst du die Brücke mit dem Gleis an, sieht sie anders aus.'],
  ['dock', '🎣', 'Stege am Fluss. Tippe auf das Wasser am Ufer.'],
  ['road', '🚗', 'Die Straße. Male eine Straße auf die Wiese. Dann fahren Autos darauf. Quer über ein gerades Gleis gibt es eine Schranke.'],
  ['erase', '🧽', 'Der Schwamm. Tippe auf etwas, dann ist es weg.'], ['go', '▶️', ''],
];
for (const [id, icon, text] of TOOLS) {
  const b = document.createElement('button');
  b.innerHTML = icon; b.dataset.tool = id; b.setAttribute('aria-label', text.split('.')[0] || 'Losfahren');
  if (id === 'go') b.className = 'go';
  b.onclick = () => {
    sfx.pop();
    if (id === 'go') return startDrive();
    const again = tool === id && openPick === id;
    selectTool(id); say(text);
    if (again) closePick(); else showPick(id);
  };
  $(id === 'erase' || id === 'go' ? 'actions' : 'parts').append(b);
}
/* ---------- Sprechblase: alle Sorten eines Bauteils zum direkt Aussuchen ---------- */
const picked = {}; // ausgesuchte Sorte je Bauteil; ohne Auswahl gilt wie bisher "nochmal tippen"
const SORTS = {
  house: ['Ein rotes Haus.', 'Ein blaues Haus.', 'Ein gelbes Haus.'],
  tree: TREES, animal: ['Eine Kuh.', 'Ein Schaf.', 'Ein Schwein.', 'Ein Tyrannosaurus Rex!', 'Ein Langhals. Der frisst nur Pflanzen.', 'Eine Katze.', 'Ein Hund.', 'Ein Pferd.', 'Ein Huhn.', 'Ein Hase.'], person: ['Ein Kind in Rot.', 'Ein Kind in Blau.', 'Ein Kind in Grün.'],
  wagon: ['Der Bauwagen. Spiel eins.', 'Der Bauwagen. Spiel zwei.', 'Der Bauwagen. Spiel drei.'],
  tunnel: ['Grauer Stein.', 'Sandstein.', 'Roter Fels.', 'Ein Berg mit Schnee.'],
  dock: ['Der Sprungsteg. Platsch!', 'Der Bootssteg. Einsteigen!', 'Der Angelsteg. Beißt schon einer?', 'Enten im Schilf. Quak quak!'],
  farm: ['Die Scheune.', 'Das Bauernhaus.', 'Der Stall.'], field: CROPS,
  cargo: ['Der Steinbruch. Hier wird die Lore beladen.', 'Der Wald. Hier wird der Holzwagen beladen.', 'Die Ölpumpe. Hier wird der Kesselwagen voll.', 'Der Kran. Hier wird der Containerwagen beladen.', 'Das Lagerhaus. Hier wird alles abgeladen.'],
  balloon: ['Der erste Ballon.', 'Der zweite Ballon.', 'Der dritte Ballon.'],
};
const sortPics = new Map();
function sortPicture(type, v) {
  const id = type + v;
  if (!sortPics.has(id)) {
    const model = type === 'person' ? person([0xe8443a, 0x2f7fe0, 0x35a852][v]) : type === 'balloon' ? balloonModel(v)
      : type === 'tunnel' ? BUILD.tunnel(v, false, false, []) : type === 'tree' && v === 6 ? palm([[1, 0], [-1, 0]]) : BUILD[type](v);
    const size = new THREE.Box3().setFromObject(model), mid = size.getCenter(new THREE.Vector3()), r = size.getSize(new THREE.Vector3()).length() / 2;
    const dir = new THREE.Vector3(...(type === 'field' ? [0, 1, .75] : type === 'person' ? [.15, .15, 1] : [.45, .45, 1])).normalize();
    sortPics.set(id, snap(model, 120, 120, mid.clone().addScaledVector(dir, r * (type === 'farm' ? 2.9 : 3.7)).toArray(), mid.toArray()).src); // passt jedes Teil ganz ins Bild
  }
  const img = new Image(); img.src = sortPics.get(id); img.alt = '';
  return img;
}
let openPick = null;
function closePick() { openPick = null; $('pick').classList.add('hidden'); }
function showPick(id) {
  closePick();
  if (!SORTS[id]) return;
  const box = $('pick'), list = $('picks');
  list.replaceChildren();
  SORTS[id].forEach((name, v) => {
    if (id === 'tree' && v === 2) return; // die dunkle Tanne sah aus wie die erste
    const b = document.createElement('button'); b.dataset.sort = v; b.setAttribute('aria-label', name); b.append(sortPicture(id, v));
    if (picked[id] === v) b.className = 'on';
    b.onclick = () => { sfx.pop(); say(name); picked[id] = v; if (id === 'field') crop = v; closePick(); };
    list.append(b);
  });
  openPick = id; box.classList.remove('hidden');
  list.style.setProperty('--cols', Math.min(list.children.length, list.children.length > 6 ? 5 : list.children.length === 4 ? 2 : 3));
  // ueber der Leiste, im Querformat links daneben; die Spitze zeigt auf den Knopf
  const bar = $('parts').getBoundingClientRect(), btn = document.querySelector(`#parts button[data-tool=${id}]`).getBoundingClientRect();
  const w = box.offsetWidth, h = box.offsetHeight, side = bar.left > w + 24, clamp = (v, max) => Math.max(8, Math.min(v, max - 8));
  const x = side ? bar.left - w - 16 : clamp(btn.left + btn.width / 2 - w / 2, innerWidth - w), y = side ? clamp(btn.top + btn.height / 2 - h / 2, innerHeight - h) : bar.top - h - 14;
  box.style.left = x + 'px'; box.style.top = y + 'px'; box.classList.toggle('side', side);
  const tip = $('pickTip').style;
  tip.left = side ? '' : btn.left + btn.width / 2 - x - 11 + 'px'; tip.top = side ? btn.top + btn.height / 2 - y - 11 + 'px' : '';
}
// woanders hintippen: Blase zu (der Tipp wirkt trotzdem)
addEventListener('pointerdown', e => { if (openPick && !e.target.closest?.(`#pick, #parts button[data-tool=${openPick}]`)) closePick(); }, true);
addEventListener('resize', closePick);
let lastTool = 'track';
function selectTool(id) {
  tool = id;
  document.querySelectorAll('#build button').forEach(e => e.classList.toggle('on', e.dataset.tool === id));
  $('bMove').classList.toggle('on', id === 'move');
  $('bMove').dataset.tool = 'move';
}
// Verschieben ist kein Bauteil: eigener Knopf am Rand, nochmal tippen geht zurueck
$('bMove').onclick = () => {
  sfx.pop();
  if (tool === 'move') { selectTool(lastTool); say('Weiter bauen!'); }
  else { lastTool = tool; selectTool('move'); say('Schieb die Wiese mit dem Finger.'); }
};
selectTool('track');

for (const id of ['oval', 'empty']) { // Karten auf dem Startbild
  const b = document.createElement('button');
  b.dataset.preset = id;
  b.setAttribute('aria-label', { oval: 'Rechteck', empty: 'Selber bauen' }[id]);
  b.onclick = () => choose(id);
  $('cards').append(b);
}
function drawMine() { // eigene Bahnen: Bild der zuletzt gespeicherten mit Stern; ohne Gespeichertes kein Knopf
  const last = variants().at(-1), b = $('bLoad');
  b.hidden = !last;
  // mehrere Bahnen: Bilder liegen als Stapel hintereinander, die neueste vorne
  if (last) b.replaceChildren(...variants().slice(-3).map((v, i, all) => Object.assign(thumb(v.world), { className: 'layer' + (all.length - 1 - i) })),
    Object.assign(document.createElement('span'), { textContent: '⭐' }));
}
function showStart() {
  endEgg(); leaveLevel();
  drawMine();
  openViews(false);
  mode = 'start'; running = false; $('start').classList.remove('hidden');
  ['top', 'build', 'drive', 'hand', 'fleet'].forEach(i => $(i).classList.add('hidden'));
}
function choose(id) {
  audio(); sfx.pop();
  $('start').classList.add('hidden'); $('top').classList.remove('hidden');
  slot = id;
  laid = null; loadPreset(id); // jede Karte beginnt frisch
  base = worldJson();
  homeView();
  selectTool('track');
  redrawAll(); resetRiders(); lastPlaced = null; snapCam = true;
  if (id === 'empty') { startBuild(); say(PRESETS.empty.say); }
  else { startDrive(); say((PRESETS[id]?.say || 'Deine Welt!') + ' Drück den grünen Knopf!'); }
}
/* ---------- Kampagne: Auswahl, Ziel, geschafft. Zurzeit ohne Knopf auf dem Startbild, nur ueber __bahn.levels() erreichbar ---------- */
const goodPics = new Map();
function goodPicture(what) { // Ware oder 'haus'
  if (!goodPics.has(what)) {
    const model = what === 'haus' ? BUILD.cargo(HALL) : stockPiece(what), size = new THREE.Box3().setFromObject(model), mid = size.getCenter(new THREE.Vector3()), r = size.getSize(new THREE.Vector3()).length() / 2;
    goodPics.set(what, snap(model, 120, 120, mid.clone().addScaledVector(new THREE.Vector3(.45, .45, 1).normalize(), r * 3.3).toArray(), mid.toArray()).src);
  }
  const img = new Image(); img.src = goodPics.get(what); img.alt = ''; return img;
}
const wanted = n => Object.entries(LEVELS[n].goal).flatMap(([good, count]) => Array.from({ length: count }, (_, i) => ({ good, i })));
function goalRow(n, got = {}) { // jede Ladung ein Bild, geliefert mit Haken, dahinter das Lagerhaus
  const pic = (what, ok) => { const e = document.createElement('span'); e.append(goodPicture(what)); if (ok) e.className = 'ok'; return e; };
  return [...wanted(n).map(({ good, i }) => pic(good, i < (got[good] || 0))), Object.assign(document.createElement('b'), { textContent: '➜' }), pic('haus')];
}
function drawGoal() { $('goal').classList.toggle('hidden', !level); if (level) $('goal').replaceChildren(...goalRow(level.n, level.got)); }
$('goal').onclick = () => { sfx.pop(); if (level) say(LEVELS[level.n].say); };
function showLevels() {
  const { done } = campaign();
  $('levelList').replaceChildren(...LEVELS.map((l, n) => {
    const b = document.createElement('button'), row = document.createElement('div'); b.dataset.level = n; b.setAttribute('aria-label', `Aufgabe ${n + 1}. ${l.say}`);
    row.append(...goalRow(n, done.includes(n) ? l.goal : {})); b.append(thumb(l.world, 3), row); // Geschafftes mit Haken
    b.onclick = () => { sfx.pop(); startLevel(n); };
    return b;
  }));
  $('levels').classList.remove('hidden');
}
function startLevel(n, fresh) { // fresh: nochmal ganz von vorn
  ['levels', 'win', 'start'].forEach(i => $(i).classList.add('hidden')); $('top').classList.remove('hidden');
  persist(); slot = null; level = { n, got: {}, won: false };
  zug = clean(LEVELS[n].train); // der eigene Zug wartet solange
  depot.visible = false; document.body.classList.add('level');
  laid = null; load(fresh ? LEVELS[n].world : levelWorld(n));
  redrawAll(); buildTrain(); resetRiders(); lastPlaced = null; auto = null;
  mode = 'start'; startBuild(); levelView(); save(); selectTool('track'); drawGoal(); say(LEVELS[n].say);
}
function levelView() { // alle Orte der Aufgabe im Bild
  const spots = LEVELS[level.n].world.things.filter(o => o.type === 'cargo'), mid = k => (Math.max(...spots.map(o => o[k])) + Math.min(...spots.map(o => o[k]))) / 2;
  pan.set(wx(mid('x')), 0, wz(mid('y'))); buildZoom = 0; snapCam = true;
}
function leaveLevel() {
  $('win').classList.add('hidden'); if (!level) return;
  level = null; depot.visible = true; linksDirty = true; document.body.classList.remove('level'); drawGoal();
  zug = fleet.trains[fleet.active]; buildTrain();
}
function levelStep(good) { // eine Wagenladung ist im Lagerhaus angekommen
  if (!level || level.won) return;
  level.got[good] = (level.got[good] || 0) + 1; drawGoal();
  const { goal } = LEVELS[level.n];
  if (Object.keys(goal).some(w => (level.got[w] || 0) < goal[w])) return;
  level.won = true;
  const c = campaign(); if (!c.done.includes(level.n)) c.done.push(level.n); saveCampaign(c);
  setRunning(false); sfx.yay(); say('Geschafft! Toll gemacht, Lokführer!');
  $('winGoods').replaceChildren(...goalRow(level.n, goal));
  $('winNext').classList.toggle('hidden', level.n === LEVELS.length - 1);
  $('win').classList.remove('hidden');
}
$('winNext').onclick = () => { sfx.pop(); startLevel(level.n + 1); };
$('winAgain').onclick = () => { sfx.pop(); startLevel(level.n, true); };
$('winList').onclick = () => { sfx.pop(); showStart(); showLevels(); };
$('levelHome').onclick = () => { sfx.pop(); $('levels').classList.add('hidden'); };
function placeHand() { $('hand').textContent = '👆'; $('hand').style.left = innerWidth / 2 - 20 + 'px'; $('hand').style.top = innerHeight * .46 + 'px'; }
function setRunning(v) {
  running = v;
  driveButtons();
}
let shownDrive = '';
function driveButtons() { // der Knopf der Richtung, in die der Zug gerade faehrt, wird zur Halt-Hand
  const now = running ? (dir > 0 ? 'vor' : 'rueck') : 'halt';
  if (now === shownDrive) return;
  shownDrive = now;
  $('bGo').textContent = now === 'vor' ? '✋' : '▶️'; $('bGo').className = now === 'vor' ? 'stop' : 'go';
  $('bBack').textContent = now === 'rueck' ? '✋' : '◀️'; $('bBack').className = now === 'rueck' ? 'stop' : 'back';
}
function drive(to) { // 1 vorwaerts, -1 rueckwaerts; nochmal tippen haelt an
  $('hand').classList.add('hidden');
  if (running && dir === to) { setRunning(false); say('Halt!'); return; }
  dir = to; pause = 0; setRunning(true); sfx.horn(); say(to > 0 ? 'Vorwärts!' : 'Rückwärts!');
}
function setPan(x, z) {
  pan.set(THREE.MathUtils.clamp(x, -(COLS / 2 - 3.5) * CELL, (COLS / 2 - 3.5) * CELL), 0, THREE.MathUtils.clamp(z, -(ROWS / 2 - 3) * CELL, TZ + 2));
}
function startBuild() {
  endEgg();
  const all = [...tracks.values(), ...things.values(), ...[...water, ...roads].map(k => { const [x, y] = k.split(',').map(Number); return { x, y }; })], mid = k => (Math.min(...all.map(o => o[k])) + Math.max(...all.map(o => o[k]))) / 2;
  if (mode !== 'build' && all.length) setPan(wx(mid('x')), wz(mid('y'))); // die gebaute Bahn in die Mitte
  if (mode !== 'build') undos = []; // zurueck geht nur, was in dieser Bauzeit passiert ist
  undoButton();
  openViews(false);
  mode = 'build'; setRunning(false); $('hand').classList.add('hidden'); resetRiders(); train.visible = false; snapCam = true;
  $('drive').classList.add('hidden'); $('fleet').classList.add('hidden'); $('bCam').classList.add('hidden'); $('build').classList.remove('hidden');
  if (level) levelView();
  lastTool = 'track'; selectTool('move'); // erst schieben: ein Antippen baut nicht aus Versehen
}
function startDrive() {
  $('hand').classList.add('hidden');
  if (level) { // fehlt noch ein Anschluss? Der Ort huepft
    const joined = new Set(longest().flatMap(cargoSides)), open = LEVELS[level.n].world.things.filter(o => o.type === 'cargo' && !joined.has(key(o.x, o.y)));
    if (open.length) { open.forEach(o => bounce.set(key(o.x, o.y), 0)); sfx.no(); say(['Der Steinbruch', 'Der Wald', 'Die Ölpumpe', 'Der Kran', 'Das Lagerhaus'][open[0].variant] + ' hat noch kein Gleis. Bau die Schienen bis dorthin.'); return; }
  }
  if (!placeTrain()) { startBuild(); sfx.no(); say('Dein Zug braucht zwei Gleise nebeneinander. Tippe auf die Wiese!'); return; }
  mode = 'drive'; setRunning(false); snapCam = true;
  $('build').classList.add('hidden'); $('drive').classList.remove('hidden'); $('fleet').classList.toggle('hidden', !!level); drawFleetBar(); $('bCam').classList.remove('hidden');
  const g = $('bGo').getBoundingClientRect(), hand = $('hand');
  hand.style.left = g.left + g.width / 2 - 16 + 'px'; hand.style.top = g.top - 50 + 'px'; hand.textContent = '👇'; hand.classList.remove('hidden');
}
function goHome() { sfx.pop(); persist(); slot = null; showStart(); } // zurueck zum Start, gespeichert ist schon
$('bHome').onclick = goHome;
$('bUndo').onclick = () => { audio(); undo(); };
$('bBuild').onclick = () => { sfx.pop(); startBuild(); say('Bauen!'); };
$('bGo').onclick = () => drive(1);
$('bBack').onclick = () => drive(-1);
$('bSlow').onclick = () => { speed = 2.5; sfx.pop(); say('Langsam, wie eine Schildkröte.'); };
$('bFast').onclick = () => { speed = 7; sfx.pop(); say('Schnell, wie ein Hase!'); };
$('bHorn').onclick = () => sfx.horn();
$('bFollow').onclick = () => { sfx.pop(); free = false; say('Wir fahren wieder mit der Lok!'); };
// Auge antippen: drei Bilder zum Aussuchen (wie beim Lokschuppen)
const CAB_PICTURE = '<svg viewBox="0 0 64 64"><rect x="4" y="6" width="56" height="52" rx="10" fill="#9fd8ff"/><path d="M4 34h56v14q0 10-10 10H14Q4 58 4 48z" fill="#8fcf5a"/><path d="M27 34h10l13 24H14z" fill="#c9a070"/><path d="M29 34L20 58M35 34l9 24" stroke="#4a4f57" stroke-width="3" fill="none"/><path d="M26 39h12M23 45h18M19 52h26" stroke="#7a4a22" stroke-width="3"/><rect x="4" y="6" width="56" height="52" rx="10" fill="none" stroke="#c0392b" stroke-width="7"/></svg>';
// von oben: die ganze Runde wie auf einer Karte, mit Vogel
const TOP_PICTURE = '<svg viewBox="0 0 64 64"><rect x="3" y="3" width="58" height="58" rx="12" fill="#8fcf5a"/><rect x="11" y="22" width="42" height="31" rx="13" fill="none" stroke="#7a4a22" stroke-width="8"/><rect x="11" y="22" width="42" height="31" rx="13" fill="none" stroke="#d9c3a0" stroke-width="2" stroke-dasharray="3 3"/><rect x="21" y="48" width="22" height="10" rx="4" fill="#e8443a"/><text x="32" y="22" font-size="22" text-anchor="middle">🐦</text></svg>';
let viewTimer = 0;
function openViews(open) {
  clearTimeout(viewTimer);
  $('views').classList.toggle('hidden', !open); $('riders').style.display = open ? 'none' : '';
  if (open) viewTimer = setTimeout(() => openViews(false), 6000);
}
function drawViews() {
  $('views').replaceChildren(...[[1, 'Von der Seite'], [2, 'Von oben'], [0, 'Als Lokführer']].map(([m, label]) => {
    const b = document.createElement('button');
    if (m === 1) b.append(picture(zug.loco, zug.color, true)); else b.innerHTML = m === 0 ? CAB_PICTURE : TOP_PICTURE;
    b.setAttribute('aria-label', label); b.dataset.cam = m; b.classList.toggle('on', m === camMode);
    b.onclick = () => { camMode = m; sfx.pop(); openViews(false); say(CAMS[m].say); };
    return b;
  }));
}
$('bSigGo').onclick = () => { sfx.pop(); signalGo(); };
$('bCam').onclick = () => {
  const open = $('views').classList.contains('hidden');
  sfx.pop(); if (open) { drawViews(); openFleet(false); say('Wie möchtest du gucken?'); }
  openViews(open);
};

// Elternbereich nur durch Halten
function hold(el, fn) {
  let t = null;
  const stop = released => {
    if (t === null) return;
    clearTimeout(t); t = null; el.classList.remove('holding');
    if (released) toast('Für Eltern: 2 Sekunden gedrückt halten');
  };
  el.addEventListener('pointerdown', () => {
    el.classList.add('holding');
    t = setTimeout(() => { t = null; el.classList.remove('holding'); fn(); }, 1500);
  });
  el.addEventListener('pointerup', () => stop(true));
  ['pointerleave', 'pointercancel'].forEach(e => el.addEventListener(e, () => stop(false)));
}
let toastT;
function toast(text) {
  $('toast').textContent = text; $('toast').classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.add('hidden'), Math.max(2500, text.length * 70));
}
const TIMES = [0, 10, 15, 20];
function labels() {
  $('pSound').textContent = 'Geräusche: ' + (settings.sound ? 'an' : 'aus');
  $('pVoice').textContent = 'Stimme: ' + (settings.voice ? 'an' : 'aus');
  $('pTime').textContent = 'Zug schläft nach: ' + (settings.minutes ? settings.minutes + ' Min.' : 'nie');
}
function saveSettings() { try { localStorage.setItem('bahn-eltern', JSON.stringify(settings)); } catch {} labels(); }
try { Object.assign(settings, JSON.parse(localStorage.getItem('bahn-eltern'))); } catch {}
labels();
hold($('bGear'), () => $('parents').classList.remove('hidden'));
// Vollbild: Knopf immer zeigen (ausser als App vom Home-Bildschirm); wo es nicht geht (iPhone, Claude-App), erklaert er warum
{
  const root = document.documentElement, button = $('bFull');
  const enter = root.requestFullscreen || root.webkitRequestFullscreen, leave = document.exitFullscreen || document.webkitExitFullscreen;
  const full = () => document.fullscreenElement || document.webkitFullscreenElement;
  const can = enter && (document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const help = () => toast(/iPhone|iPad|iPod/.test(navigator.userAgent)
    ? 'Vollbild geht hier nicht. In Safari: Teilen, dann „Zum Home-Bildschirm“ und das Spiel von dort starten.'
    : 'Vollbild geht hier nicht. Öffne das Spiel direkt im Browser.');
  button.classList.toggle('hidden', matchMedia('(display-mode: standalone)').matches || !!navigator.standalone);
  button.onclick = () => { sfx.pop(); if (!can) help(); else Promise.resolve(full() ? leave.call(document) : enter.call(root)).catch(help); };
  const shape = () => {
    button.querySelector('path').setAttribute('d', full() ? 'M9 3v6H3M21 9h-6V3M15 21v-6h6M3 15h6v6' : 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6');
    button.setAttribute('aria-label', full() ? 'Vollbild beenden' : 'Vollbild');
  };
  for (const e of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(e, shape);
}
// Installieren: Chrome und Edge fragen direkt nach (siehe beforeinstallprompt in index.html), iPhone und iPad koennen das nur ueber das Teilen-Menue
{
  const button = $('bInstall'), apple = 'standalone' in navigator && navigator.maxTouchPoints > 1;
  if (apple && !navigator.standalone) button.classList.remove('hidden');
  const close = () => $('install').classList.add('hidden');
  // Kinder sollen das nicht allein entscheiden: erst der Hinweis, dann die Frage des Browsers
  button.onclick = () => { sfx.pop(); $('iHelp').classList.add('hidden'); $('iGo').classList.remove('hidden'); $('install').classList.remove('hidden'); say('Möchtest du das Spiel installieren? Frag deine Eltern!'); };
  $('iClose').onclick = () => { sfx.pop(); close(); };
  $('iGo').onclick = async () => {
    const ask = window.installFrage; window.installFrage = null; // jede Frage laesst sich nur einmal stellen
    if (ask) { await ask.prompt(); if ((await ask.userChoice).outcome === 'accepted') button.classList.add('hidden'); close(); return; }
    $('iHelp').textContent = apple ? 'Tippe im Browser auf „Teilen“ und dann auf „Zum Home-Bildschirm“.' : 'Öffne das Menü des Browsers (drei Punkte) und wähle „App installieren“.';
    $('iHelp').classList.remove('hidden'); $('iGo').classList.add('hidden');
  };
  addEventListener('appinstalled', () => button.classList.add('hidden'));
}
hold($('bWake'), () => { playedSec = 0; $('sleep').classList.add('hidden'); });
$('pSound').onclick = () => { settings.sound = !settings.sound; saveSettings(); };
$('pVoice').onclick = () => { settings.voice = !settings.voice; saveSettings(); };
$('pTime').onclick = () => { settings.minutes = TIMES[(TIMES.indexOf(settings.minutes) + 1) % 4]; playedSec = 0; saveSettings(); };
hold($('pClear'), () => { // loescht alle Spieldaten (Bahnen, Zuege, Einstellungen); Fremdes auf derselben Adresse bleibt
  clearTimeout(saveTimer); slot = null; // sonst sichert persist() die offene Bahn beim Verlassen der Seite wieder
  try { Object.keys(localStorage).filter(k => k.startsWith(store(''))).forEach(k => localStorage.removeItem(k)); } catch {}
  location.reload(); // frischer Start, auch Zug und Einstellungen im Arbeitsspeicher sind dann zurueckgesetzt
});
$('pClose').onclick = () => $('parents').classList.add('hidden');

/* ---------- Gespeicherte Bahnen ---------- */
let sponge = false, doomed = null;
function variants() { try { return JSON.parse(localStorage.getItem('bahn-varianten')) || []; } catch { return []; } }
function writeVariants(list) { try { localStorage.setItem('bahn-varianten', JSON.stringify(list)); return true; } catch { return false; } }
function thumb(world, pad = 1) { // kleines Bild der Bahn, damit man sie ohne Lesen wiederfindet
  const c = document.createElement('canvas'); c.width = 180; c.height = 140;
  const x = c.getContext('2d');
  const wat = world.water || [], way = world.roads || [];
  const xs = [...way.map(w => w[0]), ...wat.map(w => w[0]), ...world.tracks.map(t => t[0]), ...world.things.map(o => o.x)];
  const ys = [...way.map(w => w[1]), ...wat.map(w => w[1]), ...world.tracks.map(t => t[1]), ...world.things.map(o => o.y)];
  const cols = Math.max(9, Math.max(...xs) - Math.min(...xs) + pad), rows = Math.max(7, Math.max(...ys) - Math.min(...ys) + pad);
  const u = Math.min(180 / cols, 140 / rows);
  const mx = (Math.max(...xs) + Math.min(...xs) + 1) / 2, my = (Math.max(...ys) + Math.min(...ys) + 1) / 2;
  const mid = n => (n - mx) * u + u / 2 + 90, midY = n => (n - my) * u + u / 2 + 70;
  x.fillStyle = '#99d96c'; x.fillRect(0, 0, 180, 140);
  x.fillStyle = '#3fa9e8';
  for (const [cx, cy] of wat) x.fillRect(mid(cx) - u / 2, midY(cy) - u / 2, u + .5, u + .5);
  x.fillStyle = '#6b7078';
  for (const [cx, cy] of world.roads || []) x.fillRect(mid(cx) - u / 2, midY(cy) - u / 2, u + .5, u + .5);
  x.strokeStyle = '#7a4a22'; x.lineWidth = 7; x.lineCap = 'round';
  for (const [cx, cy, links] of world.tracks) {
    for (const d of links.length ? links : [1, 3]) {
      x.beginPath(); x.moveTo(mid(cx), midY(cy)); x.lineTo(mid(cx) + DIRS[d][0] * u / 2, midY(cy) + DIRS[d][1] * u / 2); x.stroke();
    }
  }
  const icons = { dock: '🎣', balloon: '🎈', tree: '🌲', house: '🏡', station: '🚉', wagon: '🛖', animal: '🐮', person: '🧒', tunnel: '🚇', farm: '🚜', field: '🌽', cargo: ['⛏️', '🌲', '🛢️', '📦', '🏭'] };
  x.font = '16px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#000';
  for (const o of world.things) {
    const px = mid(o.x), py = midY(o.y);
    if (icons[o.type]) x.fillText(o.type === 'cargo' ? icons.cargo[o.variant] : icons[o.type], px, py);
    else { x.fillStyle = '#a9713d'; for (const k of [-.3, 0, .3]) x.fillRect(px + k * u - 1, py - u * .25, 2.5, u * .5); x.fillRect(px - u * .42, py - 1, u * .84, 2.5); x.fillStyle = '#000'; } // Zaun
  }
  return c;
}
function showSaved() {
  setRunning(false);
  const box = $('slots');
  box.replaceChildren();
  variants().reverse().forEach((v, i) => { // zuletzt benutzte zuerst
    const b = document.createElement('button'); b.setAttribute('aria-label', 'Bahn ' + (i + 1));
    b.append(thumb(v.world)); b.onclick = () => sponge ? askRemove(v) : openVariant(v);
    if (v.id === slot) b.classList.add('on');
    box.append(b);
  });
  $('sDel').classList.toggle('on', sponge);
  $('saved').classList.remove('hidden');
  shelfTrain(); playShelf(0);
}
function askRemove(v) { // Schwamm: erst fragen, mit Bild und Stimme
  doomed = v.id; sfx.pop();
  keepPicture(); $('askPic').replaceChildren(thumb(v.world)); $('ask').classList.remove('hidden');
  say('Möchtest du diese Bahn wirklich wegmachen? Der Schwamm macht sie weg. Das Kind mit der Lok behält sie.');
}
function adoptOld() { // frueher automatisch gespeicherte Eigenbau-Bahn einmalig uebernehmen
  const d = stored('empty'), list = variants();
  if (!d?.tracks || !(d.tracks.length || d.things.length || d.water?.length || d.roads?.length)) return;
  list.push({ id: 'v' + Date.now(), world: d });
  if (writeVariants(list)) try { localStorage.removeItem(store('empty')); } catch {}
}
function openVariant(v) {
  $('saved').classList.add('hidden'); $('start').classList.add('hidden'); $('top').classList.remove('hidden');
  slot = v.id; homeView(); load(v.world); laid = null; base = worldJson(); redrawAll(); resetRiders(); lastPlaced = null; selectTool('track'); snapCam = true;
  sfx.pop(); startDrive(); say('Deine Bahn! Drück den grünen Knopf!');
}
function removeVariant(id) {
  writeVariants(variants().filter(v => v.id !== id)); if (slot === id) slot = null;
  sfx.off(); showSaved();
  if (!variants().length) { $('saved').classList.add('hidden'); if (mode === 'start') drawMine(); }
}
const closeAsk = () => { $('ask').classList.add('hidden'); sponge = false; showSaved(); };
$('askYes').onclick = () => { const id = doomed; closeAsk(); removeVariant(id); say('Weg ist sie.'); };
$('askNo').onclick = () => { sfx.pop(); closeAsk(); say('Die Bahn bleibt.'); };
$('bLoad').onclick = () => { audio(); sfx.pop(); sponge = false; showSaved(); };
$('sClose').onclick = () => { sfx.pop(); sponge = false; $('saved').classList.add('hidden'); if (mode === 'start') drawMine(); };
$('sDel').onclick = () => { audio(); sfx.pop(); sponge = !sponge; showSaved(); if (sponge) say('Der Schwamm. Tippe auf die Bahn, die weg soll.'); };

/* ---------- Lokschuppen ---------- */
let shed = null, edit = 0;
function makeShed() { // eigene kleine 3D-Buehne nur fuer die Knopfbilder
  const r = new THREE.WebGLRenderer({ canvas: $('preview'), antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1.25, .1, 100);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x6a8f4a, 2.2));
  const l = new THREE.DirectionalLight(0xffffff, 1.5); l.position.set(5, 8, 3); sc.add(l);
  return { r, sc, cam, cache: new Map() };
}
function picture(type, color, side) {
  shed = shed || makeShed();
  const id = [type, color, !!side].join(), { r, sc, cam, cache } = shed;
  if (!cache.has(id)) {
    const car = makeCar(type, COLORS[color]);
    sc.add(car); r.setSize(120, 96, false);
    if (side) { cam.position.set(4.5, 1.5, 0); cam.lookAt(0, 1.5, 0); } else { cam.position.set(5.2, 3.2, 2.8); cam.lookAt(0, 1.25, 0); }
    r.render(sc, cam); sc.remove(car);
    cache.set(id, r.domElement.toDataURL());
  }
  const img = new Image(); img.src = cache.get(id); img.alt = '';
  return img;
}
/* ---------- Startbildschirm: kleine 3D-Modelle im Stil des Spiels ---------- */
function island(rx, rz) { // runde Wiese
  const g = new THREE.Group();
  cyl(g, 1, .5, 0x8fcf5a, 0, -.25, 0, 1, 40).scale.set(rx, 1, rz);
  cyl(g, .97, .35, 0xa9743f, 0, -.65, 0, .9, 40).scale.set(rx, 1, rz);
  return g;
}
function miniTrack(g, pts, closed) { // Schwellen und Schienen entlang einer Kurve
  const c = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), closed, 'centripetal');
  const n = Math.ceil(c.getLength() / .55);
  for (let i = 0; i < n; i++) {
    const p = c.getPointAt((i + .5) / n), t = c.getTangentAt((i + .5) / n), part = new THREE.Group();
    part.position.copy(p); part.rotation.y = Math.atan2(t.x, t.z);
    box(part, 1.7, .12, .3, 0x9a6a3c, 0, .08, 0);
    for (const x of [-.55, .55]) box(part, .14, .14, c.getLength() / n + .08, 0x5c6470, x, .2, 0);
    g.add(part);
  }
  return c;
}
function onTrack(g, c, u, car) {
  const p = c.getPointAt(u), t = c.getTangentAt(u);
  car.position.set(p.x, .1, p.z); car.rotation.y = Math.atan2(t.x, t.z); g.add(car);
}
function deco(g, type, v, x, z, s = 1) { const m = BUILD[type](v); m.position.set(x, 0, z); m.scale.multiplyScalar(s); g.add(m); }
function snap(model, w, h, pos, look) {
  shed = shed || makeShed();
  const { r, sc, cam } = shed, ratio = cam.aspect;
  sc.add(model); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  cam.position.set(...pos); cam.lookAt(...look); r.render(sc, cam); sc.remove(model);
  cam.aspect = ratio; cam.updateProjectionMatrix();
  const img = new Image(); img.src = r.domElement.toDataURL(); img.alt = ''; return img;
}
function startPictures() {
  const ring = (rx, rz, k) => Array.from({ length: 24 }, (_, i) => { // k=1 Oval, klein = eckiger
    const a = i / 24 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    return [Math.sign(c) * Math.abs(c) ** k * rx, Math.sign(s) * Math.abs(s) ** k * rz];
  });
  for (const b of $('cards').children) {
    const g = island(6.6, 5.4);
    if (b.dataset.preset === 'oval') {
      onTrack(g, miniTrack(g, ring(5.4, 2.3, .22), true), .2, makeCar('dampf', COLORS[0]));
      deco(g, 'tree', 0, 0, -.2, 1.1);
    } else { // selber bauen: lose Gleisstuecke und ein Hammer
      miniTrack(g, [[-4.6, -1.8], [-1.2, -2.6]], false);
      miniTrack(g, [[1.2, -2.2], [3.6, -.8], [4.2, 1.8]], false);
      miniTrack(g, [[-3.6, 2.6], [-.4, 2.4]], false);
      const h = new THREE.Group();
      box(h, .6, 4, .6, 0xc98b4b, 0, 0, 0); box(h, 2.4, 1.1, 1.1, 0x8d96a3, 0, 2.2, 0); box(h, .5, 1.3, 1.3, 0x5c6470, 1.4, 2.2, 0);
      h.position.set(0, 2.2, .3); h.rotation.z = -.7; g.add(h);
    }
    b.replaceChildren(snap(g, 330, 280, [0, 17, 17], [0, .2, .3]));
  }
}
/* Startbildschirm: ein kleiner Film. Der Zug faehrt in den Bahnhof, Leute steigen aus und ein, er faehrt weiter. */
const stage = new THREE.Scene(), stageCam = new THREE.PerspectiveCamera(45, 1, .1, 300);
const show = { t: 0, round: 0, smoke: [], clouds: [], folk: [], train: new THREE.Group(), puff: 0, lamp: new THREE.DirectionalLight(0xfff2d6, 2.1) };
function buildStage() {
  stage.background = new THREE.Color(0x9fd8ff);
  stage.fog = new THREE.Fog(0x9fd8ff, 45, 110);
  stage.add(new THREE.HemisphereLight(0xffffff, 0x6a8f4a, 1.45));
  const lamp = show.lamp; lamp.position.set(13, 17, 9); lamp.castShadow = true; stage.add(lamp); // Sonne von rechts: Schatten fallen sichtbar nach links
  lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.radius = 3; lamp.shadow.normalBias = .05;
  Object.assign(lamp.shadow.camera, { left: -19, right: 19, top: 15, bottom: -15, near: 1, far: 60 });
  const land = new THREE.Group(), far = new THREE.Group(); stage.add(land, far);
  box(land, 200, 1, 100, 0x8fcf5a, 0, -.5, -30);
  for (const [x, z, r, h, c] of [[-13, -30, 11, 7, 0x7fc255], [6, -38, 15, 10, 0x74b84e], [22, -28, 10, 6, 0x86c85a], [-30, -40, 14, 9, 0x6fb04a]]) ball(far, 1, c, x, 0, z).scale.set(r, h, r * .6);
  bake(far, false); // ferne Huegel ohne Schatten, das spart Rechenzeit
  miniTrack(land, [[-34, 0], [0, 0], [34, 0]], false);
  box(land, 8, .3, 1.7, 0xbfc5cc, -.3, .15, 2); // Bahnsteig vorne, damit man alle sieht
  box(land, 8, .08, .2, 0xffd93b, -.3, .32, 1.25);
  deco(land, 'house', 0, -1.5, -5.2, 1.1); deco(land, 'house', 1, 7.5, -10, 1.1); deco(land, 'house', 2, -9, -12, 1.1);
  for (const [v, x, z, s] of [[0, -5.6, -3.4, 1.2], [1, 4.6, -4.2, 1.2], [2, 6.6, -2.6, 1], [0, -8, -6, 1.4], [0, 2, -12, 1.5], [1, -4, -16, 1.6], [2, 11, -15, 1.6], [0, 13, -5, 1.3], [1, -13, -4, 1.3], [1, -6, 4.6, .8], [0, 6, 5, .9]]) deco(land, 'tree', v, x, z, s);
  flowers(land);
  bake(land);
  deco(stage, 'animal', 0, -3, 6.4, .6); deco(stage, 'animal', 1, 2.8, 7.4, .6);
  for (let i = 0; i < 4; i++) {
    const c = new THREE.Group();
    for (const [x, y, s] of [[-1.3, 0, 1], [0, .45, 1.45], [1.4, 0, 1.1]]) ball(c, s, 0xffffff, x, y, 0).castShadow = false;
    c.position.set(-18 + i * 11, 11 + (i % 2) * 3.5, -22 - (i % 3) * 3); stage.add(c); show.clouds.push(c);
  }
  stage.add(show.train);
  for (let i = 0; i < 4; i++) { const p = anyPerson(1.05); p.visible = false; stage.add(p); show.folk.push(p); }
  dressTrain();
}
// Blumen in lockeren Grueppchen, dazwischen leere Wiese; fester Startwert, damit die Wiese immer gleich aussieht
function flowers(land) {
  let seed = 29; const rnd = (a, b) => { seed = seed * 16807 % 2147483647; return a + seed / 2147483647 * (b - a); };
  const taken = [[-3, 6.4, 1.3], [2.8, 7.4, 1.3], [-6, 4.6, .6], [6, 5, .6], [0, 10.9, 2.5]]; // Kuh, Schaf, Baeume, Platz fuer Impressum: x, z, Abstand
  const free = (x, z) => z > 1.6 && z < 12 && !(Math.abs(x + .3) < 4.4 && z < 3.3) && taken.every(([a, b, d]) => Math.hypot(x - a, z - b) > d);
  for (let i = 0; i < 36; i++) { // je ein Grueppchen pro Feld (9 x 4), darin frei verschoben: weder Reihen noch grosse Loecher
    const cx = -12.6 + (i % 9 + rnd(0, 1)) * 2.8, cz = 1.6 + (Math.floor(i / 9) + rnd(0, 1)) * 2.5;
    for (let n = Math.floor(rnd(1, 3.6)); n > 0; n--) {
      const x = cx + rnd(-.9, .9), z = cz + rnd(-.7, .7), color = [0xffffff, 0xffd93b, 0xff8fb0][Math.floor(rnd(0, 3))];
      if (!free(x, z)) continue;
      taken.push([x, z, .5]);
      const g = new THREE.Group(), head = new THREE.Group(), h = rnd(.34, .5), turn = rnd(-.5, .5);
      cyl(g, .028, h, 0x3f8a2c, 0, h / 2, 0, .028, 5);
      for (const side of [-1, 1]) { // zwei gruene Blaetter am Stiel
        const leaf = new THREE.Group(); leaf.position.y = h * (side < 0 ? .2 : .36); leaf.rotation.set(.5, turn, side * .55);
        cyl(leaf, .1, .03, 0x3f9a34, side * .15, 0, 0, .1, 8).scale.set(1.6, 1, .75); g.add(leaf);
      }
      for (let k = 0; k < 5; k++) { // fuenf laengliche Bluetenblaetter mit Luecken dazwischen
        const petal = new THREE.Group(); petal.rotation.y = k * Math.PI * .4;
        cyl(petal, .075, .04, color, 0, 0, .135, .075, 10).scale.set(1, 1, 1.4); head.add(petal);
      }
      cyl(head, .07, .07, color === 0xffd93b ? 0xf08a24 : 0xffc928, 0, .02, 0, .06, 10);
      head.position.y = h; head.rotation.set(rnd(.6, 1), rnd(-.3, .3), rnd(-.25, .25)); g.add(head); // Bluete schaut zur Kamera
      g.position.set(x, 0, z); g.scale.setScalar(rnd(.95, 1.3)); land.add(g);
    }
  }
}
function dressTrain() { // jede Runde kommt ein anderer Zug
  const [loco, color, wagons] = [['dampf', 0, ['offen', 'holz']], ['diesel', 1, ['offen', 'gueter']], ['dampf', 2, ['offen', 'tank']], ['elok', 3, ['offen', 'container']]][show.round % 4];
  show.train.clear();
  [loco, ...wagons].forEach((type, i) => { const car = makeCar(type, COLORS[color]); car.position.set(2.2 - i * 2.75, .12, 0); car.rotation.y = Math.PI / 2; show.train.add(car); });
  show.seats = [0, 2].map(row => { const p = anyPerson(SEATED, true); p.position.set(0, SEAT_Y, SEAT_Z[row]); p.visible = false; show.train.children[1].add(p); return p; });
  show.steam = loco === 'dampf';
}
const ease = u => u * u * (3 - 2 * u), clamp01 = u => Math.max(0, Math.min(1, u));
function playStage(dt) {
  show.t += dt;
  const t = show.t, IN = 4, OUT = 9, END = 13;
  if (t > END) { show.t = 0; show.round++; dressTrain(); return; }
  show.train.position.x = t < IN ? -20 * (1 - t / IN) ** 2 : t < OUT ? 0 : 22 * ((t - OUT) / (END - OUT)) ** 2;
  // zwei steigen aus, zwei steigen ein; der Personenwagen steht bei x = -0,55
  show.folk.forEach((p, i) => {
    const leaving = i < 2, who = (show.round + i) % 3;
    const u = clamp01((t - (leaving ? IN + .3 : IN + 2) - (i % 2) * .7) / 1.5), e = ease(u);
    const car = new THREE.Vector3(-.55 + SEAT_Z[i % 2 * 2], .12 + SEAT_Y, 0);
    const home = leaving ? new THREE.Vector3(-3.3 + (i % 2) * 6, .34, 2.3) : new THREE.Vector3(-2 + (i % 2) * 3, .34, 2.1);
    const from = leaving ? car : home, to = leaving ? home : car;
    dress(p, who);
    p.position.lerpVectors(from, to, e);
    const walking = u > 0 && u < 1;
    p.position.y += walking ? Math.abs(Math.sin(t * 9)) * .1 : 0;
    // Jeder winkt einmal mit einem Arm, ohne zu huepfen: Wartende dem ankommenden Zug, Ausgestiegene dem abfahrenden
    const w = t - (leaving ? OUT - .3 : 1.6) - (i % 2) * .6, lift = ease(clamp01(w / .6)) * ease(clamp01((3 - w) / .7)), hand = i % 2 ? 1 : -1;
    p.rotation.z = walking ? Math.sin(t * 9) * .06 : -hand * lift * .04;
    p.traverse(o => { if (o.name === 'arm') { const s = o.userData.side; o.rotation.z = s * (.3 + (s === hand ? lift * (2.15 + Math.sin(w * 7) * .28) : 0)); } });
    p.visible = leaving ? u > 0 : u < 1;
    p.scale.setScalar(THREE.MathUtils.lerp(1.05, SEATED, leaving ? 1 - e : e));
    if (leaving ? u <= 0 : u >= 1) dress(show.seats[i % 2], who); else if (leaving) show.seats[i % 2].visible = false; // im Wagen sitzt dieselbe Figur
  });
  show.clouds.forEach((c, i) => { c.position.x += dt * (.5 + i * .12); if (c.position.x > 26) c.position.x = -26; });
  show.puff -= dt;
  if (show.steam && show.puff <= 0) {
    show.puff = t > IN && t < OUT ? .7 : .25;
    const m = ball(stage, .28, 0xffffff, show.train.position.x + 2.85, 2.9, 0); m.castShadow = false; show.smoke.push({ m, life: 1.8 });
  }
  for (let i = show.smoke.length - 1; i >= 0; i--) {
    const p = show.smoke[i]; p.life -= dt; p.m.position.y += dt * 1.5; p.m.position.x -= dt * .5; p.m.scale.setScalar(Math.max(.1, Math.min(2.4 - p.life, p.life * 2.4)));
    if (p.life <= 0) { stage.remove(p.m); show.smoke.splice(i, 1); }
  }
}
function frameStage() { // Gleis immer im unteren Viertel, Zug ganz im Bild
  const a = innerWidth / innerHeight, half = Math.max(Math.tan(22.5 * Math.PI / 180), 6 / (23 * a));
  stageCam.aspect = a; stageCam.fov = 2 * Math.atan(half) * 180 / Math.PI;
  stageCam.position.set(0, 7, 22); stageCam.lookAt(0, a > 1 ? 4.5 : 6, 0); stageCam.updateProjectionMatrix();
}

/* Gespeicherte Bahnen: hinter den Karten eine Wiese wie im Spiel; ein Kind schiebt den eigenen Zug, eins winkt */
const shelf = new THREE.Scene(), shelfCam = new THREE.PerspectiveCamera(45, 1, .1, 200);
let nook = null;
const savedOpen = () => !$('saved').classList.contains('hidden');
const armsForward = (p, x, z = 0) => p.traverse(o => { if (o.name === 'arm') o.rotation.set(x, 0, o.userData.side * z); });
function buildShelf() {
  shelf.background = new THREE.Color(0x9fd8ff);
  shelf.fog = new THREE.Fog(0x9fd8ff, 40, 90);
  shelf.add(new THREE.HemisphereLight(0xffffff, 0x6a8f4a, 1.5));
  const lamp = new THREE.DirectionalLight(0xfff2d6, 1.9); lamp.position.set(9, 16, 10); lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024); Object.assign(lamp.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14 }); shelf.add(lamp);
  const land = new THREE.Group(); shelf.add(land);
  box(land, 120, 1, 60, 0x8fcf5a, 0, -.5, -14);
  for (const [x, z, r, h, c] of [[-12, -34, 11, 6, 0x7fc255], [7, -40, 15, 9, 0x74b84e], [22, -32, 10, 5, 0x86c85a]]) ball(land, 1, c, x, 0, z).scale.set(r, h, r * .6);
  miniTrack(land, [[-30, .9], [0, .9], [30, .9]], false);
  deco(land, 'house', 0, -4.6, -9, 1); deco(land, 'house', 1, 3.6, -13, 1);
  for (const [v, x, z, s] of [[0, -3.6, -3.6, 1], [1, 4.2, -4.4, .95], [2, .4, -8, 1], [0, 7, -10, 1.1], [1, -8, -12, 1.2]]) deco(land, 'tree', v, x, z, s);
  for (let i = 0; i < 90; i++) { const x = (Math.sin(i * 12.9) * 437.5 % 1) * 8, z = (Math.sin(i * 78.2) * 913.7 % 1) * 6.5 + 1; if (Math.abs(z - .9) > 1.3) ball(land, .1, [0xffffff, 0xffd93b, 0xff8fb0][i % 3], x, .07, z); }
  deco(shelf, 'animal', 0, 2.9, 4.2, .6);
  const clouds = [[-4, 8.4, -14], [5, 7, -18]].map(([x, y, z]) => {
    const c = new THREE.Group(); for (const [dx, dy, s] of [[-1, 0, .75], [0, .35, 1.1], [1.05, 0, .8]]) ball(c, s, 0xffffff, dx, dy, 0).castShadow = false;
    c.position.set(x, y, z); shelf.add(c); return c;
  });
  const boy = person(0x2f7fe0); boy.scale.setScalar(1.3); boy.rotation.y = -Math.PI / 2; armsForward(boy, -1.45);
  const girl = person(0x35a852); girl.scale.setScalar(1.25); girl.rotation.y = .25;
  shelf.add(boy, girl);
  nook = { t: 0, boy, girl, clouds, train: null, smoke: [], puff: 0 };
}
function shelfTrain() { // der Zug, mit dem gerade gespielt wird
  if (!nook) buildShelf();
  if (nook.train) { shelf.remove(nook.train); nook.train.children.forEach(drop); }
  const car = makeCar(zug.loco, COLORS[zug.color]); car.rotation.y = -Math.PI / 2; // Originalgroesse, damit die Raeder genau auf den Schienen stehen
  const hull = new THREE.Box3().setFromObject(car), t = new THREE.Group(); t.add(car); shelf.add(t);
  nook.train = t; nook.hull = hull;
}
function playShelf(dt) {
  if (!nook?.train) shelfTrain();
  const n = nook, t = (n.t += dt), x = -.4 + Math.sin(t * 1.1) * .55; // hin und her
  n.train.position.set(x, .1, .9);
  const back = x + n.hull.max.x;
  n.boy.position.set(back + .62, -.3, .9); // kniet hinter dem Zug, beide Haende an der Lok
  n.girl.position.set(-1.55, Math.abs(Math.sin(t * 4)) * .3, 3.1); raiseArms(n.girl, true, t);
  n.clouds.forEach((c, i) => { c.position.x += dt * (.25 + i * .1); if (c.position.x > 12) c.position.x = -12; });
  if ((n.puff -= dt) <= 0 && zug.loco === 'dampf') {
    n.puff = .55; const m = ball(shelf, .16, 0xffffff, x + n.hull.min.x + .55, n.hull.max.y + .3, .9); m.castShadow = false; n.smoke.push({ m, life: 1.6 });
  }
  for (let i = n.smoke.length - 1; i >= 0; i--) {
    const p = n.smoke[i]; p.life -= dt; p.m.position.y += dt * .9; p.m.scale.setScalar(Math.max(.1, Math.min(2.2 - p.life, p.life * 2)));
    if (p.life <= 0) { shelf.remove(p.m); n.smoke.splice(i, 1); }
  }
  const a = innerWidth / innerHeight;
  shelfCam.aspect = a; shelfCam.fov = 2 * Math.atan(Math.max(3.7 / (22 * a), 4.1 / 22)) * 180 / Math.PI;
  const up = a > 1 ? -.9 : 1.2; shelfCam.position.set(5, 8.5 + up, 21); shelfCam.lookAt(0, 2.6 + up, 0); shelfCam.updateProjectionMatrix();
}
function keepPicture() { // der Behalten-Knopf: ein Kind drueckt die Lok an sich
  shed = shed || makeShed();
  const { r, sc, cam } = shed, kid = person(0x35a852), loco = makeCar(zug.loco, COLORS[zug.color]);
  loco.scale.setScalar(.3); loco.rotation.y = -Math.PI / 2 + .35; loco.position.set(0, .55, .55); armsForward(kid, -1.15, -.1); kid.add(loco);
  sc.add(kid); r.setSize(120, 108, false); cam.position.set(0, 1.55, 3.4); cam.lookAt(0, 1.08, 0);
  r.render(sc, cam); sc.remove(kid); drop(loco);
  const img = new Image(); img.src = r.domElement.toDataURL(); img.alt = ''; img.width = 100; img.height = 90;
  $('askNo').replaceChildren(img);
}

function toolPicture(type) { // Knopfbild = das echte Teil, wie es auf der Wiese steht
  shed = shed || makeShed();
  const { r, sc, cam } = shed, model = BUILD[type](-1);
  if (type === 'cargo') model.scale.setScalar(.72); // fuellt ein ganzes Feld
  sc.add(model); r.setSize(120, 100, false); cam.position.set(2.6, 2.8, 5.7); cam.lookAt(0, 1.2, 0);
  r.render(sc, cam); sc.remove(model);
  const img = new Image(); img.src = r.domElement.toDataURL(); img.alt = '';
  document.querySelector(`#build button[data-tool=${type}]`).replaceChildren(img);
}
function choice(row, content, label, on, fn) {
  const b = document.createElement('button'); b.setAttribute('aria-label', label); b.append(content);
  if (on) b.classList.add('on');
  b.onclick = fn; $(row).append(b); return b;
}
function change(text) {
  sfx.pop(); say(text); saveFleet(); drawShed();
}
function drawShed() {
  const z = fleet.trains[edit];
  ['sTabs', 'sTrain', 'sLocos', 'sColors', 'sWagons'].forEach(i => $(i).replaceChildren());
  // welcher Zug?
  fleet.trains.forEach((t, i) => choice('sTabs', picture(t.loco, t.color), `Zug ${i + 1}`, i === edit, () => { edit = i; sfx.pop(); say(`Zug ${i + 1}.`); drawShed(); }));
  if (fleet.trains.length < MAX_TRAINS) choice('sTabs', '➕', 'Noch ein Zug mit eigenem Abstellgleis', false, () => {
    edit = fleet.trains.push({ loco: 'elok', color: fleet.trains.length, wagons: ['offen'], load: [0] }) - 1;
    drawDepot(); change('Ein neuer Zug und ein neues Abstellgleis!');
  });
  // dein Zug: einen Wagen antippen haengt genau diesen ab
  choice('sTrain', picture(z.loco, z.color, true), LOCOS[z.loco], false, () => { sfx.horn(); say(LOCOS[z.loco] + '!'); });
  z.wagons.forEach((t, i) => choice('sTrain', picture(t, z.color, true), `${WAGONS[t]} an Stelle ${i + 1} abhängen`, false, () => {
    z.wagons.splice(i, 1); z.load.splice(i, 1); change(`${WAGONS[t]} ist weg.`);
  }).classList.add('wagon'));
  // Bauteile
  Object.entries(LOCOS).forEach(([t, name]) => choice('sLocos', picture(t, z.color), name, z.loco === t, () => { z.loco = t; change(name + '!'); }));
  COLORS.forEach((c, i) => choice('sColors', '', COLOR_NAMES[i], z.color === i, () => { z.color = i; change(COLOR_NAMES[i] + '!'); })
    .style.background = '#' + c.toString(16).padStart(6, '0'));
  Object.entries(WAGONS).forEach(([t, name]) => choice('sWagons', picture(t, z.color), name + ' anhängen', false, () => {
    if (z.wagons.length >= MAX_WAGONS) { sfx.no(); say('Der Zug ist voll. Nimm erst einen Wagen weg.'); return; }
    z.wagons.push(t); z.load.push(0); change(`${name}. ${['Ein', 'Zwei', 'Drei', 'Vier'][z.wagons.length - 1]} Wagen!`);
  }));
}
function openShed() {
  audio(); sfx.pop(); setRunning(false); $('hand').classList.add('hidden');
  edit = fleet.active; $('shed').classList.remove('hidden');
  drawShed(); say('Der Lokschuppen! Bau dir deinen Zug.');
}
function closeShed() {
  sfx.pop(); $('shed').classList.add('hidden'); saveFleet();
  if (mode === 'drive' && edit !== fleet.active) { drawDepot(); return switchTrain(edit); }
  fleet.active = edit; zug = fleet.trains[edit]; saveFleet();
  buildTrain(); resetRiders(); drawDepot();
  if (mode === 'drive' && placeTrain()) { snapCam = true; setRunning(true); drawFleetBar(); }
}
$('bShed').onclick = openShed;
$('sOk').onclick = closeShed;

/* ---------- Drehscheibe mit Abstellgleisen: fester Platz unten an der Wiese ---------- */
const DX = 16, TY = ROWS + 1; // Spalte und Zeile der Drehscheiben-Mitte
const TX = wx(DX), TZ = wz(TY), PARK = 7.2; // Standplatz der Lok, vom Mittelpunkt aus
const ANGLES = [-54, -18, 18, 54].map(THREE.MathUtils.degToRad);
const isGate = c => c.x === DX && c.y === ROWS - 1;
const depot = new THREE.Group(), feeder = new THREE.Group(), disc = new THREE.Group(); scene.add(depot, feeder);
let shunt = null;
function rails(group, from, to) {
  for (let z = from + .3; z < to; z += .6) box(group, 1.7, .1, .3, 0x9a6a3c, 0, .09, z);
  for (const dx of [-.55, .55]) box(group, .14, .14, to - from, 0x5c6470, dx, .2, (from + to) / 2);
}
function standing(t) { // stehender Zug, Lok zeigt zur Drehscheibe
  const g = new THREE.Group();
  [t.loco, ...t.wagons].forEach((type, i) => { const c = makeCar(type, COLORS[t.color], !i || !!t.load[i - 1]); c.position.z = PARK + i * GAP; c.rotation.y = Math.PI; g.add(c); });
  return g;
}
function drawDepot(moving = fleet.active) {
  drop(depot); drop(disc); depot.clear(); disc.clear(); linksDirty = true;
  const round = (r, h, color, y) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 40), new THREE.MeshLambertMaterial({ color })); m.position.set(TX, y, TZ); m.receiveShadow = true; depot.add(m); };
  round(6.7, .04, 0x6b5b4a, .02); round(6.2, .05, 0xb8b2a7, .04);
  disc.position.set(TX, .02, TZ); rails(disc, -6, 6);
  for (const x of [-1.2, 1.2]) box(disc, .25, .5, 12, 0xe8443a, x, .3, 0);
  bake(disc);
  depot.add(disc);
  ANGLES.forEach((a, i) => {
    const lane = new THREE.Group(); lane.position.set(TX, 0, TZ); lane.rotation.y = a; depot.add(lane);
    rails(lane, 6.4, 17.4);
    box(lane, 1.7, .7, .35, 0xe8443a, 0, .45, 17.5);
    bake(lane);
    const t = fleet.trains[i];
    if (t && i !== moving) lane.add(standing(t));
  });
}
// Kuerzester Weg ueber freie Felder von jedem Abstellgleis zur Strecke
// Einmal verlegt, bleibt das Anschlussgleis liegen, solange es noch passt; Strassen bekommen nur eine Schranke
let laid = null; // { cells, join: Feld, from }
function stillFits(goal) {
  const t = laid && tracks.get(laid.join);
  if (!t || roads.has(laid.join) || !goal.includes(t)) return false;
  return laid.cells.every((c, i) => {
    const k = key(c.x, c.y);
    if (tracks.has(k) || things.has(k)) return false;
    return !roads.has(k) || (c.in === opp(c.out) && !water.has(k) && underRoad(k, c.out) && !(i && roads.has(key(laid.cells[i - 1].x, laid.cells[i - 1].y))));
  });
}
// Das Abstellgleis vor einem Bauernhof (Osterei) bleibt frei: dort dockt das Anschlussgleis nicht an
function eggSpurs() {
  const spur = new Set();
  for (const t of tracks.values()) {
    if (t.sw || t.cross !== undefined || t.links.size !== 1) continue;
    const back = [...t.links][0], d = opp(back);
    if (things.get(key(t.x + DIRS[d][0], t.y + DIRS[d][1]))?.type !== 'farm') continue;
    if (stubEnd(t, back)) { spur.add(key(t.x, t.y)); continue; } // Strecke ohne Weiche: nur das Ende selbst bleibt frei
    let c = t, i = d;
    for (let n = 0; c && !c.sw && n < 300; n++) {
      spur.add(key(c.x, c.y));
      const o = c.cross !== undefined ? opp(i) : [...c.links].find(x => x !== i);
      if (o === undefined) break;
      i = opp(o); c = nb(c, o);
    }
  }
  return spur;
}
function feederRoute() {
  if (level) return null; // in der Kampagne gibt es keine Drehscheibe
  const spur = eggSpurs(), goal = longest().filter(t => !spur.has(key(t.x, t.y)));
  if (stillFits(goal)) return { cells: laid.cells, join: tracks.get(laid.join), from: laid.from };
  const route = findRoute(goal);
  if (route) laid = { cells: route.cells, join: key(route.join.x, route.join.y), from: route.from };
  return route;
}
function findRoute(goal) {
  const old = new Set((laid?.cells || []).map(c => key(c.x, c.y))), // neu verlegen: moeglichst auf dem alten Weg
   dist = new Map(), next = new Map(), todo = [];
  goal.filter(t => !roads.has(key(t.x, t.y))).forEach(t => { dist.set(key(t.x, t.y), 0); todo.push(t); });
  while (todo.length) {
    todo.sort((a, b) => dist.get(key(a.x, a.y)) - dist.get(key(b.x, b.y)));
    const c = todo.shift(), here = key(c.x, c.y);
    DIRS.forEach(([dx, dy], d) => {
      const x = c.x + dx, y = c.y + dy, k = key(x, y);
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS || tracks.has(k) || things.has(k)) return;
      if (roads.has(k)) { // ueber die Strasse nur gerade und quer: gleich bis auf die andere Seite
        const x2 = x + dx, y2 = y + dy, k2 = key(x2, y2), far = dist.get(here) + (old.has(k2) ? 1 : 2);
        if (water.has(k) || !underRoad(k, d) || x2 < 0 || y2 < 0 || x2 >= COLS || y2 >= ROWS || tracks.has(k2) || things.has(k2) || roads.has(k2)) return;
        if (far < (dist.get(k2) ?? 1e9)) { dist.set(k2, far); next.set(k2, opp(d)); todo.push({ x: x2, y: y2 }); }
        return;
      }
      const cost = dist.get(here) + (water.has(k) ? 6 : 1) * (old.has(k) ? .5 : 1);
      if (cost < (dist.get(k) ?? 1e9)) { dist.set(k, cost); next.set(k, opp(d)); todo.push({ x, y }); }
    });
  }
  let x = DX, y = ROWS - 1, from = 2; // von der Drehscheibe her von Sueden
  const cells = [];
  if (!dist.has(key(x, y))) return null;
  for (let guard = 0; guard < 80 && !tracks.has(key(x, y)); guard++) {
    const d = roads.has(key(x, y)) ? opp(from) : next.get(key(x, y)); // auf der Strasse geradeaus
    cells.push(mkSeg({ x, y }, from, d));
    x += DIRS[d][0]; y += DIRS[d][1]; from = opp(d);
  }
  const t = tracks.get(key(x, y));
  return t ? { cells, join: t, from } : null;
}
let depotT = null, feederCross = new Map(); // feederCross: Strassenfelder, die das Anschlussgleis kreuzt
function stubEnd(t, d) { // endet dieser Weg ohne Weiche an einem Prellbock?
  let c = nb(t, d), i = opp(d);
  for (let n = 0; c && n < 300; n++) {
    if (c.sw || c === t) return false;
    const o = c.cross !== undefined ? opp(i) : [...c.links].find(x => x !== i);
    if (o === undefined) return true;
    i = opp(o); c = nb(c, o);
  }
  return true;
}
function findDepotSwitch(route) {
  const join = route?.join;
  if (!join || join.sw) return null;
  for (let d of join.links) {
    if (![...join.links].every(o => o === d || stubEnd(join, o))) continue;
    let c = nb(join, d), i = opp(d);
    for (let n = 0; c && c !== join && n < 300; n++) {
      if (c.sw) return c.links.size === 3 ? { t: c, side: i } : null;
      const o = c.cross !== undefined ? opp(i) : [...c.links].find(x => x !== i);
      if (o === undefined) break;
      i = opp(o); c = nb(c, o);
    }
  }
  return null;
}
function markDepotSwitch(route) {
  const found = findDepotSwitch(route), old = depotT;
  if (old && old !== found?.t) delete old.depot;
  depotT = found?.t || null;
  if (found) found.t.depot = found.side;
  for (const t of [old, depotT]) if (t && tracks.get(key(t.x, t.y)) === t) redraw(key(t.x, t.y));
}
const mainSides = t => [...t.links].filter(d => d !== t.depot); // die beiden Seiten der Hauptstrecke
const isMouth = t => !!t && !t.sw && t.links.size === 2 && feederAt?.k === key(t.x, t.y) && !depotT;
function turnMouth(t) {
  t.flip = !t.flip; linksDirty = true; tone(500, .08, 'square', .12); tone(750, .1, 'square', .12, .1);
  say('Vom Lokwechsel fährt der Zug jetzt andersherum.'); save();
}
const isDepot = t => t?.sw && t.depot !== undefined && t.links.size === 3;
function drawFeeder() {
  drop(feeder); feeder.clear();
  const route = feederRoute(), before = feederAt?.k;
  feederAt = route ? { k: key(route.join.x, route.join.y), from: route.from } : null;
  if (before) redraw(before);
  if (feederAt) redraw(feederAt.k);
  markDepotSwitch(route);
  const over = new Map((route?.cells || []).filter(c => roads.has(key(c.x, c.y))).map(c => [key(c.x, c.y), c.in % 2 === 0])); // true: Autos fahren in x-Richtung
  const changed = [...over, ...feederCross].filter(([k, v]) => over.get(k) !== feederCross.get(k)).map(e => e[0]);
  feederCross = over; changed.forEach(redraw);
  linksDirty = false;
  if (route) {
    const t = route.join, sides = [...t.links].filter(d => d !== route.from), out = sides[t.flip ? sides.length - 1 : 0];
    for (const seg of [...route.cells, mkSeg(t, route.from, out ?? null)]) {
      const g = segMesh(seg); g.position.set(wx(seg.x), seg.x === t.x && seg.y === t.y ? .012 : 0, wz(seg.y)); bake(g); feeder.add(g);
    }
  }
}
// Fahrweg: Abstellgleis -> Anschluss -> Strecke bis zum Feld "head" (gleiche Fahrtrichtung)
function wayOut(head) {
  const route = feederRoute();
  if (!route) return null;
  const start = [0, 1, 2].map(n => mkSeg({ x: DX, y: TY + 1 - n }, 2, 0)).concat(route.cells);
  const exits = (t, from) => !t.sw ? [exitFor(t, from)] : isDepot(t) ? (from === t.depot ? mainSides(t).sort((a, b) => (b === t.sw.to) - (a === t.sw.to)) : [exitFor(t, from)]) : from === t.sw.stem ? branches(t.sw).filter(d => t.links.has(d)).sort((a, b) => (b === t.sw.to) - (a === t.sw.to)) : [exitFor(t, from)];
  const todo = [[route.join, route.from, []]], seen = new Set();
  let fallback = null;
  while (todo.length) {
    const [t, from, before] = todo.shift(), id = [t.x, t.y, from].join();
    if (seen.has(id)) continue;
    seen.add(id);
    // am Anschluss darf in beide Richtungen abgebogen werden
    const first = [...t.links].filter(d => d !== from); if (t.flip) first.reverse();
    for (const out of before.length || !t.links.size ? exits(t, from) : first) {
      const list = [...before, mkSeg(t, from, out)];
      fallback = fallback || start.concat(list);
      if (head && t.x === head.x && t.y === head.y && from === head.in) return { segs: start.concat(list), found: true };
      const n = out !== null && nb(t, out);
      if (n && n.links.has(opp(out))) todo.push([n, opp(out), list]);
    }
  }
  return fallback && { segs: fallback, found: false, join: start.length };
}
const lengthOf = list => list.reduce((a, p) => a + p.len, 0);
const halfTrain = () => GAP * (cars.length - 1) / 2;
function onTable(rho, angle) { // Zug steht gerade auf Drehscheibe bzw. Abstellgleis; rho = Abstand der Lok von der Mitte
  disc.rotation.y = 0;
  cars.forEach((c, i) => {
    const d = rho + i * GAP;
    c.visible = true; c.position.set(TX + Math.sin(angle) * d, 0, TZ + Math.cos(angle) * d);
    c.rotation.set(0, angle + Math.PI, 0);
  });
  train.visible = true;
}
const turn = (angle, rho) => { onTable(rho, angle); disc.rotation.y = angle; };
// Formsignal an der Ausfahrt der Drehscheibe: Fluegel quer und rot = warten, Fluegel hoch und gruen = fahren
const signal = new THREE.Group(), sigArm = new THREE.Group(), sigRed = new THREE.MeshBasicMaterial(), sigGreen = new THREE.MeshBasicMaterial();
{
  signal.position.set(TX + 2.6, 0, TZ - 7.2); scene.add(signal);
  for (let i = 0; i < 6; i++) box(signal, .28, .7, .28, i % 2 ? 0xffffff : 0x333a44, 0, .35 + i * .7, 0);
  box(signal, .9, .3, .9, 0x8d96a3, 0, .15, 0);
  sigArm.position.set(0, 4, .2); signal.add(sigArm);
  box(sigArm, 1.9, .34, .12, 0xe8443a, -.9, 0, 0); box(sigArm, .9, .12, .14, 0xffffff, -.95, 0, 0);
  const tip = cyl(sigArm, .4, .14, 0xe8443a, -1.95, 0, 0); tip.rotation.x = Math.PI / 2;
  box(signal, .55, 1.05, .4, 0x222831, 0, 3.05, .25);
  for (const [m, y] of [[sigRed, 3.33], [sigGreen, 2.83]]) { const l = new THREE.Mesh(new THREE.SphereGeometry(.2, 12, 8), m); l.position.set(0, y, .48); signal.add(l); }
}
function setSignal(free) {
  sigRed.color.set(free ? 0x551a1a : 0xff2d20); sigGreen.color.set(free ? 0x3dff6e : 0x174d26);
  sigArm.rotation.z = free ? -Math.PI / 4 : 0;
  $('sig').classList.toggle('free', free); $('sig').setAttribute('aria-label', free ? 'Signal grün' : 'Signal rot');
}
setSignal(true);
function signalGo() { if (!shunt || !shunt.ready) return; shunt.go = true; $('bSigGo').classList.add('hidden'); }
/* ---------- Heissluftballons und Voegel ---------- */
const BALLOON = [[0xe8443a, 0xffd93b], [0x2f7fe0, 0xffffff], [0x9b59d0, 0xff9fc0]], MAX_BALLOONS = 3, SKY = 5.2;
function balloonModel(v) {
  const g = new THREE.Group(), [a, b] = BALLOON[v % 3];
  for (let i = 0; i < 10; i++) { // bunte Bahnen
    const m = mesh(geo('gore', () => new THREE.SphereGeometry(1.7, 4, 16, 0, Math.PI / 5)), i % 2 ? a : b, 0, 3.7, 0, g);
    m.rotation.y = i * Math.PI / 5; m.scale.y = 1.15;
  }
  cyl(g, .45, .9, a, 0, 1.85, 0, 1.15);
  for (const x of [-.5, .5]) for (const z of [-.5, .5]) box(g, .07, 1.1, .07, 0x6b4226, x, 1.15, z);
  for (const [w, d, x, z] of [[1.25, .14, 0, .56], [1.25, .14, 0, -.56], [.14, 1.25, .56, 0], [.14, 1.25, -.56, 0]]) box(g, w, .65, d, 0xa9743f, x, .42, z);
  box(g, 1.2, .14, 1.2, 0x8a5a33, 0, .12, 0);
  bake(g);
  return g;
}
function makeBird(i) {
  const g = new THREE.Group(), c = [0xffd93b, 0x2f9fe0, 0xff6b4a][i % 3];
  ball(g, .24, c, 0, .24, 0).scale.set(1, .9, 1.2); ball(g, .17, c, 0, .48, .17);
  cyl(g, .07, .18, 0xff9a1f, 0, .46, .38, 0, 8).rotation.x = Math.PI / 2;
  for (const x of [-.09, .09]) ball(g, .035, 0x222222, x, .52, .3);
  box(g, .14, .06, .28, c, 0, .25, -.36);
  bake(g);
  const wings = [-1, 1].map(s => { const w = new THREE.Group(); w.position.set(s * .2, .3, 0); box(w, .38, .05, .24, c, s * .19, 0, 0); g.add(w); return w; });
  g.userData.wings = wings; g.scale.setScalar(1.15);
  return g;
}
const flyers = new Map(); // Schluessel = Landeplatz
const chirp = () => { for (let i = 0; i < 3; i++) tone(2100 + Math.random() * 500, .07, 'sine', .07, i * .11, 3200); };
const perch = [[-.42, .76, .56], [.42, .76, .56], [0, .76, -.56]]; // Sitzplaetze auf dem Korbrand
// Jeder Ballon macht seine eigene Runde: am Platz ausruhen, abheben, hierhin und dorthin (manchmal zur Lok), heimfliegen, landen
const APART = 4; // Mitte zu Mitte; ein Ballon ist 3,4 breit
let locoVisit = 6; // Pause, bis wieder ein Ballon bei der Lok vorbeischaut
function keepApart() { // nur Ballons in der Luft weichen aus, gelandete bleiben auf ihrem Platz
  const all = [...flyers.values()], free = f => f.phase === 'fly';
  for (let n = 0; n < 4; n++) all.forEach((a, i) => all.slice(i + 1).forEach(b => {
    let dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
    if (d >= APART || (!free(a) && !free(b))) return;
    if (d < .01) { dx = 1; dz = 0; d = 1; }
    const push = (APART - d) / d / (free(a) && free(b) ? 2 : 1);
    if (free(a)) { a.pos.x -= (dx - dz * .5) * push; a.pos.z -= (dz + dx * .5) * push; }
    if (free(b)) { b.pos.x += (dx - dz * .5) * push; b.pos.z += (dz + dx * .5) * push; }
  }));
}
function nextGoal(f, loco) {
  f.visit = false; f.hover = 0;
  if (f.stops-- <= 0) { f.to.copy(f.home); f.homing = true; return; }
  if (loco && locoVisit <= 0 && ![...flyers.values()].some(q => q.visit)) { f.visit = true; f.hover = 9; f.patience = 25; f.angle = Math.atan2(f.pos.z - loco.z, f.pos.x - loco.x); return; }
  // weit weg von der Lok, damit er nicht dauernd im Bild haengt
  const spots = [...tracks.values()].map(t => [wx(t.x), wz(t.y)]);
  for (let i = 0; i < 4; i++) spots.push([(Math.random() - .5) * COLS * CELL * .9, (Math.random() - .5) * ROWS * CELL * .9]);
  const score = ([x, z]) => (loco ? Math.min(20, Math.hypot(x - loco.x, z - loco.z)) : 0) + Math.random() * 14;
  const [x, z] = spots.map(q => [score(q), q]).sort((a, b) => b[0] - a[0])[0][1];
  f.to.set(x, 0, z);
}
function flyBalloon(f, dt, loco) {
  f.t -= dt;
  if (f.phase === 'rest') { // gelandet: die Voegel steigen aus und huepfen herum, dann wieder ein
    f.pos.copy(f.home);
    if (f.t <= 0) { f.phase = 'board'; f.t = 2.5; f.out = 0; f.ride = f.flights++ % 2 === 0; chirp(); } // jeder zweite Flug nimmt jemanden mit
  } else if (f.phase === 'board') {
    if (f.t <= 0) { f.phase = 'fly'; f.stops = 3 + Math.floor(Math.random() * 3); f.homing = false; nextGoal(f, loco); }
  } else {
    if (f.visit && loco) { // im Bogen um die Lok, nie stehen bleiben, auch wenn der Zug haelt
      f.angle += dt * .3;
      f.to.set(loco.x + Math.cos(f.angle) * 4.5, 0, loco.z + Math.sin(f.angle) * 4.5);
    }
    const dx = f.to.x - f.pos.x, dz = f.to.z - f.pos.z, far = Math.hypot(dx, dz), down = f.homing && far < .3;
    const step = Math.min(far, (f.visit ? 2.4 : 1.4) * dt);
    if (far > .01) { f.pos.x += dx / far * step; f.pos.z += dz / far * step; }
    f.pos.y = down ? Math.max(0, f.pos.y - 1.1 * dt) : f.pos.y + (SKY - f.pos.y) * (1 - Math.exp(-dt * .3));
    if (down && f.pos.y === 0) { f.phase = 'rest'; f.t = 7; if (f.ride) f.out = 4; }
    else if (f.visit) {
      f.patience -= dt; // holt er den Zug nicht ein, gibt er auf
      if (far < 2.5) f.hover -= dt;
      if (f.hover <= 0 || f.patience <= 0 || !loco) { locoVisit = 14; nextGoal(f, loco); }
    } else if (!f.homing && far < .6) nextGoal(f, loco);
  }
}
function showGuest(f, dt) { // einsteigen, mitfliegen, aussteigen und winken
  const p = f.guest, walking = f.phase === 'board', out = f.phase === 'rest' && f.out > 0;
  if (out) f.out -= dt;
  dress(p, f.g.visible && mode === 'drive' && (out || (f.ride && f.phase !== 'rest')) ? (f.flights + f.v) % 3 : undefined);
  if (!p.visible) return;
  const basket = f.g.position.clone(); basket.y += .15;
  const ground = new THREE.Vector3(f.home.x + 2.1, 0, f.home.z + .9);
  if (walking) { const u = clamp01((2.5 - f.t) / 2); p.position.lerpVectors(ground, basket, u); p.position.y += Math.sin(u * Math.PI) * 1.1; }
  else if (out) { const u = clamp01((4 - f.out) / 1.2); p.position.lerpVectors(basket, ground, u); p.position.y += Math.sin(u * Math.PI) * 1.1 + (u === 1 ? Math.abs(Math.sin(joy * 7)) * .3 : 0); }
  else p.position.copy(basket);
  raiseArms(p, !walking && (out || f.pos.y > 1), joy);
}
function flyStep(dt) {
  for (const [k, f] of flyers) if (things.get(k)?.type !== 'balloon') { scene.remove(f.g, f.guest, ...f.birds.map(b => b.g)); drop(f.g); flyers.delete(k); }
  for (const [k, o] of things) {
    if (o.type !== 'balloon' || flyers.has(k) || flyers.size >= MAX_BALLOONS) continue;
    const home = new THREE.Vector3(wx(o.x), 0, wz(o.y)), f = { g: balloonModel(o.variant), home, pos: home.clone(), to: home.clone(), v: o.variant, phase: 'rest', t: 1 + flyers.size * 6, flights: o.variant, out: 0, guest: anyPerson(.65) };
    f.guest.visible = false; scene.add(f.guest);
    f.birds = [0, 1, 2].map(i => ({ g: makeBird(i + o.variant), seat: i }));
    scene.add(f.g, ...f.birds.map(b => b.g)); flyers.set(k, f);
  }
  const loco = mode === 'drive' && train.visible && cars.length ? cars[0].position : null;
  locoVisit -= dt;
  let nr = 0;
  for (const [k, f] of flyers) {
    const o = things.get(k);
    if (f.v !== o.variant) { scene.remove(f.g); drop(f.g); f.g = balloonModel(f.v = o.variant); scene.add(f.g); }
    f.g.visible = mode !== 'start';
    if (mode !== 'drive') { f.phase = 'rest'; f.t = 1 + nr * 6; f.visit = false; f.ride = false; f.out = 0; f.pos.copy(f.home); } // beim Bauen steht er auf seinem Platz
    else flyBalloon(f, dt, loco);
    nr++;
  }
  if (mode === 'drive') keepApart();
  for (const f of flyers.values()) {
    f.g.position.set(f.pos.x, f.pos.y + (f.phase === 'fly' && f.pos.y > 2 ? Math.sin(joy * 1.3 + f.v) * .25 : 0), f.pos.z);
    showGuest(f, dt);
    for (const b of f.birds) {
      b.g.visible = f.g.visible;
      const seat = new THREE.Vector3(...perch[b.seat]).add(f.g.position);
      const near = loco && f.phase === 'fly' && f.pos.y > 3 && Math.hypot(loco.x - f.pos.x, loco.z - f.pos.z) < 7;
      const goal = seat.clone(); // Korbrand
      if (mode === 'drive' && f.phase === 'rest') { // ausgestiegen: rund um den Landeplatz huepfen
        const a = b.seat * 2.1 + f.v;
        goal.set(f.home.x + Math.cos(a) * 1.9, Math.abs(Math.sin(joy * 5 + b.seat * 2)) * .3, f.home.z + Math.sin(a) * 1.9);
      }
      if (mode !== 'drive') { b.g.position.copy(seat); b.flying = false; }
      else {
        const gap = b.g.position.distanceTo(goal);
        b.flying = gap > .45;
        if (b.flying) { b.g.lookAt(goal.x, b.g.position.y, goal.z); b.g.position.lerp(goal, Math.min(1, dt * Math.max(2.5, 9 / gap))); }
        else { b.g.position.copy(goal); b.g.rotation.set(0, (Math.atan2(goal.x - f.g.position.x, goal.z - f.g.position.z)), 0); }
        if (near && Math.random() < dt * .1) chirp();
      }
      b.g.userData.wings.forEach((w, i) => w.rotation.z = (i ? 1 : -1) * (b.flying ? Math.sin(joy * 22 + b.seat) * .9 : -.5));
    }
  }
}

function switchTrain(to) {
  if (shunt || to === fleet.active) return;
  setRunning(false); resetRiders();
  const p = path.length ? sample(s) : null, back = p && wayOut(p.seg);
  const from = fleet.active, half = halfTrain(), jobs = [];
  const job = (dur, run, table) => jobs.push({ dur, run, table });
  if (back?.found) { // rueckwaerts auf die Drehscheibe
    path = back.segs;
    const a = lengthOf(path) - path[path.length - 1].len * (1 - p.t), b = 6 + half;
    job(THREE.MathUtils.clamp(Math.abs(a - b) / 9, 1.5, 4), k => { s = a + (b - a) * k; poseCars(); });
  }
  job(1.4, k => turn(ANGLES[from] * k, -half), true);
  job(1.6, k => { onTable(-half + (PARK + half) * k, ANGLES[from]); disc.rotation.y = ANGLES[from]; }, true);
  job(.01, () => { // Zug wechseln
    fleet.active = to; zug = fleet.trains[to]; saveFleet(); buildTrain(); drawDepot(to);
    const h = halfTrain();
    // der neue Zug bleibt sichtbar in seinem Gleis stehen, waehrend sich die Scheibe zu ihm dreht
    const wait = angle => { onTable(PARK, ANGLES[to]); disc.rotation.y = angle; };
    wait(ANGLES[from]);
    job(1.1, k => wait(THREE.MathUtils.lerp(ANGLES[from], ANGLES[to], k)), true);
    job(1.6, k => { onTable(PARK + (-h - PARK) * k, ANGLES[to]); disc.rotation.y = ANGLES[to]; }, true);
    job(1.4, k => turn(ANGLES[to] * (1 - k), -h), true);
    const way = wayOut(null);
    if (!way) return;
    job(1.2, () => {}, true); // noch kurz rot, dann gibt das Signal frei
    job(.01, () => { setSignal(true); shunt.ready = true; $('bSigGo').classList.remove('hidden'); tone(880, .2, 'triangle', .2); tone(1175, .4, 'triangle', .2, .2); say('Das Signal ist grün! Du darfst losfahren.'); }, true);
    jobs.push({ dur: 12, run: () => {}, table: true, wait: true }); // wartet auf den Pfeil, faehrt sonst von selbst
    job(.01, () => {
      path = way.segs.slice(0, way.join + 1);
      const goal = lengthOf(path) + tailLen();
      for (let guard = 0; guard < 40 && total() < goal + 1 && extendFront(); guard++);
      const a = 6 + h, b = Math.min(goal, total());
      s = a; poseCars(); sfx.horn(); say('Und los geht der andere Zug!'); shunt.drove = true;
      job(THREE.MathUtils.clamp((b - a) / 9, 1.8, 4.5), k => { s = a + (b - a) * k; poseCars(); });
    });
  }, true);
  shunt = { jobs, t: 0, table: !back?.found };
  drawDepot(from);
  ['top', 'drive', 'fleet', 'hand'].forEach(i => $(i).classList.add('hidden'));
  setSignal(false); $('sig').classList.remove('hidden');
  sfx.horn(); say('Ab zur Drehscheibe! Das Signal ist rot. Warte.');
}
function shuntStep(dt) {
  const j = shunt.jobs[0];
  if (j) {
    shunt.t += dt; shunt.table = !!j.table;
    const k = j.wait && shunt.go ? 1 : Math.min(1, shunt.t / j.dur);
    if (j.wait && k >= 1) $('bSigGo').classList.add('hidden');
    j.run(smooth(k));
    if (k >= 1) { shunt.jobs.shift(); shunt.t = 0; }
    return;
  }
  const drove = shunt.drove;
  shunt = null; drawDepot(); setSignal(true); $('sig').classList.add('hidden'); $('bSigGo').classList.add('hidden');
  ['top', 'drive', 'fleet'].forEach(i => $(i).classList.remove('hidden'));
  if (drove) { // Weg hinter dem Zug abschneiden, weiterfahren
    while (path.length > 1 && s - tailLen() >= path[0].len) s -= path.shift().len;
    dir = 1; pause = 0; visited = null;
  } else placeTrain();
  snapCam = false; setRunning(true); drawFleetBar();
}
function stopShunt() { // Zugwechsel abbrechen, wenn das Kind mittendrin zurueckgeht
  if (!shunt) return;
  shunt = null; disc.rotation.y = 0; drawDepot(); setSignal(true); $('sig').classList.add('hidden'); $('bSigGo').classList.add('hidden');
  $('top').classList.remove('hidden');
}
let fleetTimer = 0;
function openFleet(open) { // zugeklappt sieht man nur den Zug, der gerade faehrt
  clearTimeout(fleetTimer);
  $('fleet').classList.toggle('open', open);
  if (open) fleetTimer = setTimeout(() => openFleet(false), 6000);
}
function drawFleetBar() { // links oben: ein Knopf, beim Antippen klappen die anderen Zuege auf
  $('fleetTrains').replaceChildren();
  openFleet(false);
  fleet.trains.forEach((t, i) => {
    const b = choice('fleetTrains', picture(t.loco, t.color), i === fleet.active ? 'Zug wechseln' : `Zu Zug ${i + 1} wechseln`, i === fleet.active, () => {
      if (i !== fleet.active) { openFleet(false); switchTrain(i); return; }
      const open = !$('fleet').classList.contains('open');
      sfx.pop(); openFleet(open); if (open) { openViews(false); say('Welcher Zug?'); }
    });
  });
}

/* ---------- Tippen auf die Welt ---------- */
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
function groundAt(e) {
  ray.setFromCamera({ x: e.clientX / innerWidth * 2 - 1, y: 1 - e.clientY / innerHeight * 2 }, camera);
  return ray.ray.intersectPlane(plane, hit);
}
function cellAt(e) {
  if (!groundAt(e)) return null;
  const x = Math.round(hit.x / CELL + (COLS - 1) / 2), y = Math.round(hit.z / CELL + (ROWS - 1) / 2);
  return x >= 0 && y >= 0 && x < COLS && y < ROWS ? { x, y } : null;
}
const bounce = new Map();
const flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(CELL, CELL), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: .6 }));
flashMesh.rotation.x = -Math.PI / 2; flashMesh.visible = false; scene.add(flashMesh);
let flashT = 0;
function nope(c) { sfx.no(); flashMesh.position.set(wx(c.x), .4, wz(c.y)); flashMesh.visible = true; flashT = .5; }
// ein langer Tunnel ist ein Stueck: alle zusammenhaengenden Abschnitte bekommen dieselbe Gesteinsart
function paintTunnel(x, y, v) {
  const todo = [things.get(key(x, y))], seen = new Set(todo);
  for (const o of todo) for (let d = 0; d < 4; d++) {
    const n = things.get(key(o.x + DIRS[d][0], o.y + DIRS[d][1]));
    if (n && !seen.has(n) && joins(o, d)) { seen.add(n); todo.push(n); }
  }
  todo.forEach(o => o.variant = v);
  todo.forEach(o => redrawAround(o.x, o.y));
}
const wiped = new Set();
function apply(c, dragging) {
  const k = key(c.x, c.y), o = things.get(k), t = tracks.get(k);
  $('hand').classList.add('hidden');
  if (isGiven(k) && !t && (tool === 'erase' || (tool === 'cargo' && isTarget(k)))) { // Gleis und Steg auf dem Fluss duerfen weg
    if (tool !== 'erase' || !o || isTarget(k)) { if (!dragging) { nope(c); say('Das gehört zur Aufgabe und bleibt stehen.'); } return; }
  }
  if (!level && isGate(c) && tool !== 'erase' && tool !== 'track') { if (!dragging) { nope(c); say('Hier geht es zur Drehscheibe.'); } return; }
  if (tool === 'erase') {
    if (!dragging) wiped.clear();
    if (wiped.has(k)) return; // ein wackliger Finger wischt nicht zweimal dasselbe Feld
    wiped.add(k);
    const stray = !o && !t && !water.has(k) && !roads.has(k) && strayAt(k);
    if (stray ? erase(stray.x, stray.y) : erase(c.x, c.y)) sfx.off();
  }
  else if (tool === 'person' && (o?.type === 'tree' || o?.type === 'tunnel')) { // hinaufklettern: rot, blau, gruen, wieder weg
    if (dragging) return;
    if (t?.cross !== undefined) { say('Da oben ist jetzt die Brücke.'); return; }
    const color = picked.person;
    if (color !== undefined && o.climb !== color) o.climb = color;
    else if (color !== undefined || o.climb === 2) delete o.climb; else o.climb = (o.climb ?? -1) + 1;
    redraw(k); sfx.pop(); bounce.set(k, 0);
    if (o.climb !== undefined) say(o.type === 'tree' && o.variant === 6 && atWater(c.x, c.y) ? 'Jemand baut eine Sandburg!' : o.type === 'tree' && o.variant >= 3 && o.variant <= 5 ? ['Äpfel pflücken!', 'Kirschen pflücken!', 'Schokolade pflücken! Mmmh.'][o.variant - 3] : o.type === 'tree' ? 'Da klettert jemand auf den Baum!' : 'Da klettert jemand auf den Felsen!');
  }
  else if (tool === 'person' && o?.type === 'station') {
    if (dragging) return;
    o.people = (o.people || 0) % 3 + 1; waitingAt.delete(k); redraw(k); sfx.pop();
    say(['Ein Fahrgast wartet', 'Zwei Fahrgäste warten', 'Drei Fahrgäste warten'][o.people - 1] + ' am Bahnhof.');
  }
  else if (tool === 'dock') { // gehoert aufs Wasser am Ufer; ein Tipp aufs Ufer daneben zaehlt auch
    if (dragging) return;
    const fits = (x, y) => { const n = key(x, y); return water.has(n) && !tracks.has(n) && !roads.has(n) && !things.has(n) && landSide(x, y) !== undefined; };
    let at = o?.type === 'dock' || fits(c.x, c.y) ? c : null;
    if (!at && !water.has(k)) { const d = [0, 1, 2, 3].find(d => fits(c.x + DIRS[d][0], c.y + DIRS[d][1])); if (d !== undefined) at = { x: c.x + DIRS[d][0], y: c.y + DIRS[d][1] }; }
    if (!at) { nope(c); say('Der Steg braucht Wasser am Ufer. Male zuerst einen Fluss.'); return; }
    const here = key(at.x, at.y), old = things.get(here), want = picked.dock;
    const variant = want !== undefined && want !== old?.variant ? want : old ? (old.variant + 1) % VARIANTS.dock : [...things.values()].filter(q => q.type === 'dock').length % VARIANTS.dock;
    put(at.x, at.y, 'dock', variant); redraw(here); sfx.pop(); bounce.set(here, 0); say(SORTS.dock[variant]);
  }
  else if (tool === 'fence') {
    if (!o && !t && !water.has(k) && !roads.has(k)) { put(c.x, c.y, 'fence'); redrawAround(c.x, c.y); sfx.pop(); }
    else if (!dragging && o?.type !== 'fence') { nope(c); say('Hier ist schon etwas.'); }
  }
  else if (roads.has(k) && !(['road', 'erase'].includes(tool) || (tool === 'track' && !water.has(k)) || (tool === 'water' && !t))) { nope(c); if (!dragging) say('Da ist eine Straße. Stell es daneben.'); }
  else if (tool === 'road') {
    if (roads.has(k)) { /* liegt schon */ }
    else if (!o && !(water.has(k) && t) && roadFits(k)) { roads.add(k); redrawAround(c.x, c.y); sfx.pop(); }
    else if (!dragging) { nope(c); say(t ? 'Male die Straße quer über ein gerades Gleis. Fang daneben an.' : 'Die Straße passt hier nicht.'); }
  }
  else if (tool === 'track') {
    if (!dragging && threeWay(t)) turnSwitch(t);
    else if (o?.type === 'tunnel' && tryCross(k)) { /* Bruecke gebaut */ }
    else if (!o && addTrack(c.x, c.y)) sfx.pop();
    else if (!dragging && t && t.links.size === 1 && junction(t)) {
      auto = null; redrawAll(); sfx.pop(); say('Da ist jetzt eine Weiche!');
    }
    else if (!dragging && isMouth(t)) turnMouth(t);
    else if (!dragging && onBridge(t)) nextBridge(t);
    else if (!dragging && o) { nope(c); say('Da steht schon etwas.'); }
    else if (!t && roads.has(k)) { nope(c); say('Das Gleis darf nur gerade quer über die Straße.'); }
  } else if (tool === 'water') {
    if (!o && !water.has(k)) { water.add(k); redrawAround(c.x, c.y); sfx.pop(); }
    else if (!dragging && o) { nope(c); say('Da steht schon etwas.'); }
  } else if (dragging && tool !== 'tunnel') return;
  else if (tool === 'tunnel') {
    if (o?.type === 'tunnel') { // nochmal tippen: andere Gesteinsart
      if (!dragging) { const v = picked.tunnel !== undefined && picked.tunnel !== o.variant ? picked.tunnel : (o.variant + 1) % VARIANTS.tunnel; paintTunnel(c.x, c.y, v); sfx.pop(); say(['Grauer Stein.', 'Sandstein.', 'Roter Fels.', 'Ein Berg mit Schnee.'][v]); }
    }
    else if (t && isStraight(t) && !o && !water.has(k)) { // an einen Tunnel angebaut: dessen Gesteinsart gilt
      put(c.x, c.y, 'tunnel', 0);
      const d = [0, 1, 2, 3].find(d => joins(things.get(k), d));
      paintTunnel(c.x, c.y, picked.tunnel ?? (d === undefined ? 0 : things.get(key(c.x + DIRS[d][0], c.y + DIRS[d][1])).variant));
      sfx.pop(); tryCross(k);
    }
    else if (!dragging) { nope(c); say('Der Tunnel braucht ein gerades Gleis.'); }
  } else if (t) { nope(c); say('Hier liegt ein Gleis. Stell es daneben.'); }
  else if (water.has(k)) { nope(c); say('Da ist Wasser. Stell es daneben.'); }
  else if (o && o.type !== tool) { nope(c); say('Hier steht schon etwas.'); }
  else if (tool === 'balloon' && !o && [...things.values()].filter(q => q.type === 'balloon').length >= MAX_BALLOONS) { nope(c); say('Drei Ballons sind schon da.'); }
  else {
    if (dragging && tool === 'field' && o) return;
    let variant = o && o.type === tool ? (o.variant + 1) % VARIANTS[tool] : ['wagon', 'cargo'].includes(tool) ? [...things.values()].filter(q => q.type === tool).length % VARIANTS[tool] : 0;
    const want = tool === 'field' ? undefined : picked[tool];
    if (want !== undefined && o?.variant !== want) variant = want;
    if (tool === 'tree' && want === 6 && !atWater(c.x, c.y)) { nope(c); if (!dragging) say('Die Palme wächst nur am Wasser.'); return; }
    if (tool === 'tree' && want !== undefined && o?.variant !== want) say(TREES[want]);
    else if (tool === 'tree') { // am Wasser kommt zuerst die Palme
      const beach = atWater(c.x, c.y);
      variant = o ? (o.variant + 1) % (beach ? 7 : 6) : beach ? 6 : 0;
      if (variant === 2) variant = 3; // die dunkle Tanne sah aus wie die erste
      if (o || beach) say(TREES[variant]);
    }
    if (tool === 'field') { if (o) { variant = picked.field !== undefined && o.variant !== crop ? crop : variant; crop = variant; } else variant = crop; if (!dragging) say(CROPS[variant]); }
    if (tool === 'farm' && !o) say(roads.size ? 'Der Bauernhof! Da kommt der Traktor.' : 'Der Bauernhof! Male eine Straße, dann fährt der Traktor.');
    if (tool === 'cargo') { delivered.delete(k); say(SORTS.cargo[variant]); }
    put(c.x, c.y, tool, variant); if (tool === 'tree' && o?.climb !== undefined) things.get(k).climb = o.climb; redraw(k); sfx.pop(); bounce.set(k, 0);
    if (tool === 'animal') ANIMAL_CALLS[variant]();
  }
  save();
}
const downs = new Map();
function endStroke(down) {
  if (!down?.before || mode !== 'build' || worldJson() === down.before) return;
  undos.push(down.before); if (undos.length > 50) undos.shift();
  undoButton();
}
const cv = $('c');
cv.addEventListener('pointerdown', e => {
  const down = { last: null }; downs.set(e.pointerId, down); // ein aufliegender Finger blockiert nichts
  if (mode === 'build' && tool === 'move') { down.grab = groundAt(e)?.clone(); return; }
  if (mode === 'build') down.before = worldJson();
  if (mayRoam()) { down.roam = { x: e.clientX, y: e.clientY, moved: false }; return; }
  const c = cellAt(e); if (!c) return;
  down.last = key(c.x, c.y);
  if (mode === 'build') apply(c, false);
  else if (mode === 'drive') tapWorld(down);
});
function tapWorld(down) { // Antippen waehrend der Fahrt
    const t = tracks.get(down.last);
    if (t?.sw) return threeWay(t) ? turnSwitch(t) : toggleSwitch(t);
    const o = things.get(down.last);
    if (isMouth(t)) return turnMouth(t);
    if (onBridge(t)) return nextBridge(t);
    if (o?.type === 'animal') { ANIMAL_CALLS[o.variant](); say(['Eine Kuh! Muh!', 'Ein Schaf! Mäh!', 'Ein Schwein! Grunz!', 'Ein Tyrannosaurus Rex! Roaar!', 'Ein Langhals! Er frisst Blätter.', 'Eine Katze! Miau!', 'Ein Hund! Wau wau!', 'Ein Pferd! Hüüü!', 'Ein Huhn! Gack gack!', 'Ein Hase! Hopp hopp!'][o.variant]); bounce.set(down.last, 0); }
    else if (o) { sfx.pop(); bounce.set(down.last, 0); if (o.type === 'cargo') say(SORTS.cargo[o.variant]); }
}
cv.addEventListener('pointerup', e => {
  const down = downs.get(e.pointerId);
  if (!down?.roam || down.roam.moved) return;
  const c = cellAt(e); if (!c) return;
  down.last = key(c.x, c.y); tapWorld(down);
});
cv.addEventListener('pointermove', e => {
  const down = downs.get(e.pointerId);
  if (down?.roam) {
    const q = down.roam;
    if (!q.moved && Math.hypot(e.clientX - q.x, e.clientY - q.y) < 12) return; // wackliger Kinderfinger bleibt ein Antippen
    q.moved = true;
    const was = groundAt({ clientX: q.x, clientY: q.y })?.clone(), now = groundAt(e);
    q.x = e.clientX; q.y = e.clientY;
    if (was && now && mayRoam()) { if (!free) { free = true; roam.set(look.x, 0, look.z); } roam.x += was.x - now.x; roam.z += was.z - now.z; snapCam = true; updateCamera(0); camera.updateMatrixWorld(); }
    return;
  }
  if (down?.grab && tool === 'move' && mode === 'build') { // die gegriffene Stelle bleibt unter dem Finger
    const p = groundAt(e);
    if (p) { setPan(pan.x + down.grab.x - p.x, pan.z + down.grab.z - p.z); $('hand').classList.add('hidden'); snapCam = true; updateCamera(0); camera.updateMatrixWorld(); }
    return;
  }
  if (!down || mode !== 'build' || !['track', 'erase', 'tunnel', 'water', 'fence', 'road', 'field'].includes(tool)) return;
  const c = cellAt(e);
  if (!c || key(c.x, c.y) === down.last) return;
  if (!down.last) { down.last = key(c.x, c.y); apply(c, true); return; }
  let [x, y] = down.last.split(',').map(Number);
  while (x !== c.x || y !== c.y) { // nur waagrecht/senkrecht, damit keine Luecken entstehen
    if (Math.abs(c.x - x) >= Math.abs(c.y - y)) x += Math.sign(c.x - x); else y += Math.sign(c.y - y);
    apply({ x, y }, true);
  }
  down.last = key(c.x, c.y);
});
['pointerup', 'pointercancel'].forEach(n => addEventListener(n, e => { endStroke(downs.get(e.pointerId)); downs.delete(e.pointerId); }));
// Knoepfe reagieren auch auf den zweiten Finger
addEventListener('pointerup', e => { if (!e.isPrimary) e.target.closest?.('button')?.click(); });
addEventListener('contextmenu', e => e.preventDefault());

/* ---------- Schleife ---------- */
let prev = performance.now();
let slow = 0, frames = 0, spent = -3; // die ersten Sekunden zaehlen nicht
function watchSpeed(seconds) {
  if (slow >= 2 || document.hidden || seconds > .5) return;
  spent += seconds;
  if (spent <= 0) { frames = 0; return; }
  frames++;
  if (spent < 3) return;
  if (frames / spent < 40) {
    slow++;
    renderer.setPixelRatio(Math.min(devicePixelRatio, slow === 1 ? 1.25 : 1));
    if (slow === 2) sun.castShadow = show.lamp.castShadow = false;
  }
  frames = 0; spent = -1;
}
function frame(now, manual) {
  if (!manual) watchSpeed((now - prev) / 1000);
  const dt = Math.min(.05, (now - prev) / 1000); prev = now;
  tick(dt); draw();
  if (!manual) requestAnimationFrame(frame);
}
function draw() { savedOpen() ? renderer.render(shelf, shelfCam) : mode === 'start' ? renderer.render(stage, stageCam) : renderer.render(scene, camera); }
function tick(dt) {
  if (savedOpen()) playShelf(dt);
  else if (mode === 'start') playStage(dt);
  cutBoard(water);
  if (flashT > 0 && (flashT -= dt) <= 0) flashMesh.visible = false;
  if (linksDirty && !shunt) drawFeeder();
  step(dt); updateCamera(dt); driveButtons(); flyStep(dt);
  objMap.forEach(g => { const c = g.userData.model?.userData.climber; if (c) climb(c, dt); const w = g.userData.model?.userData.worker; if (w) work(w, dt); });
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i]; p.life -= dt; p.m.position.y += dt * 1.4; p.m.scale.setScalar(2 - p.life); p.m.visible = camMode !== 0;
    if (p.life <= 0) { scene.remove(p.m); puffs.splice(i, 1); }
  }
  bounce.forEach((t, k) => {
    t += dt; const m = objMap.get(k)?.userData.model;
    if (m) m.position.y = t < .5 ? Math.sin(t * 2 * Math.PI) * 1 * (t < .5) : 0;
    if (t >= .5 || !m) bounce.delete(k); else bounce.set(k, t);
  });
  if (settings.minutes && mode !== 'start' && !document.hidden && $('sleep').classList.contains('hidden')) {
    playedSec += dt;
    if (playedSec > settings.minutes * 60) { setRunning(false); $('sleep').classList.remove('hidden'); say('Der Zug ist müde und schläft jetzt. Bis bald!'); }
  }
}

/* ---------- Zurueck-Taste (Android) und Zurueck-Geste ---------- */
// Jede offene Ebene hat einen Eintrag im Browserverlauf; Zurueck schliesst die oberste. Erst auf dem Startbild verlaesst Zurueck das Spiel.
// Gezaehlt wird, was gerade zu sehen ist: neue Fenster nur in LAYERS eintragen, das Oeffnen und Schliessen braucht keinen Verlauf.
{
  const LAYERS = [ // von unten nach oben: Element, Schliessen
    ['levels', () => $('levels').classList.add('hidden')], ['saved', () => $('sClose').click()], ['ask', () => $('askNo').click()],
    ['pick', closePick], ['views', () => openViews(false)], ['fleet', () => openFleet(false), () => $('fleet').classList.contains('open')],
    ['shed', closeShed], ['parents', () => $('parents').classList.add('hidden')], ['install', () => $('iClose').click()],
  ].filter(([id]) => $(id));
  const opened = () => LAYERS.filter(([id, , test]) => test ? test() : !$(id).classList.contains('hidden'));
  let first = null; // Bauen oder Fahren: womit diese Bahn begonnen hat, das andere liegt eine Ebene darueber
  let at = history.state?.ebene || 0, moving = false;
  const depth = () => {
    first = mode === 'start' ? null : first || mode;
    return (mode === 'start' ? 0 : mode === first ? 1 : 2) + opened().length;
  };
  const back = () => {
    const top = opened().at(-1);
    if (top) return top[1]();
    stopShunt();
    if (mode === first || !$('win').classList.contains('hidden')) goHome();
    else if (first === 'build') startBuild();
    else if (placeTrain()) startDrive(); else goHome(); // alle Gleise weggewischt: fahren geht nicht
  };
  const sync = () => { // Verlauf an das Sichtbare angleichen
    if (moving) return;
    const want = depth();
    try {
      while (at < want) { history.pushState({ ebene: at + 1 }, ''); at++; }
      if (at > want) { moving = true; history.go(want - at); } // mit einem Knopf geschlossen
    } catch { moving = false; } // Browser erlaubt es hier nicht
  };
  addEventListener('popstate', e => {
    at = e.state?.ebene || 0;
    if (moving) moving = false;
    else for (let i = 0; i < 9 && depth() > at; i++) back();
    sync();
  });
  const watch = new MutationObserver(sync);
  for (const id of ['start', 'build', 'drive', ...LAYERS.map(l => l[0])]) watch.observe($(id), { attributeFilter: ['class'] });
  sync(); // nach dem Neuladen steht das Spiel auf dem Startbild, der Verlauf vielleicht noch nicht
}

const api = window.__bahn = {
  levels: showLevels, // Kampagne oeffnen
  lastSaid: '',
  fleet: () => ({ active: fleet.active, n: fleet.trains.length, shunting: !!shunt }),
  switches: () => [...tracks.values()].filter(t => t.sw).map(t => [t.x, t.y, t.sw.stem, branches(t.sw).join(), [...t.links].join()]),
  pan: () => [pan.x, pan.z],
  cars: () => train.visible ? cars.map(c => [+c.position.x.toFixed(2), +c.position.z.toFixed(2), c.visible]) : null,
  feederAt: () => feederAt,
  seated: () => seats.filter(p => p.visible && cars.includes(p.parent)).map(p => p.children.findIndex(q => q.visible)), // Farben der sichtbar Sitzenden
  who: () => ({ walking: walkers.length, zug: riding.map(q => q.c), bahnhof: [...waitingAt.values()] }),
  cargo: () => ({ wagons: [...zug.wagons], load: [...zug.load], visible: cars.slice(1).map(c => c.userData.cargo?.children.filter(p => p.visible).length ?? 0), flying: walkers.filter(w => w.cargo).length, delivered: Object.fromEntries(delivered) }),
  level: () => level && { n: level.n, got: { ...level.got }, won: level.won },
  station: () => [...objMap].filter(([k]) => things.get(k)?.type === 'station').map(([k, g]) => [things.get(k).people || 0, g.userData.model.userData.people.filter(p => p.visible).length]),
  herd: () => [...herd].map(([k, a]) => [k, a.v, +a.x.toFixed(1), +a.z.toFixed(1), a.doing, !!pen(things.get(k))]),
  balloons: () => [...flyers.values()].map(f => [f.pos.x, f.pos.z, f.pos.y, f.phase, !!f.visit]),
  cabs: () => cabs.map(c => [c.x, c.z]),
  gates: () => [...gates.values()].map(c => [c.p.x, c.p.z, c.closed, +c.open.toFixed(2)]),
  wagons: () => cars.map(c => [c.position.x, c.position.z]),
  boats: () => boats.map(b => [+b.x?.toFixed(1), +b.z?.toFixed(1), b.body.size]),
  fish: () => fish && [+fish.g.position.x.toFixed(1), +fish.g.position.y.toFixed(1), +fish.g.position.z.toFixed(1)],
  depot: () => depotT && [depotT.x, depotT.y, depotT.depot, [...depotT.links].join(), depotT.sw.to],
  egg: () => ({ phase: egg?.phase, x: egg?.x, n: eggs, debris: debris.length }),
  cam: () => [camera.position.x, camera.position.y, camera.position.z],
  state: () => ({ mode, tool, camMode, running, speed, riders, s, dir, pathLen: total(), tracks: tracks.size, things: things.size,
    loco: train.visible ? [+cars[0].position.x.toFixed(2), +cars[0].position.z.toFixed(2)] : null }),
  screenOf(x, y) { const v = new THREE.Vector3(wx(x), 0, wz(y)).project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; },
  advance(sec) { for (let i = 0; i < sec * 30; i++) tick(1 / 30); draw(); },
};

function boot(data) {
  drawDepot();
  toolPicture('wagon'); // das Huetten-Emoji sah nicht nach Bauwagen aus
  toolPicture('balloon');
  toolPicture('cargo'); // Steinbruch
  startPictures();
  buildStage();
  adoptOld();
  resize(); showStart();
  if (data?.world) load(data.world);
  requestAnimationFrame(frame);
}
window.claude?.hot?.snapshot?.(() => ({ world: snapshot() }));
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data);
