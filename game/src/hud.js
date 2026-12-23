// hud.js — in-race HUD, minimap, results table, championship podium.

import { LAPS, clamp, pointAtFraction } from './track.js';
import { ITEM_DEFS, ITEM_KEYS } from './items.js';

const GOLD = '#ffd76a';
const PANEL = 'rgba(10,8,26,0.55)';
const PANEL_EDGE = 'rgba(255,215,106,0.55)';

function panel(ctx, x, y, w, h, r) {
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return n + 'th';
}

export function formatTime(t) {
  if (!t || t <= 0) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t * 1000) % 1000);
  return m + ':' + String(s).padStart(2, '0') + '.' + String(ms).padStart(3, '0');
}

function drawItemIcon(ctx, kind, cx, cy, size) {
  const def = ITEM_DEFS[kind];
  if (!def) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = def.color;
  ctx.shadowBlur = size * 0.5;
  if (kind === 'pearl') {
    const g = ctx.createRadialGradient(-size * 0.2, -size * 0.2, size * 0.1, 0, 0, size * 0.55);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.4, def.color);
    g.addColorStop(1, '#0a6a8a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'bomb') {
    ctx.fillStyle = '#33241a';
    ctx.beginPath();
    ctx.arc(0, size * 0.08, size * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = def.color;
    ctx.lineWidth = size * 0.1;
    ctx.beginPath();
    ctx.arc(0, size * 0.08, size * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffd76a';
    ctx.beginPath();
    ctx.moveTo(size * 0.2, -size * 0.3);
    ctx.quadraticCurveTo(size * 0.5, -size * 0.55, size * 0.35, -size * 0.7);
    ctx.stroke();
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.arc(size * 0.35, -size * 0.7, size * 0.12, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'kelp') {
    ctx.strokeStyle = def.color;
    ctx.lineWidth = size * 0.16;
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * size * 0.22, size * 0.5);
      ctx.quadraticCurveTo(i * size * 0.4, 0, i * size * 0.18, -size * 0.5);
      ctx.stroke();
    }
  } else if (kind === 'shield') {
    const g = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, size * 0.55);
    g.addColorStop(0, 'rgba(220,235,255,0.25)');
    g.addColorStop(1, def.color);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8efff';
    ctx.lineWidth = size * 0.08;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.38, -2.2, -0.8);
    ctx.stroke();
  } else if (kind === 'surge') {
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.48, 0.35, Math.PI * 1.65);
    ctx.arc(size * 0.18, -size * 0.05, size * 0.38, Math.PI * 1.5, Math.PI * 0.45, true);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(size * 0.3, -size * 0.32, size * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------- minimap ---

export function drawMinimap(ctx, game, x, y, w, h) {
  panel(ctx, x, y, w, h, 10);
  const track = game.track;
  const pts = track.outline;
  const n = pts.length;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 6, y + 6, w - 12, h - 12);
  ctx.clip();
  // route: thick rounded closed stroke so it reads as a track map instantly
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(10,8,26,0.8)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const p = pts[i % n];
    const px = x + 8 + p.x * (w - 16);
    const py = y + 8 + p.y * (h - 16);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 3.6;
  ctx.stroke();
  // start line marker
  const p0 = pts[0];
  ctx.fillStyle = GOLD;
  ctx.fillRect(x + 8 + p0.x * (w - 16) - 3, y + 8 + p0.y * (h - 16) - 3, 6, 6);
  // kart dots placed by progress fraction along the loop
  const L = track.length;
  for (const kart of game.standings) {
    const p = pointAtFraction(track, kart.z / L);
    const px = x + 8 + p.x * (w - 16);
    const py = y + 8 + p.y * (h - 16);
    if (kart.isPlayer) {
      ctx.save();
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 9;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = kart.colors.body;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ------------------------------------------------------------ speedometer ---

function drawSpeedometer(ctx, game, cx, cy, r) {
  const p = game.player;
  const kmh = Math.round(p.speed * 0.115);
  panel(ctx, cx - r - 26, cy - r - 26, (r + 26) * 2, (r + 26) * 2 + 30, 14);
  const a0 = Math.PI * 0.75;
  const a1 = Math.PI * 2.25;
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a1);
  ctx.stroke();
  const frac = clamp(p.speed / 1780, 0, 1);
  const grad = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
  grad.addColorStop(0, '#54e0ff');
  grad.addColorStop(0.6, '#ffd76a');
  grad.addColorStop(1, '#ff5f4a');
  ctx.strokeStyle = grad;
  ctx.shadowColor = p.boostT > 0 || p.surgeT > 0 ? '#ffd76a' : 'transparent';
  ctx.shadowBlur = p.boostT > 0 || p.surgeT > 0 ? 16 : 0;
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a0 + (a1 - a0) * frac);
  ctx.stroke();
  ctx.shadowBlur = 0;
  const na = a0 + (a1 - a0) * frac;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(na) * r * 0.25, cy + Math.sin(na) * r * 0.25);
  ctx.lineTo(cx + Math.cos(na) * (r - 8), cy + Math.sin(na) * (r - 8));
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold ' + Math.round(r * 0.42) + 'px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(kmh), cx, cy + r * 0.42);
  ctx.fillStyle = GOLD;
  ctx.font = Math.round(r * 0.2) + 'px Verdana, sans-serif';
  ctx.fillText('km/h', cx, cy + r * 0.72);
}

// ------------------------------------------------------------- item slot ---

function drawItemSlot(ctx, game, x, y, s) {
  panel(ctx, x, y, s, s, 12);
  const item = game.player.item;
  if (!item) {
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.font = 'bold ' + Math.round(s * 0.4) + 'px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x + s / 2, y + s / 2);
    return;
  }
  let kind = item.kind;
  if (kind === 'roulette') {
    // cycle icons while the roulette spins
    const idx = Math.floor(game.time * 9) % ITEM_KEYS.length;
    kind = ITEM_KEYS[idx];
  }
  drawItemIcon(ctx, kind, x + s / 2, y + s / 2, s * 0.34);
  if (kind !== 'roulette') {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold ' + Math.max(9, Math.round(s * 0.13)) + 'px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(ITEM_DEFS[kind].name.toUpperCase(), x + s / 2, y + s + 14);
  }
}

// -------------------------------------------------------------- messages ---

function drawMessages(ctx, game, w, h) {
  let y = h * 0.3;
  for (const m of game.messages) {
    const a = clamp(Math.min(m.t / 0.18, (m.dur - m.t) / 0.4), 0, 1);
    if (a <= 0) continue;
    const size = m.big ? Math.round(h * 0.085) : Math.round(h * 0.05);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + size + 'px Verdana, sans-serif';
    ctx.lineWidth = Math.max(3, size * 0.14);
    ctx.strokeStyle = 'rgba(10,6,24,0.85)';
    ctx.strokeText(m.text, w / 2, y);
    ctx.fillStyle = m.color;
    ctx.fillText(m.text, w / 2, y);
    if (m.sub) {
      ctx.font = 'bold ' + Math.round(size * 0.45) + 'px Verdana, sans-serif';
      ctx.strokeText(m.sub, w / 2, y + size * 0.75);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(m.sub, w / 2, y + size * 0.75);
    }
    ctx.restore();
    y += size * 1.5;
  }
}

function drawCountdownLights(ctx, game, w, h) {
  if (game.phase !== 'countdown') return;
  const cx = w / 2;
  const cy = h * 0.24;
  const r = Math.round(h * 0.045);
  const lit = clamp(3 - Math.floor(game.countdown), 0, 3);
  panel(ctx, cx - r * 4.4, cy - r * 2.1, r * 8.8, r * 4.2, r);
  for (let i = 0; i < 3; i++) {
    const x = cx + (i - 1) * r * 2.6;
    if (i < lit) {
      ctx.save();
      ctx.shadowColor = '#ff4040';
      ctx.shadowBlur = 26;
      ctx.fillStyle = '#ff4040';
      ctx.beginPath();
      ctx.arc(x, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(80,30,30,0.7)';
      ctx.beginPath();
      ctx.arc(x, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

// -------------------------------------------------------------- standings ---

function drawStandings(ctx, game, x, y, w) {
  panel(ctx, x, y, w, 24 + game.standings.length * 21 + 8, 10);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 12px Verdana, sans-serif';
  ctx.fillText('STANDINGS', x + 12, y + 13);
  ctx.font = '11px Verdana, sans-serif';
  game.standings.forEach((k, i) => {
    const ry = y + 30 + i * 21;
    if (k.isPlayer) {
      ctx.fillStyle = 'rgba(255,215,106,0.22)';
      ctx.fillRect(x + 5, ry - 8, w - 10, 17);
    }
    ctx.fillStyle = k.isPlayer ? GOLD : 'rgba(255,255,255,0.85)';
    ctx.fillText((i + 1) + '.', x + 12, ry);
    ctx.fillStyle = k.colors.body;
    ctx.beginPath();
    ctx.arc(x + 40, ry, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = k.isPlayer ? '#ffe9b8' : 'rgba(255,255,255,0.9)';
    ctx.fillText(k.name, x + 52, ry);
  });
}

// ------------------------------------------------------------------ HUD ---

export function drawHud(game, ctx) {
  const w = game.width;
  const h = game.height;
  const p = game.player;
  const lapShown = clamp(p.lap + 1, 1, LAPS);

  // top-left: lap + times
  panel(ctx, 14, 14, 218, 96, 12);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 30px Verdana, sans-serif';
  ctx.fillText('LAP ' + lapShown + '/' + LAPS, 26, 40);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '14px Verdana, sans-serif';
  ctx.fillText('TIME  ' + formatTime(game.raceTime), 26, 68);
  ctx.fillStyle = p.bestLap ? '#9fe8ff' : 'rgba(255,255,255,0.55)';
  ctx.fillText('BEST  ' + formatTime(p.bestLap), 26, 88);

  // top-center: minimap
  drawMinimap(ctx, game, w / 2 - 95, 14, 190, 118);

  // top-right: position + standings
  const sx = w - 218;
  ctx.textAlign = 'right';
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 44px Verdana, sans-serif';
  ctx.fillText(ordinal(p.position), sx + 190, 52);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '13px Verdana, sans-serif';
  ctx.fillText('/ 8  racers', sx + 190, 76);
  drawStandings(ctx, game, sx, 92, 204);

  // bottom-right: speedometer
  drawSpeedometer(ctx, game, w - 110, h - 108, 62);

  // bottom-left: item slot
  drawItemSlot(ctx, game, 18, h - 118, 84);

  // wrong way
  if (p.wrongWayT > 0.4 && game.phase === 'racing') {
    ctx.save();
    ctx.globalAlpha = clamp(p.wrongWayT, 0, 1);
    ctx.textAlign = 'center';
    ctx.font = 'bold ' + Math.round(h * 0.05) + 'px Verdana, sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(60,0,0,0.9)';
    ctx.strokeText('WRONG WAY!', w / 2, h * 0.62);
    ctx.fillStyle = '#ff5050';
    ctx.fillText('WRONG WAY!', w / 2, h * 0.62);
    ctx.restore();
  }

  // finish banner + mini results
  if (game.phase === 'finished') {
    drawFinishBanner(ctx, game, w, h);
  }

  drawCountdownLights(ctx, game, w, h);
  drawMessages(ctx, game, w, h);
}

function drawFinishBanner(ctx, game, w, h) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const size = Math.round(h * 0.09);
  ctx.font = 'bold ' + size + 'px Verdana, sans-serif';
  ctx.lineWidth = Math.max(4, size * 0.14);
  ctx.strokeStyle = 'rgba(10,6,24,0.9)';
  ctx.strokeText('FINISH!', w / 2, h * 0.24);
  ctx.fillStyle = game.player.position === 1 ? GOLD : '#ffffff';
  ctx.fillText('FINISH!', w / 2, h * 0.24);
  ctx.restore();
  // mini results (top 4), clearly below the FINISH banner
  const bw = 300;
  const bh = 30 + Math.min(4, game.standings.length) * 24;
  const bx = w / 2 - bw / 2;
  const by = h * 0.36;
  panel(ctx, bx, by, bw, bh, 12);
  ctx.textAlign = 'left';
  ctx.font = 'bold 13px Verdana, sans-serif';
  ctx.fillStyle = GOLD;
  ctx.fillText('RESULTS', bx + 14, by + 17);
  game.standings.slice(0, 4).forEach((k, i) => {
    const ry = by + 38 + i * 24;
    ctx.fillStyle = k.isPlayer ? GOLD : 'rgba(255,255,255,0.9)';
    ctx.font = '13px Verdana, sans-serif';
    ctx.fillText(ordinal(k.position) + '  ' + k.name, bx + 14, ry);
    ctx.textAlign = 'right';
    ctx.fillText(k.finished ? formatTime(k.finishTime) : formatTime(k.bestLap), bx + bw - 14, ry);
    ctx.textAlign = 'left';
  });
}

// -------------------------------------------------------------- results ---

export function drawResults(ctx, game, w, h) {
  ctx.fillStyle = 'rgba(6,4,18,0.72)';
  ctx.fillRect(0, 0, w, h);
  const bw = Math.min(640, w * 0.72);
  const bh = Math.min(560, h * 0.82);
  const bx = w / 2 - bw / 2;
  const by = h / 2 - bh / 2;
  panel(ctx, bx, by, bw, bh, 16);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = GOLD;
  const isChamp = game.mode === 'championship';
  ctx.font = 'bold ' + Math.round(h * 0.045) + 'px Verdana, sans-serif';
  const title = isChamp
    ? 'RACE ' + (Math.min(game.champ.race + 1, 3)) + '/3 — ' + game.track.name.toUpperCase()
    : game.track.name.toUpperCase() + ' — RESULTS';
  ctx.fillText(title, w / 2, by + 34);

  const rows = game.standings;
  const top = by + 66;
  const rh = Math.min(40, (bh - 150) / rows.length);
  // header
  ctx.font = 'bold 12px Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.textAlign = 'left';
  ctx.fillText('POS', bx + 30, top - 14);
  ctx.fillText('RACER', bx + 90, top - 14);
  ctx.fillText('BEST LAP', bx + bw * 0.52, top - 14);
  ctx.fillText('TIME', bx + bw * 0.72, top - 14);
  if (isChamp) ctx.fillText('PTS', bx + bw - 52, top - 14);

  rows.forEach((k, i) => {
    const ry = top + i * rh + rh / 2;
    if (k.isPlayer) {
      ctx.fillStyle = 'rgba(255,215,106,0.2)';
      ctx.fillRect(bx + 14, ry - rh / 2 + 2, bw - 28, rh - 4);
    }
    ctx.textAlign = 'left';
    ctx.font = 'bold 15px Verdana, sans-serif';
    ctx.fillStyle = k.isPlayer ? GOLD : 'rgba(255,255,255,0.9)';
    ctx.fillText(ordinal(k.position), bx + 30, ry);
    ctx.fillStyle = k.colors.body;
    ctx.beginPath();
    ctx.arc(bx + 78, ry, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = k.isPlayer ? '#ffe9b8' : 'rgba(255,255,255,0.92)';
    ctx.fillText(k.name.toUpperCase(), bx + 92, ry);
    ctx.font = '13px Verdana, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(formatTime(k.bestLap), bx + bw * 0.52, ry);
    ctx.fillText(k.finished ? formatTime(k.finishTime) : 'DNF', bx + bw * 0.72, ry);
    if (isChamp) {
      ctx.fillStyle = GOLD;
      ctx.font = 'bold 13px Verdana, sans-serif';
      ctx.fillText(String(game.champ.points[k.name] || 0), bx + bw - 52, ry);
    }
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '14px Verdana, sans-serif';
  const hint = isChamp
    ? (game.champ.race >= 2 ? 'ENTER: championship podium    R: retry    ESC: title' : 'ENTER: next race    R: retry    ESC: title')
    : 'ENTER: next    R: retry    ESC: title';
  ctx.fillText(hint, w / 2, by + bh - 24);
}

// --------------------------------------------------------------- podium ---

export function drawPodium(ctx, game, w, h) {
  ctx.fillStyle = 'rgba(6,4,18,0.78)';
  ctx.fillRect(0, 0, w, h);
  const champ = game.champ;
  const ranked = Object.keys(champ.points)
    .map((name) => ({ name: name, pts: champ.points[name] }))
    .sort((a, b) => b.pts - a.pts);
  const top3 = ranked.slice(0, 3);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = GOLD;
  ctx.font = 'bold ' + Math.round(h * 0.06) + 'px Verdana, sans-serif';
  ctx.fillText('CHAMPIONSHIP PODIUM', w / 2, h * 0.12);

  const order = [1, 0, 2]; // draw 2nd, 1st, 3rd left-to-right
  const heights = [0.32, 0.44, 0.24];
  const baseY = h * 0.86;
  for (let k = 0; k < 3; k++) {
    const idx = order[k];
    const entry = top3[idx];
    if (!entry) continue;
    const kart = game.karts.find((kk) => kk.name === entry.name) || game.player;
    const cx = w / 2 + (k - 1) * w * 0.2;
    const ph = h * heights[idx];
    // podium block
    const g = ctx.createLinearGradient(cx - 60, baseY - ph, cx + 60, baseY);
    g.addColorStop(0, '#4a4a66');
    g.addColorStop(1, '#23233a');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 60, baseY - ph, 120, ph);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 60, baseY - ph, 120, ph);
    ctx.fillStyle = GOLD;
    ctx.font = 'bold ' + Math.round(h * 0.045) + 'px Verdana, sans-serif';
    ctx.fillText(String(idx + 1), cx, baseY - ph - 22);
    // kart on top
    drawKartSpritePublic(ctx, game, kart, cx, baseY - ph - 6, 120);
    ctx.fillStyle = '#ffe9b8';
    ctx.font = 'bold ' + Math.round(h * 0.026) + 'px Verdana, sans-serif';
    ctx.fillText(entry.name.toUpperCase(), cx, baseY - ph - 92);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = Math.round(h * 0.02) + 'px Verdana, sans-serif';
    ctx.fillText(entry.pts + ' pts', cx, baseY - ph - 70);
  }

  // full points table
  const bw = Math.min(420, w * 0.4);
  const bh = 40 + ranked.length * 24;
  const bx = w / 2 - bw / 2;
  const by = h * 0.88 + 6;
  if (by + bh < h - 8) {
    panel(ctx, bx, by, bw, bh, 10);
    ranked.forEach((e, i) => {
      ctx.textAlign = i < 3 ? 'center' : 'left';
      ctx.fillStyle = i === 0 ? GOLD : 'rgba(255,255,255,0.85)';
      ctx.font = (i === 0 ? 'bold ' : '') + '13px Verdana, sans-serif';
      const yy = by + 22 + i * 24;
      ctx.fillText((i + 1) + '. ' + e.name + ' — ' + e.pts + ' pts', bx + bw / 2, yy);
    });
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '14px Verdana, sans-serif';
  ctx.fillText('ENTER: back to title', w / 2, h - 14);
}

// local import indirection to avoid a cycle: drawKartSprite lives in render.js
import { drawKartSprite as drawKartSpritePublic } from './render.js';
