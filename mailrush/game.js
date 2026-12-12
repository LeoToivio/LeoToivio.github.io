import * as THREE from './vendor/three.module.js?v=f0cfe1f';
import * as CANNON from './vendor/cannon-es.js?v=f0cfe1f'; // physics, only for the game-over tumble
import { CHAPTERS } from './diary.js?v=f0cfe1f'; // the dev diary's text
import { track, report, app, crumb, setContext } from './telemetry.js?v=f0cfe1f'; // anonymous play stats and the crash log
// The version is the commit it was published from (deploy/publish.sh stamps game.js?v=<commit>). The working copy isn't
// stamped; it reads its last commit from working-copy.json. Shown in Settings and on the error cards.
const VERSION = new URL(import.meta.url).searchParams.get('v');
let versionText = VERSION ? 'Version ' + VERSION : 'Version ? (working copy)';
if (!VERSION) fetch('working-copy.json', { cache: 'no-store' }).then(r => r.json()).then(j => {
  versionText = `Version ${j.commit} (working copy)`; document.querySelectorAll('.ver').forEach(el => { if (el.textContent) el.textContent = versionText });
}).catch(() => { });
window.mailrushLoad?.ok(); // all the game's files are in (index.html watches for files that fail to load)

// ---------- rules ----------
const COL = { red: '#e5484d', blue: '#3b82f6' };
const KIND = { red: 'stars', blue: 'stripes' };
const SIDE = { red: 1, blue: -1 };          // blue mailbox on the left, red on the right
const COLORS = Object.keys(COL);
const BOX_Y = -5.6, SLOT_Y = BOX_Y + .62;
const ZONE_Y = SLOT_Y;                      // the sort zone lines up with the slots
const ZONE_H = .6;                          // half height of the drawn band
const REACH = .33;                          // a letter's top face shows this far (on screen) above/below its centre
const HIT = ZONE_H + REACH;                 // any visible overlap with the band counts
const PERFECT = .25;                        // centre within this of the zone line = Perfect
const PARK_TIME = .75;                      // seconds to push a parcel in after it reaches its box
const BOX_X = 3.4, FLOOR_Y = -8.4, WALL_Z = -2.6, LANE_Z = 0;
const TILT = THREE.MathUtils.degToRad(24);
// Something at a different depth than the lane looks shifted up or down through the tilted camera;
// this gives the y at which something at depth z lines up on screen with lane height y.
const alignY = (y, z) => y + (z - LANE_Z) * Math.tan(TILT);
const speedAt = t => Math.min(5.4, 2.4 + t * .011);      // units per second, grows over the run (full speed at ~270 s)
const intervalAt = t => Math.max(.62, 1.35 - t * .003);   // seconds between drops
// New kinds are introduced one at a time. At its unlock time the next drop is that kind (with its hint);
// after that it starts rare and grows slowly to its usual share.
const INTRO = { // kind: [unlock second, starting share, usual share]
  pair: [15, .05, .12], parcel: [35, .05, .18], unstamped: [55, .05, .12], bundle: [75, .05, .15],
  flip: [95, .04, .1], feather: [115, .04, .1],
  bottle: [135, .05, .12],
  redirect: [155, .04, .07], junk: [175, .05, .1], // shelved ideas: off by default, switched on in the debug panel
};
const shareOf = (k, t, intro = INTRO) => { const [at, a, b] = intro[k]; return t < at ? 0 : Math.min(b, a + (t - at) * .002) };
// At most this many special (non-letter) objects on screen at once, counting the rack and the air.
const specialCap = t => t < 90 ? 1 : 2;
const OTHER = { red: 'blue', blue: 'red' };
const HOLD_TIME = .125;                    // seconds of holding to pop a bottle's cork
const STAMP_HANG = .8;                          // seconds a freshly stamped letter hangs in the air


const params = new URLSearchParams(location.search);
const BOT = params.has('bot'), SNAP = params.has('snap'), ALIGN = params.has('align');

// ---------- canvas textures ----------
function star(g, x, y, r) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) } g.closePath(); g.fill() }
function pattern(g, kind, w, h, s, fill) {
  g.save(); g.fillStyle = g.strokeStyle = fill; g.lineCap = 'round';
  if (kind === 'stripes') { g.lineWidth = s * .32; for (let i = -h; i < w + h; i += s) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke() } }
  if (kind === 'stars') for (let y = s / 2, r = 0; y < h + s; y += s * .85, r++) for (let x = r % 2 ? s / 2 : 0; x < w + s; x += s) star(g, x, y, s * .3);
  g.restore();
}
function symbol(g, kind, x, y, r, fill) {
  g.save(); g.fillStyle = g.strokeStyle = fill; g.lineCap = 'round';
  if (kind === 'stars') star(g, x, y, r);
  if (kind === 'stripes') { g.beginPath(); g.arc(x, y, r, 0, 7); g.clip(); g.lineWidth = r * .28; for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(x + i * r * .55 - r, y + r); g.lineTo(x + i * r * .55 + r, y - r); g.stroke() } }
  g.restore();
}
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t }
const letterTex = (color, stamped = true) => canvasTex(512, 320, (g, w, h) => {
  g.fillStyle = COL[color]; g.fillRect(0, 0, w, h);
  pattern(g, KIND[color], w, h, 56, 'rgba(255,255,255,.28)');
  g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(w / 2, h * .55); g.lineTo(w, 0); g.stroke();
  g.fillStyle = '#fffaf0'; g.beginPath(); g.roundRect(60, 150, 230, 110, 14); g.fill();
  g.fillStyle = '#b8a68c'; for (let i = 0; i < 3; i++) g.fillRect(82, 172 + i * 28, i == 2 ? 120 : 180, 10);
  if (stamped) { g.fillStyle = '#fffaf0'; g.fillRect(372, 36, 104, 120); g.fillStyle = COL[color]; g.fillRect(382, 46, 84, 100); symbol(g, KIND[color], 424, 96, 30, '#fffaf0') }
  else { g.fillStyle = 'rgba(255,250,240,.35)'; g.fillRect(372, 36, 104, 120); g.setLineDash([14, 10]); g.strokeStyle = '#fffaf0'; g.lineWidth = 6; g.strokeRect(375, 39, 98, 114); g.setLineDash([]) }
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
});
const cardboard = (g, w, h) => { g.fillStyle = '#c8995c'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(120,80,30,.12)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * w, Math.random() * h, 30 + Math.random() * 60, 2) };
// Parcels are taped up in wide bands of their mailbox colour, crossing both ways, so the colour reads at a glance.
const tape = (g, color, x, y, w, h) => { g.fillStyle = COL[color]; g.fillRect(x, y, w, h); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); pattern(g, KIND[color], x + w, y + h, 40, 'rgba(255,255,255,.3)'); g.restore();
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x, y, w, 6); g.fillRect(x, y, 6, h) }; // a glossy edge
const parcelTopTex = color => canvasTex(512, 384, (g, w, h) => {
  cardboard(g, w, h);
  tape(g, color, w * .34, 0, w * .32, h); tape(g, color, 0, h * .34, w, h * .32);
  g.strokeStyle = 'rgba(80,50,20,.35)'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
});
// "This side up" box: tall, with the classic two-arrow mark; it falls upside down and is flipped with a swipe up
const flipFrontTex = color => canvasTex(256, 372, (g, w, h) => {
  cardboard(g, w, h);
  g.fillStyle = COL[color]; g.beginPath(); g.roundRect(28, 34, w - 56, 190, 18); g.fill();
  g.fillStyle = '#fffaf0'; g.strokeStyle = '#fffaf0'; g.lineWidth = 14; g.lineCap = 'round';
  for (const x of [w / 2 - 46, w / 2 + 46]) { g.beginPath(); g.moveTo(x, 186); g.lineTo(x, 92); g.stroke(); g.beginPath(); g.moveTo(x - 32, 108); g.lineTo(x, 62); g.lineTo(x + 32, 108); g.closePath(); g.fill() }
  g.beginPath(); g.moveTo(w / 2 - 92, 204); g.lineTo(w / 2 + 92, 204); g.stroke();
  g.fillStyle = 'rgba(50,30,15,.8)'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.fillText('THIS SIDE', w / 2, 276); g.fillText('UP', w / 2, 312);
  symbol(g, KIND[color], w - 40, h - 36, 20, COL[color]);
});
const flipEndTex = color => canvasTex(256, 232, (g, w, h) => { cardboard(g, w, h); g.fillStyle = COL[color]; g.fillRect(w / 2 - 20, 0, 40, h); g.fillStyle = 'rgba(80,50,20,.35)'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6) });
const stickerTex = (color, dir) => canvasTex(384, 256, (g, w, h) => { // dir: which way the arrow points (the sticker colour's side)
  g.fillStyle = COL[color]; g.fillRect(0, 0, w, h); pattern(g, KIND[color], w, h, 48, 'rgba(255,255,255,.2)');
  g.fillStyle = '#fffaf0'; g.save(); g.translate(w / 2, 104); g.scale(dir, 1);
  g.beginPath(); g.moveTo(-120, -22); g.lineTo(40, -22); g.lineTo(40, -56); g.lineTo(120, 0); g.lineTo(40, 56); g.lineTo(40, 22); g.lineTo(-120, 22); g.closePath(); g.fill(); g.restore();
  g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.fillText('MOVED', w / 2, 220);
});
const parcelSideTex = color => canvasTex(256, 180, (g, w, h) => { // the front: tape, and the postage label in a corner in the mailbox colour
  cardboard(g, w, h); tape(g, color, w * .34, 0, w * .32, h);
  g.fillStyle = '#fffaf0'; g.beginPath(); g.roundRect(w - 92, h - 92, 80, 80, 10); g.fill();
  g.fillStyle = COL[color]; g.beginPath(); g.roundRect(w - 84, h - 84, 64, 64, 6); g.fill();
  symbol(g, KIND[color], w - 52, h - 52, 22, '#fffaf0');
});
const parcelEndTex = color => canvasTex(220, 180, (g, w, h) => { cardboard(g, w, h); tape(g, color, w * .34, 0, w * .32, h) });
const WRAP_ACCENT = '#ff7a3d';
const boxFrontTex = color => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = COL[color]; g.fillRect(0, 0, w, h);
  pattern(g, KIND[color], w, h, 44, 'rgba(255,255,255,.22)');
  g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.arc(w / 2, h * .6 + 6, 66, 0, 7); g.fill();
  g.fillStyle = '#fffaf0'; g.beginPath(); g.arc(w / 2, h * .6, 66, 0, 7); g.fill();
  symbol(g, KIND[color], w / 2, h * .6, 44, COL[color]);
});

// ---------- scene ----------
const phone = document.getElementById('phone');
let canvas = document.getElementById('c'), renderer;
// Phones can take the WebGL canvas away (low memory, or the app being in the background; the canvas then goes blank
// with a sad-face icon). The game pauses, waits a moment for the browser to give it back, and otherwise
// swaps in a fresh canvas and renderer: the scene, meshes and textures don't belong to a renderer, so the run goes on.
// Graphics quality: 0 high (the default), 1 medium, 2 low. Only the player changes it, in Settings; after a crash the
// game opens Settings and suggests a lower one.
const gl = { lost: false, timer: 0, swaps: 0 };
let gfx = 0;
try { gfx = Math.min(2, +localStorage.getItem('mailrush.gfx') || 0) } catch { }
if (params.has('gfx')) gfx = +params.get('gfx'); // test hook
const GFX = [{ ratio: 2, aa: true, shadow: 1536, soft: true }, { ratio: 1.5, aa: true, shadow: 1024, soft: false }, { ratio: 1, aa: false, shadow: 1024, soft: false }];
function makeRenderer() {
  const q = GFX[gfx];
  renderer = new THREE.WebGLRenderer({ canvas, antialias: q.aa, preserveDrawingBuffer: SNAP });
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.ratio));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = q.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  canvas.addEventListener('webglcontextlost', glLost); canvas.addEventListener('webglcontextrestored', glRestored);
  gl.gpu = gpuName(); setContext('graphics', { gpu: gl.gpu, level: ['high', 'medium', 'low'][gfx], ratio: renderer.getPixelRatio(), webgl2: renderer.capabilities.isWebGL2, maxTexture: renderer.capabilities.maxTextureSize });
}
function gpuName() { // e.g. "Mali-G78", "Adreno (TM) 640", "Apple GPU"
  try { const c = renderer.getContext(), e = c.getExtension('WEBGL_debug_renderer_info'); return String(c.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : c.RENDERER)).slice(0, 120) } catch { return '?' }
}
addEventListener('visibilitychange', () => crumb('page', document.visibilityState));
try { makeRenderer() } catch (err) { // the browser won't give the page WebGL at all (often after a crash, in an in-app browser)
  report('webgl-dead', { at: 'start', message: String(err?.message || err).slice(0, 200), gfx });
  noGraphics('start', err); throw new Error('no WebGL'); // stops the game's script here; the card explains
}
function noGraphics(at, err) { // at: 'start' (WebGL wouldn't start) or 'swap' (it stopped, and a restart failed)
  const card = document.getElementById('glDead'), inApp = app !== 'browser';
  card.querySelector('h2').textContent = at === 'start' ? "The graphics didn't start" : 'The graphics stopped';
  card.querySelector('p').textContent = (at === 'start' ? "This browser wouldn't start WebGL, which the game uses to draw."
    : "The game's graphics (WebGL) stopped, and restarting them failed.")
    + (inApp ? ' In-app browsers, like the one in Messenger, can refuse WebGL after a crash: tap ⋯ and open the link in your browser.' : ' Reloading may fix it.');
  card.querySelector('code').textContent = `WebGL ${at === 'start' ? 'start' : 'restart'} failed: ${String(err?.message || err || 'unknown error').slice(0, 160)}`;
  card.querySelector('.ver').textContent = versionText;
  card.classList.remove('off');
  document.getElementById('glReload').onclick = () => location.reload();
  const lower = document.getElementById('glLower'); lower.hidden = gfx >= 2;
  lower.onclick = () => { try { localStorage.setItem('mailrush.gfx', gfx + 1) } catch { } location.reload() };
}
function glLost(e) {
  e.preventDefault(); // lets the browser restore it
  if (gl.lost) return; gl.lost = true;
  report('webgl-lost', { state: game?.state, mode: game?.mode, seconds: Math.round(game?.time || 0), sorted: game?.sorted || 0, visible: document.visibilityState, swaps: gl.swaps,
    gfx, gpu: gl.gpu, probe: gl.probe, frames: gl.frames, shaders: renderer.info.programs?.length, screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, canvas: `${canvas.width}x${canvas.height}` });
  clearTimeout(gl.timer); gl.timer = setTimeout(freshCanvas, 1500);
}
function glRestored() {
  if (!gl.lost) return; gl.lost = false; clearTimeout(gl.timer);
  track('webgl-back', { how: 'browser', gfx }); openSettings(true);
}
function freshCanvas() {
  if (!gl.lost) return;
  if (document.hidden) { gl.timer = setTimeout(freshCanvas, 1500); return } // not while the app is in the background
  if (!swapRenderer()) return;
  gl.lost = false; track('webgl-back', { how: 'new canvas', swaps: gl.swaps, gfx }); openSettings(true);
}
function swapRenderer() { // a new canvas and renderer at the current quality (antialiasing can't change on a live one)
  renderer.setAnimationLoop(null); try { renderer.dispose() } catch { }
  const c = canvas.cloneNode(false); canvas.replaceWith(c); canvas = c; gl.swaps++;
  try { makeRenderer() } catch (err) { report('webgl-dead', { at: 'swap', message: String(err?.message || err).slice(0, 200), gfx }); noGraphics('swap', err); return false }
  sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.mapSize.setScalar(GFX[gfx].shadow);
  resize(); warmUp(); renderer.setAnimationLoop(frame); return true;
}
const scene = new THREE.Scene(); scene.background = new THREE.Color('#f1e2c4');
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 200);
cam.position.set(0, Math.sin(TILT) * 60 - .4, Math.cos(TILT) * 60); cam.lookAt(0, -.4, 0);

scene.add(new THREE.HemisphereLight('#fff6e6', '#a08060', 1.6));
const sun = new THREE.DirectionalLight('#fff1d6', 1.7); sun.position.set(5, 12, 10); sun.castShadow = true;
sun.shadow.mapSize.setScalar(GFX[gfx].shadow); Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 14, bottom: -14, near: 1, far: 60 }); sun.shadow.bias = -.0008;
scene.add(sun);

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .75, ...o });
function mesh(geo, mat, x = 0, y = 0, z = 0, { cast = true, recv = true, parent = scene } = {}) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = recv; parent.add(m); return m;
}

// room
const wallTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#f3e4c6'; g.fillRect(0, 0, w, h); g.fillStyle = '#ead6b0'; for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 28, h); g.fillStyle = '#e2c99d'; for (let x = 14; x < w; x += 64) for (let y = 16; y < h; y += 64) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill() } });
wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(4, 8);
mesh(new THREE.PlaneGeometry(16, 30), std('#fff', { map: wallTex }), 0, 4, WALL_Z, { cast: false });
mesh(new THREE.BoxGeometry(16, 1.8, .2), std('#b97a4a'), 0, FLOOR_Y + .9, WALL_Z + .1);
mesh(new THREE.BoxGeometry(16, .25, .35), std('#8f5a33'), 0, FLOOR_Y + 1.85, WALL_Z + .15);
const floorTex = canvasTex(256, 256, (g) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x + y) % 2 ? '#d9c3a0' : '#efe0c4'; g.fillRect(x * 64, y * 64, 64, 64) } });
floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(4, 4.3);
const wood = std('#7a4a2a');
// the tiled floor runs on past the bottom of the screen, so the HUD sits over the room, not on a separate strip
mesh(new THREE.BoxGeometry(16, 1, 16), [wood, wood, std('#fff', { map: floorTex }), wood, wood, wood], 0, FLOOR_Y - .5, WALL_Z + 8);
// the drop lane: a darker strip on the wall from the rack down to the floor
mesh(new THREE.PlaneGeometry(3.4, 14.4), new THREE.MeshStandardMaterial({ color: '#d9bf92', transparent: true, opacity: .45 }), 0, -.3, WALL_Z + .02, { cast: false });
// wall clock and pinboard, for some life in the room
const clockTex = canvasTex(256, 256, (g) => {
  g.fillStyle = '#fffaf0'; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill(); g.fillStyle = '#2b2233';
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.beginPath(); g.arc(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100, i % 3 ? 5 : 9, 0, 7); g.fill() }
  g.lineCap = 'round'; g.strokeStyle = '#2b2233'; g.lineWidth = 12; g.beginPath(); g.moveTo(128, 128); g.lineTo(128, 60); g.stroke();
  g.lineWidth = 8; g.beginPath(); g.moveTo(128, 128); g.lineTo(186, 150); g.stroke();
});
const clock = mesh(new THREE.CylinderGeometry(.9, .9, .2, 40), [std('#8f5a33'), std('#fff', { map: clockTex }), std('#8f5a33')], -3.4, 2.2, WALL_Z + .15);
clock.rotation.x = Math.PI / 2;
mesh(new THREE.BoxGeometry(2, 2.4, .12), std('#b7895a'), 3.4, 1.8, WALL_Z + .08);
[['#fffaf0', -.4, .5, .1], ['#ffd98a', .35, .35, -.12], ['#bfe0ff', -.2, -.5, .06], ['#ffc2c2', .45, -.55, -.08]].forEach(([c, x, y, r]) => {
  mesh(new THREE.PlaneGeometry(.75, .75), std(c), 3.4 + x, 1.8 + y, WALL_Z + .15, { cast: false }).rotation.z = r;
});

// mailboxes: one each side
const BOXES = COLORS.map(color => {
  const side = SIDE[color], x = side * BOX_X, c = COL[color];
  const g = new THREE.Group(); g.position.set(x, BOX_Y, 0); scene.add(g);
  mesh(new THREE.BoxGeometry(1.7, 1.9, 1.4), [std(c), std(c), std(c), std(c), std('#fff', { map: boxFrontTex(color) }), std(c)], 0, 0, 0, { parent: g });
  mesh(new THREE.CylinderGeometry(.85, .85, 1.4, 32), std(new THREE.Color(c).multiplyScalar(.85)), 0, .95, 0, { parent: g }).rotation.x = Math.PI / 2;
  mesh(new THREE.BoxGeometry(1.2, .34, .08), std('#c9a24a', { metalness: .5, roughness: .4 }), 0, .62, .72, { parent: g });
  mesh(new THREE.BoxGeometry(1.02, .16, .1), std('#1b1420'), 0, .62, .73, { cast: false, parent: g });
  mesh(new THREE.CylinderGeometry(.16, .2, (BOX_Y - .95) - FLOOR_Y, 16), std('#5b5f6b', { metalness: .4, roughness: .5 }), x, (BOX_Y - .95 + FLOOR_Y) / 2, 0);
  mesh(new THREE.BoxGeometry(.08, .9, .12), std('#e94b3c'), x + side * .9, BOX_Y + .6, .3).rotation.z = side * -.25;
  return { color, side, group: g, pulse: 0, slot: new THREE.Vector3(x, SLOT_Y, .75) };
});
const boxOn = side => BOXES.find(b => b.side === side);

// sort zone: drawn behind the lane, so shifted to line up on screen with the hit window
const ZONE_Z = -1.1;
const zone = { band: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .22, depthWrite: false }),
  edge: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .9 }),
  mid: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .45 }), glow: 0 };
mesh(new THREE.PlaneGeometry(5, ZONE_H * 2), zone.band, 0, alignY(ZONE_Y, ZONE_Z), ZONE_Z, { cast: false, recv: false });
for (const dy of [-ZONE_H, ZONE_H]) mesh(new THREE.BoxGeometry(5, .06, .06), zone.edge, 0, alignY(ZONE_Y + dy, ZONE_Z + .05), ZONE_Z + .05, { cast: false, recv: false });
mesh(new THREE.BoxGeometry(5, .03, .03), zone.mid, 0, alignY(ZONE_Y, ZONE_Z + .05), ZONE_Z + .05, { cast: false, recv: false });
const IDLE = new THREE.Color('#ffffff'), HOT = new THREE.Color('#ffd23f');

// inbox rack: three queued items
const HOP_Y = 6.6, shelfY = i => HOP_Y + 2.2 - i * .86;
mesh(new THREE.BoxGeometry(3.2, 3.1, .2), std('#a86d42'), 0, HOP_Y + 1.15, -1.1);
for (const s of [-1, 1]) {
  mesh(new THREE.BoxGeometry(.22, 3.1, 1.9), std('#8f5a33'), s * 1.6, HOP_Y + 1.15, -.15);
  for (let i = 0; i < 3; i++) mesh(new THREE.BoxGeometry(.4, .06, 1.6), std('#c08a5c'), s * 1.35, shelfY(i) - .09, -.2, { cast: false });
}
mesh(new THREE.BoxGeometry(3.4, .25, 2), std('#7a4a2a'), 0, HOP_Y + 2.8, -.15);

// items: letters (one swipe) and parcels (two swipes)
const GEO = { feather: new THREE.BoxGeometry(2.7, .01, 1.35), letter: new THREE.BoxGeometry(2.3, .1, 1.5), parcel: new THREE.BoxGeometry(1.5, 1, 1.25), bundle: new THREE.BoxGeometry(2.3, .3, 1.5), flip: new THREE.BoxGeometry(1.15, 1.7, 1.05) };
GEO.crate = GEO.flip; // a flip box once it is the right way up
GEO.pair = new THREE.BoxGeometry(2.3, .33, 1.5);
// Junk mail: a glossy neon ad leaflet, zigzag-folded, with a starburst sticker sticking out past its edge.
// No words: neon colours, the zigzag and the burst say "advert". Slapped down, it crumples into a ball.
const NEON = { pink: '#ff3fa4', lime: '#b8f03a', cyan: '#29d3ff', yellow: '#ffe14a' };
const adTex = i => canvasTex(256, 400, (g, w, h) => {
  const bg = [NEON.pink, NEON.lime, NEON.cyan][i]; g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,.25)'; for (let y = -w; y < h; y += 46) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + w * .6); g.lineTo(w, y + w * .6 + 18); g.lineTo(0, y + 18); g.fill() }
  if (i === 0) { // grinning mascot in sunglasses
    g.fillStyle = NEON.yellow; g.beginPath(); g.arc(w / 2, h / 2, 92, 0, 7); g.fill();
    g.fillStyle = '#1b1420'; g.beginPath(); g.roundRect(w / 2 - 70, h / 2 - 40, 60, 34, 10); g.roundRect(w / 2 + 10, h / 2 - 40, 60, 34, 10); g.fill(); g.fillRect(w / 2 - 12, h / 2 - 30, 24, 8);
    g.strokeStyle = '#1b1420'; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.arc(w / 2, h / 2 + 12, 48, .25, Math.PI - .25); g.stroke();
  }
  if (i === 1) { // big price tag
    g.fillStyle = NEON.pink; g.beginPath(); g.moveTo(60, 130); g.lineTo(150, 110); g.lineTo(210, 210); g.lineTo(150, 300); g.lineTo(60, 280); g.closePath(); g.fill();
    g.fillStyle = bg; g.beginPath(); g.arc(160, 205, 16, 0, 7); g.fill();
    g.fillStyle = '#fff'; for (let k = 0; k < 3; k++) star(g, 50 + k * 70, 350, 16);
  }
  if (i === 2) { // coupon: dashed cut line, scissors, barcode
    g.setLineDash([16, 12]); g.strokeStyle = '#1b1420'; g.lineWidth = 6; g.strokeRect(24, 60, w - 48, h - 120); g.setLineDash([]);
    g.fillStyle = '#fff'; g.fillRect(52, 150, w - 104, 110); g.fillStyle = '#1b1420';
    for (let x = 64; x < w - 64; x += 9) g.fillRect(x, 162, (x * 7) % 3 + 2, 86);
    g.beginPath(); g.arc(44, 52, 12, 0, 7); g.arc(44, 80, 12, 0, 7); g.fill();
  }
});
const AD_MATS = [0, 1, 2].map(i => { const top = new THREE.MeshStandardMaterial({ map: adTex(i), roughness: .18, metalness: .05 }), side = std(['#ff3fa4', '#b8f03a', '#29d3ff'][i], { roughness: .2 }); return [side, side, top, side, side, side] });
const PANEL_GEO = new THREE.BoxGeometry(.82, .03, 1.35);
const burstShape = new THREE.Shape(); for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2, rr = i % 2 ? .24 : .42; burstShape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr) }
const BURST_GEO = new THREE.ShapeGeometry(burstShape); BURST_GEO.rotateX(-Math.PI / 2);
const BURST_MAT = new THREE.MeshStandardMaterial({ color: NEON.yellow, roughness: .25, side: THREE.DoubleSide });
const BALL_GEO = new THREE.IcosahedronGeometry(.32, 1);
{ const p = BALL_GEO.attributes.position; for (let i = 0; i < p.count; i++) { const k = .8 + Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1) * .4; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k) } BALL_GEO.computeVertexNormals() }
const BALL_MATS = [NEON.pink, NEON.lime, NEON.cyan].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: .5, flatShading: true }));
// Message in a bottle: a thick green glass bottle standing upright (so its direction can't look like a hint),
// corked, with the rolled-up letter inside in its mailbox colour and pattern, so you can see where it goes
// before opening it. Hold to pop the cork.
const GLASS = new THREE.MeshStandardMaterial({ color: '#9fe0c4', roughness: .08, metalness: .1, transparent: true, opacity: .4, depthWrite: false });
const CORK = std('#b5814b', { roughness: .95 });
const SCROLL_MATS = Object.fromEntries(COLORS.map(c => [c, new THREE.MeshStandardMaterial({ roughness: .7, map: canvasTex(256, 128, (g, w, h) => {
  g.fillStyle = COL[c]; g.fillRect(0, 0, w, h); pattern(g, KIND[c], w, h, 34, 'rgba(255,255,255,.45)');
  g.fillStyle = '#fff8ea'; g.fillRect(0, 0, w, 12); g.fillRect(0, h - 12, w, 12); // paper edges at the ends of the roll
}) })]));
const BOTTLE_GEO = { body: new THREE.CylinderGeometry(.56, .56, 1.1, 28), base: new THREE.CylinderGeometry(.56, .5, .08, 28), shoulder: new THREE.CylinderGeometry(.2, .56, .32, 28),
  neck: new THREE.CylinderGeometry(.2, .2, .28, 20), lip: new THREE.TorusGeometry(.21, .05, 8, 20), cork: new THREE.CylinderGeometry(.2, .17, .3, 16), scroll: new THREE.CylinderGeometry(.33, .33, .92, 20) };
BOTTLE_GEO.lip.rotateX(Math.PI / 2);
function buildBottle(color) {
  const m = mesh(new THREE.BoxGeometry(1.2, 2, 1.2), HIDDEN6, 0, 0, 0, { cast: false }), glass = new THREE.Group(); m.add(glass);
  mesh(BOTTLE_GEO.scroll, SCROLL_MATS[color], 0, -.42, 0, { parent: m });
  mesh(BOTTLE_GEO.base, GLASS, 0, -.99, 0, { parent: glass });
  mesh(BOTTLE_GEO.body, GLASS, 0, -.4, 0, { parent: glass });
  mesh(BOTTLE_GEO.shoulder, GLASS, 0, .31, 0, { parent: glass });
  mesh(BOTTLE_GEO.neck, GLASS, 0, .61, 0, { parent: glass });
  mesh(BOTTLE_GEO.lip, GLASS, 0, .76, 0, { parent: glass });
  m.cork = mesh(BOTTLE_GEO.cork, CORK, 0, .86, 0, { parent: m }); m.glass = glass;
  return m;
}
function buildJunk() {
  const m = mesh(new THREE.BoxGeometry(2.4, .3, 1.35), HIDDEN6, 0, 0, 0, { cast: false });
  m.panels = [0, 1, 2].map(i => { const pn = mesh(PANEL_GEO, AD_MATS[i], (i - 1) * .76, i === 1 ? .1 : -.02, 0, { parent: m }); pn.rotation.z = (i - 1) * -.28 + (i === 1 ? 0 : 0); return pn });
  m.panels[0].rotation.z = .3; m.panels[1].rotation.z = -.3; m.panels[2].rotation.z = .3;
  mesh(BURST_GEO, BURST_MAT, -1.05, .12, -.52, { parent: m });
  return m;
}
const HALF = { feather: .01, letter: .05, unstamped: .05, parcel: .5, bundle: .15, flip: .85, crate: .85, redirect: .05, pair: .17, junk: .15, ball: .3, bottle: 1.02 };
const RACK_SCALE = { parcel: .62 }; // parcels sit smaller on the rack shelves, and grow as they drop
const MATS = { feather: {}, letter: {}, parcel: {}, unstamped: {}, flip: {} };
RACK_SCALE.unstamped = .55; RACK_SCALE.flip = .45; RACK_SCALE.bundle = .75; RACK_SCALE.bottle = .5;
for (const c of COLORS) {
  const side = std(new THREE.Color(COL[c]).multiplyScalar(.8)), top = std('#fff', { map: letterTex(c), roughness: .6 });
  MATS.letter[c] = [side, side, top, side, side, side];
  const blank = std('#fff', { map: letterTex(c, false), roughness: .6 }); MATS.unstamped[c] = [side, side, blank, side, side, side];
  const ps = std('#fff', { map: parcelSideTex(c) }), plain = std('#b88a50');
  const pe = std('#fff', { map: parcelEndTex(c) });
  MATS.parcel[c] = [pe, pe, std('#fff', { map: parcelTopTex(c) }), plain, ps, ps];
  const fe = std('#fff', { map: flipEndTex(c) }), ff = std('#fff', { map: flipFrontTex(c) });
  MATS.flip[c] = [plain, plain, fe, fe, ff, ff];
}
const featherTex = canvasTex(512, 200, (g, w, h) => {
  g.translate(0, h / 2);
  const vane = (sgn, fill) => { g.beginPath(); g.moveTo(40, 0); g.bezierCurveTo(140, sgn * 95, 380, sgn * 85, 490, sgn * 6); g.lineTo(490, 0); g.closePath(); g.fillStyle = fill; g.fill() };
  vane(-1, '#fdfaf3'); vane(1, '#f1ebdf');
  g.strokeStyle = 'rgba(150,130,110,.35)'; g.lineWidth = 2; // barbs
  for (let x = 70; x < 480; x += 14) for (const sgn of [-1, 1]) { const len = Math.sin((x - 40) / 450 * Math.PI) * 78; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + 18, sgn * len * .6, x + 34, sgn * len * .92); g.stroke() }
  g.fillStyle = '#fff'; g.clearRect(250, -90, 10, 60); g.clearRect(330, 20, 9, 70); // a couple of splits in the vane
  g.strokeStyle = '#d8c7ad'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(8, 0); g.lineTo(492, 0); g.stroke(); // quill
});
const hidden = new THREE.MeshBasicMaterial({ visible: false });
const featherMats = [hidden, hidden, new THREE.MeshStandardMaterial({ map: featherTex, transparent: true, alphaTest: .4, side: THREE.DoubleSide, roughness: .9 }), hidden, hidden, hidden];
MATS.feather = { red: featherMats, blue: featherMats };
// A bundle is four letters of one colour tied with twine; untied, it is a loose stack sent in with one swipe.
const HIDDEN6 = Array(6).fill(hidden);
const TWINE = std('#ffffff', { roughness: .5 }); // thick white cord, so the knot reads at a glance
const LOOP_GEO = new THREE.TorusGeometry(.3, .085, 10, 24), KNOT_GEO = new THREE.SphereGeometry(.17, 14, 12), TAIL_GEO = new THREE.BoxGeometry(.14, .04, .62);
const TWINE_X = new THREE.BoxGeometry(.15, .52, 1.82), TWINE_Z = new THREE.BoxGeometry(2.58, .52, .15); // wide enough that the fanned letters never poke through
// The pull ribbon: a loose end of the cord runs from the knot over the front edge and hangs below the bundle,
// and that's what you pull. Swiping down pulls it and the knot comes undone.
const PULL_TOP = new THREE.BoxGeometry(.13, .035, 1), PULL_DOWN = new THREE.BoxGeometry(.13, 1, .035);
function buildBundle(colors) { // one or two letters tied up with cord; the top letter is first
  const n = colors.length, h = n * .1 + .05, base = mesh(GEO.bundle, HIDDEN6, 0, 0, 0, { cast: false });
  colors.forEach((c, i) => mesh(GEO.letter, MATS.letter[c], n > 1 ? (i ? .09 : -.09) : 0, (n - 1) * .05 - i * .1, n > 1 ? (i ? .04 : -.04) : 0, { parent: base }));
  mesh(TWINE_X, TWINE, 0, 0, 0, { parent: base }).scale.y = h / .52; mesh(TWINE_Z, TWINE, 0, 0, 0, { parent: base }).scale.set(n > 1 ? 1 : 2.4 / 2.58, h / .52, 1); // hugs the letters
  const top = h / 2 + .06, bow = new THREE.Group(); bow.position.y = top; base.add(bow); base.bow = bow; // a big bow on top: two loops, two tails
  for (const s of [-1, 1]) {
    const loop = mesh(LOOP_GEO, TWINE, s * .3, .2, 0, { parent: bow }); loop.rotation.z = s * .5; loop.scale.set(1, 1, .6);
    const tail = mesh(TAIL_GEO, TWINE, s * .22, -.03, .3, { parent: bow }); tail.rotation.set(-.35, s * .5, 0);
  }
  mesh(KNOT_GEO, TWINE, 0, 0, 0, { parent: bow });
  const pull = new THREE.Group(); pull.position.set(0, top - .02, 0); base.add(pull); base.pull = pull; pull.userData.noBox = true; // starts at the middle of the knot
  mesh(PULL_TOP, TWINE, .15, 0, .47, { parent: pull }).rotation.y = .31;
  const hang = new THREE.Group(); hang.position.set(.3, 0, .94); pull.add(hang); pull.hang = hang; // swings as it falls
  mesh(PULL_DOWN, TWINE, 0, -.5, 0, { parent: hang });
  pull.end = mesh(KNOT_GEO, TWINE, 0, -1, 0, { parent: hang }); pull.end.scale.setScalar(.55); // a little knot at the end
  return base;
}
// An unstamped letter has a rubber stamp hovering over its empty stamp corner.
const TOOL = { pad: new THREE.BoxGeometry(.5, .08, .42), block: new THREE.BoxGeometry(.54, .16, .46), handle: new THREE.CylinderGeometry(.07, .09, .3, 12), knob: new THREE.SphereGeometry(.13, 14, 10) };
const TOOL_MAT = { block: std('#9a643c'), handle: std('#7a4a2a'), knob: std('#2b2233', { roughness: .4 }) };
const TOOL_SPOT = new THREE.Vector3(.7, .42, -.25); // over the stamp corner of the letter's top face
function buildTool(color) {
  const g = new THREE.Group(); g.position.copy(TOOL_SPOT); g.scale.setScalar(1.6);
  mesh(TOOL.pad, std(new THREE.Color(COL[color]).multiplyScalar(.7)), 0, 0, 0, { parent: g });
  mesh(TOOL.block, TOOL_MAT.block, 0, .12, 0, { parent: g });
  mesh(TOOL.handle, TOOL_MAT.handle, 0, .35, 0, { parent: g });
  mesh(TOOL.knob, TOOL_MAT.knob, 0, .55, 0, { parent: g });
  return g;
}
const STICKER = { geo: new THREE.BoxGeometry(1.55, .02, 1), tab: new THREE.BoxGeometry(.42, .02, .34) };
function buildSpecial(kind, color) {
  if (kind === 'redirect') { // a letter with a "moved" sticker in the other colour, one corner curled up
    const m = mesh(GEO.letter, MATS.letter[color]), o = OTHER[color], dir = SIDE[o];
    const side = std(COL[o]), top = std('#fff', { map: stickerTex(o, dir), roughness: .5 });
    const st = mesh(STICKER.geo, [side, side, top, side, side, side], 0, .065, .05, { parent: m });
    const tab = mesh(STICKER.tab, side, dir * .62, .14, .42, { parent: m }); tab.rotation.z = -dir * .6;
    return Object.assign(m, { sticker: [st, tab] });
  }
}
// Stacked letters: 2 or 3 stuck together, top first. Each lower letter sticks out further to the front,
// so every colour in the stack shows from the rack onward.
const LAYER = [[0, -.08, -.03], [.3, .12, .06], [-.3, .3, -.06]]; // x, z, rotation per layer, top down
const layerY = (n, i) => (n - 1) * .055 - i * .11;
function buildPair(colors) {
  const n = colors.length, m = mesh(GEO.pair, HIDDEN6, 0, 0, 0, { cast: false });
  colors.forEach((c, i) => { const [x, z, ry] = LAYER[i]; mesh(GEO.letter, MATS.letter[c], x, layerY(n, i), z, { parent: m }).rotation.y = ry });
  return m;
}
function pairColors(top) { // two letters always differ; three are never all the same colour
  const n = Math.random() < .4 ? 3 : 2, colors = [top];
  while (colors.length < n) colors.push(COLORS[Math.random() * 2 | 0]);
  if (colors.every(c => c === top)) colors[n - 1] = OTHER[top];
  return colors;
}
function makeItem(kind, color, wrap) {
  const L = makeItemRaw(kind, color, wrap); L.special = kind !== 'letter'; return L;
}
function makeItemRaw(kind, color, wrap) {
  if (kind === 'bottle') return { mesh: buildBottle(color), kind, color, state: 'queued', t: 0, y: 0, vy: 0, parked: 0, open: 0, hang: 0, phase: Math.random() * Math.PI * 2 };
  if (kind === 'junk') return { mesh: buildJunk(), kind, color, state: 'queued', t: 0, y: 0, vy: 0, parked: 0, open: 0, hang: 0, phase: Math.random() * Math.PI * 2 };
  if (kind === 'pair') {
    const colors = pairColors(color);
    return { mesh: buildPair(colors), colors, kind, color, state: 'queued', t: 0, y: 0, vy: 0, parked: 0, open: 0, hang: 0, phase: Math.random() * Math.PI * 2 };
  }
  if (kind === 'bundle') { // usually one letter; sometimes two (any colours), each sorted after the pull
    const colors = Math.random() < .35 ? [color, randColor()] : [color];
    return { mesh: buildBundle(colors), colors, kind, color, wrap: true, state: 'queued', t: 0, y: 0, vy: 0, parked: 0, open: 0, hang: 0, phase: Math.random() * Math.PI * 2 };
  }
  if (kind === 'unstamped') {
    const m = mesh(GEO.letter, MATS.unstamped[color]), tool = buildTool(color); m.add(tool);
    return { mesh: m, tool, kind, color, state: 'queued', t: 0, y: 0, vy: 0, parked: 0, open: 0, hang: 0, phase: Math.random() * Math.PI * 2 };
  }
  const m = kind === 'redirect' ? buildSpecial(kind, color) : mesh(GEO[kind], MATS[kind][color]); if (kind === 'feather') m.castShadow = false;
  if (kind === 'flip') m.rotation.z = Math.PI;
  return { mesh: m, kind, color, wrap, rotZ: kind === 'flip' ? Math.PI : 0, state: 'queued', t: 0, y: 0, vy: 0, parked: 0, open: 0, phase: Math.random() * Math.PI * 2 };
}
function own(L) { // give an item its own materials, so it can fade or flash alone
  const copy = m => Array.isArray(m) ? m.map(copy) : Object.assign(m.clone(), { transparent: true });
  if (!L.owned) { L.mesh.traverse(o => { if (o.material) o.material = copy(o.material) }); L.owned = true }
  const all = []; L.mesh.traverse(o => { if (o.material) all.push(...[].concat(o.material)) }); return all;
}
const fade = (L, o) => { for (const m of own(L)) m.opacity = o; const sh = o > .9 && L.kind !== 'feather'; L.mesh.traverse(x => { if (x !== L.mesh || !['bundle', 'stack'].includes(L.kind)) x.castShadow = sh }) };
function removeItem(L) { scene.remove(L.mesh); if (L.owned) own(L).forEach(m => m.dispose()); L.state = 'gone' }

// confetti
const confettiGeo = new THREE.PlaneGeometry(.16, .16);
const confettiMat = Object.fromEntries(COLORS.map(c => [c, new THREE.MeshBasicMaterial({ color: COL[c], side: THREE.DoubleSide })]));
confettiMat.twine = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
const goldMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', side: THREE.DoubleSide });
let confetti = [];
function burst(pos, color, n) {
  for (let i = 0; i < n; i++) {
    const m = mesh(confettiGeo, i % 3 ? confettiMat[color] : goldMat, pos.x, pos.y, pos.z + .2, { cast: false, recv: false });
    confetti.push({ m, vx: (Math.random() - .5) * 6, vy: 2 + Math.random() * 5, vz: Math.random() * 2, spin: (Math.random() - .5) * 20, life: .7 + Math.random() * .3 });
  }
}

// ---------- audio ----------
let actx;
function tone(freq, dur, type = 'triangle', vol = .15, delay = 0) {
  if (!actx) return;
  const t = actx.currentTime + delay, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur);
}
const sfx = {
  perfect: () => { tone(784, .12); tone(1175, .18, 'triangle', .15, .07) },
  good: () => tone(659, .14),
  thud: () => { tone(220, .12, 'sine', .25); tone(330, .08, 'triangle', .1, .02) },
  tick: () => tone(660, .08, 'triangle', .12),
  wrong: () => { tone(180, .25, 'sawtooth', .08); tone(140, .3, 'sawtooth', .08, .08) },
  miss: () => tone(130, .3, 'square', .06),
  early: () => tone(330, .08, 'square', .05),
  slap: () => { tone(120, .1, 'sine', .35); tone(700, .06, 'square', .05); tone(380, .12, 'sawtooth', .04, .05) },
  tutorial: () => { tone(660, .09, 'sine', .1); tone(990, .14, 'sine', .08, .08) },
  flip: () => { tone(300, .08, 'triangle', .12); tone(450, .1, 'triangle', .12, .06) },
  peel: () => { tone(1400, .05, 'square', .04); tone(900, .08, 'square', .04, .03) },
  pop: () => { tone(1100, .05, 'square', .07); tone(520, .09, 'sine', .25, .01); tone(1500, .12, 'sine', .06, .05) },
  stamp: () => { tone(90, .12, 'sine', .35); tone(600, .05, 'square', .05, .02) },
  unwrap: () => { tone(523, .08); tone(659, .08, 'triangle', .14, .05); tone(988, .16, 'triangle', .14, .1) },
  over: () => { tone(392, .2); tone(330, .2, 'triangle', .15, .18); tone(262, .4, 'triangle', .15, .36) },
};

// ---------- UI ----------
const $ = id => document.getElementById(id);
const ui = { score: $('score'), combo: $('combo'), lives: [...$('lives').children], hint: $('hint'), title: $('title'), over: $('over'), final: $('final'), best: $('best') };
let best = 0; try { best = +localStorage.getItem('mailrush.best') || 0 } catch { }
function screenPos(v) { const p = v.clone().project(cam); return [(p.x + 1) / 2 * phone.clientWidth, (1 - p.y) / 2 * phone.clientHeight] }
function pop(text, sub, world, color) {
  const el = document.createElement('div'); el.className = 'pop'; el.style.setProperty('--c', color);
  el.textContent = text; if (sub) { const s = document.createElement('small'); s.textContent = sub; el.append(s) }
  const [x, y] = screenPos(world); el.style.left = Math.min(Math.max(x, 80), phone.clientWidth - 80) + 'px'; el.style.top = y + 'px';
  el.addEventListener('animationend', () => el.remove()); phone.append(el);
}
const popAt = side => new THREE.Vector3(side * 1.6, ZONE_Y + 2.4, 0);
const mult = () => Math.min(8, 1 + Math.floor(game.combo / 5));
function renderHud() {
  ui.score.textContent = game.score.toLocaleString('en-US');
  ui.combo.classList.toggle('off', game.combo < 2);
  ui.combo.innerHTML = `<span>Combo ${game.combo}</span>×${mult()}`;
  ui.lives.forEach((s, i) => s.classList.toggle('lost', i >= game.lives));
}

// ---------- game state ----------
let game, items = [], rack = [], last = performance.now();
const stats = { unwrapped: 0, lost: 0 }; // shown only with ?bot
let lastColor, repeat = 0;
function randColor() { // no more than three of one colour in a row
  let c; do c = COLORS[Math.random() * 2 | 0]; while (c === lastColor && repeat >= 2);
  repeat = c === lastColor ? repeat + 1 : 0; lastColor = c; return c;
}
// ---------- debug options: which falling objects can appear, and test helpers ----------
const KINDS = ['letter', 'unstamped', 'flip', 'parcel', 'bundle', 'redirect', 'pair', 'bottle', 'junk', 'feather'];
const cfg = { letter: true, unstamped: true, flip: true, redirect: false, pair: true, parcel: true, bundle: true, bottle: true, junk: false, feather: true, early: true, godmode: false };
try { Object.assign(cfg, JSON.parse(localStorage.getItem('mailrush.debug') || '{}')) } catch { }
if ((cfg.v || 0) < 3) { cfg.redirect = false; cfg.junk = false } // shelved ideas are off by default, even in older saved settings
if ((cfg.v || 0) < 4) { cfg.early = true; cfg.v = 4 } // mixing every kind in from the start became the default
if (params.has('only')) { const only = params.get('only').split(','); for (const k of KINDS) cfg[k] = only.includes(k); cfg.early = true } // test hook
const kindKey = L => L.kind;
function makeRandom() {
  const color = randColor(), t = game?.time || 0;
  const w = { letter: 0 };
  const intro = game?.intro || INTRO, early = cfg.early && game?.mode !== 'diary';
  for (const k of Object.keys(INTRO)) w[k] = early ? .12 : intro[k] ? shareOf(k, t, intro) : 0;
  w.letter = Math.max(.1, 1 - Object.values(w).reduce((a, b) => a + b, 0));
  if (game?.state === 'play' && !early) {
    const active = [...rack, ...items.filter(L => ['fall', 'toPark', 'parked'].includes(L.state))].filter(L => L.special).length;
    if (active >= specialCap(t) && cfg.letter) return makeItem('letter', color); // the cap is reached: plain letters until one clears // a kind that just unlocked comes next, once
    const fresh = Object.keys(intro).find(k => cfg[k] && t >= intro[k][0] && !game.introduced[k]);
    if (fresh) { game.introduced[fresh] = true; return makeItem(fresh, color, fresh === 'bundle') }
  }
  for (const k of KINDS) if (!cfg[k]) w[k] = 0;
  let total = KINDS.reduce((a, k) => a + w[k], 0);
  if (!total) { // only kinds that haven't unlocked yet (or none at all) are on: use what is on, evenly
    const on = KINDS.filter(k => cfg[k]); for (const k of on.length ? on : ['letter']) w[k] = 1;
    total = KINDS.reduce((a, k) => a + w[k], 0);
  }
  let r = Math.random() * total, pick = 'letter';
  for (const k of KINDS) if (w[k] && (r -= w[k]) < 0) { pick = k; break }
  return makeItem(pick, color, pick === 'bundle');
}
function fillRack() { while (rack.length < 3) { const L = makeRandom(), k = RACK_SCALE[L.kind] || 1; L.mesh.scale.setScalar(k); L.mesh.position.set(0, shelfY(2 - rack.length) + HALF[L.kind] * k - .05, 0); rack.unshift(L) } }
function refreshRack() { // swap out queued objects whose kind was just switched off
  rack.forEach((L, i) => {
    if (cfg[kindKey(L)]) return;
    const N = makeRandom(); N.mesh.position.copy(L.mesh.position); removeItem(L); rack[i] = N;
  });
}
const dbg = { panel: $('debug'), open: false };
for (const box of dbg.panel.querySelectorAll('input[data-k]')) {
  box.checked = !!cfg[box.dataset.k];
  box.addEventListener('change', () => {
    cfg[box.dataset.k] = box.checked;
    try { localStorage.setItem('mailrush.debug', JSON.stringify(cfg)) } catch { }
    if (KINDS.includes(box.dataset.k)) refreshRack();
    dbg.panel.querySelector('.warn').hidden = KINDS.some(k => cfg[k]);
  });
}
dbg.panel.querySelector('.warn').hidden = KINDS.some(k => cfg[k]);
const paused = () => gl.lost || set.open || dbg.open || diary.open || count.left > 0; // the debug panel, the diary cards and the countdown stop the game
// Back to play after an interruption: 3, 2, 1 first.
const count = { left: 0, el: $('count'), shown: 0 };
function countdown() { if (game?.state === 'play') { count.left = 1.8; count.shown = 0 } }
function tickCountdown(dt) {
  if (count.left <= 0 || dbg.open || set.open || diary.open) return;
  count.left -= dt; const n = Math.ceil(count.left / .6);
  if (n !== count.shown) { count.shown = n; count.el.textContent = ''; if (n > 0) { count.el.append(Object.assign(document.createElement('span'), { textContent: n })); sfx.tick() } } // a fresh element per number restarts its animation
  if (count.left <= 0) { count.el.textContent = ''; last = performance.now() }
}
function setDebug(open) { const was = dbg.open; dbg.open = open; dbg.panel.classList.toggle('off', !open); if (!open) { last = performance.now(); if (was) countdown() } }

// ---------- settings (for players): graphics quality ----------
const set = { panel: $('settings'), open: false };
$('setVer').textContent = versionText;
function showGfx() { for (const b of set.panel.querySelectorAll('[data-gfx]')) b.classList.toggle('on', +b.dataset.gfx === gfx) }
function openSettings(crashed = false) {
  if (dbg.open) setDebug(false);
  crumb('settings', crashed ? 'open after crash' : 'open'); $('setCrash').hidden = !crashed; set.open = true; showGfx(); set.panel.classList.remove('off');
}
function closeSettings() { if (!set.open) return; set.open = false; set.panel.classList.add('off'); last = performance.now(); countdown() }
$('setBtn').addEventListener('click', () => set.open ? closeSettings() : openSettings());
$('setClose').addEventListener('click', closeSettings);
$('setDebug').addEventListener('click', () => { set.open = false; set.panel.classList.add('off'); setDebug(true) }); // straight over, the game stays paused
for (const b of set.panel.querySelectorAll('[data-gfx]')) b.addEventListener('click', () => {
  const n = +b.dataset.gfx; if (n === gfx) return;
  gfx = n; try { localStorage.setItem('mailrush.gfx', n) } catch { } track('graphics', { level: ['high', 'medium', 'low'][n] }); crumb('settings', 'graphics ' + ['high', 'medium', 'low'][n]);
  swapRenderer(); showGfx();
});
if (params.has('settings')) setTimeout(() => openSettings(params.get('settings') === 'crash'), 300); // test hook
$('dbgReset').addEventListener('click', () => { // wipes the save file: best score, seen tutorials, debug settings
  if (!confirm('Reset the save file? This clears your best score, the tutorials you have seen, and these debug settings.')) return;
  try { Object.keys(localStorage).filter(k => k.startsWith('mailrush.')).forEach(k => localStorage.removeItem(k)) } catch { }
  location.reload();
});
$('dbgClose').addEventListener('click', () => setDebug(false));
if (params.has('debug')) setDebug(true); // ?debug opens the panel on load

function newGame(mode = 'endless') {
  crumb('game', 'run start', { mode, graphics: gfx });
  for (const L of [...items, ...rack]) removeItem(L);
  items = []; rack = []; phys = null;
  game = { state: 'play', mode, sorted: 0, score: 0, combo: 0, lives: 3, time: 0, spawn: .8, endT: 0, introduced: {}, intro: mode === 'diary' ? diarySchedule() : INTRO };
  if (mode === 'diary') for (const k in game.intro) if (game.intro[k][0] === 0) game.introduced[k] = true; // read chapters: already in the mix
  fillRack(); renderHud(); ui.hint.classList.remove('off');
  if (mode === 'diary' && !diary.read.has(CHAPTERS[0].id)) openChapter(CHAPTERS[0]);
}
function dropNext() {
  const L = rack.pop(); L.state = 'fall'; L.t = 0; L.y = L.mesh.position.y; items.push(L); crumb('item', `${L.kind} ${L.color}`);
  if (game.mode === 'diary' && !game.chapterWait) { const ch = CHAPTERS.find(c => c.kind === L.kind && !diary.read.has(c.id)); if (ch) game.chapterWait = { L, ch, t: 0 } } // a new object: its story once the player has dealt with it
  const N = makeRandom(); N.mesh.position.set(0, shelfY(0), 0); N.mesh.scale.setScalar(.01); rack.unshift(N);
}
function loseLife(reason, side, color) {
  if (tut.state) return; // the tutorial can't cost a stamp
  crumb('swipe', reason);
  stats.lost++; game.cause = reason.replace('!', '').toLowerCase();
  game.combo = 0; if (!cfg.godmode) game.lives = Math.max(0, game.lives - 1); renderHud();
  pop(reason, '', popAt(side), color);
  phone.classList.remove('shake'); void phone.offsetWidth; phone.classList.add('shake');
  navigator.vibrate?.(90);
  if (game.lives === 0) beginEnding();
}
function beginEnding() {
  // everything in the air drops at once, the rack empties right after, and it all tumbles onto the floor
  game.state = 'ending'; game.endT = 0; sfx.over(); startPhysics();
  for (const L of items) if (['fall', 'miss', 'pass', 'parked'].includes(L.state)) {
    const wasParked = L.state === 'parked';
    L.state = 'drop'; L.parked = 0; L.y = L.mesh.position.y;
    L.vy = wasParked ? 0 : -speedAt(game.time); L.grav = 34;
  }
  rack.slice().reverse().forEach((L, i) => { L.state = 'drop'; L.y = L.mesh.position.y; L.t = 0; L.delay = i * .09; L.vy = 0; L.grav = 34; items.push(L) });
  rack = [];
}
function endGame() {
  crumb('game', 'game over', { score: game.score });
  game.state = 'over';
  track('run-end', { mode: game.mode === 'diary' ? 'story' : 'endless', score: game.score, seconds: Math.round(game.time), cause: game.cause || 'none', chapters: diary.read.size });
  if (game.score > best) { best = game.score; try { localStorage.setItem('mailrush.best', best) } catch { } }
  ui.final.textContent = game.score.toLocaleString('en-US');
  ui.best.textContent = game.score >= best && best > 0 ? 'New best!' : 'Best ' + best.toLocaleString('en-US');
  const prog = $('diaryProg'); prog.hidden = game.mode !== 'diary';
  prog.textContent = diary.read.size >= CHAPTERS.length ? 'You have read the whole dev diary. Thanks for playing!' : `Dev diary: ${diary.read.size} of ${CHAPTERS.length} chapters. The next one is waiting.`;
  ui.over.classList.remove('off');
}

// A swipe always acts on the lowest item still waiting to be sorted (a parcel parked at a box first).
function nextTarget() {
  let t = null;
  for (const L of items) if ((L.state === 'fall' || L.state === 'parked') && (!t || L.parked > t.parked || (L.parked === t.parked && L.y < t.y))) t = L;
  return t;
}
function swipe(side) {
  if (game?.state !== 'play' || paused() || !tutGate('swipe', side)) return;
  ui.hint.classList.add('off');
  const L = nextTarget(), box = boxOn(side);
  if (L && L.state === 'parked') { // second push for a parcel
    if (side === L.box.side) {
      L.state = 'fly'; L.t = 0; L.from = L.mesh.position.clone(); L.rz = L.mesh.rotation.z; L.right = true; L.bonus = true; L.parked = 0;
      const pts = 30 * mult(); game.score += pts; renderHud(); sfx.perfect(); pop('In!', '+' + pts, popAt(side), COL[L.color]);
    } else { L.state = 'bounce'; L.parked = 0; L.t = 0; L.vx = side * 2; L.vy = 4; sfx.wrong(); loseLife('Wrong way!', -side, '#6b5b4b') }
    return;
  }
  if (L && L.kind === 'feather') { // feathers are not mail
    L.state = 'bounce'; L.t = 0; L.vx = side * 4; L.vy = 3; sfx.wrong(); navigator.vibrate?.(60);
    loseLife('Not mail!', side, '#9a7b55'); return;
  }
  if (L && L.kind === 'junk') { // junk is not sorted, it is slapped down
    L.state = 'bounce'; L.t = 0; L.vx = side * 3; L.vy = 4; sfx.wrong(); navigator.vibrate?.(60);
    loseLife("That's junk!", side, NEON.pink); return;
  }
  if (L && L.kind === 'flip') { // swiped sideways while still upside down
    L.state = 'bounce'; L.t = 0; L.vx = side * 3; L.vy = 4; sfx.wrong(); navigator.vibrate?.(60);
    loseLife('Upside down!', side, '#6b5b4b'); return;
  }
  if (L && L.kind === 'unstamped') { // swiped before it was stamped
    L.state = 'bounce'; L.t = 0; L.vx = side * 3; L.vy = 4; sfx.wrong(); navigator.vibrate?.(60);
    loseLife('No stamp!', side, '#6b5b4b'); return;
  }
  if (L && L.kind === 'bottle') { // swiped before the cork was popped
    L.state = 'bounce'; L.t = 0; L.vx = side * 3; L.vy = 4; sfx.wrong(); navigator.vibrate?.(60);
    loseLife('Still corked!', side, '#6b5b4b'); return;
  }
  if (L && L.kind === 'bundle') { // swiped before it was opened
    L.state = 'bounce'; L.t = 0; L.vx = side * 3; L.vy = 4; sfx.wrong(); navigator.vibrate?.(60);
    loseLife('Still tied!', side, WRAP_ACCENT); return;
  }
  const d = L ? L.y - ZONE_Y : Infinity;
  if (!L) { sfx.early(); return } // empty lane: nothing to judge
  if (Math.abs(d) > HIT) { // too early: no second try, the object flies off to the side
    L.state = 'fling'; L.parked = 0; L.t = 0; L.vx = side * 17; L.vy = 3.5; L.side = side; sfx.early(); navigator.vibrate?.(60);
    loseLife('Too early!', side, '#8a7a6a'); return;
  }
  const right = box.color === L.color, perfect = Math.abs(d) <= PERFECT;
  if (L.kind === 'redirect') { // first swipe peels the sticker off toward its arrow
    if (right) { L.state = 'bounce'; L.t = 0; L.vx = side * 3; L.vy = 4; sfx.wrong(); navigator.vibrate?.(60); loseLife('Peel it first!', side, '#6b5b4b'); return }
    peel(L, side); return;
  }
  L.from = L.mesh.position.clone(); L.rz = L.mesh.rotation.z; L.t = 0;
  L.box = box; L.right = right;
  if (!right) { L.state = 'fly'; sfx.wrong(); navigator.vibrate?.(60); loseLife('Wrong box!', side, '#6b5b4b'); return }
  game.combo++; game.sorted++; const pts = ((perfect ? 50 : 20) + (L.wrap || L.extra ? 20 : 0)) * mult(); game.score += pts;
  if (game.combo % 5 === 0) { ui.combo.classList.remove('bump'); void ui.combo.offsetWidth; ui.combo.classList.add('bump') }
  renderHud(); (perfect ? sfx.perfect : sfx.good)(); L.perfect = perfect;
  const grade = perfect ? 'Perfect!' : 'Good'; crumb('swipe', `${grade} ${L.kind}`, { score: game.score });
  if (L.kind === 'parcel') { L.state = 'toPark'; pop(grade, 'Again ' + (side < 0 ? '←' : '→'), popAt(side), COL[L.color]) }
  else if (L.kind === 'pair') { split(L, box, perfect); pop(grade, 'Next ' + (SIDE[L.color] < 0 ? '←' : '→'), popAt(side), COL[box.color]) }
  else { L.state = 'fly'; pop(grade, '+' + pts, popAt(side), COL[L.color]) }
}

function popBottle(L) { // pop! the cork shoots off, the glass drops away, and the letter unrolls and hangs a moment
  stats.popped = (stats.popped || 0) + 1;
  const old = L.mesh, cork = old.cork, glass = old.glass, base = new Map();
  for (const part of [cork, glass]) { scene.attach(part); part.traverse(o => { if (o.material) { o.material = Object.assign(o.material.clone(), { transparent: true }); base.set(o, o.material.opacity) } }) }
  fx.push({ t: 0, vy: 7, step(dt) {
    this.t += dt; this.vy -= 22 * dt; const u = this.t / .6;
    cork.position.y += this.vy * dt; cork.position.x += 3 * dt; cork.rotation.z -= 14 * dt; cork.rotation.x += 6 * dt;
    glass.position.y -= (2 + this.t * 14) * dt; glass.rotation.z += dt * 2;
    for (const [o, a] of base) o.material.opacity = a * Math.max(0, 1 - u * u);
    if (u >= 1) { scene.remove(cork); scene.remove(glass); for (const o of base.keys()) o.material.dispose(); return false }
    return true;
  } });
  const m = mesh(GEO.letter, MATS.letter[L.color]); m.position.copy(old.position); m.rotation.copy(old.rotation); m.scale.set(.3, 1, .5);
  fx.push({ t: 0, step(dt) { this.t += dt; const u = Math.min(1, this.t / .22), e = 1 - (1 - u) ** 3; m.scale.set(.3 + .7 * e, 1, .5 + .5 * e); return u < 1 } });
  scene.remove(old); if (L.owned) own(L).forEach(x => x.dispose());
  Object.assign(L, { mesh: m, kind: 'letter', owned: false, extra: true, hang: STAMP_HANG, open: 0, caught: false });
  burst(m.position, L.color, 8); burst(m.position, 'twine', 6);
  sfx.pop(); pop('Pop!', '', new THREE.Vector3(0, L.y + 1.6, 0), COL[L.color]);
}
function unwrap(L) { // swiped down: the cord comes off and the letter (or two) hangs a moment, then each is sorted
  stats.unwrapped++;
  const old = L.mesh, two = L.colors.length > 1, m = two ? buildPair(L.colors) : mesh(GEO.letter, MATS.letter[L.color]), bow = old.bow;
  m.position.copy(old.position); m.rotation.copy(old.rotation);
  if (bow) { // the bow comes loose and spins up and away as it fades
    scene.attach(bow); bow.traverse(o => { if (o.material) o.material = Object.assign(o.material.clone(), { transparent: true }) });
    fx.push({ t: 0, step(dt) {
      this.t += dt; const u = this.t / .6;
      bow.rotation.y += dt * 22 * (1 - u * .5); bow.position.y += dt * 2.6; bow.scale.setScalar(1 + u * .5);
      bow.traverse(o => { if (o.material) o.material.opacity = Math.max(0, 1 - u * u) });
      if (u >= 1) { scene.remove(bow); bow.traverse(o => o.material?.dispose()); return false }
      return true;
    } });
  }
  const pull = old.pull;
  if (pull) { // the ribbon is yanked down and away
    scene.attach(pull); const mats = new Map(); pull.traverse(o => { if (o.material) { o.material = Object.assign(o.material.clone(), { transparent: true }); mats.set(o, 1) } });
    fx.push({ t: 0, vy: -6, step(dt) {
      this.t += dt; this.vy -= 40 * dt; const u = this.t / .45;
      pull.position.y += this.vy * dt; pull.position.z += 2 * dt; pull.hang.rotation.z += dt * 3;
      for (const o of mats.keys()) o.material.opacity = Math.max(0, 1 - u * u);
      if (u >= 1) { scene.remove(pull); for (const o of mats.keys()) o.material.dispose(); return false }
      return true;
    } });
  }
  scene.remove(old);
  if (L.owned) own(L).forEach(x => x.dispose());
  Object.assign(L, { mesh: m, kind: two ? 'pair' : 'letter', owned: false, hang: STAMP_HANG }); // two letters then sort like a stack
  burst(m.position, 'twine', 12); burst(m.position, L.color, 6);
  sfx.unwrap(); pop('Untied!', '', new THREE.Vector3(0, L.y + 1.6, 0), COL[L.color]);
}

// ---------- dev diary ----------
// A second mode that tells how the game was made. Objects come in the order they were built; the first time each one
// drops, the game pauses on its chapter. Read chapters are saved, so the next run picks up at the first unread one.
const diary = { open: null, el: $('diary'), read: new Set(), next: null };
try { diary.read = new Set(JSON.parse(localStorage.getItem('mailrush.diary') || '[]')) } catch { }
if (params.has('read')) diary.read = new Set(params.get('read').split(',')); // test hook: ?read=idea,parcel,… marks chapters as read
const DIARY_GAP = 20; // seconds between new objects in the diary
const TEXT_GAP = 8; // seconds of play before a chapter without an object, and the extra room it takes in the schedule
function diarySchedule() { // kind: [unlock second, starting share, usual share], like INTRO
  const out = {}; let at = 15;
  for (const c of CHAPTERS.slice(1)) {
    if (diary.read.has(c.id)) { if (c.kind) out[c.kind] = [0, INTRO[c.kind][2], INTRO[c.kind][2]]; continue }
    if (c.kind) { out[c.kind] = [at, INTRO[c.kind][1], INTRO[c.kind][2]]; at += DIARY_GAP } else at += TEXT_GAP; // read chapters: their object is in the mix from the start
  }
  diary.lastAt = 0;
  return out;
}
function nextTextChapter() { // a chapter without an object opens in its turn: once every chapter before it has been read
  for (const c of CHAPTERS.slice(1)) {
    if (diary.read.has(c.id)) continue;
    return c.kind || (c.letters || 0) > game.sorted ? null : c; // some wait for the player to sort a few letters first
  }
  return null;
}
function chapterSlides(c) {
  const track = $('dTrack'), dots = $('dDots'); track.textContent = ''; dots.textContent = '';
  for (const sl of c.slides) {
    const el = document.createElement('div'); el.className = 'slide';
    if (sl.tag) el.append(Object.assign(document.createElement('div'), { className: 'tag', textContent: sl.tag }));
    if (sl.text) el.append(Object.assign(document.createElement('p'), { textContent: sl.text }));
    if (sl.share) { // shares the address the game is played from, with the address below to copy like a code snippet
      const b = Object.assign(document.createElement('button'), { className: 'share', textContent: 'Share Link' });
      b.addEventListener('click', shareGame); el.append(b);
      const snip = Object.assign(document.createElement('div'), { className: 'snippet' });
      const code = Object.assign(document.createElement('code'), { textContent: gameUrl() });
      const copy = Object.assign(document.createElement('button'), { className: 'copy', title: 'Copy link', innerHTML: COPY_ICON });
      copy.setAttribute('aria-label', 'Copy link');
      copy.addEventListener('click', () => copyLink(copy, code));
      snip.append(code, copy); el.append(snip);
    }
    if (sl.timeline) { // the whole evening at a glance: every chapter's time, a dot in alternating mailbox colours
      const ol = document.createElement('ol'); ol.className = 'timeline';
      CHAPTERS.filter(ch => ch.timeline !== false).forEach((ch, k) => {
        const li = document.createElement('li'); if (ch === c) li.className = 'now';
        li.style.setProperty('--dot', k % 2 ? COL.red : COL.blue);
        li.append(Object.assign(document.createElement('b'), { textContent: ch.time || ch.when.split(', ')[1] || '' }), Object.assign(document.createElement('span'), { textContent: ch.title }));
        ol.append(li);
      });
      el.append(ol);
    }
    if (sl.img) {
      const f = document.createElement('figure'); f.append(Object.assign(document.createElement('img'), { src: sl.img, alt: sl.caption || '', draggable: false }));
      if (sl.caption) f.append(Object.assign(document.createElement('figcaption'), { textContent: sl.caption }));
      el.append(f);
    }
    track.append(el); dots.append(document.createElement('i'));
  }
}
const gameUrl = () => location.origin + location.pathname; // wherever it's hosted, without test options
const COPY_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/></svg>';
const CHECK_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
async function copyLink(btn, code) {
  track('share', { method: 'copy' });
  try { await navigator.clipboard.writeText(gameUrl()) }
  catch { getSelection().selectAllChildren(code); try { document.execCommand('copy') } catch { } } // older browsers: copy the selection
  btn.innerHTML = CHECK_ICON; btn.classList.add('done');
  clearTimeout(btn.t); btn.t = setTimeout(() => { btn.innerHTML = COPY_ICON; btn.classList.remove('done') }, 1400);
}
async function shareGame(e) {
  const data = { title: 'Mail Rush', text: 'Swipe, sort, deliver, and the story of how it was made in 8 hours.', url: gameUrl() };
  if (!navigator.share) { const snip = e.currentTarget.nextElementSibling; return copyLink(snip.querySelector('.copy'), snip.querySelector('code')) } // no share sheet: copy instead
  try { await navigator.share(data); track('share', { method: 'share sheet' }) } catch { } // closing the share sheet is fine
}
function showSlide(i) {
  const n = diary.open.slides.length; diary.slide = i = Math.max(0, Math.min(n - 1, i));
  diary.seenAll ||= i === n - 1;
  $('dTrack').style.transform = `translateX(${-100 * i}%)`;
  [...$('dDots').children].forEach((d, k) => d.classList.toggle('on', k === i));
  const done = !!(diary.seenAll || diary.reread); // the card only closes once every slide has been read
  $('dNext').classList.toggle('gone', !done); $('dMore').classList.toggle('gone', done);
}
function openChapter(c, reread) {
  crumb('diary', 'open ' + c.id);
  diary.open = c; diary.reread = reread; diary.seenAll = c.slides.length < 2;
  const i = CHAPTERS.indexOf(c);
  $('dWhen').textContent = `Dev diary · ${i + 1} of ${CHAPTERS.length}` + (c.when ? ` · ${c.when}` : '');
  $('dTitle').textContent = c.title; chapterSlides(c);
  const last = !reread && CHAPTERS.every(x => x === c || diary.read.has(x.id)); // this one completes the diary
  $('dNext').textContent = reread ? 'Back' : i === 0 ? 'Start sorting' : last ? 'The end. Keep sorting' : 'Keep sorting';
  $('dTrack').classList.add('drag'); showSlide(0); void $('dTrack').offsetWidth; $('dTrack').classList.remove('drag');
  diary.el.querySelector('.card').scrollTop = 0; diary.el.classList.remove('off');
  if (!reread) { track('chapter', { id: c.id, n: i + 1 }); diary.read.add(c.id); try { localStorage.setItem('mailrush.diary', JSON.stringify([...diary.read])) } catch { } }
  if (BOT && i + 1 !== +params.get('stay')) setTimeout(closeChapter, 400); // test hook: the bot closes cards, except chapter ?stay=N
  else if (params.has('slide')) showSlide(+params.get('slide') - 1); // test hook: open on slide N
}
function closeChapter() {
  if (!diary.open) return;
  crumb('diary', 'close ' + diary.open.id);
  if (game) diary.lastAt = game.time; // the next chapter without an object waits a little after this one
  const reread = diary.reread; diary.open = null; diary.el.classList.add('off'); last = performance.now();
  if (reread) $('chapList').classList.remove('off'); else countdown();
}
{ // swiping inside the card moves between slides; a tap moves on (the left edge goes back)
  const box = $('dSlides'), track = $('dTrack'); let drag = null;
  box.addEventListener('pointerdown', e => { if (!diary.open || e.target.closest('button, .snippet')) return; /* buttons and the link inside a slide get their own clicks */ drag = { x: e.clientX, y: e.clientY, dx: 0 }; track.classList.add('drag'); box.setPointerCapture(e.pointerId) });
  box.addEventListener('pointermove', e => {
    if (!drag) return; drag.dx = e.clientX - drag.x;
    const n = diary.open.slides.length, edge = (diary.slide === 0 && drag.dx > 0) || (diary.slide === n - 1 && drag.dx < 0);
    track.style.transform = `translateX(calc(${-100 * diary.slide}% + ${drag.dx * (edge ? .3 : 1)}px))`;
  });
  const end = e => {
    if (!drag) return; const { dx } = drag; drag = null; track.classList.remove('drag');
    if (Math.abs(dx) > 40) showSlide(diary.slide + (dx < 0 ? 1 : -1));
    else if (Math.abs(dx) < 8 && e.type === 'pointerup') { const r = box.getBoundingClientRect(); showSlide(diary.slide + (e.clientX - r.left < r.width * .3 ? -1 : 1)) }
    else showSlide(diary.slide);
  };
  box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
}
$('dNext').addEventListener('click', closeChapter);
function listChapters() {
  const box = $('chapItems'); box.textContent = '';
  CHAPTERS.forEach((c, i) => {
    const b = document.createElement('button'), ok = diary.read.has(c.id);
    b.disabled = !ok; b.innerHTML = `<span></span><small></small>`;
    b.firstChild.textContent = ok ? `${i + 1}. ${c.title}` : `${i + 1}. ???`; b.lastChild.textContent = ok ? (c.when || '').replace('10 December, ', '') : 'not found yet';
    b.addEventListener('click', () => { $('chapList').classList.add('off'); openChapter(c, true) });
    box.append(b);
  });
  $('chapList').classList.remove('off');
}
$('chapters').addEventListener('click', listChapters);
$('dbgChapters').addEventListener('click', e => { // debug: mark every chapter read, so they can all be read from the title card
  for (const c of CHAPTERS) diary.read.add(c.id);
  try { localStorage.setItem('mailrush.diary', JSON.stringify([...diary.read])) } catch { }
  showChaptersLink(); e.target.textContent = 'All chapters unlocked';
});
$('menu').addEventListener('click', () => { ui.over.classList.add('off'); ui.title.classList.remove('off'); showChaptersLink() });
$('chapClose').addEventListener('click', () => $('chapList').classList.add('off'));
function showChaptersLink() { const b = $('chapters'); b.hidden = !diary.read.size; b.textContent = `Read the chapters (${diary.read.size} of ${CHAPTERS.length})` }
showChaptersLink();

// ---------- tutorial ----------
// The first time ever the next object to act on is a new kind: it comes down at normal speed with input
// blocked and nothing shown; on the perfect spot the game nearly freezes, a hand acts out the gesture, and only the right gesture moves things on.
// Any other input is ignored, so the tutorial can't be failed. Seen kinds are kept in the save file.
const TUTORIAL = new Set(['letter', 'pair', 'parcel', 'unstamped', 'bundle', 'flip', 'feather', 'redirect', 'bottle', 'junk']); // kinds that get one
let seen = {}; try { seen = JSON.parse(localStorage.getItem('mailrush.seen') || '{}') } catch { }
if (params.has('notut')) TUTORIAL.clear(); // test hook: no tutorials
const tut = { gest: $('gest'), state: null, item: null, t: 0, step: 0 };
const TUT_SCALE = { guide: .04 }; // game speed in each tutorial phase
const tutScale = () => TUT_SCALE[tut.state] ?? 1;
const tutFreeze = () => tut.state === 'guide' || tut.state === 'settle'; // nothing else falls meanwhile
function expect(L) { // what the object needs right now
  if (!items.includes(L)) return { a: 'done' };
  if (L.state === 'toPark') return { a: 'wait' };
  if (L.state === 'parked') return { a: 'swipe', side: L.box.side };
  if (L.state !== 'fall') return { a: 'done' };
  switch (L.kind) {
    case 'feather': return { a: 'none' };
    case 'bundle': case 'junk': return { a: 'down' };
    case 'flip': return { a: 'up' };
    case 'unstamped': return { a: 'tap' };
    case 'bottle': return { a: 'hold' };
    case 'redirect': return { a: 'swipe', side: -SIDE[L.color] };
    default: return { a: 'swipe', side: SIDE[L.color] };
  }
}
function tutGate(a, side) { // true lets an input through
  if (!tut.state) return true;
  if (tut.state !== 'guide') return false; // before the guided moment inputs do nothing, and cost nothing
  const e = expect(tut.item);
  if (e.a === a && (a !== 'swipe' || e.side === side)) { tut.step++; tut.state = 'settle'; tut.t = 0; return true }
  tut.wrong++; tut.gest.classList.remove('nudge'); void tut.gest.offsetWidth; tut.gest.classList.add('nudge'); clearTimeout(tut.nudge); tut.nudge = setTimeout(() => tut.gest.classList.remove('nudge'), 350); // not that: flash the hint
  return false;
}
const dirOf = s => s.a === 'swipe' ? (s.side < 0 ? 'left' : 'right') : s.a;
function tutStart(L) {
  crumb('tutorial', 'start ' + L.kind);
  // Input is blocked and nothing is shown while the player just watches it come down;
  // the hand appears once it lands on the perfect spot.
  Object.assign(tut, { item: L, kind: L.kind, state: 'watch', t: 0, step: 0, wrong: 0 });
  ui.hint.classList.add('off');
}
function tutEnd(done) {
  crumb('tutorial', (done ? 'done ' : 'stopped ') + tut.kind);
  if (done) { track('tutorial', { kind: tut.kind, wrong: tut.wrong }); seen[tut.kind] = true; try { localStorage.setItem('mailrush.seen', JSON.stringify(seen)) } catch { } }
  Object.assign(tut, { state: null, item: null }); tut.gest.classList.add('off');
}
function updateTutorial(rdt) {
  if (game.state !== 'play') { if (tut.state) tutEnd(false); return }
  if (!tut.state) {
    const t = nextTarget();
    if (!(t && t.state === 'fall' && TUTORIAL.has(t.kind) && !seen[t.kind])) return;
    tutStart(t);
  }
  const L = tut.item, e = expect(L); tut.t += rdt;
  if (e.a === 'done') return tutEnd(true);
  if (tut.state === 'watch' && L.y <= ZONE_Y + .02) { sfx.tutorial(); tut.state = 'guide'; tut.t = 0 }
  if (tut.state === 'settle' && tut.t > .35 && e.a !== 'wait') { tut.state = 'guide'; tut.t = 0 }
  if (tut.state === 'guide' && e.a === 'none' && tut.t > 1.8) { tut.state = 'release'; tut.step++ } // feather: watch it, then let it go
  const show = tut.state === 'guide';
  tut.gest.classList.toggle('off', !show);
  if (show) {
    const tag = e.a === 'down' && L.mesh.pull?.end, at = tag ? tag.getWorldPosition(new THREE.Vector3()) : L.mesh.position; // pulling: start on the tag
    const [x, y] = screenPos(at); tut.gest.dataset.g = dirOf(e);
    tut.gest.style.left = x + 'px'; tut.gest.style.top = (y + (tag ? 0 : 22)) + 'px';
  }
}
const fx = []; // short one-off animations
function peel(L, side) { // the forwarding sticker tears off and flutters away; the letter underneath hangs for a moment
  const parts = L.mesh.sticker;
  for (const part of parts) {
    scene.attach(part); const clone = m => Object.assign(m.clone(), { transparent: true });
    part.material = Array.isArray(part.material) ? part.material.map(clone) : clone(part.material);
    fx.push({ t: 0, step(dt) {
      this.t += dt; const u = this.t / .5;
      part.position.x += side * 9 * dt; part.position.y += (2.5 - this.t * 8) * dt; part.rotation.z -= side * 9 * dt; part.rotation.x += 5 * dt;
      for (const m of [].concat(part.material)) m.opacity = Math.max(0, 1 - u);
      if (u >= 1) { scene.remove(part); [].concat(part.material).forEach(m => m.dispose()); return false }
      return true;
    } });
  }
  L.mesh.sticker = null;
  Object.assign(L, { kind: 'letter', hang: STAMP_HANG, extra: true });
  sfx.peel(); pop('Peeled!', '', new THREE.Vector3(0, L.y + 1.6, 0), COL[L.color]);
}
function split(L, box, perfect) { // the top letter goes in; the rest stay, hanging, for their own swipes
  const n = L.colors.length, rest = L.colors.slice(1), old = L.mesh, top = makeItem('letter', L.color);
  top.mesh.position.copy(old.position).add(new THREE.Vector3(LAYER[0][0], layerY(n, 0), LAYER[0][1])); top.mesh.rotation.copy(old.rotation);
  Object.assign(top, { state: 'fly', t: 0, from: top.mesh.position.clone(), rz: old.rotation.z, box, right: true, perfect });
  items.push(top);
  const m = rest.length > 1 ? buildPair(rest) : mesh(GEO.letter, MATS.letter[rest[0]]);
  m.position.copy(old.position).add(rest.length > 1 ? new THREE.Vector3(0, -.055, 0) : new THREE.Vector3(LAYER[1][0], layerY(n, 1), LAYER[1][1]));
  m.rotation.copy(old.rotation); scene.remove(old);
  L.y = m.position.y;
  Object.assign(L, { mesh: m, kind: rest.length > 1 ? 'pair' : 'letter', colors: rest, color: rest[0], hang: STAMP_HANG, owned: false, state: 'fall' });
}
function swipeDown() { // unties a bundle, slaps junk to the floor; on real mail it is a mistake
  if (game?.state !== 'play' || paused() || !tutGate('down')) return;
  const L = nextTarget();
  if (!L || L.state !== 'fall' || Math.abs(L.y - ZONE_Y) > HIT) return; // nothing in the zone: a swipe down does nothing
  if (L.kind === 'bundle') { unwrap(L); return }
  if (L.kind !== 'junk') { L.state = 'bounce'; L.t = 0; L.vx = 0; L.vy = -6; sfx.wrong(); navigator.vibrate?.(60); loseLife("That's mail!", 0, '#6b5b4b'); return }
  const d = L.y - ZONE_Y, perfect = Math.abs(d) <= PERFECT;
  game.combo++; const pts = (perfect ? 50 : 20) * mult(); game.score += pts; renderHud(); sfx.slap(); navigator.vibrate?.(30);
  pop(perfect ? 'Perfect!' : 'Good', '+' + pts, new THREE.Vector3(0, ZONE_Y + 2.4, 0), NEON.pink);
  Object.assign(L, { state: 'slam', t: 0, vy: -9, vx: (Math.random() - .5) * 2, vz: 7 });
}
function swipeUp() { // flips the next box over if it is upside down and in the zone; otherwise it does nothing
  if (game?.state !== 'play' || paused() || !tutGate('up')) return;
  const L = nextTarget();
  if (!L || L.kind !== 'flip' || Math.abs(L.y - ZONE_Y) > HIT) return;
  stats.flipped = (stats.flipped || 0) + 1;
  Object.assign(L, { kind: 'crate', flipAt: performance.now(), hang: STAMP_HANG, extra: true });
  sfx.flip(); pop('Flipped!', '', new THREE.Vector3(0, L.y + 1.9, 0), COL[L.color]);
}
function tap() { // stamps the next letter if it is unstamped and in the zone; otherwise a tap does nothing
  if (game?.state !== 'play' || paused() || !tutGate('tap')) return;
  const L = nextTarget();
  if (L && L.kind === 'unstamped' && Math.abs(L.y - ZONE_Y) <= HIT) stamp(L);
}
function stamp(L) { // the rubber stamp slams down, leaves the stamp, and flies off; the letter hangs for a moment
  stats.stamped = (stats.stamped || 0) + 1;
  const tool = L.tool; scene.attach(tool);
  tool.traverse(o => { if (o.material) o.material = Object.assign(o.material.clone(), { transparent: true }) });
  const y0 = tool.position.y, yDown = L.mesh.position.y + .1;
  fx.push({ t: 0, step(dt) {
    this.t += dt;
    if (this.t < .06) { tool.position.y = y0 + (yDown - y0) * this.t / .06; return true }
    const u = (this.t - .06) / .45;
    tool.position.y = yDown + u * 2.4; tool.position.x += dt * 3; tool.rotation.z -= dt * 4;
    tool.traverse(o => { if (o.material) o.material.opacity = Math.max(0, 1 - u) });
    if (u >= 1) { scene.remove(tool); tool.traverse(o => o.material?.dispose()); return false }
    return true;
  } });
  L.mesh.material = MATS.letter[L.color]; L.owned = false;
  Object.assign(L, { kind: 'letter', tool: null, hang: STAMP_HANG, extra: true });
  burst(L.mesh.position.clone().add(TOOL_SPOT), L.color, 8); sfx.stamp();
  pop('Stamped!', '', new THREE.Vector3(0, L.y + 1.6, 0), COL[L.color]);
}

// ---------- input: swipe anywhere, tap to stamp, or keys (arrows to sort and flip/slap, Space to tap) ----------
let touch = null, keyHold = false, botHold = false, held = { popped: false };
phone.addEventListener('pointerdown', e => { if (e.target.closest('button, .debug')) return; touch = { x: e.clientX, y: e.clientY, used: false, t0: performance.now() }; held.popped = false });
phone.addEventListener('pointermove', e => {
  if (!touch || touch.used) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy) * .8) { touch.used = true; swipe(Math.sign(dx)) }
  else if (dy < -28 && -dy > Math.abs(dx) * 1.2) { touch.used = true; swipeUp() }
  else if (dy > 28 && dy > Math.abs(dx) * 1.2) { touch.used = true; swipeDown() }
});
addEventListener('pointerup', () => { if (touch && !touch.used && !held.popped && performance.now() - touch.t0 < 250) tap(); touch = null }); addEventListener('pointercancel', () => touch = null);
addEventListener('keydown', e => {
  if (e.repeat) return;
  if (['ArrowLeft', 'a', 'A'].includes(e.key)) swipe(-1);
  if (['ArrowRight', 'd', 'D'].includes(e.key)) swipe(1);
  if (['ArrowUp', 'w', 'W'].includes(e.key)) swipeUp();
  if (['ArrowDown', 's', 'S'].includes(e.key)) { swipeDown(); e.preventDefault() }
  if (diary.open) { // the diary card: arrows move between slides, Space/Enter moves on and closes at the end
    if (['ArrowLeft', 'a', 'A'].includes(e.key)) showSlide(diary.slide - 1);
    if (['ArrowRight', 'd', 'D', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); if (diary.slide < diary.open.slides.length - 1) showSlide(diary.slide + 1); else if (diary.seenAll || diary.reread) closeChapter() }
    return;
  }
  if ((e.key === ' ' || e.key === 'Enter') && (game.state === 'title' || game.state === 'over')) { start(); return }
  if (e.key === ' ') { keyHold = performance.now(); held.popped = false; e.preventDefault() }
});
addEventListener('keyup', e => { if (e.key === ' ') { if (keyHold && !held.popped && performance.now() - keyHold < 250) tap(); keyHold = false } });
function start(mode = game?.mode || 'diary') { // story mode is the main one
  if (!actx) try { actx = new AudioContext() } catch { }
  actx?.resume?.();
  ui.title.classList.add('off'); ui.over.classList.add('off'); newGame(mode);
  if (!BOT) track('run-start', { mode: mode === 'diary' ? 'story' : 'endless' });
}
$('start').addEventListener('click', () => start('endless')); $('startDiary').addEventListener('click', () => start('diary')); $('again').addEventListener('click', () => start());

// ---------- loop ----------
const ease = u => 1 - (1 - u) ** 3;
const parkPos = box => new THREE.Vector3(box.slot.x - box.side * 1.75, SLOT_Y + .2, .3);
function sway(L) {
  if (L.flipAt) { const u = Math.min(1, (performance.now() - L.flipAt) / 220); L.rotZ = Math.PI * (1 - ease(u)); if (u >= 1) L.flipAt = 0 } // the flip turns the box round
  const feather = L.kind === 'feather', ramp = Math.min(1, L.t / .6), a = L.phase + L.t * (feather ? 3.1 : 2.2), k = ['parcel', 'flip', 'crate', 'bottle'].includes(L.kind) ? .4 : feather ? 1.7 : 1;
  L.mesh.position.set(Math.sin(a) * .5 * k * ramp, L.y + (feather ? Math.abs(Math.cos(a)) * .25 : 0), 0);
  L.mesh.rotation.set(.08 + Math.sin(L.t * 2.3) * .05 * ramp, feather ? Math.sin(L.t * 1.3) * .5 : 0, Math.cos(a) * .18 * k * ramp + (L.rotZ || 0));
}
// Box of what's solid in an object (the hanging pull ribbon isn't).
const _bb = new THREE.Box3();
function boxOf(obj, B) {
  B.makeEmpty(); obj.updateWorldMatrix(true, true);
  (function walk(o) {
    if (o.userData.noBox) return;
    if (o.isMesh) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); B.union(_bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)) }
    o.children.forEach(walk);
  })(obj);
  return B;
}
// ---------- game-over physics ----------
let phys = null;
const PHYS_MAT = new CANNON.Material('mail');
function startPhysics() {
  phys = new CANNON.World({ gravity: new CANNON.Vec3(0, -30, 0), allowSleep: true });
  phys.addContactMaterial(new CANNON.ContactMaterial(PHYS_MAT, PHYS_MAT, { friction: .45, restitution: .2 }));
  const wall = (x, y, z, rx, ry) => { const b = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: PHYS_MAT }); b.position.set(x, y, z); b.quaternion.setFromEuler(rx, ry, 0); phys.addBody(b) };
  wall(0, FLOOR_Y, 0, -Math.PI / 2, 0);           // floor
  wall(0, 0, WALL_Z, 0, 0);                       // back wall
  wall(-4.7, 0, 0, 0, Math.PI / 2); wall(4.7, 0, 0, 0, -Math.PI / 2); // screen edges
  for (const bx of BOXES) { // the mailboxes are solid too
    const B = boxOf(bx.group, new THREE.Box3()), size = B.getSize(new THREE.Vector3()), c = B.getCenter(new THREE.Vector3());
    const b = new CANNON.Body({ mass: 0, material: PHYS_MAT, shape: new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2)) }); b.position.set(c.x, c.y, c.z); phys.addBody(b);
  }
}
function addBody(L) { // a box body the size of the object, starting where it is, falling, with a little spin
  const m = L.mesh, p = m.position.clone(), q = m.quaternion.clone(), sc = m.scale.clone();
  m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.setScalar(1);
  const B = boxOf(m, new THREE.Box3()); m.position.copy(p); m.quaternion.copy(q); m.scale.copy(sc);
  const size = B.getSize(new THREE.Vector3()).max(new THREE.Vector3(.12, .12, .12)), c = B.getCenter(new THREE.Vector3());
  const feather = L.kind === 'feather';
  const body = new CANNON.Body({ mass: feather ? .05 : Math.max(.4, size.x * size.y * size.z), material: PHYS_MAT, linearDamping: feather ? .9 : .05, angularDamping: feather ? .6 : .12, sleepSpeedLimit: .3, sleepTimeLimit: .5 });
  body.addShape(new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2)), new CANNON.Vec3(c.x, c.y, c.z));
  body.position.set(p.x, p.y, p.z); body.quaternion.set(q.x, q.y, q.z, q.w);
  body.velocity.set((Math.random() - .5) * 1.5, L.vy || 0, (Math.random() - .3) * 1.5);
  body.angularVelocity.set((Math.random() - .5) * 3, (Math.random() - .5) * 2, (Math.random() - .5) * 3);
  body.addEventListener('collide', e => { if (!L.thud && Math.abs(e.contact.getImpactVelocityAlongNormal()) > 4) { L.thud = true; sfx.thud() } });
  phys.addBody(body); L.body = body;
  if (m.pull) m.pull.hang.rotation.set(-1.3, 0, 0); // the loose cord end lies flat
  if (L.owned) { fade(L, 1); for (const mat of own(L)) mat.emissive?.setRGB(0, 0, 0) }
}
function grow(L, k) { const s = L.mesh.scale; if (s.y < 1) s.setScalar(Math.min(1, s.x + k)) } // back to full size after the rack
function update(dt) {
  if (!game || paused()) return; // the debug panel and diary cards pause the game
  const rdt = dt; dt *= tutScale(); // tutorial slow motion
  if (game.state === 'play' || game.state === 'ending') game.time += dt;
  if (game.state === 'play') {
    if (!tutFreeze()) game.spawn -= dt;
    if (game.spawn <= 0) { dropNext(); game.spawn = intervalAt(game.time) }
    if (game.time > 7) ui.hint.classList.add('off');
    const cw = game.chapterWait; // the chapter opens right after its object is sorted, missed or let go, while it's fresh
    if (cw && expect(cw.L).a === 'done' && (cw.t += rdt) > .3) { game.chapterWait = null; openChapter(cw.ch) }
    if (game.mode === 'diary' && !diary.open && game.time - diary.lastAt >= TEXT_GAP && !tutFreeze() && !game.chapterWait) { const c = nextTextChapter(); if (c) openChapter(c) }
  }
  const speed = speedAt(game.time);
  if (phys) phys.step(1 / 60, dt, 4);

  rack.forEach((L, i) => { // slide queued items down onto their shelves
    const k = RACK_SCALE[L.kind] || 1, p = L.mesh.position, ty = shelfY(i) + HALF[L.kind] * k - .05; p.y += (ty - p.y) * Math.min(1, dt * 10);
    const s = L.mesh.scale.x; L.mesh.scale.setScalar(s + (k - s) * Math.min(1, dt * 10));
  });

  // Holding (a still finger, Space, or the test bot) on a bottle in the zone stops it in the air and pops it.
  const holding = game.state === 'play' && ((touch && !touch.used) || keyHold || botHold), nt = nextTarget();
  for (const L of items) if (L.kind === 'bottle') {
    L.caught = holding && L === nt && L.state === 'fall' && Math.abs(L.y - ZONE_Y) <= HIT && (!tut.state || tut.state === 'guide');
    if (L.caught) { L.open = Math.min(HOLD_TIME, L.open + rdt); if (L.open >= HOLD_TIME && tutGate('hold')) { held.popped = true; popBottle(L) } }
    else L.open = Math.max(0, L.open - rdt * 2);
  }
  for (const L of items) {
    const m = L.mesh;
    if (L.state === 'fall' || L.state === 'miss' || L.state === 'pass') {
      if (L.hang > 0) L.hang -= dt; else if (!(L.state === 'fall' && tutFreeze()) && !L.caught) { L.t += dt; L.y -= speed * dt } sway(L);
      if (L.kind === 'bundle' && m.pull) m.pull.hang.rotation.z = Math.sin(L.t * 3.4 + L.phase) * .22; // the loose end swings
      if (L.kind === 'bottle' && L.open > 0) { const k = L.open / HOLD_TIME; m.rotation.z += Math.sin(performance.now() / 16) * .09 * k; m.cork.position.y = .86 + k * .14 } // the cork works loose
      grow(L, dt * 3); // off the rack: grow back to full size
      if (L.state === 'fall' && L.kind === 'feather' && L.y < ZONE_Y - HIT) { // left alone: a few points, combo kept
        L.state = 'pass'; L.missT = 0; game.score += 10 * mult(); renderHud(); tone(880, .1, 'sine', .08);
      }
      if (L.state === 'pass') { L.missT += dt; fade(L, Math.max(0, 1 - L.missT / 1.5)); if (L.missT > 1.5) removeItem(L) }
      if (L.state === 'fall' && L.y < ZONE_Y - HIT) { L.state = 'miss'; L.missT = 0; sfx.miss(); loseLife('Missed!', SIDE[L.color], COL[L.color]) }
      if (L.state === 'miss') { L.missT += dt; fade(L, Math.max(0, 1 - L.missT / 1.2)); if (L.missT > 1.2) removeItem(L) }
    } else if (L.state === 'toPark') { // parcel slides to its box and waits at the slot
      L.t += dt; const u = Math.min(1, L.t / .16), e = ease(u);
      m.position.lerpVectors(L.from, parkPos(L.box), e); m.rotation.z = L.rz * (1 - e);
      if (u >= 1) { L.state = 'parked'; L.parked = 1; L.t = 0; L.box.pulse = .5; sfx.thud() }
    } else if (L.state === 'parked') {
      L.t += dt; if (L === tut.item && tutFreeze()) L.t = Math.min(L.t, .25); // a tutorial parcel waits for its push
      const left = 1 - L.t / PARK_TIME;
      m.position.copy(parkPos(L.box)); m.position.x += Math.sin(L.t * 40) * .04 * (1 - left);
      m.rotation.set(.08, 0, Math.sin(L.t * 30) * .05);
      const flash = Math.sin(L.t * 25) > 0 ? 1 - left : 0;
      for (const mat of own(L)) mat.emissive?.setRGB(.45 * flash, .08 * flash, 0);
      if (left <= 0) { L.state = 'miss'; L.missT = 0; L.y = m.position.y; L.parked = 0; sfx.miss(); loseLife('Dropped!', L.box.side, COL[L.color]) }
    } else if (L.state === 'fly') {
      L.t += dt; const u = Math.min(1, L.t / .2), e = ease(u);
      const to = L.right ? L.box.slot : L.box.slot.clone().add(new THREE.Vector3(-L.box.side * 1.3, 0, 0));
      m.position.lerpVectors(L.from, to, e); m.rotation.z = L.rz * (1 - e); m.rotation.x = .08 + e * 1.2;
      if (L.right) m.scale.set(1 - e * .55, 1 - e * .5, 1 - e * .6);
      if (u >= 1) {
        if (L.right) { crumb('fx', 'into the mailbox, confetti'); L.box.pulse = 1; burst(L.box.slot, L.color, L.perfect || L.bonus ? 16 : 7); removeItem(L) }
        else { L.state = 'bounce'; L.t = 0; L.vx = -L.box.side * 3; L.vy = 4 }
      }
    } else if (L.state === 'slam') { // slapped junk: scrunches into a paper ball on the way down and drops off the bottom of the screen
      L.t += dt; L.vy -= 26 * dt;
      m.position.x += L.vx * dt; m.position.y += L.vy * dt; m.position.z = Math.min(4.6, m.position.z + L.vz * dt); // forward, past the front of the floor
      if (L.kind === 'junk') {
        const u = Math.min(1, L.t / .22);
        m.scale.set(1 - u * .75, 1 + u * 1.2, 1 - u * .65); m.rotation.z += dt * 10; m.rotation.x += dt * 6;
        m.panels.forEach((pn, i) => { pn.rotation.z += (i % 2 ? -1 : 1) * dt * 9; pn.rotation.x += (i - 1) * dt * 7 });
        if (u >= 1) { // fully scrunched: swap the leaflet for a paper ball
          const ball = mesh(BALL_GEO, BALL_MATS[Math.random() * 3 | 0]); ball.position.copy(m.position); ball.scale.setScalar(.7); scene.remove(m);
          Object.assign(L, { mesh: ball, kind: 'ball' });
        }
      } else {
        m.scale.setScalar(Math.min(1, m.scale.x + dt * 4)); m.rotation.x += dt * 9; m.rotation.z += L.vx * dt * 2;
        if (m.position.y < FLOOR_Y - 12) removeItem(L); // dropped off the bottom of the screen
      }
    } else if (L.state === 'fling') { // too early: shot off the side of the screen, spinning
      L.t += dt; L.vy -= 5 * dt; m.position.x += L.vx * dt; m.position.y += L.vy * dt;
      m.rotation.z -= L.side * 14 * dt; m.rotation.x += 6 * dt;
      if (Math.abs(m.position.x) > 9 || L.t > 1.2) removeItem(L);
    } else if (L.state === 'bounce') {
      L.t += dt; L.vy -= 16 * dt; m.position.x += L.vx * dt; m.position.y += L.vy * dt;
      m.rotation.z += 8 * dt; fade(L, Math.max(0, 1 - L.t));
      if (L.t > 1) removeItem(L);
    } else if (L.state === 'drop') { // game over: everything tumbles down and piles up on the floor (cannon-es)
      if (L.delay > 0) { L.delay -= dt; continue }
      if (!L.body) addBody(L);
      L.t += dt; grow(L, dt * 6);
      m.position.copy(L.body.position); m.quaternion.copy(L.body.quaternion);
    }
  }
  items = items.filter(L => L.state !== 'gone');

  if (game.state === 'ending') { // game-over card once everything has landed
    const busy = items.some(L => L.state === 'drop' ? !L.body || (L.body.sleepState !== CANNON.Body.SLEEPING && L.t < 4) : L.state !== 'gone');
    game.endT = busy ? 0 : game.endT + dt;
    if (game.endT > .5) endGame();
  }

  for (const b of BOXES) { b.pulse = Math.max(0, b.pulse - dt * 4); const s = 1 + Math.sin(b.pulse * Math.PI) * .14; b.group.scale.set(s, 2 - s, s) }

  const t = nextTarget(), hot = t && (t.state === 'parked' || Math.abs(t.y - ZONE_Y) <= HIT);
  updateTutorial(rdt);
  zone.glow += ((hot ? 1 : 0) - zone.glow) * Math.min(1, dt * 14);
  zone.band.opacity = .22 + zone.glow * .3; zone.band.color.lerpColors(IDLE, HOT, zone.glow * .6); zone.edge.color.lerpColors(IDLE, HOT, zone.glow);

  for (let i = fx.length - 1; i >= 0; i--) if (!fx[i].step(dt)) fx.splice(i, 1);
  confetti = confetti.filter(c => {
    c.life -= dt; c.vy -= 14 * dt;
    c.m.position.x += c.vx * dt; c.m.position.y += c.vy * dt; c.m.position.z += c.vz * dt;
    c.m.rotation.x += c.spin * dt; c.m.rotation.y += c.spin * .7 * dt;
    if (c.life <= 0) { scene.remove(c.m); return false } return true;
  });

  if (BOT && !params.has('clean')) { ui.dbg ??= Object.assign(document.createElement('div'), { style: 'position:absolute;left:8px;top:60px;font:12px monospace;background:#fff;padding:2px 6px' }); phone.append(ui.dbg); ui.dbg.textContent = `t=${game.time.toFixed(1)} unwrapped=${stats.unwrapped} stamped=${stats.stamped || 0} popped=${stats.popped || 0} flipped=${stats.flipped || 0} lost=${stats.lost} score=${game.score}${tut.state ? " tut=" + tut.state : ""}` }
  if (BOT && game.state === 'play' && t && game.time < (+params.get('bot') || Infinity)) { // test hook: plays perfectly, until ?bot=N seconds
    botHold = t.kind === 'bottle' && t.y - ZONE_Y < .2;
    if (t.kind === 'bundle') { if (t.y - ZONE_Y < .2) swipeDown() }
    else if (t.kind === 'unstamped') { if (t.y - ZONE_Y < .2) tap() }
    else if (t.kind === 'flip') { if (t.y - ZONE_Y < .2) swipeUp() }
    else if (t.kind === 'junk') { if (t.y - ZONE_Y < .05) swipeDown() }
    else if (t.kind === 'redirect') { if (t.y - ZONE_Y < .1) swipe(-SIDE[t.color]) }
    else if (t.state === 'parked' && t.t > .2) swipe(t.box.side);
    else if (t.state === 'fall' && t.kind !== 'feather' && t.y - ZONE_Y < .05) swipe(SIDE[t.color]);
  }
}

function resize() {
  const W = phone.clientWidth, H = phone.clientHeight;
  renderer.setSize(W, H, false);
  const halfW = Math.max(4.9, 10.8 * W / H), halfH = halfW * H / W;
  const up = halfH * .13; // camera raised a little, so the rack sits below the credit line
  Object.assign(cam, { left: -halfW, right: halfW, top: halfH + up, bottom: -halfH + up }); cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// Build every shader and upload every texture before play, so nothing new has to be built mid-run (the first sort
// used to build the confetti's shader; on phones a build mid-game can stutter, and is a suspect when a phone drops the canvas).
// Builds every shader ahead of use, one new shader every 1.5 s while the title screen shows. The phone's driver builds
// them in the background and can crash a second later, so the gap lets the crash report name the shader it died on.
let warmRun = 0;
async function warmUp() {
  const run = ++warmRun, mats = new Map(), seen = new Set();
  const walk = (v, name) => { if (!v || typeof v !== 'object' || seen.has(v) || v.isTexture || v.isObject3D) return; seen.add(v); if (v.isMaterial) mats.set(v, name); else Object.entries(v).forEach(([k, x]) => walk(x, name + '.' + k)) };
  Object.entries({ MATS, confettiMat, goldMat, BURST_MAT, BALL_MATS, GLASS, SCROLL_MATS, featherMats, AD_MATS, zone }).forEach(([k, v]) => walk(v, k));
  const geo = new THREE.PlaneGeometry(.01, .01);
  gl.frames = 0; gl.probe = 'title screen';
  await new Promise(r => setTimeout(r, 3000)); // the title screen's own shaders first
  for (const [m, name] of mats) {
    if (run !== warmRun || gl.lost) return;
    const before = renderer.info.programs.length;
    gl.probe = name; if (m.map) renderer.initTexture(m.map);
    const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true;
    try { await renderer.compileAsync(o, cam, scene) } catch { }
    if (renderer.info.programs.length > before) { crumb('graphics', 'built shader ' + name); await new Promise(r => setTimeout(r, 1500)) }
  }
  geo.dispose();
  if (run === warmRun && !gl.lost) { gl.probe = 'all shaders built'; crumb('graphics', 'all shaders built') }
}
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
  if (gl.lost) return;
  tickCountdown(dt); update(dt); renderer.render(scene, cam); gl.frames++;
}
warmUp(); renderer.setAnimationLoop(frame);
if (params.has('lose')) setTimeout(() => { // test hook: drop the WebGL canvas after N seconds; ?lose=N&back also gives it back
  const ext = renderer.getContext().getExtension('WEBGL_lose_context'); ext.loseContext();
  if (params.has('back')) setTimeout(() => ext.restoreContext(), 500);
}, (+params.get('lose') || 5) * 1000);

// title screen: a full rack behind the card
game = { state: 'title', time: 0, score: 0, combo: 0, lives: 3 };
fillRack();

if (ALIGN) { // test hook: letters frozen at the hit window's top edge, centre and bottom edge
  ui.title.classList.add('off'); game.state = 'align';
  [[-1.6, ZONE_Y + HIT], [0, ZONE_Y], [1.6, ZONE_Y - HIT]].forEach(([x, y]) => { const L = makeItem('letter', 'blue'); L.mesh.position.set(x, y, 0); L.mesh.rotation.x = .08; L.mesh.scale.set(.6, 1, 1) });
}
if (BOT) start(params.has('diary') ? 'diary' : 'endless'); // test hook: ?bot&diary plays the dev diary
if (SNAP) { // test hook: copy the WebGL canvas into an image, for headless screenshots
  const img = new Image(); img.id = 'snap'; canvas.after(img);
  const hold = new Image(); hold.src = '/__delay?s=' + (+params.get('snap') || 6); hold.style.display = 'none'; document.body.append(hold);
  setInterval(() => { img.src = canvas.toDataURL() }, 200);
}
