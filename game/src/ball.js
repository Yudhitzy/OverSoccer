// The ball.
//
// The pitch is 2D, but the ball carries a height `z` so shots can lift. Gravity pulls z down,
// and a landing bounces with BALL.bounce until the hop is too small to see. On the ground the
// ball rolls: it sheds a fraction of its speed every second, and anything above the drag
// threshold sheds faster, so a driven shot dies back into a controllable pass.
//
// The ball never leaves the field rectangle. Hitting a goal post pops it back into play; hitting
// the frame of the goal (the crossbar height is the post height, modelled as z) drops it. The
// side and end lines contain it. The world decides when a crossing of the goal line is a goal.

import { FIELD, GOAL, BALL } from './config.js';
import { clamp, len } from './math.js';

const GRAVITY = 980;
const REST_HEIGHT = 1.2;

export function createBall() {
  const state = {
    x: FIELD.w / 2,
    y: FIELD.h / 2,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    spin: 0,
    possessed: false,
    lastTouch: null, // { team, number } of last player to kick or claim
  };

  const goalTop = (FIELD.h - GOAL.mouth) / 2;
  const goalBottom = (FIELD.h + GOAL.mouth) / 2;

  function kick(vx, vy, vz = 0) {
    const speed = len(vx, vy);
    const scale = speed > BALL.maxSpeed ? BALL.maxSpeed / speed : 1;
    state.vx = vx * scale;
    state.vy = vy * scale;
    state.vz = vz;
    state.spin = clamp(speed, 0, BALL.maxSpeed) * BALL.spinPerUnit;
    state.possessed = false;
  }

  function place(x, y, z = 0) {
    state.x = x;
    state.y = y;
    state.z = z;
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.spin = 0;
  }

  /** True when the ball is between the posts and at a height a keeper could still reach. */
  function inMouth(y, z) {
    return y > goalTop && y < goalBottom && z < GOAL.mouth * 0.62;
  }

  function bouncePost(postX, postY) {
    const dx = state.x - postX;
    const dy = state.y - postY;
    const reach = GOAL.postRadius + BALL.radius;
    const gap = len(dx, dy);
    if (gap >= reach || gap < 1e-4) return false;
    const nx = dx / gap;
    const ny = dy / gap;
    state.x = postX + nx * reach;
    state.y = postY + ny * reach;
    const into = state.vx * nx + state.vy * ny;
    if (into < 0) {
      state.vx -= (1 + BALL.bounce) * into * nx;
      state.vy -= (1 + BALL.bounce) * into * ny;
    }
    return true;
  }

  function contain() {
    let hit = false;
    const posts = [
      [0, goalTop], [0, goalBottom],
      [FIELD.w, goalTop], [FIELD.w, goalBottom],
    ];
    for (const [px, py] of posts) {
      if (bouncePost(px, py)) hit = true;
    }

    if (state.x < BALL.radius) {
      if (inMouth(state.y, state.z)) {
        state.x = Math.max(state.x, -GOAL.depth + BALL.radius);
      } else {
        state.x = BALL.radius;
        state.vx = Math.abs(state.vx) * BALL.bounce;
        hit = true;
      }
    } else if (state.x > FIELD.w - BALL.radius) {
      if (inMouth(state.y, state.z)) {
        state.x = Math.min(state.x, FIELD.w + GOAL.depth - BALL.radius);
      } else {
        state.x = FIELD.w - BALL.radius;
        state.vx = -Math.abs(state.vx) * BALL.bounce;
        hit = true;
      }
    }

    if (state.y < BALL.radius) {
      state.y = BALL.radius;
      state.vy = Math.abs(state.vy) * BALL.bounce;
      hit = true;
    } else if (state.y > FIELD.h - BALL.radius) {
      state.y = FIELD.h - BALL.radius;
      state.vy = -Math.abs(state.vy) * BALL.bounce;
      hit = true;
    }
    return hit;
  }

  function update(dt) {
    if (state.possessed) {
      state.z = 0;
      state.vz = 0;
      return false;
    }

    state.vz -= GRAVITY * dt;
    state.x += state.vx * dt;
    state.y += state.vy * dt;
    state.z += state.vz * dt;

    if (state.z <= 0) {
      state.z = 0;
      if (state.vz < -40) {
        state.vz = -state.vz * BALL.bounce;
      } else {
        state.vz = 0;
      }
    }

    const grounded = state.z <= REST_HEIGHT && Math.abs(state.vz) < 40;
    const speed = len(state.vx, state.vy);
    if (speed > 0) {
      const keep = grounded ? Math.pow(BALL.roll, dt) : 1;
      const drag = speed > BALL.dragAbove ? Math.pow(BALL.drag, dt) : 1;
      const next = speed * keep * drag;
      const scale = next / speed;
      state.vx *= scale;
      state.vy *= scale;
      if (next < 6 && grounded) {
        state.vx = 0;
        state.vy = 0;
      }
    }
    state.spin *= Math.pow(0.4, dt);

    return contain();
  }

  return {
    get x() { return state.x; },
    get y() { return state.y; },
    get z() { return state.z; },
    get vx() { return state.vx; },
    get vy() { return state.vy; },
    get vz() { return state.vz; },
    get spin() { return state.spin; },
    get possessed() { return state.possessed; },
    set possessed(value) { state.possessed = value; },
    get lastTouch() { return state.lastTouch; },
    set lastTouch(value) { state.lastTouch = value; },
    get speed() { return len(state.vx, state.vy); },
    kick,
    place,
    update,
  };
}
