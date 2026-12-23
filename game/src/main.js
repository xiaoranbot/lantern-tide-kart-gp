// main.js — boot, game loop, screen state machine, shot modes, window.__kart.

import { TRACK_DEFS, buildTrackSegments, segmentAt, SEGMENT_LENGTH, LAPS, createRng, pushMessage, clamp, lerp } from './track.js';
import { createKarts, updatePlayerKart, updateRivalKart, updateKartBumps, computeStandings, MAX_SPEED } from './karts.js';
import { fireItem, updateItemBoxes, updateProjectiles, updateHazards, updateRoulette, updateRivalItems } from './items.js';
import { renderRace, updateParticles, spawnBurst, spawnConfetti, kartScreenPos } from './render.js';
import { drawHud, drawResults, drawPodium } from './hud.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';

const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

// ------------------------------------------------------------------ boot ---

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(window.location.search);
const seed = parseInt(params.get('seed') || '7', 10) || 7;
const shotParam = params.get('shot');

const game = {
  canvas: canvas,
  ctx: ctx,
  width: 1280,
  height: 800,
  screen: 'title',
  mode: 'single',
  seed: seed,
  rng: createRng(seed),
  shot: null,
  timeScale: 1,
  time: 0,
  tracks: TRACK_DEFS.map((d, i) => buildTrackSegments(d, seed + i * 101)),
  trackIndex: 0,
  track: null,
  karts: [],
  player: null,
  standings: [],
  position: 0,
  camera: { shake: 0, depth: 0.84, bgX: 0 },
  phase: 'countdown',
  countdown: 3.2,
  raceTime: 0,
  finishT: 0,
  particles: [],
  projectiles: [],
  hazards: [],
  messages: [],
  menuIndex: 0,
  menuItems: [],
  trackSel: 0,
  champ: { race: 0, points: {} },
  paused: false,
  confettiT: 0,
  input: createInput(),
  audio: createAudio(),
  fx: null,
  onKartFinished: null,
};

game.track = game.tracks[0];

window.__kart = { game: game };

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  game.width = window.innerWidth;
  game.height = window.innerHeight;
  canvas.width = Math.round(game.width * dpr);
  canvas.height = Math.round(game.height * dpr);
  canvas.style.width = game.width + 'px';
  canvas.style.height = game.height + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

game.input.attach(canvas);

// fx hooks used by gameplay code to spawn screen-space particles
function wireFx() {
  game.fx = {
    bump: function (a, b) {
      const pa = game.position ? kartScreenPos(game, a) : null;
      if (pa) {
        for (let i = 0; i < 10; i++) {
          spawnBurst(game, pa.x + (Math.random() - 0.5) * pa.size, pa.y - Math.random() * pa.size * 0.4, {
            vx: (Math.random() - 0.5) * 300, vy: -80 - Math.random() * 120,
            life: 0.35 + Math.random() * 0.3, size: 3 + Math.random() * 4, color: '#ffd76a',
          });
        }
      }
      game.camera.shake = Math.max(game.camera.shake, 5);
    },
    explosion: function (kart) {
      const pk = game.position ? kartScreenPos(game, kart) : null;
      if (pk) {
        for (let i = 0; i < 30; i++) {
          const ang = Math.random() * Math.PI * 2;
          const sp = 120 + Math.random() * 380;
          spawnBurst(game, pk.x, pk.y - pk.size * 0.4, {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 120,
            life: 0.5 + Math.random() * 0.5, size: 4 + Math.random() * 7,
            color: Math.random() < 0.5 ? '#ff9a3c' : '#ffd76a',
          });
        }
      }
      if (kart.isPlayer) game.camera.shake = Math.max(game.camera.shake, 15);
    },
    fizzle: function (p) {
      const seg = segmentAt(game.track, p.z);
      const camZ = p.z - game.position;
      if (camZ < 10) return;
      const scale = game.camera.depth / camZ;
      const kx = scale * game.width / 2;
      const pct = clamp((p.z - seg.z) / SEGMENT_LENGTH, 0, 1);
      const sx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + p.x * 2400 * kx;
      const sy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      for (let i = 0; i < 8; i++) {
        spawnBurst(game, sx, sy, { vx: (Math.random() - 0.5) * 120, vy: -60 - Math.random() * 80, life: 0.4, size: 3, color: '#ff9a3c' });
      }
    },
    splash: function (kart) {
      const pk = game.position ? kartScreenPos(game, kart) : null;
      if (!pk) return;
      for (let i = 0; i < 14; i++) {
        spawnBurst(game, pk.x + (Math.random() - 0.5) * pk.size * 0.8, pk.y - Math.random() * 20, {
          vx: (Math.random() - 0.5) * 200, vy: -150 - Math.random() * 150,
          life: 0.5 + Math.random() * 0.3, size: 3 + Math.random() * 5, color: '#59d68c', grav: 500,
        });
      }
    },
    shieldPop: function (kart) {
      const pk = game.position ? kartScreenPos(game, kart) : null;
      if (!pk) return;
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        spawnBurst(game, pk.x, pk.y - pk.size * 0.35, {
          vx: Math.cos(ang) * 220, vy: Math.sin(ang) * 160 - 60,
          life: 0.45, size: 4, color: '#8fb7ff',
        });
      }
    },
  };
}
wireFx();

game.onKartFinished = function (kart) {
  if (kart.isPlayer) {
    game.phase = 'finished';
    game.finishT = 0;
    game.audio.fanfare();
  }
};

// first gesture unlocks audio (browser autoplay policy)
function gesture() {
  game.audio.unlock();
  game.audio.startMusic();
}
window.addEventListener('pointerdown', gesture);
window.addEventListener('keydown', gesture);

// ------------------------------------------------------------- screens ---

function toTitle() {
  game.screen = 'title';
  game.mode = 'single';
  game.menuIndex = 0;
  startTitleDemo();
}

function startTitleDemo() {
  game.trackIndex = 0;
  game.track = game.tracks[0];
  game.karts = createKarts(game);
  game.player = game.karts[game.karts.length - 1]; // demo leader drives the camera
  game.standings = game.karts.slice();
  game.projectiles = [];
  game.hazards = [];
  game.particles = [];
  game.messages = [];
  game.raceTime = 0;
  game.phase = 'racing';
  game.camera.bgX = 0;
  computeStandings(game);
}

function startRace(trackIndex) {
  game.trackIndex = trackIndex;
  game.track = game.tracks[trackIndex];
  game.karts = createKarts(game);
  game.player = game.karts[game.karts.length - 1];
  game.standings = game.karts.slice();
  game.projectiles = [];
  game.hazards = [];
  game.particles = [];
  game.messages = [];
  game.phase = 'countdown';
  game.countdown = 3.2;
  game.raceTime = 0;
  game.finishT = 0;
  game.paused = false;
  game.camera.shake = 0;
  game.camera.bgX = 0;
  game.screen = 'race';
  pushMessage(game, game.track.name.toUpperCase(), { sub: LAPS + ' LAPS', dur: 4.0, color: '#ffd76a', untilGo: true });
  computeStandings(game);
}

function awardChampionshipPoints() {
  const pts = game.champ.points;
  if (!pts[game.player.name]) pts[game.player.name] = 0;
  game.standings.forEach((k, i) => {
    if (pts[k.name] === undefined) pts[k.name] = 0;
    pts[k.name] += POINTS[i];
  });
  game.champ.race++;
}

function toResults() {
  if (game.mode === 'championship') awardChampionshipPoints();
  game.screen = 'results';
}

// ---------------------------------------------------------- shot modes ---

function stageShot(mode) {
  game.shot = mode;
  game.timeScale = 0.15;
  startRace(0);
  const L = game.track.length;
  const segZ = (i) => i * SEGMENT_LENGTH;
  const rivals = game.karts.filter((k) => !k.isPlayer);
  const place = (k, z, x, lap, speed) => {
    k.z = ((z % L) + L) % L;
    k.x = x;
    k.lap = lap;
    k.cpsThisLap = 3;
    k.speed = speed;
    k.lapStart = game.raceTime - 40;
  };

  if (mode === 'grid') {
    game.phase = 'countdown';
    game.countdown = 0.95; // all three lights lit
    game.raceTime = 0;
    computeStandings(game);
    return;
  }

  game.phase = 'racing';
  // banner only belongs to the countdown (grid shot keeps it)
  game.messages = game.messages.filter((m) => !m.untilGo || mode === 'grid');

  if (mode === 'drift' || mode === 'items') {
    game.raceTime = 96;
    const base = segZ(70);
    place(game.player, base, -0.08, 1, 1000);
    game.player.boostT = 1.8;
    if (mode === 'drift') game.player.drift = { dir: -1, charge: 0.95 };
    // drift: player 4th (3 rivals ahead, 4 behind); items: player 3rd (2 ahead)
    // nearest rivals sit well to the sides so they never overlap the player kart
    const spots = [
      [base + 300, 0.42, 930], [base + 550, -0.65, 940], [base + 1400, -0.25, 905],
      [base - 250, -0.3, 905], [base - 600, 0.35, 860], [base - 1000, -0.15, 840],
      [base - 1500, 0.5, 820],
    ];
    rivals.forEach((k, i) => {
      const s = spots[i % spots.length];
      place(k, s[0], s[1], 1, s[2]);
      k.ai.pinX = s[1]; // hold the staged lane so rivals don't drift onto the player
    });
    if (mode === 'items') {
      // two rivals clearly ahead: bomb target right, shielded rival left;
      // bomb starts ahead-right of the player with a trail arcing toward it;
      // kelp slick on the road to the right; player stays exactly 3rd
      const ahead = rivals[0];
      place(ahead, base + 1600, 0.5, 1, 950);
      const shielded = rivals[1];
      place(shielded, base + 1100, -0.55, 1, 920);
      shielded.shield = true;
      place(rivals[2], base - 500, 0.2, 1, 880);
      place(rivals[3], base - 800, -0.25, 1, 860);
      rivals[0].ai.pinX = 0.5;
      rivals[1].ai.pinX = -0.55;
      game.projectiles.push({
        type: 'bomb', z: game.player.z + 650, x: 0.35,
        speed: 2300, target: ahead, owner: game.player, t: 6,
      });
      game.hazards.push({ type: 'kelp', z: game.player.z + 420, x: 0.45, t: 25, age: 5, owner: rivals[5] });
      game.player.item = { kind: 'bomb' };
    }
  } else if (mode === 'finish') {
    game.raceTime = 178.42;
    place(game.player, L - 700, 0.05, LAPS, 1040);
    game.player.finished = true;
    game.player.finishTime = game.raceTime;
    game.player.bestLap = 52.31;
    game.player.lapTimes = [58.2, 55.9, 52.31];
    game.phase = 'finished';
    game.finishT = 0.5;
    // rivals just past the line (ranked behind the player by finish time)
    rivals.forEach((k, i) => {
      place(k, 160 + i * 330, i % 2 ? 0.34 : -0.34, LAPS, 900 - i * 20);
      k.finished = true;
      k.finishTime = game.raceTime + 0.6 + i * 0.7;
      k.bestLap = 53 + i * 0.4;
    });
  }
  computeStandings(game);
}

// -------------------------------------------------------------- update ---

function updateTitle(dt) {
  for (const k of game.karts) {
    updateRivalKart(game, k, dt * 0.55);
    if (k.lap >= LAPS) { k.lap = 0; k.cpsThisLap = 0; k.finished = false; k.lapTimes = []; }
  }
  updateKartBumps(game, dt);
  computeStandings(game);
  const seg = segmentAt(game.track, game.player.z);
  game.camera.bgX += seg.curve * game.player.speed * dt * 0.00035;
  updateParticles(game, dt);

  const inp = game.input;
  if (inp.wasPressed('ArrowUp') || inp.wasPressed('KeyW')) game.menuIndex = (game.menuIndex + 2) % 3;
  if (inp.wasPressed('ArrowDown') || inp.wasPressed('KeyS')) game.menuIndex = (game.menuIndex + 1) % 3;
  if (inp.wasPressed('Enter')) activateMenu(game.menuIndex);
  if (inp.mouse.clicked) {
    for (let i = 0; i < game.menuItems.length; i++) {
      const m = game.menuItems[i];
      if (game.input.mouse.x >= m.x && game.input.mouse.x <= m.x + m.w && game.input.mouse.y >= m.y && game.input.mouse.y <= m.y + m.h) {
        activateMenu(i);
        break;
      }
    }
  }
}

function activateMenu(i) {
  if (i === 0) { game.mode = 'single'; game.screen = 'trackselect'; game.trackSel = 0; }
  else if (i === 1) { game.mode = 'championship'; game.champ = { race: 0, points: {} }; startRace(0); }
  else { game.screen = 'howto'; }
}

function updateTrackSelect(dt) {
  const inp = game.input;
  if (inp.wasPressed('ArrowLeft') || inp.wasPressed('KeyA')) game.trackSel = (game.trackSel + 2) % 3;
  if (inp.wasPressed('ArrowRight') || inp.wasPressed('KeyD')) game.trackSel = (game.trackSel + 1) % 3;
  if (inp.wasPressed('Enter')) startRace(game.trackSel);
  if (inp.wasPressed('Escape')) toTitle();
  if (inp.mouse.clicked) {
    for (let i = 0; i < game.menuItems.length; i++) {
      const m = game.menuItems[i];
      if (inp.mouse.x >= m.x && inp.mouse.x <= m.x + m.w && inp.mouse.y >= m.y && inp.mouse.y <= m.y + m.h) {
        startRace(i);
        return;
      }
    }
  }
}

function updateHowto() {
  const inp = game.input;
  if (inp.wasPressed('Enter') || inp.wasPressed('Escape') || inp.mouse.clicked) toTitle();
}

function updateRace(dt) {
  if (game.paused) {
    const inp = game.input;
    if (inp.wasPressed('Escape') || inp.wasPressed('Enter')) game.paused = false;
    return;
  }
  const inp = game.input;
  if (inp.wasPressed('Escape')) { game.paused = true; return; }
  if (inp.wasPressed('KeyM')) {
    const m = game.audio.toggleMute();
    pushMessage(game, m ? 'MUTED' : 'SOUND ON', { dur: 1.2, color: '#9fe8ff' });
  }

  if (game.phase === 'countdown') {
    const prev = Math.floor(game.countdown);
    game.countdown -= dt;
    const now = Math.floor(game.countdown);
    if (now !== prev && now >= 0 && now <= 3) game.audio.beep(now === 0);
    if (game.countdown <= 0) {
      game.phase = 'racing';
      game.audio.go();
      // track banner only lives during the countdown
      game.messages = game.messages.filter((m) => !m.untilGo);
      pushMessage(game, 'GO!', { dur: 0.9, color: '#7dff8a', big: true });
    }
  } else {
    game.raceTime += dt; // keep counting after the player finishes so rival times differ
  }

  if (game.phase === 'racing' || game.phase === 'finished') {
    updatePlayerKart(game, dt);
    for (const k of game.karts) {
      if (!k.isPlayer) updateRivalKart(game, k, dt);
    }
    updateKartBumps(game, dt);
    computeStandings(game);
    updateRoulette(game, dt);
    updateItemBoxes(game, dt);
    updateRivalItems(game, dt);
    updateProjectiles(game, dt);
    updateHazards(game, dt);

    if (game.phase === 'racing' && (inp.wasPressed('KeyE') || inp.wasPressed('ControlLeft') || inp.wasPressed('ControlRight') || inp.mouse.clicked)) {
      fireItem(game, game.player);
    }

    const seg = segmentAt(game.track, game.player.z);
    game.camera.bgX += seg.curve * game.player.speed * dt * 0.00035;
    game.camera.shake *= Math.pow(0.0001, dt);
    if (game.camera.shake < 0.15) game.camera.shake = 0;
    updateParticles(game, dt);

    if (game.phase === 'finished') {
      game.finishT += dt;
      game.confettiT -= dt;
      if (game.confettiT <= 0) {
        game.confettiT = 0.08;
        spawnConfetti(game);
      }
      if (game.finishT > 3.2) toResults();
    }
  }

  // engine sound follows speed
  game.audio.setEngine(game.player.speed / MAX_SPEED, !!(game.player.drift), game.player.boostT > 0 || game.player.surgeT > 0);
}

function updateResults() {
  const inp = game.input;
  if (inp.wasPressed('Enter')) {
    if (game.mode === 'championship') {
      if (game.champ.race >= 3) { game.screen = 'podium'; spawnConfetti(game); game.audio.fanfare(); }
      else startRace(game.champ.race);
    } else {
      game.screen = 'trackselect';
    }
  }
  if (inp.wasPressed('KeyR')) startRace(game.trackIndex);
  if (inp.wasPressed('Escape')) toTitle();
  if (inp.mouse.clicked) {
    const m = game.menuItems[0];
    if (m && inp.mouse.x >= m.x && inp.mouse.x <= m.x + m.w && inp.mouse.y >= m.y && inp.mouse.y <= m.y + m.h) {
      if (game.mode === 'championship') {
        if (game.champ.race >= 3) { game.screen = 'podium'; game.audio.fanfare(); }
        else startRace(game.champ.race);
      } else game.screen = 'trackselect';
    }
  }
}

function updatePodium(dt) {
  updateParticles(game, dt);
  game.confettiT -= dt;
  if (game.confettiT <= 0) { game.confettiT = 0.5; spawnConfetti(game); }
  const inp = game.input;
  if (inp.wasPressed('Enter') || inp.wasPressed('Escape') || inp.mouse.clicked) toTitle();
}

function update(dt) {
  for (const m of game.messages) m.t += dt;
  game.messages = game.messages.filter((m) => m.t < m.dur);
  switch (game.screen) {
    case 'title': updateTitle(dt); break;
    case 'trackselect': updateTrackSelect(dt); break;
    case 'howto': updateHowto(); break;
    case 'race': updateRace(dt); break;
    case 'results': updateResults(); break;
    case 'podium': updatePodium(dt); break;
  }
}

// -------------------------------------------------------------- render ---

function drawTitle() {
  const w = game.width, h = game.height;
  renderRace(game, ctx);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(8,4,24,0.62)');
  g.addColorStop(0.5, 'rgba(8,4,24,0.28)');
  g.addColorStop(1, 'rgba(8,4,24,0.8)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ts = Math.round(h * 0.105);
  ctx.font = 'bold ' + ts + 'px Verdana, sans-serif';
  ctx.lineWidth = Math.max(4, ts * 0.12);
  ctx.strokeStyle = 'rgba(20,8,30,0.9)';
  const tg = ctx.createLinearGradient(0, h * 0.16 - ts / 2, 0, h * 0.16 + ts / 2);
  tg.addColorStop(0, '#fff3c4');
  tg.addColorStop(0.55, '#ffd76a');
  tg.addColorStop(1, '#ff9a3c');
  ctx.strokeText('LANTERN TIDE', w / 2, h * 0.17);
  ctx.fillStyle = tg;
  ctx.fillText('LANTERN TIDE', w / 2, h * 0.17);
  ctx.font = 'bold ' + Math.round(ts * 0.72) + 'px Verdana, sans-serif';
  ctx.strokeText('KART GP', w / 2, h * 0.17 + ts * 0.85);
  ctx.fillStyle = '#ff8a5c';
  ctx.fillText('KART GP', w / 2, h * 0.17 + ts * 0.85);

  ctx.font = Math.round(h * 0.02) + 'px Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('A golden-hour seaside grand prix against 7 rivals — 3 laps, 3 tracks, 5 items', w / 2, h * 0.17 + ts * 1.45);

  game.menuItems = [];
  const labels = ['Single Race', 'Championship', 'How to Play'];
  const bw = Math.min(320, w * 0.3);
  const bh = Math.max(46, h * 0.062);
  const bx = w / 2 - bw / 2;
  for (let i = 0; i < 3; i++) {
    const by = h * 0.52 + i * (bh + 14);
    const hover = game.menuIndex === i || (game.input.mouse.x >= bx && game.input.mouse.x <= bx + bw && game.input.mouse.y >= by && game.input.mouse.y <= by + bh);
    ctx.fillStyle = hover ? 'rgba(255,215,106,0.28)' : 'rgba(10,8,26,0.6)';
    ctx.beginPath();
    ctx.moveTo(bx + 10, by);
    ctx.arcTo(bx + bw, by, bx + bw, by + bh, 10);
    ctx.arcTo(bx + bw, by + bh, bx, by + bh, 10);
    ctx.arcTo(bx, by + bh, bx, by, 10);
    ctx.arcTo(bx, by, bx + bw, by, 10);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = hover ? '#ffd76a' : 'rgba(255,215,106,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = hover ? '#ffe9b8' : '#ffffff';
    ctx.font = 'bold ' + Math.round(bh * 0.38) + 'px Verdana, sans-serif';
    ctx.fillText(labels[i], w / 2, by + bh / 2);
    game.menuItems.push({ x: bx, y: by, w: bw, h: bh });
  }
  ctx.font = '13px Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText('Arrows/WASD drive — Shift/Space drift — E or click item — Enter select — M mute', w / 2, h - 26);
}

function drawTrackSelect() {
  const w = game.width, h = game.height;
  renderRace(game, ctx);
  ctx.fillStyle = 'rgba(8,4,24,0.72)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd76a';
  ctx.font = 'bold ' + Math.round(h * 0.055) + 'px Verdana, sans-serif';
  ctx.fillText('SELECT TRACK', w / 2, h * 0.12);

  game.menuItems = [];
  const cw = Math.min(300, w * 0.26);
  const ch = h * 0.56;
  const gap = w * 0.03;
  const total = cw * 3 + gap * 2;
  const x0 = w / 2 - total / 2;
  const y0 = h * 0.2;
  for (let i = 0; i < 3; i++) {
    const def = TRACK_DEFS[i];
    const x = x0 + i * (cw + gap);
    const sel = i === game.trackSel;
    ctx.fillStyle = sel ? 'rgba(255,215,106,0.2)' : 'rgba(10,8,26,0.66)';
    ctx.beginPath();
    ctx.moveTo(x + 12, y0);
    ctx.arcTo(x + cw, y0, x + cw, y0 + ch, 12);
    ctx.arcTo(x + cw, y0 + ch, x, y0 + ch, 12);
    ctx.arcTo(x, y0 + ch, x, y0, 12);
    ctx.arcTo(x, y0, x + cw, y0, 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = sel ? '#ffd76a' : 'rgba(255,215,106,0.35)';
    ctx.lineWidth = sel ? 3 : 1.5;
    ctx.stroke();
    // mini outline
    const pts = game.tracks[i].outline;
    const n = pts.length;
    const mx = x + 20, my = y0 + 24, mw = cw - 40, mh = ch * 0.42;
    ctx.strokeStyle = sel ? '#ffe9b8' : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let k = 0; k <= n; k += 2) {
      const p = pts[(k % n)];
      const px = mx + p.x * mw;
      const py = my + p.y * mh;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold ' + Math.round(h * 0.028) + 'px Verdana, sans-serif';
    ctx.fillText(def.name.toUpperCase(), x + cw / 2, y0 + ch * 0.62);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = Math.round(h * 0.017) + 'px Verdana, sans-serif';
    ctx.fillText(def.sub, x + cw / 2, y0 + ch * 0.62 + h * 0.038);
    // difficulty stars
    ctx.fillStyle = '#ffb03a';
    ctx.font = Math.round(h * 0.024) + 'px Verdana, sans-serif';
    let stars = '';
    for (let s = 0; s < 3; s++) stars += s < def.diff ? '★' : '☆';
    ctx.fillText(stars, x + cw / 2, y0 + ch * 0.62 + h * 0.038 + h * 0.04);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '12px Verdana, sans-serif';
    ctx.fillText('click or ENTER to race', x + cw / 2, y0 + ch - 18);
    game.menuItems.push({ x: x, y: y0, w: cw, h: ch });
  }
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '14px Verdana, sans-serif';
  ctx.fillText('LEFT/RIGHT choose — ENTER race — ESC back', w / 2, h * 0.9);
}

function drawHowto() {
  const w = game.width, h = game.height;
  renderRace(game, ctx);
  ctx.fillStyle = 'rgba(8,4,24,0.78)';
  ctx.fillRect(0, 0, w, h);
  const bw = Math.min(560, w * 0.6);
  const bh = h * 0.66;
  const bx = w / 2 - bw / 2;
  const by = h / 2 - bh / 2;
  ctx.fillStyle = 'rgba(10,8,26,0.9)';
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = '#ffd76a';
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, by, bw, bh);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd76a';
  ctx.font = 'bold ' + Math.round(h * 0.045) + 'px Verdana, sans-serif';
  ctx.fillText('HOW TO PLAY', w / 2, by + 36);
  const lines = [
    ['UP / W', 'accelerate'],
    ['DOWN / S', 'brake'],
    ['LEFT / RIGHT or A / D', 'steer'],
    ['SHIFT or SPACE (hold + steer)', 'drift — release for a boost'],
    ['E / CTRL / click', 'use item'],
    ['ENTER', 'confirm menus'],
    ['ESC', 'pause'],
    ['M', 'mute'],
    ['', 'Grab item boxes. Tide Pearl = boost. Lantern Bomb chases the kart ahead.'],
    ['', 'Kelp Slick spins karts. Bubble Shield blocks one hit. Moon Surge = invincible.'],
    ['', '3 laps per race. Championship: 10-8-6-5-4-3-2-1 points over all 3 tracks.'],
  ];
  ctx.font = Math.round(h * 0.021) + 'px Verdana, sans-serif';
  lines.forEach((ln, i) => {
    const y = by + 76 + i * (h * 0.048);
    if (ln[0]) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#9fe8ff';
      ctx.fillText(ln[0], w / 2 - 16, y);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(ln[1], w / 2 + 16, y);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText(ln[1], w / 2, y);
    }
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '14px Verdana, sans-serif';
  ctx.fillText('press ENTER or click to go back', w / 2, by + bh - 24);
}

function drawPauseOverlay() {
  const w = game.width, h = game.height;
  ctx.fillStyle = 'rgba(6,4,18,0.6)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd76a';
  ctx.font = 'bold ' + Math.round(h * 0.06) + 'px Verdana, sans-serif';
  ctx.fillText('PAUSED', w / 2, h * 0.42);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = Math.round(h * 0.022) + 'px Verdana, sans-serif';
  ctx.fillText('ESC / ENTER to resume', w / 2, h * 0.42 + h * 0.07);
}

function render() {
  switch (game.screen) {
    case 'title': drawTitle(); break;
    case 'trackselect': drawTrackSelect(); break;
    case 'howto': drawHowto(); break;
    case 'race':
      renderRace(game, ctx);
      drawHud(game, ctx);
      if (game.paused) drawPauseOverlay();
      break;
    case 'results':
      renderRace(game, ctx);
      drawResults(ctx, game, game.width, game.height);
      break;
    case 'podium':
      renderRace(game, ctx);
      drawPodium(ctx, game, game.width, game.height);
      break;
  }
}

// ---------------------------------------------------------------- loop ---

let last = performance.now();
function frame(now) {
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  dt *= game.timeScale;
  game.time += dt;
  game.input.updateAxes();
  // staged drift shot: hold the drift so the scene stays mid-drift
  if (game.shot === 'drift') {
    game.input.axis.drift = true;
    game.input.axis.up = true;
  }
  update(dt);
  if (game.shot === 'drift' || game.shot === 'items') {
    // pin staged lateral positions so rivals hold their lanes in the frozen scene
    for (const k of game.karts) {
      if (k.ai.pinX !== undefined) k.x = k.ai.pinX;
    }
  }
  if (game.shot === 'drift') {
    // pin the staged pose so the framing stays perfect in the frozen scene
    const p = game.player;
    p.x = -0.08;
    p.drift = { dir: -1, charge: 0.95 };
    p.visSteer = -0.7;
    p.boostT = Math.max(p.boostT, 1.2);
    p.speed = Math.max(p.speed, 950);
  }
  render();
  game.input.endFrame();
  requestAnimationFrame(frame);
}

// boot
if (shotParam === 'grid' || shotParam === 'drift' || shotParam === 'items' || shotParam === 'finish') {
  stageShot(shotParam);
} else {
  toTitle();
}
requestAnimationFrame(frame);
