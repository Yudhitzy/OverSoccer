// A player on the pitch.
//
// Movement is acceleration toward a desired velocity, so a player takes a moment to reach pace
// and to stop, and turning costs time. Stamina drains while running hard and on a tackle, and
// comes back whenever the player is not working; below the floor they can only walk.
//
// A player is busy while tackling or kicking. Both are timed windows: during a tackle the body
// lunges along its facing, during a kick the body holds still. The world reads `busy` to decide
// who may touch the ball.

import { FIELD, PLAYER } from './config.js';
import { clamp, len, norm, angleToward } from './math.js';

export function createPlayer(options) {
  const {
    team,
    role,
    number,
    look,
    homeX,
    homeY,
  } = options;

  const state = {
    team,
    role,
    number,
    look,
    homeX,
    homeY,
    x: homeX,
    y: homeY,
    vx: 0,
    vy: 0,
    facing: team === 'home' ? 0 : Math.PI,
    stamina: PLAYER.staminaMax,
    anim: 'idle',
    animTime: 0,
    action: null,
    actionTime: 0,
    controlled: false,
    hasBall: false,
  };

  function speedCap(sprinting) {
    if (state.stamina <= PLAYER.staminaFloor) return PLAYER.walkSpeed;
    if (sprinting && state.stamina > PLAYER.staminaFloor) return PLAYER.sprintSpeed;
    return PLAYER.runSpeed;
  }

  /** Steer toward a world point at up to `pace` (0..1 of the current speed cap). */
  function moveToward(targetX, targetY, dt, pace = 1, sprinting = false) {
    const dx = targetX - state.x;
    const dy = targetY - state.y;
    const direction = norm(dx, dy);
    move(direction.x, direction.y, dt, pace, sprinting && len(dx, dy) > 30);
  }

  /**
   * Accelerate along a unit wish vector. `pace` scales the target speed, `sprinting` asks for the
   * sprint cap (refused when stamina is gone).
   */
  function move(wishX, wishY, dt, pace = 1, sprinting = false) {
    if (state.action) return;
    const wish = norm(wishX, wishY);
    const moving = wish.x !== 0 || wish.y !== 0;
    const cap = speedCap(sprinting && moving) * clamp(pace, 0, 1);
    const targetX = wish.x * cap;
    const targetY = wish.y * cap;
    const rate = moving ? PLAYER.accel : PLAYER.decel;
    const blend = clamp(rate * dt / Math.max(cap, 1), 0, 1);
    state.vx += (targetX - state.vx) * blend;
    state.vy += (targetY - state.vy) * blend;

    if (moving) {
      const aim = Math.atan2(wish.y, wish.x);
      state.facing = angleToward(state.facing, aim, PLAYER.turnRate * dt);
      const sprintingNow = sprinting && cap >= PLAYER.sprintSpeed - 1;
      state.stamina = Math.max(0, state.stamina - (sprintingNow ? PLAYER.staminaSprint : PLAYER.staminaRun) * dt);
      state.anim = sprintingNow ? 'sprint' : 'run';
    }
  }

  /** Lunge. Returns false when the player is already busy or out of stamina. */
  function tackle() {
    if (state.action) return false;
    if (state.stamina < PLAYER.staminaTackle) return false;
    state.action = 'tackle';
    state.actionTime = 0;
    state.stamina = Math.max(0, state.stamina - PLAYER.staminaTackle);
    state.anim = 'tackle';
    return true;
  }

  /** Play the kick animation. The world applies the ball's velocity separately. */
  function kick() {
    if (state.action) return false;
    state.action = 'kick';
    state.actionTime = 0;
    state.anim = 'kick';
    return true;
  }

  /** Shift position without touching velocity, action or animation (used for contact separation). */
  function nudge(dx, dy) {
    state.x = clamp(state.x + dx, PLAYER.radius, FIELD.w - PLAYER.radius);
    state.y = clamp(state.y + dy, PLAYER.radius, FIELD.h - PLAYER.radius);
  }

  function resetPosition(x = state.homeX, y = state.homeY) {
    state.x = x;
    state.y = y;
    state.vx = 0;
    state.vy = 0;
    state.action = null;
    state.actionTime = 0;
    state.hasBall = false;
    state.anim = 'idle';
  }

  function update(dt) {
    if (state.action) {
      state.actionTime += dt;
      const limit = state.action === 'tackle'
        ? PLAYER.tackleTime + PLAYER.tackleRecover
        : PLAYER.kickTime + PLAYER.kickRecover;
      if (state.action === 'tackle' && state.actionTime < PLAYER.tackleTime) {
        state.vx = Math.cos(state.facing) * PLAYER.tackleSpeed;
        state.vy = Math.sin(state.facing) * PLAYER.tackleSpeed;
      } else {
        state.vx *= Math.exp(-8 * dt);
        state.vy *= Math.exp(-8 * dt);
      }
      if (state.actionTime >= limit) {
        state.action = null;
        state.actionTime = 0;
      }
    }

    state.x += state.vx * dt;
    state.y += state.vy * dt;

    const margin = PLAYER.radius;
    if (state.x < margin || state.x > FIELD.w - margin) {
      state.x = clamp(state.x, margin, FIELD.w - margin);
      state.vx = 0;
    }
    if (state.y < margin || state.y > FIELD.h - margin) {
      state.y = clamp(state.y, margin, FIELD.h - margin);
      state.vy = 0;
    }

    const speed = len(state.vx, state.vy);
    const working = speed > PLAYER.walkSpeed + 10 || state.action !== null;
    if (!working) {
      state.stamina = Math.min(PLAYER.staminaMax, state.stamina + PLAYER.staminaRegen * dt);
    }

    if (!state.action) {
      state.anim = speed < 12 ? 'idle' : speed > PLAYER.runSpeed + 20 ? 'sprint' : 'run';
    }
    state.animTime += dt;
  }

  return {
    get team() { return state.team; },
    get role() { return state.role; },
    get number() { return state.number; },
    get look() { return state.look; },
    get homeX() { return state.homeX; },
    get homeY() { return state.homeY; },
    get x() { return state.x; },
    get y() { return state.y; },
    get vx() { return state.vx; },
    get vy() { return state.vy; },
    get facing() { return state.facing; },
    set facing(value) { state.facing = value; },
    get stamina() { return state.stamina; },
    get anim() { return state.anim; },
    get animTime() { return state.animTime; },
    get action() { return state.action; },
    get actionTime() { return state.actionTime; },
    get busy() { return state.action !== null; },
    get tackling() { return state.action === 'tackle' && state.actionTime < PLAYER.tackleTime; },
    get controlled() { return state.controlled; },
    set controlled(value) { state.controlled = value; },
    get hasBall() { return state.hasBall; },
    set hasBall(value) { state.hasBall = value; },
    get name() { return `No. ${state.number}`; },
    move,
    moveToward,
    tackle,
    kick,
    nudge,
    resetPosition,
    update,
  };
}
