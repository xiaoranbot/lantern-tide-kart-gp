// track.js — track definitions, segment construction, outline sampling, shared utils.
// A track is a list of segments. Each segment knows its curve, elevation, scenery
// sprites, item boxes and boost pad. All rendering projects these segments.

export const SEGMENT_LENGTH = 200;
export const RUMBLE_LENGTH = 3;
export const ROAD_WIDTH = 2400;
export const LAPS = 3;

// Deterministic RNG (mulberry32) so ?seed= produces identical scenes.
export function createRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
function smoothstep(t) { return t * t * (3 - 2 * t); }

// Shared game-state helper: queue a center-screen message (rendered by hud.js).
export function pushMessage(game, text, opts) {
  const o = opts || {};
  game.messages.push({
    text: text,
    sub: o.sub || '',
    t: 0,
    dur: o.dur || 2.0,
    color: o.color || '#ffffff',
    big: !!o.big,
    untilGo: !!o.untilGo,
  });
  if (game.messages.length > 4) game.messages.shift();
}

const S = (len, curve, dy) => ({ len, curve, dy });

// ---------------------------------------------------------------- themes ---

const LANTERN_THEME = {
  skyStops: [[0, '#1c1246'], [0.45, '#6d3390'], [0.75, '#ff8a5c'], [1, '#ffd9a0']],
  horizon: 0.46,
  sun: { x: 0.68, y: 0.40, r: 64, color: '#fff6cf', glow: 'rgba(255,180,90,0.65)' },
  stars: 0, night: false, moon: null,
  clouds: { n: 6, color: 'rgba(255,214,190,0.85)' },
  birds: true,
  hills: [
    { color: '#5a3390', amp: 0.10, speed: 0.35, seed: 7.3 },
    { color: '#3c2168', amp: 0.17, speed: 0.65, seed: 3.1 },
  ],
  sea: { side: 1, top: '#ff9e62', mid: '#c65a78', bottom: '#3a2470', sparkle: '#ffe9b8', reflect: 'rgba(255,220,150,0.5)' },
  skyline: false,
  lighthouse: { x: 0.88 },
  groundA: '#e9cd96', groundB: '#d9b878', groundStripe: '#f4e2b0',
  shoulderA: '#f2dcab', shoulderB: '#e7cd92',
  roadA: '#6f6a75', roadB: '#67626d',
  rumbleA: '#e8433f', rumbleB: '#f5f0e6',
  lane: 'rgba(255,244,214,0.85)',
  fogColor: 'rgba(255,190,150,0.0)', fogMax: 0.0,
  padColor: '#ffd76a',
};

const BAMBOO_THEME = {
  skyStops: [[0, '#cfdfc8'], [0.5, '#eef5e2'], [1, '#fdf6dd']],
  horizon: 0.46,
  sun: { x: 0.3, y: 0.3, r: 46, color: '#fffbe8', glow: 'rgba(255,250,210,0.6)' },
  stars: 0, night: false, moon: null,
  clouds: { n: 7, color: 'rgba(255,255,255,0.9)' },
  birds: true,
  hills: [
    { color: '#9dbf8e', amp: 0.09, speed: 0.35, seed: 5.7 },
    { color: '#6f9c68', amp: 0.15, speed: 0.65, seed: 2.9 },
  ],
  sea: null,
  skyline: false,
  groundA: '#8fb573', groundB: '#7fa463', groundStripe: '#a3c489',
  shoulderA: '#a5c486', shoulderB: '#9abd7c',
  roadA: '#7d8291', roadB: '#767a88',
  rumbleA: '#e8433f', rumbleB: '#f5f0e6',
  lane: 'rgba(255,255,255,0.8)',
  fogColor: 'rgba(235,245,230,0.85)', fogMax: 0.62,
  padColor: '#7dffb0',
};

const NEON_THEME = {
  skyStops: [[0, '#04041a'], [0.55, '#141040'], [1, '#33205e']],
  horizon: 0.46,
  sun: null,
  stars: 110, night: true,
  moon: { x: 0.78, y: 0.2, r: 40, color: '#f4f0ff', glow: 'rgba(190,170,255,0.5)' },
  clouds: { n: 3, color: 'rgba(90,80,160,0.5)' },
  birds: false,
  hills: [
    { color: '#191243', amp: 0.08, speed: 0.35, seed: 9.2 },
    { color: '#0d0a2a', amp: 0.13, speed: 0.65, seed: 4.4 },
  ],
  sea: { side: -1, top: '#1b1650', mid: '#241b66', bottom: '#0a0830', sparkle: '#8ff5ff', reflect: 'rgba(140,120,255,0.45)' },
  skyline: true,
  groundA: '#1a1830', groundB: '#141224', groundStripe: '#201d3a',
  shoulderA: '#241f3d', shoulderB: '#201b38',
  roadA: '#3a3a4a', roadB: '#343442',
  rumbleA: '#e8433f', rumbleB: '#e8e8f2',
  lane: 'rgba(120,240,255,0.9)',
  fogColor: 'rgba(60,40,120,0.55)', fogMax: 0.35,
  padColor: '#54e0ff',
};

// ------------------------------------------------------------- track defs ---

export const TRACK_DEFS = [
  {
    id: 'lantern-bay',
    name: 'Lantern Bay',
    sub: 'Golden-hour seaside opener',
    diff: 1,
    theme: LANTERN_THEME,
    sections: [
      S(14, 0, 0), S(12, 1.4, 0), S(10, 2.4, 2), S(12, 0, 4), S(10, -2.2, 3),
      S(12, -1.2, 0), S(10, 0, -3), S(14, 1.8, -4), S(8, 3.0, 0), S(10, 1.0, 2),
      S(12, -1.6, 2), S(10, 0, 0), S(12, -2.6, -2), S(12, -1.0, -2), S(8, 2.4, 0),
      S(10, 0, 0), S(10, 1.4, 3), S(12, 0, 4), S(12, -2.2, 0), S(10, 0, -4),
      S(14, 2.8, 0), S(8, 0, 0),
    ],
    itemRows: [10, 60, 76, 118, 176, 224],
    pads: [{ seg: 40, x: 0, w: 0.5 }, { seg: 150, x: -0.3, w: 0.55 }, { seg: 215, x: 0.35, w: 0.5 }],
    // hand-authored minimap loop: rounded bay circuit (normalized 0..1, closed)
    map: [
      [0.50, 0.06], [0.68, 0.08], [0.85, 0.18], [0.93, 0.36], [0.88, 0.55],
      [0.95, 0.72], [0.82, 0.90], [0.60, 0.94], [0.38, 0.88], [0.20, 0.74],
      [0.08, 0.55], [0.10, 0.34], [0.24, 0.16], [0.36, 0.08],
    ],
    special: [
      { seg: 1, type: 'grandstand', offset: -2.5, scale: 1.25 },
      { seg: 2, type: 'grandstand', offset: 2.7, scale: 1.1 },
      { seg: 2, type: 'pennants', offset: 0, scale: 1.0 },
      { seg: 5, type: 'pennants', offset: 0, scale: 0.9 },
      { seg: 3, type: 'umbrella', offset: 2.3, scale: 1.0 },
      { seg: 4, type: 'umbrella', offset: 2.9, scale: 1.2 },
      { seg: 6, type: 'umbrella', offset: 2.5, scale: 0.9 },
      { seg: 7, type: 'umbrella', offset: 3.2, scale: 1.1 },
      { seg: 8, type: 'umbrella', offset: 2.2, scale: 1.0 },
      { seg: 9, type: 'umbrella', offset: 3.0, scale: 1.3 },
      { seg: 45, type: 'lighthouseScenic', offset: 6.5, scale: 1.6 },
      { seg: 120, type: 'lighthouseScenic', offset: 6.8, scale: 1.7 },
      { seg: 200, type: 'lighthouseScenic', offset: 6.4, scale: 1.5 },
    ],
    scenery: [
      { type: 'palm', chance: 0.42, side: -1, off: [1.5, 3.6], scale: [0.8, 1.35] },
      { type: 'palm', chance: 0.3, side: 1, off: [1.5, 3.2], scale: [0.8, 1.25] },
      { type: 'lanternPole', chance: 0.4, side: -1, off: [1.12, 1.3], scale: [0.75, 1.05] },
      { type: 'lanternPole', chance: 0.3, side: 1, off: [1.12, 1.3], scale: [0.75, 1.05] },
      { type: 'skyLantern', chance: 0.1, side: 0, off: [-4.5, 4.5], scale: [0.8, 1.2] },
      { type: 'banner', chance: 0.22, side: 1, off: [1.25, 1.6], scale: [0.8, 1.1] },
      { type: 'banner', chance: 0.22, side: -1, off: [1.25, 1.6], scale: [0.8, 1.1] },
      { type: 'buoy', chance: 0.3, side: 1, off: [2.6, 6.5], scale: [0.7, 1.1] },
      { type: 'rock', chance: 0.3, side: -1, off: [1.4, 3.0], scale: [0.6, 1.4] },
      { type: 'grassTuft', chance: 0.5, side: -1, off: [1.05, 2.2], scale: [0.7, 1.3] },
      { type: 'torii', chance: 0.05, side: 0, off: [0, 0], scale: [1.0, 1.0] },
      { type: 'gantry', chance: 0.0, side: 0, off: [0, 0], scale: [1, 1] },
    ],
  },
  {
    id: 'bamboo-mist',
    name: 'Bamboo Mist',
    sub: 'Foggy green gauntlet',
    diff: 2,
    theme: BAMBOO_THEME,
    sections: [
      S(12, 0, 0), S(10, 2.6, 0), S(8, 4.0, 3), S(10, 1.5, 4), S(12, -2.8, 3),
      S(8, -4.2, 0), S(10, -1.5, -3), S(12, 0, -4), S(10, 3.2, 0), S(8, 4.6, 2),
      S(10, -3.4, 2), S(12, -1.2, 0), S(10, 0, 3), S(8, -3.8, -3), S(12, 2.2, -2),
      S(10, 0, 0), S(8, 3.6, 0), S(10, -2.4, 3), S(12, 0, 4), S(8, -3.0, 0),
      S(10, 0, -4), S(12, 2.8, 0),
    ],
    itemRows: [8, 55, 110, 165, 205],
    pads: [{ seg: 35, x: 0.2, w: 0.5 }, { seg: 130, x: -0.2, w: 0.55 }, { seg: 195, x: 0, w: 0.5 }],
    // hand-authored minimap loop: twisty S-curve circuit
    map: [
      [0.22, 0.08], [0.48, 0.05], [0.74, 0.12], [0.88, 0.30], [0.70, 0.42],
      [0.82, 0.58], [0.62, 0.68], [0.74, 0.86], [0.50, 0.93], [0.28, 0.84],
      [0.10, 0.68], [0.24, 0.52], [0.08, 0.36], [0.14, 0.22],
    ],
    scenery: [
      { type: 'bamboo', chance: 0.6, side: -1, off: [1.4, 4.2], scale: [0.8, 1.4] },
      { type: 'bamboo', chance: 0.6, side: 1, off: [1.4, 4.2], scale: [0.8, 1.4] },
      { type: 'stoneLantern', chance: 0.3, side: -1, off: [1.1, 1.4], scale: [0.7, 1.0] },
      { type: 'stoneLantern', chance: 0.3, side: 1, off: [1.1, 1.4], scale: [0.7, 1.0] },
      { type: 'fern', chance: 0.5, side: -1, off: [1.05, 2.4], scale: [0.7, 1.3] },
      { type: 'fern', chance: 0.5, side: 1, off: [1.05, 2.4], scale: [0.7, 1.3] },
      { type: 'mist', chance: 0.3, side: 0, off: [0, 0], scale: [1.6, 2.6] },
      { type: 'torii', chance: 0.045, side: 0, off: [0, 0], scale: [0.9, 1.0] },
    ],
  },
  {
    id: 'neon-harbor',
    name: 'Neon Harbor',
    sub: 'Night sprint, sharpest turns',
    diff: 3,
    theme: NEON_THEME,
    sections: [
      S(10, 0, 0), S(8, 3.0, 0), S(8, 5.0, 2), S(10, 2.0, 3), S(8, -3.6, 2),
      S(10, -5.4, 0), S(8, -2.0, -2), S(10, 0, -3), S(8, 4.2, 0), S(8, 5.8, 2),
      S(10, -4.4, 3), S(8, -2.2, 0), S(10, 0, 3), S(8, -5.0, -3), S(10, 3.4, -2),
      S(8, 0, 0), S(8, 4.6, 0), S(10, -3.2, 2), S(8, 0, 3), S(10, -4.8, 0),
      S(8, 0, -3), S(10, 3.8, 0), S(8, 5.2, 0), S(10, -2.6, 0),
    ],
    itemRows: [8, 50, 100, 150, 200],
    pads: [{ seg: 30, x: -0.2, w: 0.5 }, { seg: 120, x: 0.2, w: 0.55 }, { seg: 185, x: 0, w: 0.5 }],
    // hand-authored minimap loop: angular harbor circuit with hairpins
    map: [
      [0.16, 0.14], [0.42, 0.07], [0.70, 0.10], [0.90, 0.24], [0.84, 0.44],
      [0.93, 0.62], [0.78, 0.80], [0.80, 0.93], [0.55, 0.86], [0.50, 0.68],
      [0.30, 0.76], [0.12, 0.60], [0.24, 0.42], [0.08, 0.30],
    ],
    scenery: [
      { type: 'building', chance: 0.55, side: -1, off: [1.6, 4.6], scale: [0.8, 1.5] },
      { type: 'building', chance: 0.55, side: 1, off: [1.6, 4.6], scale: [0.8, 1.5] },
      { type: 'neonSign', chance: 0.4, side: 1, off: [1.35, 1.8], scale: [0.7, 1.1] },
      { type: 'neonSign', chance: 0.4, side: -1, off: [1.35, 1.8], scale: [0.7, 1.1] },
      { type: 'streetlamp', chance: 0.45, side: -1, off: [1.15, 1.35], scale: [0.8, 1.1] },
      { type: 'streetlamp', chance: 0.45, side: 1, off: [1.15, 1.35], scale: [0.8, 1.1] },
      { type: 'container', chance: 0.3, side: 1, off: [2.2, 4.0], scale: [0.7, 1.2] },
      { type: 'stringLights', chance: 0.12, side: 0, off: [0, 0], scale: [1.0, 1.0] },
      { type: 'crane', chance: 0.08, side: -1, off: [3.0, 5.5], scale: [0.9, 1.2] },
    ],
  },
];

// ------------------------------------------------------------ construction ---

function makeProjectionPoint() {
  return { world: { x: 0, y: 0, z: 0 }, camera: { x: 0, y: 0, z: 0 }, screen: { x: 0, y: 0, w: 0, scale: 0 } };
}

function decorateTrack(track, rng, def) {
  const n = track.segments.length;
  for (const seg of track.segments) {
    seg.p1 = makeProjectionPoint();
    seg.p2 = makeProjectionPoint();
    seg.sprites = [];
    seg.boxes = null;
    seg.pad = null;
    seg.fogBoost = 0;
    for (const spec of def.scenery) {
      if (spec.type === 'gantry') continue;
      if (rng() < spec.chance) {
        const side = spec.side === 0 ? (rng() < 0.5 ? -1 : 1) : spec.side;
        const off = lerp(spec.off[0], spec.off[1], rng());
        const scale = lerp(spec.scale[0], spec.scale[1], rng());
        seg.sprites.push({
          type: spec.type,
          offset: side * off,
          scale: scale,
          seed: rng() * 1000,
        });
      }
    }
    // start gantry spanning the road at the line
    if (seg.index === 0) {
      seg.sprites.push({ type: 'gantry', offset: 0, scale: 1, seed: 1.5 });
    }
    if (def.id === 'bamboo-mist' && seg.index % 9 >= 4 && seg.index % 9 <= 7) {
      seg.fogBoost = 0.5 + rng() * 0.5;
    }
  }
  for (const row of def.itemRows) {
    const seg = track.segments[row % n];
    seg.boxes = [-0.55, 0, 0.55].map((x) => ({ x: x, active: true, respawn: 0 }));
  }
  for (const pad of def.pads) {
    track.segments[pad.seg % n].pad = { x: pad.x, w: pad.w };
  }
  for (const sp of def.special || []) {
    track.segments[sp.seg % n].sprites.push({ type: sp.type, offset: sp.offset, scale: sp.scale, seed: sp.seg * 1.31 + 0.7 });
  }
}

export function buildTrackSegments(def, seed) {
  const rng = createRng((seed || 1) * 7919 + 17);
  const segments = [];
  let y = 0;
  let index = 0;
  let prevCurve = 0;
  for (const sec of def.sections) {
    for (let i = 0; i < sec.len; i++) {
      const t = smoothstep((i + 0.5) / sec.len);
      const curve = lerp(prevCurve, sec.curve, t);
      y += sec.dy;
      segments.push({
        index: index,
        z: index * SEGMENT_LENGTH,
        curve: curve,
        y: y,
        band: Math.floor(index / RUMBLE_LENGTH) % 2,
        lane: (Math.floor(index / RUMBLE_LENGTH) % 2) === 0,
        sprites: [],
        boxes: null,
        pad: null,
        fogBoost: 0,
        p1: null,
        p2: null,
        looped: false,
        clip: 0,
      });
      index++;
    }
    prevCurve = sec.curve;
  }
  const track = {
    def: def,
    name: def.name,
    segments: segments,
    length: segments.length * SEGMENT_LENGTH,
  };
  decorateTrack(track, rng, def);
  track.outline = trackOutlinePoints(track);
  return track;
}

// Segment containing distance z (wraps around the track).
export function segmentAt(track, z) {
  const L = track.length;
  let zz = z % L;
  if (zz < 0) zz += L;
  return track.segments[Math.floor(zz / SEGMENT_LENGTH) % track.segments.length];
}

export function segmentIndexAt(track, z) {
  const L = track.length;
  let zz = z % L;
  if (zz < 0) zz += L;
  return Math.floor(zz / SEGMENT_LENGTH) % track.segments.length;
}

// Top-down outline used by the minimap and track-select cards.
// Hand-authored closed-loop polygon per track (normalized 0..1), so the map
// reads instantly as a circuit instead of a computed scribble.
export function trackOutlinePoints(track) {
  return track.def.map.map((p) => ({ x: p[0], y: p[1] }));
}

// Point at a fraction (0..1) along the outline perimeter, for kart dots.
export function pointAtFraction(track, frac) {
  const pts = track.outline;
  const n = pts.length;
  if (!track._perim) {
    const cum = [0];
    let total = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      total += Math.hypot(b.x - a.x, b.y - a.y);
      cum.push(total);
    }
    track._perim = { cum: cum, total: total };
  }
  const per = track._perim;
  let target = ((frac % 1) + 1) % 1 * per.total;
  let i = 0;
  while (i < n - 1 && per.cum[i + 1] < target) i++;
  const a = pts[i];
  const b = pts[(i + 1) % n];
  const segLen = per.cum[i + 1] - per.cum[i] || 1;
  const t = (target - per.cum[i]) / segLen;
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}
