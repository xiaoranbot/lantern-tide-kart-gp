// karts.js — kart physics (player + AI), drift/boost, laps, standings, bumps.

import { segmentAt, SEGMENT_LENGTH, LAPS, clamp, pushMessage } from './track.js';

export const MAX_SPEED = 1150;      // world units / second
export const BOOST_SPEED = 1620;
export const SURGE_SPEED = 1780;
export const ACCEL = 640;
export const BRAKE = 1600;
export const DRAG = 240;
export const OFFROAD_LIMIT = 600;
export const CENTRIFUGAL = 0.30;
export const STEER_SPEED = 2.7;

export const PLAYER_DEF = {
  name: 'You',
  colors: { body: '#e8443a', dark: '#8f1f1a', light: '#ff9a86', helmet: '#ffd23e', scarf: '#ffe9a8', accent: '#fff3d6' },
};

export const RIVAL_DEFS = [
  { name: 'Miso',  colors: { body: '#ffb03a', dark: '#a86a10', light: '#ffd98a', helmet: '#7a4a1a', scarf: '#ff8a5c', accent: '#fff' } },
  { name: 'Pico',  colors: { body: '#3ec6ff', dark: '#1670a8', light: '#a8ecff', helmet: '#0e4a6e', scarf: '#baf3ff', accent: '#fff' } },
  { name: 'Sable', colors: { body: '#8a5cf6', dark: '#4c2a9e', light: '#c4a8ff', helmet: '#2a1660', scarf: '#d9c8ff', accent: '#fff' } },
  { name: 'Juno',  colors: { body: '#ff5fa2', dark: '#a82a68', light: '#ffa8cd', helmet: '#6e1440', scarf: '#ffd0e2', accent: '#fff' } },
  { name: 'Fern',  colors: { body: '#4ade80', dark: '#1f8a4a', light: '#a8f5c4', helmet: '#14532e', scarf: '#d0ffd9', accent: '#fff' } },
  { name: 'Otto',  colors: { body: '#e8e8f0', dark: '#8a8a9a', light: '#ffffff', helmet: '#3a3a4a', scarf: '#ffd23e', accent: '#fff' } },
  { name: 'Lumi',  colors: { body: '#ffe066', dark: '#b89a1a', light: '#fff3b0', helmet: '#8a6a10', scarf: '#fff8d0', accent: '#fff' } },
];

function makeKart(id, def, isPlayer) {
  return {
    id: id,
    name: def.name,
    colors: def.colors,
    isPlayer: isPlayer,
    x: 0,
    z: 0,
    speed: 0,
    lap: 0,                 // completed laps
    cpsThisLap: 0,          // quarter checkpoints passed this lap
    drift: null,            // {dir, charge} while drifting
    boostT: 0,
    surgeT: 0,
    spinT: 0,
    shield: false,
    item: null,             // {kind:'roulette',t,final} or {kind:itemKey}
    position: id + 1,
    distance: 0,
    finished: false,
    finishTime: 0,
    bestLap: 0,
    lapStart: 0,
    lapTimes: [],
    offroad: false,
    wrongWayT: 0,
    bumpT: 0,
    wheelAngle: 0,
    visSteer: 0,
    ai: {
      aggression: 0.92 + (id * 37 % 10) / 55,   // 0.92 .. 1.1
      driftSkill: ((id * 53) % 10) / 10,
      itemCd: 2 + ((id * 29) % 40) / 10,
      wobble: id * 1.7,
      maxMul: 1,
    },
  };
}

// Build the 8-kart starting grid: 2 columns, 4 rows behind the start line.
// The player starts at the back row for a fight through the pack.
export function createKarts(game) {
  const L = game.track.length;
  const karts = [];
  const defs = [...RIVAL_DEFS, PLAYER_DEF];
  for (let i = 0; i < 8; i++) {
    const kart = makeKart(i, defs[i], i === 7);
    const row = Math.floor(i / 2);
    const col = i % 2;
    kart.z = L - 460 - row * 380;
    kart.x = col === 0 ? -0.22 : 0.22;
    kart.position = 8 - row; // provisional; standings fix it each frame
    karts.push(kart);
  }
  return karts;
}

export function kartProgress(game, kart) {
  return kart.lap * game.track.length + kart.z;
}

// ------------------------------------------------------------ lap logic ---

function updateLapAndCheckpoints(game, kart, prevZ) {
  const track = game.track;
  const n = track.segments.length;
  const L = track.length;
  const prevIdx = Math.floor((((prevZ % L) + L) % L) / SEGMENT_LENGTH);
  let z = kart.z % L;
  if (z < 0) z += L;
  const idx = Math.floor(z / SEGMENT_LENGTH);
  kart.z = z;
  if (idx === prevIdx) return;
  const forward = (idx - prevIdx + n) % n;
  if (forward !== 1) return; // only count forward motion
  if (idx !== 0 && idx % Math.floor(n / 4) === 0) kart.cpsThisLap++;
  if (idx === 0) {
    // crossed the start/finish line going forward
    if (kart.cpsThisLap >= 3) {
      kart.lap++;
      const t = game.raceTime - kart.lapStart;
      if (t > 1) {
        kart.lapTimes.push(t);
        if (!kart.bestLap || t < kart.bestLap) kart.bestLap = t;
      }
      kart.lapStart = game.raceTime;
      kart.cpsThisLap = 0;
      if (kart.isPlayer && kart.lap === LAPS - 1) {
        pushMessage(game, 'FINAL LAP!', { dur: 2.2, color: '#ffd76a', big: true });
        game.audio?.finalLap?.();
      }
      if (kart.lap >= LAPS && !kart.finished) {
        kart.finished = true;
        kart.finishTime = game.raceTime;
        if (game.onKartFinished) game.onKartFinished(kart);
      }
    }
  }
}

// ------------------------------------------------------------- physics ---

// Shared physics step. c = {steer -1..1, throttle 0..1, brake 0..1, drift bool}
export function stepKartPhysics(game, kart, c, dt, maxMul) {
  const track = game.track;
  const seg = segmentAt(track, kart.z);
  const prevZ = kart.z;
  const mul = maxMul || 1;
  let maxSpeed = MAX_SPEED * mul;
  if (kart.boostT > 0) { kart.boostT -= dt; maxSpeed = Math.max(maxSpeed, BOOST_SPEED); }
  if (kart.surgeT > 0) { kart.surgeT -= dt; maxSpeed = Math.max(maxSpeed, SURGE_SPEED); }

  kart.offroad = false;
  if (kart.spinT > 0) {
    kart.spinT -= dt;
    kart.speed = Math.max(0, kart.speed - BRAKE * 1.5 * dt);
    kart.drift = null;
  } else {
    if (c.throttle > 0 && kart.speed < maxSpeed) {
      kart.speed += ACCEL * c.throttle * dt * (1 - 0.55 * (kart.speed / maxSpeed));
    }
    if (c.brake > 0) kart.speed -= BRAKE * c.brake * dt;
    kart.speed -= DRAG * dt * (kart.speed / MAX_SPEED);
    if (kart.speed < 0) kart.speed = 0;
    if (kart.speed > maxSpeed) kart.speed = Math.max(maxSpeed, kart.speed - BRAKE * 0.8 * dt);
  }

  const speedPct = kart.speed / MAX_SPEED;
  const drifting = kart.drift !== null;
  kart.visSteer = c.steer;
  const steerPower = drifting ? 1.4 : 1.0;
  kart.x += c.steer * STEER_SPEED * speedPct * steerPower * dt * 0.92;
  kart.x -= seg.curve * CENTRIFUGAL * speedPct * dt * 0.92;

  // drift charge -> sparks tiers handled by renderer; release grants boost
  if (c.drift && kart.speed > MAX_SPEED * 0.42 && Math.abs(c.steer) > 0.05 && kart.spinT <= 0) {
    if (!drifting) kart.drift = { dir: Math.sign(c.steer), charge: 0 };
    kart.drift.charge = Math.min(1, kart.drift.charge + dt * (0.5 + Math.abs(c.steer) * 0.55));
    kart.speed = Math.max(200, kart.speed - 170 * dt);
  } else if (drifting) {
    const ch = kart.drift.charge;
    if (ch > 0.26) {
      kart.boostT = Math.max(kart.boostT, 0.4 + ch * 1.15);
      if (kart.isPlayer) game.audio?.driftBoost?.(ch);
    }
    kart.drift = null;
  }

  // offroad drag + soft wall
  if (Math.abs(kart.x) > 1) {
    kart.offroad = true;
    if (kart.speed > OFFROAD_LIMIT && kart.boostT <= 0 && kart.surgeT <= 0) {
      kart.speed = Math.max(OFFROAD_LIMIT, kart.speed - BRAKE * 0.95 * dt);
    }
    if (Math.abs(kart.x) > 2.3) {
      kart.x = Math.sign(kart.x) * 2.3;
      kart.speed *= Math.max(0, 1 - 0.8 * dt);
    }
  }

  // boost pads
  if (seg.pad && Math.abs(kart.x - seg.pad.x) < seg.pad.w / 2 + 0.06 && kart.spinT <= 0) {
    if (kart.speed < BOOST_SPEED * 0.99) {
      kart.boostT = Math.max(kart.boostT, 1.0);
      if (kart.isPlayer) game.audio?.pad?.();
    }
  }

  kart.z += kart.speed * dt;
  kart.wheelAngle = (kart.wheelAngle + kart.speed * dt * 0.045) % (Math.PI * 2);
  if (kart.bumpT > 0) kart.bumpT -= dt;

  if (kart.isPlayer) {
    const delta = kart.z - prevZ;
    if (delta < 0 && delta > -game.track.length / 2 && kart.speed < 60) kart.wrongWayT += dt;
    else kart.wrongWayT = Math.max(0, kart.wrongWayT - dt * 2);
  }

  updateLapAndCheckpoints(game, kart, prevZ);
}

// ------------------------------------------------------------- player ---

export function updatePlayerKart(game, dt) {
  const k = game.player;
  const input = game.input;
  if (game.phase !== 'racing' || k.finished) {
    const c = k.finished
      ? { steer: Math.sin(game.time * 1.4) * 0.3, throttle: 0.35, brake: 0, drift: false }
      : { steer: 0, throttle: 0, brake: game.phase === 'countdown' ? 1 : 0.12, drift: false };
    stepKartPhysics(game, k, c, dt);
    return;
  }
  const steer = (input.axis.left ? -1 : 0) + (input.axis.right ? 1 : 0);
  const throttle = input.axis.up ? 1 : 0;
  const brake = input.axis.down ? 1 : 0;
  stepKartPhysics(game, k, { steer: steer, throttle: throttle, brake: brake, drift: input.axis.drift }, dt);
}

// ---------------------------------------------------------------- AI ---

export function updateRivalKart(game, kart, dt) {
  if (kart.finished) {
    stepKartPhysics(game, kart, { steer: Math.sin(game.time + kart.id) * 0.25, throttle: 0.4, brake: 0, drift: false }, dt);
    return;
  }
  const track = game.track;
  const look1 = segmentAt(track, kart.z + SEGMENT_LENGTH * 6);
  const look2 = segmentAt(track, kart.z + SEGMENT_LENGTH * 13);
  const curveAhead = Math.max(Math.abs(look1.curve), Math.abs(look2.curve) * 0.75);

  // racing line: aim for the inside of the upcoming curve with a gentle wobble
  const targetLine = clamp(-(look1.curve + look2.curve * 0.45) * 0.17, -0.85, 0.85)
    + Math.sin(game.time * 0.6 + kart.ai.wobble) * 0.07 * kart.ai.aggression;
  const steer = clamp((targetLine - kart.x) * 2.3, -1, 1);

  // brake for curves
  const curveLimit = MAX_SPEED * (1 - Math.min(1, curveAhead / 7.5) * 0.44);
  let throttle = 1;
  let brake = 0;
  if (kart.speed > curveLimit * kart.ai.aggression) { throttle = 0.2; brake = 0.85; }

  // drift through the sharpest bends
  const drift = curveAhead > 4.1 && kart.speed > MAX_SPEED * 0.6 && Math.abs(steer) > 0.35 && kart.ai.driftSkill > 0.35;

  // mild rubber-banding relative to the player
  const pProg = kartProgress(game, game.player);
  const myProg = kartProgress(game, kart);
  let mul = 1;
  if (myProg < pProg - 2600) mul = 1.075;
  else if (myProg > pProg + 3600) mul = 0.935;
  kart.ai.maxMul = mul;

  stepKartPhysics(game, kart, { steer: steer, throttle: throttle, brake: brake, drift: drift }, dt, mul);
}

// ------------------------------------------------------------ bumps ---

function normDelta(d, L) {
  d = d % L;
  if (d > L / 2) d -= L;
  if (d < -L / 2) d += L;
  return d;
}

export function updateKartBumps(game, dt) {
  const L = game.track.length;
  const karts = game.karts;
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i];
      const b = karts[j];
      if (a.bumpT > 0 || b.bumpT > 0) continue;
      const dz = normDelta(a.z - b.z, L);
      if (Math.abs(dz) > SEGMENT_LENGTH * 0.85) continue;
      const dx = a.x - b.x;
      if (Math.abs(dx) > 0.17) continue;
      // contact: push apart, scrub speed
      const push = (0.17 - Math.abs(dx)) * 0.5 * Math.sign(dx || (i - j));
      a.x = clamp(a.x + push, -2.2, 2.2);
      b.x = clamp(b.x - push, -2.2, 2.2);
      const avg = (a.speed + b.speed) / 2;
      a.speed = avg * 0.965;
      b.speed = avg * 0.965;
      a.bumpT = 0.35;
      b.bumpT = 0.35;
      // surge karts shove rivals hard without taking damage
      if (a.surgeT > 0 && b.surgeT <= 0) { b.spinT = Math.max(b.spinT, 0.5); b.speed *= 0.6; }
      if (b.surgeT > 0 && a.surgeT <= 0) { a.spinT = Math.max(a.spinT, 0.5); a.speed *= 0.6; }
      if (game.fx && (a.isPlayer || b.isPlayer)) {
        game.fx.bump(a, b);
        if (a.isPlayer || b.isPlayer) game.audio?.bump?.();
      }
    }
  }
}

// ---------------------------------------------------------- standings ---

export function computeStandings(game) {
  const arr = game.karts.slice();
  arr.sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return kartProgress(game, b) - kartProgress(game, a);
  });
  for (let i = 0; i < arr.length; i++) {
    arr[i].position = i + 1;
    arr[i].distance = kartProgress(game, arr[i]);
  }
  game.standings = arr;
  return arr;
}
