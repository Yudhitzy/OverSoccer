// Procedural renderer for OverSoccer. Draws the pitch, players, ball, HUD and overlay screens
// entirely with Canvas 2D calls - no image assets, everything is computed from the shared config
// numbers so the simulation, the screenshots and the live game always match.
//
// Coordinate convention (see config.js): the pitch and everything on it lives in field-local
// coordinates, 0..FIELD.w x 0..FIELD.h, with (0,0) at the top-left corner flag. `draw()` sets the
// (FIELD.x, FIELD.y) translation once for the whole field group; the pitch, player and ball
// helpers all assume that transform is already active. HUD, mini-map and overlays draw in
// screen space (0..CANVAS.width, 0..CANVAS.height).

import {
  CANVAS, FIELD, GOAL, MARK, BALL, PLAYER, MATCH, TEAM, PAL, LOOKS,
} from './config.js';
import { TAU, clamp, clamp01, lerp, dist } from './math.js';
import {
  IDLE, WALK, RUN, SPRINT, TACKLE, KICK, CELEBRATE,
  getFacingDir, getAnimationState, calculateLimbOffsets, calculateShadow,
} from './animation.js';

/** Screen / game-phase constants returned by the game loop. */
export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_GOAL = 'goal';
export const SCREEN_HALFTIME = 'halftime';

const FONT = '"Segoe UI", "Trebuchet MS", system-ui, sans-serif';
const FONT_NUM = '"Consolas", "SF Mono", ui-monospace, monospace';
const HALF = FIELD.h / 2;

// ---------------------------------------------------------------------------------------------
// Small drawing utilities
// ---------------------------------------------------------------------------------------------

/** Rounded rectangle path (does not fill/stroke). */
function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Regular n-gon path centred at (cx, cy). */
function polygon(ctx, cx, cy, r, sides, rotation = 0) {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const a = rotation + (i / sides) * TAU;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** "#rrggbb" -> "rgba(r,g,b,a)". Falls back to the input for non-hex colours. */
function rgba(hex, a) {
  if (typeof hex !== 'string' || hex[0] !== '#') return hex;
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}

/** Multiply a hex colour toward black (t<1) or white (t>1). */
function shade(hex, t) {
  if (typeof hex !== 'string' || hex[0] !== '#') return hex;
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (t <= 1) {
    r = Math.round(r * t);
    g = Math.round(g * t);
    b = Math.round(b * t);
  } else {
    const u = t - 1;
    r = Math.round(r + (255 - r) * u);
    g = Math.round(g + (255 - g) * u);
    b = Math.round(b + (255 - b) * u);
  }
  return `rgb(${r},${g},${b})`;
}

/** Resolve a team id or team object to a TEAM entry. */
function resolveTeam(team) {
  if (team === 'away' || team === TEAM.away) return TEAM.away;
  if (team === 'home' || team === TEAM.home) return TEAM.home;
  if (team && team.kit) return team;
  return TEAM.home;
}

/** Read a nested value with a fallback. */
function read(obj, path, fallback) {
  let cur = obj;
  for (const key of path.split('.')) {
    if (cur == null) return fallback;
    cur = cur[key];
  }
  return cur === undefined ? fallback : cur;
}

function fmtClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------------------------
// Pitch, goals and markings
// ---------------------------------------------------------------------------------------------

/** Draw the grass, mown stripes, all markings and both goals. Assumes the field transform is set. */
export function drawPitch(ctx, world) {
  const { w, h } = FIELD;

  // --- run-off / surrounding grass behind the goals -----------------------------------------
  ctx.fillStyle = PAL.grassDark;
  ctx.fillRect(-GOAL.depth - 26, -26, w + (GOAL.depth + 26) * 2, h + 52);

  // --- mown stripes -------------------------------------------------------------------------
  const stripes = 10;
  const sw = w / stripes;
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? PAL.grassLight : PAL.grassDark;
    ctx.fillRect(i * sw, 0, sw + 0.6, h);
  }
  // subtle vertical mow lines on top of the panel stripes
  ctx.strokeStyle = rgba('#000000', 0.05);
  ctx.lineWidth = 1;
  for (let i = 1; i < stripes; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * sw, 0);
    ctx.lineTo(i * sw, h);
    ctx.stroke();
  }

  // gentle centre sheen
  const sheen = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, w * 0.62);
  sheen.addColorStop(0, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.10)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // --- markings -----------------------------------------------------------------------------
  ctx.strokeStyle = PAL.line;
  ctx.fillStyle = PAL.line;
  ctx.lineWidth = MARK.lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // touchlines
  ctx.strokeRect(MARK.lineWidth / 2, MARK.lineWidth / 2, w - MARK.lineWidth, h - MARK.lineWidth);

  // halfway line
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();

  // centre circle + spot
  ctx.beginPath();
  ctx.arc(w / 2, HALF, MARK.centerCircleRadius, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w / 2, HALF, 3, 0, TAU);
  ctx.fill();

  // corner arcs
  for (const [cx, cy, a0] of [
    [0, 0, 0], [w, 0, Math.PI / 2], [w, h, Math.PI], [0, h, -Math.PI / 2],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, MARK.cornerArcRadius, a0, a0 + Math.PI / 2);
    ctx.stroke();
  }

  // penalty + goal boxes and penalty spots, both ends
  for (const side of [-1, 1]) {
    const lineX = side < 0 ? 0 : w;
    const dir = side < 0 ? 1 : -1;

    // penalty box
    ctx.strokeRect(
      side < 0 ? 0 : w - MARK.penaltyBoxWidth,
      HALF - MARK.penaltyBoxHeight / 2,
      MARK.penaltyBoxWidth,
      MARK.penaltyBoxHeight,
    );

    // goal box
    ctx.strokeRect(
      side < 0 ? 0 : w - MARK.goalBoxWidth,
      HALF - MARK.goalBoxHeight / 2,
      MARK.goalBoxWidth,
      MARK.goalBoxHeight,
    );

    // penalty spot
    ctx.beginPath();
    ctx.arc(lineX + dir * MARK.penaltySpot, HALF, 2.6, 0, TAU);
    ctx.fill();

    // the penalty arc: only the part of the 74-unit circle that falls outside the box
    const arcR = 74;
    const spotX = lineX + dir * MARK.penaltySpot;
    const boxEdge = lineX + dir * MARK.penaltyBoxWidth;
    const overhang = Math.abs(MARK.penaltyBoxWidth - MARK.penaltySpot); // 46
    const halfAngle = Math.acos(clamp(overhang / arcR, -1, 1));
    const base = side < 0 ? 0 : Math.PI;
    ctx.beginPath();
    ctx.arc(spotX, HALF, arcR, base - halfAngle, base + halfAngle);
    ctx.stroke();
  }
}

/** Draw one goal (posts, crossbar illusion, 3D net) at the given side. */
export function drawGoal(ctx, side) {
  const w = FIELD.w;
  const mouthTop = HALF - GOAL.mouth / 2;
  const mouthBot = HALF + GOAL.mouth / 2;
  const dir = side < 0 ? -1 : 1;            // outward direction from the line
  const lineX = side < 0 ? 0 : w;
  const backX = lineX + dir * GOAL.depth;
  const inset = 7;                            // top of the net is slightly smaller -> 3D look

  // --- net panels ---------------------------------------------------------------------------
  ctx.save();
  ctx.strokeStyle = PAL.net;
  ctx.lineWidth = 1;

  // back panel (grid, with a slight perspective taper)
  const bx0 = Math.min(backX, backX + -dir * 0);
  const bxTop = mouthTop + inset;
  const bxBot = mouthBot - inset;
  ctx.beginPath();
  for (let i = 0; i <= 8; i += 1) {
    const t = i / 8;
    const y = bxTop + (bxBot - bxTop) * t;
    ctx.moveTo(backX, y);
    ctx.lineTo(backX, y);
  }
  ctx.stroke();

  ctx.beginPath();
  const cols = 7;
  for (let i = 0; i <= cols; i += 1) {
    const t = i / cols;
    const x = lerp(lineX, backX, 1);
    ctx.moveTo(backX, lerp(bxTop, bxBot, t));
    ctx.lineTo(backX, lerp(bxTop, bxBot, t));
  }
  ctx.stroke();

  // draw netting as a dense grid between the goal line and the back panel
  ctx.beginPath();
  for (let i = 0; i <= 8; i += 1) {
    const t = i / 8;
    // vertical strands (running in the outward direction), fanning out from the mouth
    const yTop = lerp(mouthTop, bxTop, 1);
    const yBot = lerp(mouthBot, bxBot, 1);
    const y = lerp(yTop, yBot, t);
    ctx.moveTo(lineX, lerp(mouthTop, mouthBot, t));
    ctx.lineTo(backX, y);
  }
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i <= 6; i += 1) {
    const t = i / 6;
    const x = lerp(lineX, backX, t);
    const yt = lerp(mouthTop, bxTop, t);
    const yb = lerp(mouthBot, bxBot, t);
    ctx.moveTo(x, yt);
    ctx.lineTo(x, yb);
  }
  ctx.stroke();

  // top and bottom rails of the net
  ctx.beginPath();
  ctx.moveTo(lineX, mouthTop);
  ctx.lineTo(backX, bxTop);
  ctx.moveTo(lineX, mouthBot);
  ctx.lineTo(backX, bxBot);
  ctx.stroke();

  // faint veil to give the net body
  ctx.fillStyle = rgba('#eaf7ef', 0.07);
  ctx.beginPath();
  ctx.moveTo(lineX, mouthTop);
  ctx.lineTo(backX, bxTop);
  ctx.lineTo(backX, bxBot);
  ctx.lineTo(lineX, mouthBot);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // --- posts & crossbar ---------------------------------------------------------------------
  const postR = GOAL.postRadius;
  ctx.fillStyle = PAL.post;
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.arc(lineX, mouthTop, postR, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(lineX, mouthBot, postR, 0, TAU);
  ctx.fill();
  ctx.shadowBlur = 0;

  // crossbar shading connecting the posts along the line
  ctx.strokeStyle = PAL.post;
  ctx.lineWidth = postR * 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(lineX, mouthTop);
  ctx.lineTo(lineX, mouthBot);
  ctx.stroke();
  ctx.strokeStyle = shade(PAL.post, 0.7);
  ctx.lineWidth = 1;
}

// ---------------------------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------------------------

/**
 * Draw one player. Must be called with the field transform active.
 * Reads a defensive subset of the player object so screenshot scenes and the sim can both feed it.
 */
export function drawPlayer(ctx, p, world, now) {
  const team = resolveTeam(p.team);
  const number = (p.number | 0) || 0;
  const look = p.look || {};
  const idx = Math.abs(number) % LOOKS.skin.length;
  const skin = look.skin !== undefined ? LOOKS.skin[look.skin] : LOOKS.skin[idx];
  const skinShade = look.skin !== undefined ? LOOKS.skinShade[look.skin] : LOOKS.skinShade[idx];
  const hair = look.hair !== undefined ? LOOKS.hair[look.hair] : LOOKS.hair[idx];
  const hairStyle = look.hairStyle !== undefined ? LOOKS.hairStyle[look.hairStyle] : LOOKS.hairStyle[idx];
  const boot = look.boot !== undefined ? LOOKS.boot[look.boot] : LOOKS.boot[Math.abs(number + 1) % LOOKS.boot.length];

  const vx = p.vx || 0;
  const vy = p.vy || 0;
  const speed = Math.hypot(vx, vy);
  const facing = (p.facing !== undefined && p.facing !== null)
    ? p.facing
    : (speed > 4 ? Math.atan2(vy, vx) : -Math.PI / 2);

  const dir = getFacingDir(Math.cos(facing), Math.sin(facing));
  
  // Map player.js action/actionTime to render's expected timer fields
  const tackleTimer = (p.action === 'tackle' && p.actionTime !== undefined) ? p.actionTime : 0;
  const kickTimer = (p.action === 'kick' && p.actionTime !== undefined) ? p.actionTime : 0;
  const celebrating = p.celebrating || false;
  
  const state = p.state || getAnimationState(
    speed, PLAYER.walkSpeed, PLAYER.runSpeed, PLAYER.sprintSpeed,
    tackleTimer > 0, kickTimer > 0, celebrating,
  );

  const kickPhase = kickTimer ? 1 - clamp01(kickTimer / PLAYER.kickTime) : 0;
  const tacklePhase = tackleTimer ? 1 - clamp01(tackleTimer / PLAYER.tackleTime) : 0;
  const celebratePhase = p.celebratePhase !== undefined
    ? clamp01(p.celebratePhase)
    : ((now * 1.4) % 1);

  const limb = calculateLimbOffsets(
    state, now, speed, dir, kickPhase, tacklePhase, celebratePhase,
  );

  ctx.save();
  ctx.translate(p.x, p.y);

  // --- shadow ---------------------------------------------------------------------------
  ctx.save();
  ctx.fillStyle = PAL.shadow;
  ctx.beginPath();
  ctx.ellipse(1.5, 5, PLAYER.radius * 1.05, PLAYER.radius * 0.62, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // local frame: up (-y) is the facing direction
  ctx.rotate(facing + Math.PI / 2);

  const R = PLAYER.radius;
  const scale = p.scale || 1;
  ctx.scale(scale, scale);

  const torsoW = R * 1.5;   // shoulder span (across body)
  const torsoH = R * 1.35;  // chest depth (along facing)

  // --- legs (behind torso) --------------------------------------------------------------
  const drawLeg = (leg) => {
    const hipX = leg.x * 0.6;
    const hipY = 2;
    ctx.strokeStyle = shade(team.kitAlt, 0.85); // shorts
    ctx.lineWidth = R * 0.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(leg.x, leg.y * 0.55);
    ctx.stroke();
    // sock (kit trim) + boot
    ctx.strokeStyle = team.trim;
    ctx.lineWidth = R * 0.44;
    ctx.beginPath();
    ctx.moveTo(leg.x, leg.y * 0.55);
    ctx.lineTo(leg.x, leg.y - 1);
    ctx.stroke();
    ctx.fillStyle = boot;
    ctx.beginPath();
    ctx.arc(leg.x, leg.y, R * 0.3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba('#000000', 0.25);
    ctx.beginPath();
    ctx.arc(leg.x, leg.y, R * 0.3, 0, Math.PI);
    ctx.fill();
  };
  drawLeg(limb.leftLeg);
  drawLeg(limb.rightLeg);

  // --- arms -----------------------------------------------------------------------------
  const drawArm = (arm, sideSign) => {
    const shX = sideSign * (torsoW * 0.5);
    const shY = 0;
    ctx.strokeStyle = team.kit;
    ctx.lineWidth = R * 0.42;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shX, shY);
    ctx.lineTo(arm.x, arm.y - 2);
    ctx.stroke();
    // hand
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(arm.x, arm.y, R * 0.26, 0, TAU);
    ctx.fill();
  };
  drawArm(limb.leftArm, -1);
  drawArm(limb.rightArm, 1);

  // --- torso (jersey) -------------------------------------------------------------------
  const tShift = -limb.torsoTilt * 12;
  ctx.save();
  ctx.translate(0, tShift);
  const grad = ctx.createLinearGradient(0, -torsoH, 0, torsoH);
  grad.addColorStop(0, shade(team.kit, 1.12));
  grad.addColorStop(0.5, team.kit);
  grad.addColorStop(1, shade(team.kit, 0.78));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, torsoW * 0.5, torsoH * 0.5, 0, 0, TAU);
  ctx.fill();
  // shoulder trim
  ctx.strokeStyle = team.trim;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, torsoW * 0.5, torsoH * 0.5, 0, 0, TAU);
  ctx.stroke();
  // chest stripe
  ctx.fillStyle = rgba(team.trim, 0.85);
  ctx.fillRect(-1, -torsoH * 0.42, 2, torsoH * 0.84);

  // shirt number on the jersey (front, visible from above)
  ctx.fillStyle = team.text;
  ctx.font = `bold ${Math.round(R * 0.95)}px ${FONT_NUM}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), 0, -torsoH * 0.05);
  ctx.restore();

  // --- head + hair ----------------------------------------------------------------------
  const headY = -R * 0.35 + limb.headBob * 0.15;
  const headR = R * 0.66;
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0, TAU);
  ctx.fill();
  // shaded (shadowed) side of the head for depth
  ctx.fillStyle = skinShade;
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.fill();
  ctx.fillStyle = rgba('#000000', 0.10);
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.fill();

  // hair per style
  ctx.fillStyle = hair;
  if (hairStyle === 'spiky') {
    for (let i = -2; i <= 2; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * headR * 0.4 - 1.4, headY - headR * 0.2);
      ctx.lineTo(i * headR * 0.4, headY - headR * 1.15);
      ctx.lineTo(i * headR * 0.4 + 1.4, headY - headR * 0.2);
      ctx.closePath();
      ctx.fill();
    }
  } else if (hairStyle === 'buzz') {
    ctx.beginPath();
    ctx.arc(0, headY, headR, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();
  } else if (hairStyle === 'long') {
    ctx.beginPath();
    ctx.arc(0, headY, headR, Math.PI, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, headY + headR * 0.9, headR * 0.95, headR * 0.8, 0, 0, TAU);
    ctx.fill();
  } else {
    // short
    ctx.beginPath();
    ctx.arc(0, headY, headR, Math.PI, TAU);
    ctx.fill();
  }

  ctx.restore();

  // --- controlled-player indicator ------------------------------------------------------
  if (p.controlled) drawControlledMarker(ctx, p.x, p.y, now);
  if (p.isTargeted) drawTargetRing(ctx, p.x, p.y);

  // --- floating stamina bar -------------------------------------------------------------
  if (p.stamina !== undefined && (p.controlled || p.showStamina)) {
    drawStaminaBar(ctx, p.x, p.y, p.stamina, now);
  }

  // --- floating action text -------------------------------------------------------------
  if (p.actionText) drawActionText(ctx, p.x, p.y, p.actionText, p.actionColor || '#ffe66d');
}

function drawControlledMarker(ctx, x, y, now) {
  const pulse = 0.5 + 0.5 * Math.sin(now * 6);
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = 0.55 + pulse * 0.35;
  ctx.strokeStyle = PAL.homeGlow;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, PLAYER.radius + 6 + pulse * 1.5, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // downward triangle above the head
  const ty = -PLAYER.radius - 16 - pulse * 2;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = PAL.homeGlow;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-6, ty - 6);
  ctx.lineTo(6, ty - 6);
  ctx.lineTo(0, ty + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // "YOU" tag
  ctx.font = `bold 10px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = 'YOU';
  const tw = ctx.measureText(label).width + 10;
  ctx.fillStyle = rgba('#0b1220', 0.85);
  roundRect(ctx, -tw / 2, ty - 22, tw, 13, 3);
  ctx.fill();
  ctx.fillStyle = '#eaf0ff';
  ctx.fillText(label, 0, ty - 15);
  ctx.restore();
}

function drawTargetRing(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = 'rgba(255,230,109,0.9)';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, PLAYER.radius + 4, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawStaminaBar(ctx, x, y, stamina, now) {
  const max = PLAYER.staminaMax;
  const ratio = clamp01(stamina / max);
  const w = 26;
  const h = 4;
  const bx = x - w / 2;
  const by = y - PLAYER.radius - 30;
  ctx.save();
  ctx.fillStyle = rgba('#000000', 0.55);
  roundRect(ctx, bx - 1, by - 1, w + 2, h + 2, 2);
  ctx.fill();
  const col = ratio > 0.6 ? '#4cd964' : ratio > 0.3 ? '#ffcc4d' : '#ff5b4d';
  ctx.fillStyle = col;
  roundRect(ctx, bx, by, w * ratio, h, 1.5);
  ctx.fill();
  ctx.restore();
}

function drawActionText(ctx, x, y, text, color) {
  ctx.save();
  const by = y - PLAYER.radius - 42;
  ctx.font = `bold 13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width + 14;
  ctx.fillStyle = rgba('#0b1220', 0.78);
  roundRect(ctx, x - tw / 2, by - 9, tw, 18, 5);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, x, by + 1);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Ball
// ---------------------------------------------------------------------------------------------

export function drawBall(ctx, ball) {
  if (!ball) return;
  const x = ball.x;
  const y = ball.y;
  const z = ball.z || 0;
  const r = BALL.radius;

  // shadow (shrinks and drifts with height)
  const sh = calculateShadow(z, 120);
  ctx.save();
  ctx.fillStyle = rgba('#04140a', sh.alpha);
  ctx.beginPath();
  ctx.ellipse(x + sh.offsetX, y + 6 + sh.offsetY, r * 1.15 * sh.scale, r * 0.6 * sh.scale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  const by = y - z; // lifted off the ground

  // body
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, by, r, 0, TAU);
  const g = ctx.createRadialGradient(x - r * 0.4, by - r * 0.5, r * 0.2, x, by, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.7, '#e8ecf0');
  g.addColorStop(1, '#b9c2cc');
  ctx.fillStyle = g;
  ctx.fill();

  // pentagon pattern (rotated by spin)
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, by, r, 0, TAU);
  ctx.clip();
  ctx.fillStyle = rgba('#1b2530', 0.9);
  const rot = ball.rotation || 0;
  polygon(ctx, x, by, r * 0.42, 5, rot);
  ctx.fill();
  for (let i = 0; i < 5; i += 1) {
    const a = rot + (i / 5) * TAU + Math.PI / 5;
    const px = x + Math.cos(a) * r * 0.86;
    const py = by + Math.sin(a) * r * 0.86;
    polygon(ctx, px, py, r * 0.34, 5, a);
    ctx.fill();
  }
  ctx.restore();

  // rim + highlight
  ctx.strokeStyle = rgba('#000000', 0.35);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, by, r - 0.4, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = rgba('#ffffff', 0.5);
  ctx.beginPath();
  ctx.arc(x - r * 0.3, by - r * 0.35, r * 0.28, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------------------------

function drawHUD(ctx, world, now) {
  const W = CANVAS.width;
  const barH = 54;
  const home = TEAM.home;
  const away = TEAM.away;
  const scoreHome = read(world, 'match.score.home', 0);
  const scoreAway = read(world, 'match.score.away', 0);
  const period = read(world, 'match.half', 1);
  const clock = read(world, 'match.time', 0);

  // top chrome bar
  ctx.save();
  const g = ctx.createLinearGradient(0, 0, 0, barH);
  g.addColorStop(0, rgba(PAL.chrome, 0.98));
  g.addColorStop(1, rgba(PAL.chrome, 0.86));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, barH);
  ctx.strokeStyle = PAL.chromeLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, barH - 0.5);
  ctx.lineTo(W, barH - 0.5);
  ctx.stroke();

  // team blocks
  drawTeamBlock(ctx, 24, barH / 2, home, 'left');
  drawTeamBlock(ctx, W - 24, barH / 2, away, 'right');

  // centre scoreboard
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = W / 2;

  // period pill
  ctx.font = `bold 12px ${FONT}`;
  const periodLabel = period === 1 ? '1ST HALF' : '2ND HALF';
  const pw = ctx.measureText(periodLabel).width + 18;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(ctx, cx - pw / 2, 6, pw, 16, 8);
  ctx.fill();
  ctx.fillStyle = '#cdd8ea';
  ctx.fillText(periodLabel, cx, 15);

  // score
  ctx.font = `bold 26px ${FONT_NUM}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${scoreHome}  -  ${scoreAway}`, cx, 38);

  // match clock on the right side of the centre, subtle
  ctx.font = `bold 15px ${FONT_NUM}`;
  ctx.fillStyle = '#9fb0c9';
  ctx.textAlign = 'left';
  ctx.fillText(fmtClock(clock), cx + 66, 38);
  ctx.restore();

  // possession hint bar under the chrome
  const poss = read(world, 'stats.possession.home', 50);
  ctx.save();
  ctx.fillStyle = rgba(home.kit, 0.85);
  ctx.fillRect(0, barH, W * clamp01(poss / 100), 3);
  ctx.fillStyle = rgba(away.kit, 0.85);
  ctx.fillRect(W * clamp01(poss / 100), barH, W * (1 - clamp01(poss / 100)), 3);
  ctx.restore();
}

function drawTeamBlock(ctx, x, cy, team, align) {
  ctx.save();
  const w = 168;
  const bx = align === 'left' ? x : x - w;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align === 'left' ? 'left' : 'right';

  // colour chip
  const chipX = align === 'left' ? bx + 4 : bx + w - 4;
  ctx.fillStyle = team.kit;
  roundRect(ctx, align === 'left' ? chipX : chipX - 22, cy - 22, 22, 22, 4);
  ctx.fill();
  ctx.strokeStyle = rgba(team.trim, 0.9);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // number in the chip
  ctx.fillStyle = team.trim;
  ctx.font = `bold 13px ${FONT_NUM}`;
  ctx.textAlign = 'center';
  ctx.fillText(team.short[0], align === 'left' ? chipX + 11 : chipX - 11, cy - 11);

  // name + short
  ctx.textAlign = align === 'left' ? 'left' : 'right';
  const tx = align === 'left' ? chipX + 30 : chipX - 30;
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillStyle = team.text;
  ctx.fillText(team.name, tx, cy - 17);
  ctx.font = `11px ${FONT}`;
  ctx.fillStyle = '#8fa0ba';
  ctx.fillText(team.short, tx, cy + 2);
  ctx.restore();
}

function drawPowerBar(ctx, world) {
  const power = read(world, 'power', 0);
  if (!power || power <= 0.001) return;
  const mode = read(world, 'powerMode', 'shoot');
  const W = CANVAS.width;
  const H = CANVAS.height;
  const bw = 240;
  const bh = 14;
  const bx = W / 2 - bw / 2;
  const by = H - 46;

  ctx.save();
  ctx.fillStyle = rgba('#0b1220', 0.8);
  roundRect(ctx, bx - 3, by - 3, bw + 6, bh + 6, 5);
  ctx.fill();

  const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  g.addColorStop(0, '#4cd964');
  g.addColorStop(0.55, '#ffcc4d');
  g.addColorStop(1, '#ff5b4d');
  ctx.fillStyle = g;
  roundRect(ctx, bx, by, bw * clamp01(power), bh, 4);
  ctx.fill();

  ctx.strokeStyle = rgba('#ffffff', 0.35);
  ctx.lineWidth = 1;
  roundRect(ctx, bx, by, bw, bh, 4);
  ctx.stroke();

  ctx.fillStyle = '#eaf0ff';
  ctx.font = `bold 11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(mode === 'pass' ? 'PASS POWER' : 'SHOT POWER', W / 2, by - 5);
  ctx.restore();
}

function drawMinimap(ctx, world) {
  const W = CANVAS.width;
  const H = CANVAS.height;
  const mw = 190;
  const mh = 120;
  const mx = W - mw - 20;
  const my = H - mh - 20;

  ctx.save();
  ctx.fillStyle = rgba('#0b1220', 0.78);
  roundRect(ctx, mx - 6, my - 6, mw + 12, mh + 12, 8);
  ctx.fill();
  ctx.strokeStyle = PAL.chromeLine;
  ctx.lineWidth = 1;
  ctx.stroke();

  // pitch
  ctx.fillStyle = 'rgba(20,80,44,0.85)';
  ctx.fillRect(mx, my, mw, mh);
  ctx.strokeStyle = rgba('#eaf7ef', 0.4);
  ctx.lineWidth = 1;
  ctx.strokeRect(mx + 0.5, my + 0.5, mw - 1, mh - 1);
  ctx.beginPath();
  ctx.moveTo(mx + mw / 2, my);
  ctx.lineTo(mx + mw / 2, my + mh);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(mx + mw / 2, my + mh / 2, 12, 0, TAU);
  ctx.stroke();

  const sx = mw / FIELD.w;
  const sy = mh / FIELD.h;

  // players
  const players = read(world, 'players', []);
  for (const p of players) {
    const team = resolveTeam(p.team);
    ctx.fillStyle = p.controlled ? '#ffffff' : team.kit;
    ctx.beginPath();
    ctx.arc(mx + p.x * sx, my + p.y * sy, p.controlled ? 3.4 : 2.6, 0, TAU);
    ctx.fill();
    if (p.controlled) {
      ctx.strokeStyle = PAL.homeGlow;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(mx + p.x * sx, my + p.y * sy, 5, 0, TAU);
      ctx.stroke();
    }
  }

  // ball
  const ball = read(world, 'ball', null);
  if (ball) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(mx + ball.x * sx, my + ball.y * sy, 2.4, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------------------------

function dimScreen(ctx, alpha = 0.62) {
  ctx.save();
  ctx.fillStyle = rgba('#05080f', alpha);
  ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
  ctx.fillStyle = rgba('#ffffff', 0.03);
  ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
  ctx.restore();
}

function bigTitle(ctx, text, y, size = 88, color = '#ffffff') {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.10;
  ctx.strokeStyle = rgba('#0b1220', 0.9);
  ctx.strokeText(text, CANVAS.width / 2, y);
  const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  g.addColorStop(0, shade(color, 1.25));
  g.addColorStop(0.55, color);
  g.addColorStop(1, shade(color, 0.7));
  ctx.fillStyle = g;
  ctx.fillText(text, CANVAS.width / 2, y);
  ctx.restore();
}

function drawTitleScreen(ctx, world, bestScore, now) {
  dimScreen(ctx, 0.66);
  const W = CANVAS.width;

  // animated backdrop ball
  ctx.save();
  ctx.translate(W / 2, 190);
  ctx.globalAlpha = 0.10;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 150, 0, TAU);
  ctx.fill();
  ctx.restore();

  bigTitle(ctx, 'OVERSOCCER', 200, 92, '#7ee0a3');
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = '#cfe0d5';
  ctx.fillText('top-down football, no mercy', W / 2, 258);
  ctx.restore();

  // instructions panel
  const rows = [
    ['WASD', 'Move'],
    ['MOUSE', 'Aim'],
    ['LEFT CLICK', 'Pass / Shoot'],
    ['SHIFT', 'Sprint'],
    ['SPACE', 'Tackle'],
  ];
  const pw = 460;
  const ph = rows.length * 34 + 28;
  const px = W / 2 - pw / 2;
  const py = 300;
  ctx.save();
  ctx.fillStyle = rgba('#0b1220', 0.72);
  roundRect(ctx, px, py, pw, ph, 12);
  ctx.fill();
  ctx.strokeStyle = PAL.chromeLine;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  rows.forEach((r, i) => {
    const ry = py + 24 + i * 34;
    ctx.textAlign = 'left';
    ctx.font = `bold 15px ${FONT_NUM}`;
    ctx.fillStyle = '#7ee0a3';
    ctx.fillText(r[0], px + 28, ry);
    ctx.textAlign = 'right';
    ctx.font = `15px ${FONT}`;
    ctx.fillStyle = '#dfe8f2';
    ctx.fillText(r[1], px + pw - 28, ry);
  });
  ctx.restore();

  // press space, pulsing
  const pulse = 0.5 + 0.5 * Math.sin(now * 4);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 24px ${FONT}`;
  ctx.globalAlpha = 0.55 + pulse * 0.45;
  ctx.fillStyle = '#ffe66d';
  ctx.fillText('PRESS SPACE TO START', W / 2, py + ph + 52);
  ctx.restore();

  if (bestScore > 0) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 16px ${FONT}`;
    ctx.fillStyle = '#9fb0c9';
    ctx.fillText(`BEST RESULT   ${bestScore}`, W / 2, py + ph + 90);
    ctx.restore();
  }
}

function drawGoalScreen(ctx, world, now) {
  const lastGoal = read(world, 'match.lastGoal', null);
  const scorerTeam = resolveTeam(lastGoal?.team ?? 'home');
  const scorerName = `No. ${lastGoal?.number ?? 9}`;

  // coloured flash veil
  ctx.save();
  ctx.fillStyle = rgba(scorerTeam.kit, 0.22);
  ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
  ctx.restore();
  dimScreen(ctx, 0.5);

  const scale = 1 + Math.sin(clamp01(now % 1) * Math.PI) * 0.05;
  ctx.save();
  ctx.translate(CANVAS.width / 2, 250);
  ctx.scale(scale, scale);
  ctx.translate(-CANVAS.width / 2, -250);
  bigTitle(ctx, 'GOAL!!!', 250, 120, scorerTeam.kit === TEAM.away.kit ? '#ff7a6e' : '#7ea8ff');
  ctx.restore();

  // team banner
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 30px ${FONT}`;
  const bannerText = `${scorerTeam.name.toUpperCase()} SCORES`;
  const bw = ctx.measureText(bannerText).width + 44;
  const bx = CANVAS.width / 2 - bw / 2;
  ctx.fillStyle = scorerTeam.banner;
  roundRect(ctx, bx, 330, bw, 44, 8);
  ctx.fill();
  ctx.strokeStyle = rgba(scorerTeam.trim, 0.7);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = scorerTeam.text;
  ctx.fillText(bannerText, CANVAS.width / 2, 353);
  ctx.restore();

  // scorer name
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 24px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`⚽  ${scorerName}`, CANVAS.width / 2, 410);
  ctx.restore();

  // score line
  const sh = read(world, 'score.home', 0);
  const sa = read(world, 'score.away', 0);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 40px ${FONT_NUM}`;
  ctx.fillStyle = '#eaf0ff';
  ctx.fillText(`${sh} - ${sa}`, CANVAS.width / 2, 470);
  ctx.restore();
}

function statRow(ctx, x, y, w, label, homeVal, awayVal, homeColor, awayColor, isPct) {
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = '#a9b8cd';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y - 18);

  const fmt = (v) => (isPct ? `${Math.round(v)}%` : String(Math.round(v)));
  ctx.font = `bold 20px ${FONT_NUM}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = homeColor;
  ctx.fillText(fmt(homeVal), x + 4, y + 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = awayColor;
  ctx.fillText(fmt(awayVal), x + w - 4, y + 8);

  // bar
  const total = (homeVal + awayVal) || 1;
  const frac = clamp01(homeVal / total);
  const barY = y + 24;
  const barW = w - 8;
  ctx.fillStyle = rgba(homeColor, 0.85);
  roundRect(ctx, x + 4, barY, barW * frac, 5, 2.5);
  ctx.fill();
  ctx.fillStyle = rgba(awayColor, 0.85);
  roundRect(ctx, x + 4 + barW * frac, barY, barW * (1 - frac), 5, 2.5);
  ctx.fill();
  ctx.restore();
}

function drawSummaryScreen(ctx, world, bestScore, now, isFullTime) {
  dimScreen(ctx, 0.72);
  const W = CANVAS.width;

  bigTitle(ctx, isFullTime ? 'FULL TIME' : 'HALF TIME', 120, 64, '#cfe8ff');

  const home = TEAM.home;
  const away = TEAM.away;
  const sh = read(world, 'score.home', 0);
  const sa = read(world, 'score.away', 0);

  // scoreline
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 52px ${FONT_NUM}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${sh}  -  ${sa}`, W / 2, 196);
  ctx.font = `bold 16px ${FONT}`;
  ctx.fillStyle = home.text;
  ctx.fillText(home.name, W / 2 - 200, 196);
  ctx.fillStyle = away.text;
  ctx.fillText(away.name, W / 2 + 200, 196);
  ctx.restore();

  // stats panel
  const pw = 560;
  const px = W / 2 - pw / 2;
  const py = 240;
  const ph = 300;
  ctx.save();
  ctx.fillStyle = rgba('#0b1220', 0.78);
  roundRect(ctx, px, py, pw, ph, 14);
  ctx.fill();
  ctx.strokeStyle = PAL.chromeLine;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  const shotsH = read(world, 'stats.shots.home', 0);
  const shotsA = read(world, 'stats.shots.away', 0);
  const possH = read(world, 'stats.possession.home', 50);
  const possA = 100 - possH;
  const tackH = read(world, 'stats.tackles.home', 0);
  const tackA = read(world, 'stats.tackles.away', 0);
  const savesH = read(world, 'stats.saves.home', 0);
  const savesA = read(world, 'stats.saves.away', 0);

  const colW = pw / 2;
  const rows = [
    ['SHOTS', shotsH, shotsA, false],
    ['POSSESSION', possH, possA, true],
    ['TACKLES', tackH, tackA, false],
    ['SAVES', savesH, savesA, false],
  ];
  ctx.save();
  ctx.fillStyle = home.kit;
  ctx.fillRect(px, py, colW, 6);
  ctx.fillStyle = away.kit;
  ctx.fillRect(px + colW, py, colW, 6);
  rows.forEach((r, i) => {
    statRow(ctx, px + 30, py + 60 + i * 60, pw - 60, r[0], r[1], r[2], home.kit, away.kit, r[3]);
  });
  ctx.restore();

  // winner announcement (full time only)
  if (isFullTime) {
    const winner = sh > sa ? home : sa > sh ? away : null;
    const txt = winner ? `${winner.name.toUpperCase()} WIN` : 'IT ENDS LEVEL';
    const col = winner ? winner.kit : '#cfe0d5';
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 30px ${FONT}`;
    ctx.lineWidth = 6;
    ctx.strokeStyle = rgba('#05080f', 0.9);
    ctx.strokeText(txt, W / 2, py + ph + 46);
    ctx.fillStyle = col;
    ctx.fillText(txt, W / 2, py + ph + 46);
    if (bestScore > 0) {
      ctx.font = `bold 16px ${FONT}`;
      ctx.fillStyle = '#9fb0c9';
      ctx.fillText(`BEST RESULT   ${bestScore}`, W / 2, py + ph + 82);
    }
    ctx.restore();
  } else {
    const pulse = 0.5 + 0.5 * Math.sin(now * 4);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 22px ${FONT}`;
    ctx.globalAlpha = 0.55 + pulse * 0.45;
    ctx.fillStyle = '#ffe66d';
    ctx.fillText('PRESS SPACE FOR THE SECOND HALF', W / 2, py + ph + 46);
    ctx.restore();
  }
}

function drawPausedScreen(ctx, world, now) {
  dimScreen(ctx, 0.55);
  bigTitle(ctx, 'PAUSED', 300, 72, '#cfe0d5');
  const pulse = 0.5 + 0.5 * Math.sin(now * 4);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 20px ${FONT}`;
  ctx.globalAlpha = 0.55 + pulse * 0.45;
  ctx.fillStyle = '#ffe66d';
  ctx.fillText('PRESS SPACE TO RESUME', CANVAS.width / 2, 370);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Renderer factory
// ---------------------------------------------------------------------------------------------

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let lastNow = 0;
  let clockAcc = 0;

  function currentTime(world, perfMs) {
    // Prefer the simulation clock when present so overlays animate deterministically
    // (matters for screenshot scenes), else fall back to wall-clock time.
    if (world && typeof world.time === 'number') return world.time;
    const t = perfMs / 1000;
    clockAcc = t;
    return t;
  }

  function fitTransform() {
    const scaleX = canvas.width / CANVAS.width;
    const scaleY = canvas.height / CANVAS.height;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  }

  function drawFieldGroup(world, now) {
    ctx.save();
    ctx.translate(FIELD.x, FIELD.y);

    // drawPitch assumes the transform is already set by the caller per the module contract:
    // it renders in field-local coordinates. The (FIELD.x, FIELD.y) translation happens once here.
    drawPitch(ctx, world);

    // goals are drawn behind the players so bodies overlap the net correctly
    drawGoal(ctx, -1);
    drawGoal(ctx, 1);

    const players = read(world, 'players', []);
    // draw non-controlled first, controlled last so its marker sits on top
    const ordered = players.slice().sort((a, b) => (a.controlled ? 1 : 0) - (b.controlled ? 1 : 0));
    for (const p of ordered) drawPlayer(ctx, p, world, now);

    drawBall(ctx, read(world, 'ball', null));

    // aim / target line for the controlled player's pass or shot
    drawAimLine(ctx, world, now);

    ctx.restore();
  }

  function drawAimLine(ctx, world, now) {
    const aim = read(world, 'aim', null);
    if (!aim || !aim.active) return;
    const from = read(world, 'controlled', null)
      || (read(world, 'players', []).find((p) => p.controlled));
    if (!from) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,230,109,0.8)';
    ctx.setLineDash([7, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(aim.x, aim.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // arrow head
    const ang = Math.atan2(aim.y - from.y, aim.x - from.x);
    ctx.fillStyle = 'rgba(255,230,109,0.95)';
    ctx.translate(aim.x, aim.y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-9, -5);
    ctx.lineTo(-9, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function draw(world, screen, bestScore = 0) {
    const perfMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const now = currentTime(world, perfMs);
    lastNow = now;

    fitTransform();
    ctx.clearRect(0, 0, CANVAS.width, CANVAS.height);

    // deep background behind the pitch
    const bg = ctx.createLinearGradient(0, 0, 0, CANVAS.height);
    bg.addColorStop(0, '#050a12');
    bg.addColorStop(1, '#0a1420');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);

    drawFieldGroup(world, now);

    // HUD + mini-map always visible except on the title screen
    if (screen !== SCREEN_TITLE) {
      drawHUD(ctx, world, now);
      drawMinimap(ctx, world);
      if (screen === SCREEN_PLAY) drawPowerBar(ctx, world);
    }

    switch (screen) {
      case SCREEN_TITLE:
        drawTitleScreen(ctx, world, bestScore, now);
        break;
      case SCREEN_GOAL:
        drawGoalScreen(ctx, world, now);
        break;
      case SCREEN_HALFTIME:
        drawSummaryScreen(ctx, world, bestScore, now, false);
        break;
      case SCREEN_OVER:
        drawSummaryScreen(ctx, world, bestScore, now, true);
        break;
      case SCREEN_PAUSED:
        drawPausedScreen(ctx, world, now);
        break;
      case SCREEN_PLAY:
      default:
        break;
    }
  }

  return { draw, ctx, canvas };
}
