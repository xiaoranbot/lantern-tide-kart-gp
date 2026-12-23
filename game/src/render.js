// render.js — pseudo-3D road projection, parallax scenery, kart sprites, particles.

import { segmentAt, segmentIndexAt, SEGMENT_LENGTH, ROAD_WIDTH, clamp, lerp } from './track.js';

export const CAM_HEIGHT = 1250;
export const FOV = 100;
export const DRAW_DISTANCE = 150;
const KART_WORLD_W = 340;

function camDepthFor(fov) { return 1 / Math.tan((fov / 2) * Math.PI / 180); }

function project(p, worldX, worldY, worldZ, camPos, camX, camY, camDepth, w, h) {
  p.world.x = worldX; p.world.y = worldY; p.world.z = worldZ;
  p.camera.x = worldX - camX;
  p.camera.y = worldY - camY;
  p.camera.z = worldZ - camPos;
  p.screen.scale = camDepth / Math.max(1, p.camera.z);
  p.screen.x = Math.round(w / 2 + p.screen.scale * p.camera.x * w / 2);
  p.screen.y = Math.round(h / 2 - p.screen.scale * p.camera.y * h / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_WIDTH * w / 2);
}

// signed distance from the camera to a track position, wrapped to [-L/2, L/2]
function camDelta(game, z) {
  const L = game.track.length;
  let d = (z - game.position) % L;
  if (d < 0) d += L;
  if (d > L / 2) d -= L;
  return d;
}

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function poly(ctx, x1, y1, x2, y2, x3, y3, x4, y4) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

// ------------------------------------------------------------ particles ---

export function spawnBurst(game, x, y, o) {
  game.particles.push({
    x: x, y: y,
    vx: o.vx || 0, vy: o.vy || 0,
    t: 0, life: o.life || 0.6,
    size: o.size || 4,
    color: o.color || '#ffffff',
    grav: o.grav || 0,
    shape: o.shape || 'circle',
    rot: o.rot || 0, vr: o.vr || 0,
  });
}

export function spawnConfetti(game) {
  const w = game.width;
  const h = game.height;
  const colors = ['#ffd76a', '#ff7847', '#54e0ff', '#ff5fa2', '#4ade80', '#e6c1ff', '#ffffff'];
  for (let i = 0; i < 120; i++) {
    spawnBurst(game, Math.random() * w, -30 - Math.random() * (h * 0.7), {
      vx: (Math.random() - 0.5) * 110,
      vy: 80 + Math.random() * 240,
      life: 3.2 + Math.random() * 2.2,
      size: 6 + Math.random() * 9,
      color: colors[(Math.random() * colors.length) | 0],
      grav: 80, shape: 'confetti',
      vr: (Math.random() - 0.5) * 16,
    });
  }
}

export function updateParticles(game, dt) {
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.grav * dt;
    p.rot += p.vr * dt;
    if (p.t >= p.life) game.particles.splice(i, 1);
  }
}

export function drawParticles(ctx, game) {
  for (const p of game.particles) {
    const a = clamp(1 - p.t / p.life, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    if (p.shape === 'confetti') {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ------------------------------------------------------------ background ---

function hash(n) { const s = Math.sin(n) * 43758.5453; return s - Math.floor(s); }

function drawBackground(game, ctx, w, h) {
  const theme = game.track.def.theme;
  const horizon = Math.round(h * theme.horizon);
  const g = ctx.createLinearGradient(0, 0, 0, horizon * 1.2);
  for (const stop of theme.skyStops) g.addColorStop(stop[0], stop[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, horizon + 2);

  if (theme.stars) drawStars(ctx, game, w, horizon);
  if (theme.sun) drawSun(ctx, w, h, horizon, theme.sun, false);
  if (theme.moon) drawSun(ctx, w, h, horizon, theme.moon, true);
  drawClouds(ctx, game, w, horizon, theme);
  if (theme.birds) drawBirds(ctx, game, w, horizon);

  const gg = ctx.createLinearGradient(0, horizon, 0, h);
  gg.addColorStop(0, theme.groundA);
  gg.addColorStop(1, theme.groundB);
  ctx.fillStyle = gg;
  ctx.fillRect(0, horizon, w, h - horizon);

  if (theme.sea) drawSea(ctx, game, w, h, horizon, theme);
  if (theme.skyline) drawSkyline(ctx, game, w, h, horizon);
  drawHills(ctx, game, w, h, horizon, theme);
  if (theme.lighthouse) drawLighthouse(ctx, game, w, h, horizon, theme.lighthouse.x);
}

function drawLighthouse(ctx, game, w, h, horizon, fx) {
  const x = fx * w - game.camera.bgX * 12 % (w * 0.2);
  const baseY = horizon + 2;
  const th = h * 0.2;
  const tw = 16;
  // beam glow
  const beamAng = game.time * 0.7;
  const bg = ctx.createRadialGradient(x, baseY - th, 4, x, baseY - th, 130);
  bg.addColorStop(0, 'rgba(255,244,200,0.85)');
  bg.addColorStop(1, 'rgba(255,244,200,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(x - 130, baseY - th - 130, 260, 260);
  // tower
  ctx.fillStyle = '#f5f0e6';
  ctx.beginPath();
  ctx.moveTo(x - tw, baseY);
  ctx.lineTo(x - tw * 0.45, baseY - th);
  ctx.lineTo(x + tw * 0.45, baseY - th);
  ctx.lineTo(x + tw, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#d94f2a';
  for (let i = 0; i < 3; i++) {
    const y0 = baseY - th * (0.25 + i * 0.25);
    const y1 = baseY - th * (0.42 + i * 0.25);
    ctx.beginPath();
    ctx.moveTo(x - tw * (1 - (y0 - baseY) / -th * 0.55), y0);
    ctx.lineTo(x + tw * (1 - (y0 - baseY) / -th * 0.55), y0);
    ctx.lineTo(x + tw * (1 - (y1 - baseY) / -th * 0.55), y1);
    ctx.lineTo(x - tw * (1 - (y1 - baseY) / -th * 0.55), y1);
    ctx.closePath();
    ctx.fill();
  }
  // lamp room
  ctx.fillStyle = '#2a2a3e';
  ctx.fillRect(x - tw * 0.55, baseY - th - 12, tw * 1.1, 12);
  ctx.save();
  ctx.shadowColor = '#fff3c4';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#fff3c4';
  ctx.fillRect(x - 5, baseY - th - 10, 10, 8);
  ctx.restore();
  ctx.fillStyle = '#d94f2a';
  ctx.beginPath();
  ctx.moveTo(x - tw * 0.7, baseY - th - 12);
  ctx.lineTo(x, baseY - th - 24);
  ctx.lineTo(x + tw * 0.7, baseY - th - 12);
  ctx.closePath();
  ctx.fill();
  // rotating beam
  ctx.save();
  ctx.translate(x, baseY - th - 6);
  ctx.rotate(Math.sin(beamAng) * 0.9);
  const beam = ctx.createLinearGradient(0, 0, 190, 0);
  beam.addColorStop(0, 'rgba(255,240,180,0.5)');
  beam.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(0, -5);
  ctx.lineTo(190, -16);
  ctx.lineTo(190, 16);
  ctx.lineTo(0, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawStars(ctx, game, w, horizon) {
  for (let i = 0; i < 110; i++) {
    const x = hash(i * 12.9898) * w;
    const y = hash(i * 78.233) * horizon * 0.92;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(game.time * 2.2 + i * 1.7));
    ctx.fillStyle = 'rgba(255,255,255,' + (0.75 * tw).toFixed(3) + ')';
    const s = hash(i * 3.7) > 0.85 ? 2.4 : 1.4;
    ctx.fillRect(x, y, s, s);
  }
}

function drawSun(ctx, w, h, horizon, sun, isMoon) {
  const cx = sun.x * w;
  const cy = Math.min(sun.y * h, horizon - sun.r * 0.4);
  const r = sun.r * (h / 800);
  const glow = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 4.2);
  glow.addColorStop(0, sun.glow);
  glow.addColorStop(1, 'rgba(255,150,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - r * 4.2, cy - r * 4.2, r * 8.4, r * 8.4);
  ctx.fillStyle = sun.color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  if (isMoon) {
    ctx.fillStyle = 'rgba(10,8,40,0.35)';
    ctx.beginPath();
    ctx.arc(cx - r * 0.35, cy - r * 0.2, r * 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawClouds(ctx, game, w, horizon, theme) {
  ctx.fillStyle = theme.clouds.color;
  for (let i = 0; i < theme.clouds.n; i++) {
    const sp = 6 + hash(i * 3.3) * 14;
    const x = ((hash(i * 7.7) * (w + 500) + game.time * sp) % (w + 500)) - 250;
    const y = horizon * (0.12 + hash(i * 5.1) * 0.5);
    const s = 0.7 + hash(i * 9.2) * 0.9;
    ctx.beginPath();
    ctx.ellipse(x, y, 60 * s, 16 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 42 * s, y + 6 * s, 42 * s, 13 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x - 46 * s, y + 7 * s, 38 * s, 12 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBirds(ctx, game, w, horizon) {
  ctx.strokeStyle = 'rgba(40,25,60,0.8)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const x = ((game.time * (22 + i * 5) + i * 260) % (w + 120)) - 60;
    const y = horizon * (0.18 + hash(i * 3.3) * 0.3) + Math.sin(game.time * 2 + i) * 12;
    const f = Math.sin(game.time * 9 + i * 2) * 5;
    ctx.beginPath();
    ctx.moveTo(x - 9, y - f);
    ctx.quadraticCurveTo(x - 3, y + 3, x, y);
    ctx.quadraticCurveTo(x + 3, y + 3, x + 9, y - f);
    ctx.stroke();
  }
}

function drawSea(ctx, game, w, h, horizon, theme) {
  const sea = theme.sea;
  const side = sea.side;
  ctx.beginPath();
  if (side > 0) {
    ctx.moveTo(w * 0.58, horizon);
    ctx.lineTo(w, horizon);
    ctx.lineTo(w, h);
    ctx.lineTo(w * 0.34, h);
  } else {
    ctx.moveTo(w * 0.42, horizon);
    ctx.lineTo(0, horizon);
    ctx.lineTo(0, h);
    ctx.lineTo(w * 0.66, h);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, horizon, 0, h);
  g.addColorStop(0, sea.top);
  g.addColorStop(0.5, sea.mid);
  g.addColorStop(1, sea.bottom);
  ctx.fillStyle = g;
  ctx.fill();
  // sparkle waves
  for (let i = 0; i < 70; i++) {
    const y = horizon + Math.pow(hash(i * 7.1), 1.5) * (h - horizon);
    const span = (y - horizon) / (h - horizon);
    const lo = side > 0 ? w * (0.58 - 0.24 * span) : 0;
    const hi = side > 0 ? w : w * (0.42 + 0.24 * span);
    const x = lo + hash(i * 3.3) * (hi - lo);
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(game.time * 2.4 + i * 2.2));
    ctx.fillStyle = hexA(sea.sparkle, 0.75 * tw);
    ctx.fillRect(x, y, 2 + hash(i) * 6 * span + 3, 2);
  }
  // sun/moon reflection column
  const sun = theme.sun || theme.moon;
  if (sun) {
    const cx = sun.x * w;
    const rg = ctx.createLinearGradient(0, horizon, 0, h);
    rg.addColorStop(0, hexA('#ffffff', 0.5));
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    const wd = 26 + 30 * ((h - horizon) / h);
    ctx.beginPath();
    ctx.moveTo(cx - wd / 2, horizon);
    ctx.lineTo(cx + wd / 2, horizon);
    ctx.lineTo(cx + wd, h);
    ctx.lineTo(cx - wd, h);
    ctx.closePath();
    ctx.globalAlpha = 0.35 + 0.1 * Math.sin(game.time * 3);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function hexA(hex, a) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
}

function drawSkyline(ctx, game, w, h, horizon) {
  const off = game.camera.bgX * 30;
  let x = -((off * 0.4) % 90) - 90;
  let i = Math.floor(off * 0.4 / 90) * 7;
  while (x < w + 90) {
    const bw = 50 + hash(i * 3.1) * 70;
    const bh = 30 + hash(i * 7.7) * h * 0.2;
    ctx.fillStyle = '#0c0926';
    ctx.fillRect(x, horizon - bh, bw, bh);
    // lit windows
    for (let wy = horizon - bh + 6; wy < horizon - 8; wy += 11) {
      for (let wx = x + 5; wx < x + bw - 6; wx += 10) {
        const lit = hash(wx * 0.37 + wy * 0.11 + i);
        if (lit > 0.55) {
          ctx.fillStyle = lit > 0.88 ? '#8ff5ff' : lit > 0.76 ? '#ff9ad5' : '#ffd76a';
          ctx.fillRect(wx, wy, 4, 6);
        }
      }
    }
    if (hash(i * 11.3) > 0.6) {
      ctx.fillStyle = '#ff5f6e';
      ctx.beginPath();
      ctx.arc(x + bw / 2, horizon - bh - 3, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    x += bw + 6 + hash(i * 5.5) * 22;
    i++;
  }
}

function drawHills(ctx, game, w, h, horizon, theme) {
  for (const layer of theme.hills) {
    const off = game.camera.bgX * layer.speed * 260;
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.moveTo(-4, horizon + 2);
    for (let x = -4; x <= w + 4; x += 24) {
      const wx = x + off;
      const y = horizon - layer.amp * h * (0.55 + 0.45 * Math.sin(wx * 0.006 + layer.seed)) * (0.65 + 0.35 * Math.sin(wx * 0.0017 + layer.seed * 2.3));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w + 4, horizon + 2);
    ctx.closePath();
    ctx.fill();
  }
}

// ------------------------------------------------------------------ road ---

function drawRoadSegment(ctx, game, seg, w, distIdx) {
  const theme = game.track.def.theme;
  const p1 = seg.p1.screen;
  const p2 = seg.p2.screen;
  const r1 = p1.w * 0.15;
  const r2 = p2.w * 0.15;
  const sh1 = r1 * 2.4;
  const sh2 = r2 * 2.4;

  ctx.fillStyle = seg.band ? theme.groundA : theme.groundB;
  if (seg.index % 24 < 12 && theme.groundStripe) ctx.fillStyle = theme.groundStripe;
  ctx.fillRect(0, p2.y, w, p1.y - p2.y + 1);

  ctx.fillStyle = seg.band ? theme.shoulderA : theme.shoulderB;
  poly(ctx, p1.x - p1.w - sh1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - sh2, p2.y);
  poly(ctx, p1.x + p1.w + sh1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + sh2, p2.y);

  ctx.fillStyle = seg.band ? theme.rumbleA : theme.rumbleB;
  poly(ctx, p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y);
  poly(ctx, p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y);

  ctx.fillStyle = seg.band ? theme.roadA : theme.roadB;
  poly(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y);

  if (seg.lane) {
    ctx.fillStyle = theme.lane;
    const l1 = p1.w * 0.012 + 0.8;
    const l2 = p2.w * 0.012 + 0.8;
    for (const side of [-1, 1]) {
      poly(ctx,
        p1.x + side * p1.w / 3 - l1, p1.y, p1.x + side * p1.w / 3 + l1, p1.y,
        p2.x + side * p2.w / 3 + l2, p2.y, p2.x + side * p2.w / 3 - l2, p2.y);
    }
  }

  // checkered start/finish line
  if (seg.index < 2) {
    const rows = 2;
    const cols = 12;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        if ((c + r + seg.index) % 2 === 0) continue;
        const x1 = p1.x - p1.w + (c / cols) * 2 * p1.w;
        const x2 = p1.x - p1.w + ((c + 1) / cols) * 2 * p1.w;
        const x3 = p2.x - p2.w + ((c + 1) / cols) * 2 * p2.w;
        const x4 = p2.x - p2.w + (c / cols) * 2 * p2.w;
        const y1 = p1.y - (r / rows) * (p1.y - p2.y);
        const y2 = p1.y - ((r + 1) / rows) * (p1.y - p2.y);
        ctx.fillStyle = '#f5f5f5';
        poly(ctx, x1, y1, x2, y1, x3, y2, x4, y2);
      }
    }
  }

  // boost pad chevrons
  if (seg.pad) {
    const pad = seg.pad;
    const x1 = p1.x + (pad.x - pad.w / 2) * p1.w;
    const x2 = p1.x + (pad.x + pad.w / 2) * p1.w;
    const y1 = p2.y;
    const y2 = p1.y;
    ctx.save();
    ctx.globalAlpha = 0.85;
    const g = ctx.createLinearGradient(0, y1, 0, y2);
    g.addColorStop(0, theme.padColor);
    g.addColorStop(1, '#ffffff');
    ctx.fillStyle = g;
    ctx.shadowColor = theme.padColor;
    ctx.shadowBlur = 18;
    const midY = (y1 + y2) / 2;
    for (const cy of [y1 + (y2 - y1) * 0.2, midY, y1 + (y2 - y1) * 0.8]) {
      const hgt = (y2 - y1) * 0.22;
      const cx1 = (x1 + x2) / 2;
      ctx.beginPath();
      ctx.moveTo(x1, cy + hgt);
      ctx.lineTo(cx1, cy - hgt);
      ctx.lineTo(x2, cy + hgt);
      ctx.lineTo(x2, cy + hgt * 0.45);
      ctx.lineTo(cx1, cy - hgt * 0.55);
      ctx.lineTo(x1, cy + hgt * 0.45);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // distance fog
  const vis = Math.exp(-Math.pow(distIdx / DRAW_DISTANCE, 2) * 4.2);
  const alpha = (1 - vis) * theme.fogMax + seg.fogBoost * (1 - vis) * 0.55;
  if (alpha > 0.03) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.92, alpha);
    ctx.fillStyle = theme.fogColor;
    ctx.fillRect(0, p2.y, w, p1.y - p2.y + 1);
    ctx.restore();
  }
}

// -------------------------------------------------------------- scenery ---

// Draw every scenery sprite attached to a segment (already projected).
export function drawScenery(ctx, game, seg) {
  const s = seg.p1.screen;
  const kx = s.scale * game.width / 2;
  const ky = s.scale * game.height / 2;
  // camera sits at the player's lateral position: offsets are relative to it
  for (const spr of seg.sprites) {
    const sx = s.x + spr.offset * ROAD_WIDTH * kx;
    const sy = s.y;
    if (sx < -600 * kx || sx > game.width + 600 * kx) continue;
    drawScenerySprite(ctx, game, spr, sx, sy, kx, ky);
  }
}

function drawScenerySprite(ctx, game, spr, sx, sy, kx, ky) {
  switch (spr.type) {
    case 'palm': drawPalm(ctx, spr, sx, sy, kx, ky); break;
    case 'lanternPole': drawLanternPole(ctx, game, spr, sx, sy, kx, ky); break;
    case 'skyLantern': drawSkyLantern(ctx, game, spr, sx, sy, kx, ky); break;
    case 'banner': drawBanner(ctx, game, spr, sx, sy, kx, ky); break;
    case 'buoy': drawBuoy(ctx, game, spr, sx, sy, kx, ky); break;
    case 'rock': drawRock(ctx, spr, sx, sy, kx, ky); break;
    case 'grassTuft': drawGrassTuft(ctx, spr, sx, sy, kx, ky); break;
    case 'torii': drawTorii(ctx, spr, sx, sy, kx, ky); break;
    case 'gantry': drawGantry(ctx, game, spr, sx, sy, kx, ky); break;
    case 'bamboo': drawBamboo(ctx, spr, sx, sy, kx, ky); break;
    case 'stoneLantern': drawStoneLantern(ctx, game, spr, sx, sy, kx, ky); break;
    case 'fern': drawFern(ctx, spr, sx, sy, kx, ky); break;
    case 'mist': drawMist(ctx, game, spr, sx, sy, kx, ky, game.width); break;
    case 'building': drawBuilding(ctx, game, spr, sx, sy, kx, ky); break;
    case 'neonSign': drawNeonSign(ctx, game, spr, sx, sy, kx, ky); break;
    case 'streetlamp': drawStreetlamp(ctx, game, spr, sx, sy, kx, ky); break;
    case 'container': drawContainer(ctx, spr, sx, sy, kx, ky); break;
    case 'stringLights': drawStringLights(ctx, game, sx, sy, kx, ky, game.width); break;
    case 'crane': drawCrane(ctx, spr, sx, sy, kx, ky); break;
    case 'umbrella': drawUmbrella(ctx, game, spr, sx, sy, kx, ky); break;
    case 'grandstand': drawGrandstand(ctx, game, spr, sx, sy, kx, ky); break;
    case 'pennants': drawPennants(ctx, game, spr, sx, sy, kx, ky); break;
    case 'lighthouseScenic': drawLighthouseScenic(ctx, game, spr, sx, sy, kx, ky); break;
  }
}

function drawUmbrella(ctx, game, spr, sx, sy, kx, ky) {
  const s = spr.scale;
  const hgt = 300 * s;
  ctx.strokeStyle = '#e8e2d4';
  ctx.lineWidth = 5 * kx;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx, sy - hgt * ky);
  ctx.stroke();
  const cols = ['#e8443a', '#2a6fd4', '#ffd23e', '#4ade80'];
  const c = cols[Math.floor(hash(spr.seed) * cols.length)];
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.moveTo(sx - 95 * kx * s, sy - hgt * ky);
  ctx.quadraticCurveTo(sx, sy - hgt * ky - 55 * ky * s, sx + 95 * kx * s, sy - hgt * ky);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.moveTo(sx - 32 * kx * s, sy - hgt * ky - 18 * ky * s);
  ctx.quadraticCurveTo(sx, sy - hgt * ky - 55 * ky * s, sx + 32 * kx * s, sy - hgt * ky - 18 * ky * s);
  ctx.closePath();
  ctx.fill();
}

function drawGrandstand(ctx, game, spr, sx, sy, kx, ky) {
  const s = spr.scale;
  const w = 420 * kx * s;
  const h = 300 * ky * s;
  ctx.fillStyle = '#3a3a52';
  ctx.fillRect(sx - w / 2, sy - h, w, h);
  ctx.fillStyle = '#2c2c40';
  ctx.fillRect(sx - w / 2, sy - h, w, 12 * ky);
  // roof
  ctx.fillStyle = '#e8443a';
  ctx.beginPath();
  ctx.moveTo(sx - w / 2 - 14 * kx, sy - h);
  ctx.lineTo(sx + w / 2 + 14 * kx, sy - h);
  ctx.lineTo(sx + w / 2 - 6 * kx, sy - h - 34 * ky * s);
  ctx.lineTo(sx - w / 2 + 6 * kx, sy - h - 34 * ky * s);
  ctx.closePath();
  ctx.fill();
  // crowd dots in rows
  const cols = ['#ffd76a', '#ff5fa2', '#54e0ff', '#4ade80', '#e6c1ff', '#f5f0e6'];
  for (let r = 0; r < 4; r++) {
    const ry = sy - h + 26 * ky + r * (h - 40 * ky) / 4;
    for (let cx = sx - w / 2 + 12 * kx; cx < sx + w / 2 - 10 * kx; cx += 14 * kx) {
      const jitter = hash(cx * 0.7 + r * 13 + spr.seed) * 5 * kx;
      ctx.fillStyle = cols[Math.floor(hash(cx + r * 91 + spr.seed) * cols.length)];
      ctx.beginPath();
      ctx.arc(cx + jitter, ry + hash(cx * 3 + r) * 4 * ky, 4.2 * kx, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // banner strip
  ctx.fillStyle = '#ffd76a';
  ctx.fillRect(sx - w / 2, sy - h - 34 * ky * s + 8 * ky, w, 6 * ky);
}

function drawPennants(ctx, game, spr, sx, sy, kx, ky) {
  const span = ROAD_WIDTH * kx * 1.6;
  const sag = 110 * ky * spr.scale;
  const cols = ['#e8443a', '#ffd76a', '#54e0ff', '#4ade80', '#ff5fa2'];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const x = sx - span / 2 + span * t;
    const y = sy - 260 * ky * spr.scale + Math.sin(t * Math.PI) * sag;
    if (i > 0) {
      const pt = (i - 1) / 14;
      ctx.strokeStyle = 'rgba(20,16,40,0.9)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(sx - span / 2 + span * pt, sy - 260 * ky * spr.scale + Math.sin(pt * Math.PI) * sag);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.fillStyle = cols[i % cols.length];
    ctx.beginPath();
    ctx.moveTo(x - 7 * kx, y);
    ctx.lineTo(x + 7 * kx, y);
    ctx.lineTo(x + Math.sin(game.time * 5 + i) * 3 * kx, y + 22 * ky * spr.scale);
    ctx.closePath();
    ctx.fill();
  }
}

function drawLighthouseScenic(ctx, game, spr, sx, sy, kx, ky) {
  const s = spr.scale;
  const th = 900 * ky * s;
  const tw = 34 * kx * s;
  ctx.fillStyle = '#f5f0e6';
  ctx.beginPath();
  ctx.moveTo(sx - tw, sy);
  ctx.lineTo(sx - tw * 0.4, sy - th);
  ctx.lineTo(sx + tw * 0.4, sy - th);
  ctx.lineTo(sx + tw, sy);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#d94f2a';
  ctx.fillRect(sx - tw * 0.92, sy - th * 0.75, tw * 1.84, th * 0.14);
  ctx.fillRect(sx - tw * 0.7, sy - th * 0.45, tw * 1.4, th * 0.12);
  ctx.fillStyle = '#2a2a3e';
  ctx.fillRect(sx - tw * 0.5, sy - th - 16 * ky * s, tw, 16 * ky * s);
  ctx.save();
  ctx.shadowColor = '#fff3c4';
  ctx.shadowBlur = 30 * kx * s;
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(sx, sy - th - 8 * ky * s, 10 * kx * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPalm(ctx, spr, sx, sy, kx, ky) {
  const hgt = 950 * spr.scale;
  const lean = (hash(spr.seed) - 0.5) * 160;
  ctx.strokeStyle = '#7a5230';
  ctx.lineCap = 'round';
  ctx.lineWidth = 16 * kx * spr.scale;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(sx + lean * 0.4 * kx, sy - hgt * ky * 0.6, sx + lean * kx, sy - hgt * ky);
  ctx.stroke();
  const tx = sx + lean * kx;
  const ty = sy - hgt * ky;
  ctx.strokeStyle = '#2e7d3a';
  ctx.lineWidth = 7 * kx * spr.scale;
  const fronds = 6;
  for (let i = 0; i < fronds; i++) {
    const a = Math.PI + (i / (fronds - 1)) * Math.PI;
    const len = 150 * spr.scale * kx * (0.8 + hash(spr.seed + i) * 0.4);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(tx + Math.cos(a) * len * 0.6, ty + Math.sin(a) * len * 0.45 - 30 * ky,
      tx + Math.cos(a) * len, ty + Math.sin(a) * len * 0.25 + 40 * ky);
    ctx.stroke();
  }
  ctx.fillStyle = '#5d3a1e';
  ctx.beginPath();
  ctx.arc(tx - 8 * kx, ty + 6 * ky, 9 * kx * spr.scale, 0, Math.PI * 2);
  ctx.arc(tx + 8 * kx, ty + 8 * ky, 9 * kx * spr.scale, 0, Math.PI * 2);
  ctx.fill();
}

function drawLanternPole(ctx, game, spr, sx, sy, kx, ky) {
  const hgt = 560 * spr.scale;
  ctx.fillStyle = '#4a3226';
  ctx.fillRect(sx - 7 * kx, sy - hgt * ky, 14 * kx, hgt * ky);
  ctx.fillStyle = '#3a281e';
  ctx.fillRect(sx - 12 * kx, sy - 6 * ky, 24 * kx, 8 * ky);
  const ly = sy - hgt * ky;
  const flicker = 0.75 + 0.25 * Math.sin(game.time * 7 + spr.seed * 9);
  const glow = ctx.createRadialGradient(sx, ly - 40 * ky, 4, sx, ly - 40 * ky, 130 * kx * spr.scale);
  glow.addColorStop(0, 'rgba(255,220,140,' + (0.85 * flicker).toFixed(3) + ')');
  glow.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sx - 140 * kx * spr.scale, ly - 40 * ky - 140 * kx * spr.scale, 280 * kx * spr.scale, 280 * kx * spr.scale);
  ctx.fillStyle = '#ffdf9e';
  rr(ctx, sx - 26 * kx * spr.scale, ly - 78 * ky, 52 * kx * spr.scale, 66 * ky, 10 * kx);
  ctx.fill();
  ctx.strokeStyle = '#a8542a';
  ctx.lineWidth = 3 * kx;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(sx - 26 * kx * spr.scale, ly - 78 * ky + (66 * ky * i) / 4);
    ctx.lineTo(sx + 26 * kx * spr.scale, ly - 78 * ky + (66 * ky * i) / 4);
    ctx.stroke();
  }
  ctx.fillStyle = '#7a3a1a';
  ctx.fillRect(sx - 32 * kx * spr.scale, ly - 88 * ky, 64 * kx * spr.scale, 10 * ky);
}

function drawSkyLantern(ctx, game, spr, sx, sy, kx, ky) {
  const bob = Math.sin(game.time * 1.8 + spr.seed) * 12 * ky;
  const y = sy - (420 + hash(spr.seed) * 500) * ky * spr.scale + bob;
  const r = 46 * kx * spr.scale;
  const flicker = 0.8 + 0.2 * Math.sin(game.time * 6 + spr.seed * 5);
  const glow = ctx.createRadialGradient(sx, y, 2, sx, y, r * 3.4);
  glow.addColorStop(0, 'rgba(255,190,90,' + (0.8 * flicker).toFixed(3) + ')');
  glow.addColorStop(1, 'rgba(255,120,50,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sx - r * 3.4, y - r * 3.4, r * 6.8, r * 6.8);
  const g = ctx.createLinearGradient(sx, y - r, sx, y + r);
  g.addColorStop(0, '#ffb054');
  g.addColorStop(0.5, '#ff7e3a');
  g.addColorStop(1, '#d94f26');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(sx, y, r, r * 1.25, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,40,10,0.6)';
  ctx.lineWidth = 1.6;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.ellipse(sx, y, r * Math.abs(i) / 2.6 + 2, r * 1.25, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawBanner(ctx, game, spr, sx, sy, kx, ky) {
  const hgt = 620 * spr.scale;
  ctx.fillStyle = '#5a4632';
  ctx.fillRect(sx - 6 * kx, sy - hgt * ky, 12 * kx, hgt * ky);
  const w = 90 * kx * spr.scale;
  const top = sy - hgt * ky;
  const wave = Math.sin(game.time * 3 + spr.seed) * 6 * ky;
  ctx.fillStyle = spr.seed % 2 > 1 ? '#e8443a' : '#2a6fd4';
  ctx.beginPath();
  ctx.moveTo(sx - w / 2, top);
  ctx.lineTo(sx + w / 2, top + wave * 0.3);
  ctx.lineTo(sx + w / 2, top + 200 * ky * spr.scale + wave);
  ctx.lineTo(sx, top + 230 * ky * spr.scale + wave * 1.4);
  ctx.lineTo(sx - w / 2, top + 200 * ky * spr.scale + wave);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(sx, top + 90 * ky * spr.scale + wave * 0.8, 22 * kx * spr.scale, 0, Math.PI * 2);
  ctx.fill();
}

function drawBuoy(ctx, game, spr, sx, sy, kx, ky) {
  const bob = Math.sin(game.time * 2.2 + spr.seed) * 5 * ky;
  ctx.fillStyle = '#c23b2e';
  ctx.beginPath();
  ctx.moveTo(sx, sy - 46 * ky * spr.scale + bob);
  ctx.lineTo(sx + 22 * kx * spr.scale, sy + bob);
  ctx.lineTo(sx - 22 * kx * spr.scale, sy + bob);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f5f0e6';
  ctx.fillRect(sx - 3 * kx, sy - 46 * ky * spr.scale + bob, 6 * kx, 46 * ky * spr.scale);
}

function drawRock(ctx, spr, sx, sy, kx, ky) {
  const s = 90 * spr.scale;
  ctx.fillStyle = '#8d8578';
  ctx.beginPath();
  ctx.moveTo(sx - s * kx, sy);
  ctx.lineTo(sx - s * 0.6 * kx, sy - s * 0.7 * ky);
  ctx.lineTo(sx + s * 0.1 * kx, sy - s * 0.95 * ky);
  ctx.lineTo(sx + s * 0.7 * kx, sy - s * 0.5 * ky);
  ctx.lineTo(sx + s * kx, sy);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(sx - s * 0.6 * kx, sy - s * 0.7 * ky);
  ctx.lineTo(sx + s * 0.1 * kx, sy - s * 0.95 * ky);
  ctx.lineTo(sx + s * 0.35 * kx, sy - s * 0.6 * ky);
  ctx.lineTo(sx - s * 0.3 * kx, sy - s * 0.5 * ky);
  ctx.closePath();
  ctx.fill();
}

function drawGrassTuft(ctx, spr, sx, sy, kx, ky) {
  ctx.strokeStyle = '#5d8a3c';
  ctx.lineWidth = 3 * kx;
  for (let i = -2; i <= 2; i++) {
    const sway = Math.sin(gameTimeSafe(spr) + i) * 4 * kx;
    ctx.beginPath();
    ctx.moveTo(sx + i * 8 * kx, sy);
    ctx.quadraticCurveTo(sx + i * 10 * kx + sway, sy - 26 * ky * spr.scale, sx + i * 14 * kx + sway * 2, sy - 44 * ky * spr.scale);
    ctx.stroke();
  }
}
function gameTimeSafe(spr) { return (spr.seed % 10); }

function drawTorii(ctx, spr, sx, sy, kx, ky) {
  const s = spr.scale;
  const span = 1500 * kx * s;
  const hgt = 900 * ky * s;
  ctx.fillStyle = '#d94f2a';
  ctx.shadowColor = 'rgba(255,120,60,0.8)';
  ctx.shadowBlur = 14;
  ctx.fillRect(sx - span / 2, sy - hgt, 46 * kx * s, hgt);
  ctx.fillRect(sx + span / 2 - 46 * kx * s, sy - hgt, 46 * kx * s, hgt);
  ctx.fillRect(sx - span / 2 - 40 * kx * s, sy - hgt - 34 * ky * s, span + 80 * kx * s, 40 * ky * s);
  ctx.fillRect(sx - span / 2 - 24 * kx * s, sy - hgt + 90 * ky * s, span + 48 * kx * s, 26 * ky * s);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#7a2410';
  ctx.fillRect(sx - span / 2, sy - 10 * ky, span, 10 * ky);
}

function drawGantry(ctx, game, spr, sx, sy, kx, ky) {
  const span = ROAD_WIDTH * kx * 1.28;
  const hgt = 780 * ky;
  ctx.fillStyle = '#3a3a4a';
  ctx.fillRect(sx - span / 2, sy - hgt, 40 * kx, hgt);
  ctx.fillRect(sx + span / 2 - 40 * kx, sy - hgt, 40 * kx, hgt);
  const g = ctx.createLinearGradient(sx - span / 2, 0, sx + span / 2, 0);
  g.addColorStop(0, '#2a2a3e');
  g.addColorStop(0.5, '#4a4a66');
  g.addColorStop(1, '#2a2a3e');
  ctx.fillStyle = g;
  rr(ctx, sx - span / 2 - 26 * kx, sy - hgt - 66 * ky, span + 52 * kx, 74 * ky, 12 * kx);
  ctx.fill();
  ctx.strokeStyle = '#ffd76a';
  ctx.lineWidth = 3 * kx;
  rr(ctx, sx - span / 2 - 26 * kx, sy - hgt - 66 * ky, span + 52 * kx, 74 * ky, 12 * kx);
  ctx.stroke();
  ctx.fillStyle = '#ffd76a';
  ctx.font = 'bold ' + Math.max(10, 34 * ky) + 'px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LANTERN TIDE GP', sx, sy - hgt - 66 * ky + 38 * ky);
}

function drawBamboo(ctx, spr, sx, sy, kx, ky) {
  const stalks = 4 + Math.floor(hash(spr.seed) * 3);
  for (let i = 0; i < stalks; i++) {
    const bx = sx + (hash(spr.seed + i * 3) - 0.5) * 120 * kx * spr.scale;
    const hgt = (700 + hash(spr.seed + i * 7) * 600) * spr.scale;
    const wdt = (10 + hash(spr.seed + i) * 8) * kx * spr.scale;
    const g = ctx.createLinearGradient(bx, 0, bx + wdt, 0);
    g.addColorStop(0, '#4e8a3a');
    g.addColorStop(0.5, '#79b355');
    g.addColorStop(1, '#3a6e2c');
    ctx.fillStyle = g;
    ctx.fillRect(bx, sy - hgt * ky, wdt, hgt * ky);
    ctx.fillStyle = 'rgba(30,60,20,0.55)';
    for (let y = sy - 60 * ky; y > sy - hgt * ky; y -= 90 * ky * spr.scale) {
      ctx.fillRect(bx, y, wdt, 4 * ky);
    }
    ctx.strokeStyle = '#3f7a30';
    ctx.lineWidth = 3 * kx;
    for (let l = 0; l < 3; l++) {
      const ly = sy - hgt * ky + (30 + l * 40) * ky * spr.scale;
      ctx.beginPath();
      ctx.moveTo(bx + wdt / 2, ly);
      ctx.quadraticCurveTo(bx + wdt / 2 + 30 * kx, ly - 14 * ky, bx + wdt / 2 + 46 * kx, ly - 6 * ky);
      ctx.stroke();
    }
  }
}

function drawStoneLantern(ctx, game, spr, sx, sy, kx, ky) {
  const s = spr.scale;
  ctx.fillStyle = '#9a9a92';
  ctx.fillRect(sx - 16 * kx * s, sy - 22 * ky * s, 32 * kx * s, 22 * ky * s);
  ctx.fillRect(sx - 11 * kx * s, sy - 150 * ky * s, 22 * kx * s, 128 * ky * s);
  ctx.fillRect(sx - 26 * kx * s, sy - 168 * ky * s, 52 * kx * s, 20 * ky * s);
  const flicker = 0.7 + 0.3 * Math.sin(game.time * 5 + spr.seed * 4);
  ctx.save();
  ctx.shadowColor = 'rgba(255,230,160,' + flicker.toFixed(2) + ')';
  ctx.shadowBlur = 26 * kx * s;
  ctx.fillStyle = '#ffe9b0';
  rr(ctx, sx - 15 * kx * s, sy - 138 * ky * s, 30 * kx * s, 34 * ky * s, 4 * kx);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#84847c';
  ctx.beginPath();
  ctx.moveTo(sx - 22 * kx * s, sy - 168 * ky * s);
  ctx.lineTo(sx, sy - 210 * ky * s);
  ctx.lineTo(sx + 22 * kx * s, sy - 168 * ky * s);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(sx, sy - 214 * ky * s, 8 * kx * s, 0, Math.PI * 2);
  ctx.fill();
}

function drawFern(ctx, spr, sx, sy, kx, ky) {
  ctx.strokeStyle = '#3f7a30';
  ctx.lineWidth = 3.4 * kx;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.42;
    const len = (60 + hash(spr.seed + i) * 50) * spr.scale;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + Math.cos(a) * len * kx * 0.6, sy + Math.sin(a) * len * ky * 0.7,
      sx + Math.cos(a) * len * kx, sy + Math.sin(a) * len * ky);
    ctx.stroke();
  }
}

function drawMist(ctx, game, spr, sx, sy, kx, ky, w) {
  const s = spr.scale;
  const y = sy - 60 * ky * s;
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.1 * Math.sin(game.time * 0.8 + spr.seed);
  const g = ctx.createRadialGradient(sx, y, 10, sx, y, 700 * kx * s);
  g.addColorStop(0, 'rgba(240,248,238,0.85)');
  g.addColorStop(1, 'rgba(240,248,238,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(sx, y, 700 * kx * s, 90 * ky * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBuilding(ctx, game, spr, sx, sy, kx, ky) {
  const bw = (240 + hash(spr.seed) * 260) * spr.scale;
  const bh = (500 + hash(spr.seed + 3) * 700) * spr.scale;
  ctx.fillStyle = '#12102e';
  ctx.fillRect(sx - bw * kx / 2, sy - bh * ky, bw * kx, bh * ky);
  ctx.fillStyle = '#1d1a44';
  ctx.fillRect(sx - bw * kx / 2, sy - bh * ky, bw * kx, 10 * ky);
  if (hash(spr.seed + 8) > 0.5) {
    ctx.fillStyle = '#12102e';
    ctx.fillRect(sx + bw * kx / 2 - 14 * kx, sy - bh * ky - 60 * ky, 8 * kx, 60 * ky);
  }
  for (let wy = sy - bh * ky + 16 * ky; wy < sy - 24 * ky; wy += 26 * ky) {
    for (let wx = sx - bw * kx / 2 + 10 * kx; wx < sx + bw * kx / 2 - 12 * kx; wx += 20 * kx) {
      const lit = hash(wx * 0.13 + wy * 0.29 + spr.seed * 7);
      if (lit > 0.62) {
        ctx.fillStyle = lit > 0.9 ? '#8ff5ff' : lit > 0.78 ? '#ff9ad5' : '#ffd76a';
        ctx.globalAlpha = 0.85;
        ctx.fillRect(wx, wy, 8 * kx, 12 * ky);
        ctx.globalAlpha = 1;
      }
    }
  }
}

function drawNeonSign(ctx, game, spr, sx, sy, kx, ky) {
  const w = 110 * kx * spr.scale;
  const h = 200 * ky * spr.scale;
  const hues = ['#ff5fa2', '#54e0ff', '#ffd76a', '#8affc1', '#e6c1ff'];
  const color = hues[Math.floor(hash(spr.seed) * hues.length)];
  const flicker = hash(spr.seed * 13) > 0.92 ? (Math.sin(game.time * 23) > 0 ? 1 : 0.25) : 1;
  ctx.save();
  ctx.globalAlpha = flicker;
  ctx.shadowColor = color;
  ctx.shadowBlur = 24 * kx * spr.scale;
  ctx.strokeStyle = color;
  ctx.lineWidth = 5 * kx;
  rr(ctx, sx - w / 2, sy - h, w, h, 8 * kx);
  ctx.stroke();
  ctx.fillStyle = 'rgba(10,8,30,0.85)';
  rr(ctx, sx - w / 2, sy - h, w, h, 8 * kx);
  ctx.fill();
  ctx.lineWidth = 4 * kx;
  for (let i = 0; i < 4; i++) {
    const yy = sy - h + (20 + i * 42) * ky * spr.scale;
    ctx.beginPath();
    ctx.moveTo(sx - w / 2 + 12 * kx, yy);
    ctx.lineTo(sx - w / 2 + 12 * kx + (hash(spr.seed + i * 5) * (w - 24 * kx)), yy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStreetlamp(ctx, game, spr, sx, sy, kx, ky) {
  const hgt = 640 * spr.scale;
  ctx.fillStyle = '#23233a';
  ctx.fillRect(sx - 6 * kx, sy - hgt * ky, 12 * kx, hgt * ky);
  ctx.beginPath();
  ctx.moveTo(sx, sy - hgt * ky);
  ctx.quadraticCurveTo(sx + 30 * kx, sy - hgt * ky, sx + 44 * kx, sy - (hgt - 16) * ky);
  ctx.strokeStyle = '#23233a';
  ctx.lineWidth = 6 * kx;
  ctx.stroke();
  const lx = sx + 44 * kx;
  const ly = sy - (hgt - 16) * ky;
  const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 120 * kx * spr.scale);
  glow.addColorStop(0, 'rgba(255,240,190,0.9)');
  glow.addColorStop(1, 'rgba(255,240,190,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(lx - 130 * kx * spr.scale, ly - 130 * kx * spr.scale, 260 * kx * spr.scale, 260 * kx * spr.scale);
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(lx, ly, 9 * kx * spr.scale, 0, Math.PI * 2);
  ctx.fill();
}

function drawContainer(ctx, spr, sx, sy, kx, ky) {
  const w = 200 * kx * spr.scale;
  const h = 110 * ky * spr.scale;
  const colors = ['#c2452e', '#2e6fc2', '#c29a2e', '#3aa06a'];
  ctx.fillStyle = colors[Math.floor(hash(spr.seed) * colors.length)];
  ctx.fillRect(sx - w / 2, sy - h, w, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 3 * kx;
  for (let i = 1; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(sx - w / 2 + (w * i) / 5, sy - h);
    ctx.lineTo(sx - w / 2 + (w * i) / 5, sy);
    ctx.stroke();
  }
}

function drawStringLights(ctx, game, sx, sy, kx, ky, w) {
  const span = ROAD_WIDTH * kx * 1.7;
  const sag = 130 * ky;
  const colors = ['#ffd76a', '#ff5fa2', '#54e0ff', '#8affc1'];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = sx - span / 2 + span * t;
    const y = sy - 300 * ky + Math.sin(t * Math.PI) * sag;
    if (i > 0) {
      const pt = (i - 1) / 16;
      const px = sx - span / 2 + span * pt;
      const py = sy - 300 * ky + Math.sin(pt * Math.PI) * sag;
      ctx.strokeStyle = 'rgba(20,16,40,0.9)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    const c = colors[i % colors.length];
    const tw = 0.7 + 0.3 * Math.sin(game.time * 4 + i * 1.3);
    ctx.save();
    ctx.shadowColor = c;
    ctx.shadowBlur = 14;
    ctx.fillStyle = c;
    ctx.globalAlpha = tw;
    ctx.beginPath();
    ctx.arc(x, y + 5 * ky, 6 * kx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawCrane(ctx, spr, sx, sy, kx, ky) {
  const hgt = 1100 * spr.scale;
  ctx.strokeStyle = '#3a3a55';
  ctx.lineWidth = 10 * kx;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx, sy - hgt * ky);
  ctx.stroke();
  ctx.lineWidth = 6 * kx;
  ctx.beginPath();
  ctx.moveTo(sx - 60 * kx, sy - hgt * ky + 60 * ky);
  ctx.lineTo(sx + 320 * kx * spr.scale, sy - hgt * ky);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(sx, sy - hgt * ky);
  ctx.lineTo(sx + 320 * kx * spr.scale, sy - hgt * ky);
  ctx.stroke();
  ctx.strokeStyle = '#23233a';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(sx + 300 * kx * spr.scale, sy - hgt * ky);
  ctx.lineTo(sx + 300 * kx * spr.scale, sy - hgt * ky + 130 * ky);
  ctx.stroke();
  ctx.fillStyle = '#ff5f6e';
  ctx.beginPath();
  ctx.arc(sx, sy - hgt * ky, 5 * kx, 0, Math.PI * 2);
  ctx.fill();
}

// ------------------------------------------------------------ item boxes ---

function drawBoxesOnSegment(ctx, game, seg) {
  if (!seg.boxes) return;
  const s = seg.p1.screen;
  const kx = s.scale * game.width / 2;
  const ky = s.scale * game.height / 2;
  for (const box of seg.boxes) {
    if (!box.active) continue;
    const sx = s.x + box.x * ROAD_WIDTH * kx;
    const bob = Math.sin(game.time * 3 + box.x * 9) * 9 * ky;
    const size = Math.max(24, 96 * kx);
    const y = s.y - size * 1.15 + bob;
    const rot = game.time * 2.4 + box.x * 4;
    // halo
    const halo = ctx.createRadialGradient(sx, y, 2, sx, y, size * 1.9);
    halo.addColorStop(0, 'rgba(125,243,255,0.55)');
    halo.addColorStop(1, 'rgba(125,243,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sx - size * 1.9, y - size * 1.9, size * 3.8, size * 3.8);
    ctx.save();
    ctx.translate(sx, y);
    ctx.rotate(Math.sin(rot) * 0.4);
    ctx.shadowColor = '#7df3ff';
    ctx.shadowBlur = 26;
    const g = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, '#8ff0ff');
    g.addColorStop(1, '#0e7fb8');
    ctx.fillStyle = g;
    rr(ctx, -size / 2, -size / 2, size, size, size * 0.24);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(1.5, size * 0.06);
    rr(ctx, -size / 2, -size / 2, size, size, size * 0.24);
    ctx.stroke();
    ctx.fillStyle = '#063048';
    ctx.font = 'bold ' + Math.round(size * 0.62) + 'px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, size * 0.04);
    ctx.restore();
  }
}

// ------------------------------------------------------- projectiles/hazards ---

function drawProjectiles(ctx, game) {
  for (const p of game.projectiles) {
    const seg = segmentAt(game.track, p.z);
    const camZ = camDelta(game, p.z);
    if (camZ < game.camera.depth * 2) continue;
    const scale = game.camera.depth / camZ;
    const kx = scale * game.width / 2;
    const pct = clamp((p.z - seg.z) / SEGMENT_LENGTH, 0, 1);
    const cx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct);
    const cy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
    const sx = cx + p.x * ROAD_WIDTH * kx;
    const sy = cy - 70 * scale * game.height / 2;
    const size = Math.max(30, 78 * kx);
    // trail
    if (Math.random() < 0.6) {
      spawnBurst(game, sx + (Math.random() - 0.5) * size, sy + size * 0.5, {
        vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 60,
        life: 0.35 + Math.random() * 0.25, size: 3 + Math.random() * 5,
        color: Math.random() < 0.5 ? '#ff9a3c' : '#ffd76a',
      });
    }
    const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, size * 2.8);
    glow.addColorStop(0, 'rgba(255,190,90,0.95)');
    glow.addColorStop(1, 'rgba(255,90,40,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - size * 2.8, sy - size * 2.8, size * 5.6, size * 5.6);
    ctx.fillStyle = '#33241a';
    ctx.beginPath();
    ctx.arc(sx, sy, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ff9a3c';
    ctx.lineWidth = Math.max(2, 4 * kx);
    ctx.beginPath();
    ctx.arc(sx, sy, size * 0.66, 0, Math.PI * 2);
    ctx.stroke();
    // paper lantern ribs
    ctx.strokeStyle = 'rgba(255,154,60,0.8)';
    ctx.lineWidth = Math.max(1.4, 2 * kx);
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.ellipse(sx, sy, size * Math.abs(i) * 0.45 + size * 0.2, size, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath();
    ctx.arc(sx, sy, size * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHazards(ctx, game) {
  for (const hz of game.hazards) {
    const seg = segmentAt(game.track, hz.z);
    const camZ = camDelta(game, hz.z);
    if (camZ < game.camera.depth * 2) continue;
    const scale = game.camera.depth / camZ;
    const kx = scale * game.width / 2;
    const ky = scale * game.height / 2;
    const pct = clamp((hz.z - seg.z) / SEGMENT_LENGTH, 0, 1);
    const cx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct);
    const cy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
    const sx = cx + hz.x * ROAD_WIDTH * kx;
    const pulse = 0.75 + 0.25 * Math.sin(game.time * 5 + hz.x * 20);
    ctx.save();
    ctx.globalAlpha = Math.min(1, hz.t / 3) * pulse;
    ctx.fillStyle = 'rgba(16,64,30,0.92)';
    ctx.beginPath();
    ctx.ellipse(sx, cy, 115 * kx, 34 * ky, 0, 0, Math.PI * 2);
    ctx.fill();
    // glossy highlight
    ctx.fillStyle = 'rgba(180,255,200,0.4)';
    ctx.beginPath();
    ctx.ellipse(sx - 20 * kx, cy - 8 * ky, 42 * kx, 10 * ky, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7dffa8';
    ctx.lineWidth = Math.max(2, 3.6 * kx);
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(sx + i * 32 * kx, cy - 4 * ky);
      ctx.quadraticCurveTo(sx + i * 32 * kx + 8 * kx, cy - 22 * ky, sx + i * 38 * kx, cy - 30 * ky);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ------------------------------------------------------------ kart sprite ---

// Rear-view kart drawn centered at ground point (x, y); size = width in px.
export function drawKartSprite(ctx, game, kart, x, y, size) {
  const c = kart.colors;
  const u = size / KART_WORLD_W;
  ctx.save();
  ctx.translate(x, y);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath();
  ctx.ellipse(0, 7 * u, 185 * u, 26 * u, 0, 0, Math.PI * 2);
  ctx.fill();

  const spinAng = kart.spinT > 0 ? (1.2 - kart.spinT) * 16 : 0;
  const driftAng = kart.drift ? kart.drift.dir * 0.18 : 0;   // ~10 degrees mid-drift
  const steerAng = (kart.visSteer || 0) * 0.07;
  ctx.rotate(spinAng + driftAng + steerAng);

  // big rear wheels with spinning hubs and hubcaps
  for (const side of [-1, 1]) {
    const wx = side * 132 * u;
    ctx.fillStyle = '#14141d';
    rr(ctx, wx - 40 * u, -98 * u, 80 * u, 98 * u, 14 * u);
    ctx.fill();
    ctx.fillStyle = '#232330';
    rr(ctx, wx - 33 * u, -91 * u, 66 * u, 84 * u, 11 * u);
    ctx.fill();
    ctx.save();
    ctx.translate(wx, -48 * u);
    ctx.rotate(kart.wheelAngle);
    ctx.strokeStyle = '#6a6a7c';
    ctx.lineWidth = 6 * u;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -26 * u);
      ctx.stroke();
    }
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.arc(0, 0, 11 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c2c38';
    ctx.beginPath();
    ctx.arc(0, 0, 5 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // exhaust flames
  const flaming = kart.boostT > 0 || kart.surgeT > 0;
  if (flaming) {
    const flick = 0.7 + 0.3 * Math.sin(game.time * 40 + kart.id * 3);
    for (const side of [-1, 1]) {
      const fx = side * 46 * u;
      const len = (kart.surgeT > 0 ? 110 : 72) * u * flick;
      const fg = ctx.createLinearGradient(fx, -88 * u, fx, -88 * u - len);
      if (kart.surgeT > 0) {
        fg.addColorStop(0, '#ffffff');
        fg.addColorStop(0.4, '#e6c1ff');
        fg.addColorStop(1, 'rgba(120,80,255,0)');
      } else {
        fg.addColorStop(0, '#fff3b0');
        fg.addColorStop(0.4, '#ff9a3c');
        fg.addColorStop(1, 'rgba(255,60,20,0)');
      }
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(fx - 12 * u, -88 * u);
      ctx.lineTo(fx, -88 * u - len);
      ctx.lineTo(fx + 12 * u, -88 * u);
      ctx.closePath();
      ctx.fill();
    }
  }

  // body hull
  const bg = ctx.createLinearGradient(0, -185 * u, 0, -30 * u);
  bg.addColorStop(0, c.light);
  bg.addColorStop(0.45, c.body);
  bg.addColorStop(1, c.dark);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-162 * u, -34 * u);
  ctx.lineTo(-154 * u, -122 * u);
  ctx.quadraticCurveTo(-150 * u, -162 * u, -110 * u, -168 * u);
  ctx.lineTo(110 * u, -168 * u);
  ctx.quadraticCurveTo(150 * u, -162 * u, 154 * u, -122 * u);
  ctx.lineTo(162 * u, -34 * u);
  ctx.quadraticCurveTo(162 * u, -22 * u, 147 * u, -22 * u);
  ctx.lineTo(-147 * u, -22 * u);
  ctx.quadraticCurveTo(-162 * u, -22 * u, -162 * u, -34 * u);
  ctx.closePath();
  ctx.fill();

  // bumper + tail lights
  ctx.fillStyle = c.dark;
  rr(ctx, -150 * u, -54 * u, 300 * u, 28 * u, 10 * u);
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.shadowColor = '#ff4040';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#ff5050';
    ctx.beginPath();
    ctx.arc(side * 108 * u, -40 * u, 10 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // engine cover + number roundel + exhaust pipes
  ctx.fillStyle = '#2c2c38';
  rr(ctx, -76 * u, -96 * u, 152 * u, 38 * u, 8 * u);
  ctx.fill();
  ctx.fillStyle = '#f5f0e6';
  ctx.beginPath();
  ctx.arc(0, -77 * u, 17 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = c.dark;
  ctx.lineWidth = 2.4 * u;
  ctx.beginPath();
  ctx.arc(0, -77 * u, 17 * u, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#1a1a24';
  ctx.font = 'bold ' + Math.round(20 * u) + 'px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(kart.id + 1), 0, -76 * u);
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#14141e';
    rr(ctx, side * 46 * u - 12 * u, -96 * u, 24 * u, 15 * u, 4 * u);
    ctx.fill();
  }

  // seat back + driver torso
  ctx.fillStyle = '#26262f';
  rr(ctx, -60 * u, -172 * u, 120 * u, 96 * u, 16 * u);
  ctx.fill();
  ctx.fillStyle = '#33333f';
  rr(ctx, -52 * u, -176 * u, 104 * u, 20 * u, 9 * u);
  ctx.fill();
  ctx.fillStyle = c.dark;
  rr(ctx, -42 * u, -212 * u, 84 * u, 58 * u, 17 * u);
  ctx.fill();
  // arms reaching to the steering wheel
  ctx.strokeStyle = c.dark;
  ctx.lineWidth = 13 * u;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-38 * u, -196 * u);
  ctx.quadraticCurveTo(-52 * u, -176 * u, -30 * u, -168 * u);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(38 * u, -196 * u);
  ctx.quadraticCurveTo(52 * u, -176 * u, 30 * u, -168 * u);
  ctx.stroke();
  // steering wheel
  ctx.strokeStyle = '#14141e';
  ctx.lineWidth = 7 * u;
  ctx.beginPath();
  ctx.ellipse(0, -166 * u, 34 * u, 12 * u, 0, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -166 * u);
  ctx.lineTo(0, -154 * u);
  ctx.stroke();

  // helmet with visor stripe
  ctx.fillStyle = c.helmet;
  ctx.beginPath();
  ctx.arc(0, -238 * u, 42 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(20,20,30,0.88)';
  ctx.beginPath();
  ctx.arc(0, -232 * u, 42 * u, Math.PI * 0.18, Math.PI * 0.82);
  ctx.fill();
  ctx.fillStyle = c.accent;
  ctx.beginPath();
  ctx.arc(0, -238 * u, 42 * u, -Math.PI * 0.32, Math.PI * 0.32);
  ctx.lineTo(0, -238 * u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath();
  ctx.arc(-13 * u, -252 * u, 10 * u, 0, Math.PI * 2);
  ctx.fill();
  // fluttering scarf
  const wave = Math.sin(game.time * 11 + kart.id * 2.1);
  const wave2 = Math.sin(game.time * 11 + kart.id * 2.1 + 1.2);
  ctx.fillStyle = c.scarf;
  ctx.beginPath();
  ctx.moveTo(-14 * u, -220 * u);
  ctx.quadraticCurveTo(-62 * u, (-220 + wave * 10) * u, (-108 - wave * 14) * u, (-212 + wave2 * 16) * u);
  ctx.quadraticCurveTo(-72 * u, (-200 + wave2 * 8) * u, (-16 + wave * 4) * u, -202 * u);
  ctx.closePath();
  ctx.fill();

  // spoiler wing in kart color with endplates
  ctx.fillStyle = c.body;
  rr(ctx, -100 * u, -296 * u, 200 * u, 16 * u, 7 * u);
  ctx.fill();
  ctx.fillStyle = c.dark;
  rr(ctx, -100 * u, -296 * u, 12 * u, 30 * u, 4 * u);
  ctx.fill();
  rr(ctx, 88 * u, -296 * u, 12 * u, 30 * u, 4 * u);
  ctx.fill();
  ctx.fillStyle = c.dark;
  ctx.fillRect(-72 * u, -282 * u, 13 * u, 20 * u);
  ctx.fillRect(59 * u, -282 * u, 13 * u, 20 * u);

  // bubble shield
  if (kart.shield) {
    const sg = ctx.createRadialGradient(0, -125 * u, 10 * u, 0, -125 * u, 172 * u);
    sg.addColorStop(0, 'rgba(160,200,255,0.05)');
    sg.addColorStop(0.8, 'rgba(140,180,255,0.3)');
    sg.addColorStop(1, 'rgba(190,220,255,0.6)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(0, -125 * u, 172 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(220,235,255,0.85)';
    ctx.lineWidth = 3.4 * u;
    ctx.beginPath();
    ctx.arc(0, -125 * u, 172 * u, -2.4, -0.6);
    ctx.stroke();
  }

  // moon surge aura
  if (kart.surgeT > 0) {
    const ag = ctx.createRadialGradient(0, -125 * u, 10 * u, 0, -125 * u, 215 * u);
    ag.addColorStop(0, 'rgba(230,193,255,0)');
    ag.addColorStop(0.75, 'rgba(230,193,255,0.35)');
    ag.addColorStop(1, 'rgba(255,255,255,0.7)');
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.arc(0, -125 * u, 215 * u, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // rival name plate (screen space, unrotated)
  if (!kart.isPlayer) {
    const pw = Math.max(54, size * 0.5);
    const ph = Math.max(14, size * 0.13);
    const py = y - size * 0.92;
    ctx.fillStyle = 'rgba(8,6,20,0.62)';
    rr(ctx, x - pw / 2, py - ph / 2, pw, ph, ph / 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,106,0.85)';
    ctx.lineWidth = 1.4;
    rr(ctx, x - pw / 2, py - ph / 2, pw, ph, ph / 3);
    ctx.stroke();
    ctx.fillStyle = '#ffe9b8';
    ctx.font = 'bold ' + Math.max(9, ph * 0.62) + 'px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kart.name.toUpperCase(), x, py + 0.5);
  }
}

// ------------------------------------------------------------- main pass ---

export function kartScreenPos(game, kart) {
  const seg = segmentAt(game.track, kart.z);
  const camZ = camDelta(game, kart.z);
  if (camZ <= game.camera.depth * 2) return null;
  const scale = game.camera.depth / camZ;
  const kx = scale * game.width / 2;
  const pct = clamp((kart.z - seg.z) / SEGMENT_LENGTH, 0, 1);
  const cx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct);
  const cy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
  return { x: cx + kart.x * ROAD_WIDTH * kx, y: cy, size: KART_WORLD_W * kx, seg: seg };
}

// Fixed on-screen rect for the player kart: always fully inside the frame,
// bottom-center, top around 62% of screen height, ~190px wide at 1280x800.
export function playerKartScreenRect(game) {
  const w = game.width;
  const h = game.height;
  const size = clamp(w * 0.15, 150, 210);
  const groundY = h * 0.845;
  return {
    x: w / 2 - size / 2,
    y: groundY - size * 0.94,
    w: size,
    h: size * 0.94,
    cx: w / 2,
    groundY: groundY,
    size: size,
  };
}

function drawPlayerKart(ctx, game) {
  const p = game.player;
  const rect = playerKartScreenRect(game);
  drawKartSprite(ctx, game, p, rect.cx, rect.groundY, rect.size);
  // drift sparks + smoke at the player's wheels (anchored to the drawn kart)
  if (p.drift) {
    const tier = p.drift.charge > 0.72 ? 'orange' : 'blue';
    const col = tier === 'orange' ? '#ff9a3c' : '#54e0ff';
    for (const side of [-1, 1]) {
      const wx = rect.cx + side * rect.size * 0.39;
      const wy = rect.groundY - rect.size * 0.08;
      for (let s = 0; s < 3; s++) {
        spawnBurst(game, wx, wy, { vx: (Math.random() - 0.5) * 260 + side * 110, vy: -60 - Math.random() * 140, life: 0.35 + Math.random() * 0.3, size: 3 + Math.random() * 5, color: Math.random() < 0.75 ? col : '#ffffff' });
      }
    }
    for (let s = 0; s < 2; s++) {
      spawnBurst(game, rect.cx + (Math.random() - 0.5) * rect.size * 0.5, rect.groundY - rect.size * 0.15, { vx: (Math.random() - 0.5) * 70, vy: -80 - Math.random() * 80, life: 0.7 + Math.random() * 0.4, size: 9 + Math.random() * 9, color: 'rgba(205,205,215,0.55)' });
    }
  }
  if (p.surgeT > 0 && Math.random() < 0.6) {
    spawnBurst(game, rect.cx + (Math.random() - 0.5) * rect.size, rect.groundY - Math.random() * rect.size * 0.8, { vx: 0, vy: -120, life: 0.5, size: 3 + Math.random() * 4, color: '#e6c1ff' });
  }
}

function drawKartsOnSegment(ctx, game, seg) {
  for (const kart of game.karts) {
    if (kart.isPlayer) continue; // player is drawn separately at a fixed anchor
    if (segmentIndexAt(game.track, kart.z) !== seg.index) continue;
    const pos = kartScreenPos(game, kart);
    if (!pos) continue;
    if (pos.y > seg.clip + 30) continue;
    drawKartSprite(ctx, game, kart, pos.x, pos.y, pos.size);
    // drift sparks + smoke
    if (kart.drift) {
      const tier = kart.drift.charge > 0.72 ? 'orange' : 'blue';
      const col = tier === 'orange' ? '#ff9a3c' : '#54e0ff';
      for (const side of [-1, 1]) {
        const wx = pos.x + side * pos.size * 0.39;
        const wy = pos.y - pos.size * 0.08;
        for (let s = 0; s < 3; s++) {
          spawnBurst(game, wx, wy, { vx: (Math.random() - 0.5) * 260 + side * 110, vy: -60 - Math.random() * 140, life: 0.35 + Math.random() * 0.3, size: 3 + Math.random() * 5, color: Math.random() < 0.75 ? col : '#ffffff' });
        }
      }
      for (let s = 0; s < 2; s++) {
        spawnBurst(game, pos.x + (Math.random() - 0.5) * pos.size * 0.5, pos.y - pos.size * 0.15, { vx: (Math.random() - 0.5) * 70, vy: -80 - Math.random() * 80, life: 0.7 + Math.random() * 0.4, size: 9 + Math.random() * 9, color: 'rgba(205,205,215,0.55)' });
      }
    }
    if (kart.surgeT > 0 && Math.random() < 0.6) {
      spawnBurst(game, pos.x + (Math.random() - 0.5) * pos.size, pos.y - Math.random() * pos.size * 0.8, { vx: 0, vy: -120, life: 0.5, size: 3 + Math.random() * 4, color: '#e6c1ff' });
    }
  }
}

function drawSpeedLines(game, ctx, w, h) {
  const p = game.player;
  if (p.boostT <= 0 && p.surgeT <= 0) return;
  const a = clamp((p.speed / 1600), 0.3, 1) * 0.4;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
  ctx.lineWidth = 2;
  for (let i = 0; i < 18; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x0 = side < 0 ? Math.random() * w * 0.3 : w - Math.random() * w * 0.3;
    const y0 = Math.random() * h;
    const len = 70 + Math.random() * 150;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 - side * len, y0 - len * 0.25);
    ctx.stroke();
  }
  ctx.restore();
}

function drawVignette(ctx, w, h) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(8,4,24,0)');
  g.addColorStop(1, 'rgba(8,4,24,0.38)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// Full race scene: background, projected road, scenery, karts, effects.
export function renderRace(game, ctx) {
  const w = game.width;
  const h = game.height;
  const track = game.track;
  const theme = track.def.theme;
  const player = game.player;
  const boosting = player.boostT > 0 || player.surgeT > 0;
  const fov = FOV - (boosting ? 7 : 0);
  const camDepth = camDepthFor(fov);
  const playerZ = CAM_HEIGHT * camDepth;
  const position = player.z - playerZ;
  const playerSeg = segmentAt(track, position + playerZ);
  const camY = CAM_HEIGHT + playerSeg.y;
  game.position = position;
  game.camera.depth = camDepth;

  ctx.save();
  if (game.camera.shake > 0.15) {
    ctx.translate((Math.random() - 0.5) * game.camera.shake, (Math.random() - 0.5) * game.camera.shake * 0.7);
  }

  drawBackground(game, ctx, w, h);

  const baseSeg = segmentAt(track, position);
  const nSeg = track.segments.length;
  const basePct = (((position % SEGMENT_LENGTH) + SEGMENT_LENGTH) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  let x = 0;
  let dx = -(baseSeg.curve * basePct);
  let maxY = h;
  const playerX = player.x;

  for (let i = 0; i < DRAW_DISTANCE; i++) {
    const seg = track.segments[(baseSeg.index + i) % nSeg];
    seg.looped = seg.index < baseSeg.index;
    seg.clip = maxY;
    const camPosAdj = position - (seg.looped ? track.length : 0);
    project(seg.p1, -x, seg.y, seg.z, camPosAdj, playerX * ROAD_WIDTH, camY, camDepth, w, h);
    project(seg.p2, -x - dx, seg.y, seg.z + SEGMENT_LENGTH, camPosAdj, playerX * ROAD_WIDTH, camY, camDepth, w, h);
    x += dx;
    dx += seg.curve;
    if (seg.p1.camera.z <= camDepth || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawRoadSegment(ctx, game, seg, w, i);
    maxY = seg.p1.screen.y;
  }

  for (let i = DRAW_DISTANCE - 1; i >= 1; i--) {
    const seg = track.segments[(baseSeg.index + i) % nSeg];
    // epsilon keeps the nearest segments (player kart at screen bottom) visible
    if (seg.p1.screen.y > seg.clip + 2) continue;
    drawScenery(ctx, game, seg);
    drawBoxesOnSegment(ctx, game, seg);
    drawKartsOnSegment(ctx, game, seg);
  }

  drawProjectiles(ctx, game);
  drawHazards(ctx, game);
  drawPlayerKart(ctx, game);
  drawParticles(ctx, game);
  drawSpeedLines(game, ctx, w, h);
  ctx.restore();

  drawVignette(ctx, w, h);
}
