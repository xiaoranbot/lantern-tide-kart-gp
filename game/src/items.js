// items.js — item boxes, roulette, the five items, projectiles and hazards.

import { segmentAt, SEGMENT_LENGTH, clamp } from './track.js';
import { computeStandings } from './karts.js';

export const ITEM_DEFS = {
  pearl:  { key: 'pearl',  name: 'Tide Pearl',    color: '#54e0ff', glow: '#d8fbff', desc: 'Turbo boost' },
  bomb:   { key: 'bomb',   name: 'Lantern Bomb',  color: '#ff7847', glow: '#ffd9a8', desc: 'Homing blast' },
  kelp:   { key: 'kelp',   name: 'Kelp Slick',    color: '#59d68c', glow: '#d2ffdf', desc: 'Slippery trap' },
  shield: { key: 'shield', name: 'Bubble Shield', color: '#8fb7ff', glow: '#e8efff', desc: 'Blocks one hit' },
  surge:  { key: 'surge',  name: 'Moon Surge',    color: '#e6c1ff', glow: '#ffffff', desc: 'Invincible rush' },
};
export const ITEM_KEYS = ['pearl', 'bomb', 'kelp', 'shield', 'surge'];

// Weight table by race position (1..8): trailing racers get stronger items.
// Columns: pearl, bomb, kelp, shield, surge
const POS_TABLE = [
  [0.45, 0.25, 0.20, 0.10, 0.00],
  [0.40, 0.28, 0.18, 0.14, 0.00],
  [0.30, 0.30, 0.20, 0.15, 0.05],
  [0.25, 0.32, 0.20, 0.15, 0.08],
  [0.20, 0.32, 0.20, 0.16, 0.12],
  [0.12, 0.33, 0.18, 0.17, 0.20],
  [0.08, 0.32, 0.15, 0.15, 0.30],
  [0.05, 0.30, 0.15, 0.15, 0.35],
];

function pickItemKey(game, position) {
  const w = POS_TABLE[clamp(position, 1, 8) - 1];
  const r = game.rng();
  let acc = 0;
  for (let i = 0; i < w.length; i++) {
    acc += w[i];
    if (r <= acc) return ITEM_KEYS[i];
  }
  return ITEM_KEYS[0];
}

// Kart drives over an item box: start the roulette, then grant the item.
export function grantItem(game, kart) {
  if (kart.item || kart.finished) return;
  kart.item = { kind: 'roulette', t: 1.05, final: pickItemKey(game, kart.position) };
  game.audio?.roulette?.();
}

export function updateRoulette(game, dt) {
  for (const k of game.karts) {
    if (k.item && k.item.kind === 'roulette') {
      k.item.t -= dt;
      if (k.item.t <= 0) {
        k.item = { kind: k.item.final };
        if (k.isPlayer) game.audio?.itemGet?.();
      }
    }
  }
}

function kartAhead(game, kart) {
  const s = game.standings && game.standings.length ? game.standings : computeStandings(game);
  const i = s.indexOf(kart);
  return i > 0 ? s[i - 1] : null;
}

function normDelta(d, L) {
  d = d % L;
  if (d > L / 2) d -= L;
  if (d < -L / 2) d += L;
  return d;
}

// Fire the kart's current item.
export function fireItem(game, kart) {
  if (!kart.item || kart.item.kind === 'roulette' || kart.finished) return;
  const kind = kart.item.kind;
  kart.item = null;
  if (kind === 'pearl') {
    kart.boostT = Math.max(kart.boostT, 1.8);
    game.audio?.boost?.();
  } else if (kind === 'bomb') {
    const target = kartAhead(game, kart);
    game.projectiles.push({
      type: 'bomb',
      z: kart.z + SEGMENT_LENGTH * 1.6,
      x: kart.x,
      speed: 2300,
      target: target,
      owner: kart,
      t: 6,
    });
    game.audio?.throw?.();
  } else if (kind === 'kelp') {
    game.hazards.push({ type: 'kelp', z: kart.z - SEGMENT_LENGTH * 2.2, x: kart.x, t: 25, age: 0, owner: kart });
    game.audio?.throw?.();
  } else if (kind === 'shield') {
    kart.shield = true;
    game.audio?.shieldUp?.();
  } else if (kind === 'surge') {
    kart.surgeT = 6;
    game.audio?.surge?.();
  }
}

// AI rivals fire their items on a cooldown.
export function updateRivalItems(game, dt) {
  for (const k of game.karts) {
    if (k.isPlayer || !k.item || k.item.kind === 'roulette') continue;
    k.ai.itemCd -= dt;
    if (k.ai.itemCd <= 0) {
      k.ai.itemCd = 3.5 + game.rng() * 4;
      fireItem(game, k);
    }
  }
}

// Item box pickups + respawn.
export function updateItemBoxes(game, dt) {
  for (const kart of game.karts) {
    const seg = segmentAt(game.track, kart.z);
    if (!seg.boxes) continue;
    for (const box of seg.boxes) {
      if (!box.active) {
        box.respawn -= dt;
        if (box.respawn <= 0) box.active = true;
        continue;
      }
      if (Math.abs(kart.x - box.x) < 0.1 && !kart.item && !kart.finished && kart.spinT <= 0) {
        box.active = false;
        box.respawn = 6;
        grantItem(game, kart);
      }
    }
  }
}

// Lantern bombs: fly forward, home onto the target, explode on contact.
export function updateProjectiles(game, dt) {
  const L = game.track.length;
  for (let i = game.projectiles.length - 1; i >= 0; i--) {
    const p = game.projectiles[i];
    p.t -= dt;
    p.speed += 420 * dt;
    p.z += p.speed * dt;
    let hit = null;
    if (p.target && !p.target.finished) {
      const dx = p.target.x - p.x;
      p.x += clamp(dx, -1, 1) * 2.4 * dt;
      if (Math.abs(normDelta(p.z - p.target.z, L)) < SEGMENT_LENGTH * 0.95 && Math.abs(p.x - p.target.x) < 0.15) {
        hit = p.target;
      }
    } else {
      for (const k of game.karts) {
        if (k === p.owner || k.finished) continue;
        if (Math.abs(normDelta(p.z - k.z, L)) < SEGMENT_LENGTH * 0.95 && Math.abs(p.x - k.x) < 0.15) {
          hit = k;
          break;
        }
      }
    }
    if (hit) {
      applyHit(game, hit, p.owner);
      if (game.fx) game.fx.explosion(hit);
      game.projectiles.splice(i, 1);
      continue;
    }
    if (p.t <= 0) {
      if (game.fx) game.fx.fizzle(p);
      game.projectiles.splice(i, 1);
    }
  }
}

// Kelp slicks: stationary hazards that spin karts that run over them.
export function updateHazards(game, dt) {
  const L = game.track.length;
  for (let i = game.hazards.length - 1; i >= 0; i--) {
    const h = game.hazards[i];
    h.age += dt;
    h.t -= dt;
    for (const k of game.karts) {
      if (k.finished || k.spinT > 0) continue;
      if (k === h.owner && h.age < 1.2) continue;
      if (Math.abs(normDelta(k.z - h.z, L)) < SEGMENT_LENGTH * 0.8 && Math.abs(k.x - h.x) < 0.13) {
        applyHit(game, k, h.owner);
        h.t = 0;
        if (game.fx) game.fx.splash(k);
        break;
      }
    }
    if (h.t <= 0) game.hazards.splice(i, 1);
  }
}

// A kart gets hit: shield blocks one hit, Moon Surge is invincible, else spin.
export function applyHit(game, kart, source) {
  if (kart.finished) return;
  if (kart.shield) {
    kart.shield = false;
    kart.speed *= 0.82;
    if (kart.isPlayer) {
      pushMessageSafe(game, 'Blocked!');
      game.camera.shake = Math.max(game.camera.shake, 6);
    }
    game.audio?.shieldBreak?.();
    if (game.fx) game.fx.shieldPop(kart);
    return;
  }
  if (kart.surgeT > 0) return;
  kart.spinT = 1.2;
  kart.speed *= 0.35;
  kart.drift = null;
  if (kart.isPlayer) {
    game.camera.shake = Math.max(game.camera.shake, 13);
    pushMessageSafe(game, 'Spun out!');
  }
  game.audio?.hit?.();
}

function pushMessageSafe(game, text) {
  game.messages.push({ text: text, sub: '', t: 0, dur: 1.2, color: '#ffb0a0', big: false });
}
