// Decisions for every player the user is not steering.
//
// Each role gets a target point and a pace, recomputed every tick from the ball and the other
// players. The shapes are deliberately simple:
//
//   goalkeeper  holds the goal line, slides along it to stay on the ball's y, and dives when a
//               shot arrives inside the six-yard reach.
//   defender    keeps a line behind the ball, steps toward whoever is nearest on the other side,
//               and slides in when the ball runs loose at their feet.
//   midfielder  tucks in beside a teammate who has the ball and closes down an opponent who has it.
//   forward     bends a run toward the space in front of the last defender and shoots once the
//               ball is theirs inside the penalty area.
//
// decide() also reports when the user should be handed a different player: automatically the
// teammate nearest the ball, or the next one along when a manual switch was asked for.

import { FIELD, GOAL, MARK, PLAYER } from './config.js';
import { clamp, dist, len } from './math.js';

const GOAL_TOP = (FIELD.h - GOAL.mouth) / 2;
const GOAL_BOTTOM = (FIELD.h + GOAL.mouth) / 2;

function sideOf(player) {
  return player.team === 'home' ? 1 : -1;
}

function ownGoalX(player) {
  return player.team === 'home' ? 0 : FIELD.w;
}

function attackGoalX(player) {
  return player.team === 'home' ? FIELD.w : 0;
}

/** Where this player's job wants them when the ball is at (bx, by). */
function slotTarget(player, ballX, ballY, ball = null) {
  const sign = sideOf(player);
  const depth = player.team === 'home' ? ballX : FIELD.w - ballX;
  const anchorX = player.homeX + (ballX - FIELD.w / 2) * (player.role === 'fw' ? 0.55 : 0.32);
  const anchorY = player.homeY + (ballY - FIELD.h / 2) * 0.4;

  if (player.role === 'gk') {
    // Track where a moving ball will cross the line rather than where it is now, so a corner
    // shot is met instead of watched.
    const speed = ball?.speed ?? 0;
    const vy = ball?.vy ?? 0;
    const dx = Math.abs(ownGoalX(player) - ballX);
    const eta = speed > 40 ? clamp(dx / Math.max(speed, 1), 0, 0.6) : 0;
    const projected = ballY + vy * eta;
    return { x: ownGoalX(player) + sign * 14, y: clamp(projected, GOAL_TOP + 6, GOAL_BOTTOM - 6) };
  }
  if (player.role === 'df') {
    const line = clamp(depth - 70, 40, FIELD.w * 0.55);
    const x = player.team === 'home' ? line : FIELD.w - line;
    return { x, y: clamp(anchorY, 46, FIELD.h - 46) };
  }
  if (player.role === 'mf') {
    return {
      x: clamp(anchorX, 60, FIELD.w - 60),
      y: clamp(anchorY, 40, FIELD.h - 40),
    };
  }
  const push = sign * clamp(depth * 0.15, 0, 80);
  return {
    x: clamp(anchorX + push, 50, FIELD.w - 50),
    y: clamp(player.homeY + (ballY - FIELD.h / 2) * 0.25, 36, FIELD.h - 36),
  };
}

function nearestOpponent(player, players, ballX, ballY) {
  let best = null;
  let bestScore = Infinity;
  for (const other of players) {
    if (other.team === player.team) continue;
    const score = dist(other.x, other.y, ballX, ballY);
    if (score < bestScore) {
      bestScore = score;
      best = other;
    }
  }
  return best;
}

function inOwnPenaltyArea(player, x) {
  const box = MARK.penaltyBoxWidth;
  return player.team === 'home' ? x < box : x > FIELD.w - box;
}

function inAttackPenaltyArea(player, x) {
  const box = MARK.penaltyBoxWidth;
  return player.team === 'home' ? x > FIELD.w - box : x < box;
}

/**
 * @param {object} world a read-only view: { players, ball, carrier }
 * @param {object} control { autoSwitch, manualSwitch }
 * @returns {{ actions: Map, switchTo: object|null }}
 */
export function decide(world, control = {}) {
  const { players, ball } = world;
  const carrier = players.find((player) => player.hasBall) ?? null;
  const actions = new Map();

  for (const player of players) {
    // A controlled player is skipped only when a human is actually steering it. With no input
    // (screenshot scenes, or the player idling) it must fall back to its AI role - otherwise it
    // stands still on the ball forever and the whole match distorts.
    if (player.controlled && !control.driveControlled) continue;

    const target = slotTarget(player, ball.x, ball.y, ball);
    let pace = 0.7;
    let sprint = false;
    let tackle = false;
    let shoot = false;
    let pass = false;

    const toBall = dist(player.x, player.y, ball.x, ball.y);
    const opponent = nearestOpponent(player, players, ball.x, ball.y);
    const weHaveIt = carrier !== null && carrier.team === player.team;
    const theyHaveIt = carrier !== null && carrier.team !== player.team;

    if (player.role === 'gk') {
      const arriving = !ball.possessed && inOwnPenaltyArea(player, ball.x) && ball.speed > 140;
      if (arriving && toBall < PLAYER.tackleRange * 1.9 + 10) tackle = true;
      pace = 1;
      sprint = Math.abs(player.y - slotTarget(player, ball.x, ball.y, ball).y) > 8;
    } else if (player.role === 'df') {
      if (opponent && theyHaveIt) {
        target.x = (target.x + opponent.x) / 2;
        target.y = clamp((target.y + opponent.y) / 2, 40, FIELD.h - 40);
      }
      if (!weHaveIt && toBall < PLAYER.tackleRange + 4 && !ball.possessed) tackle = true;
      if (theyHaveIt && opponent && dist(player.x, player.y, opponent.x, opponent.y) < 26) tackle = true;
      pace = theyHaveIt ? 0.9 : 0.62;
    } else if (player.role === 'mf') {
      if (weHaveIt && carrier !== player) {
        const sign = sideOf(player);
        target.x = clamp(carrier.x - sign * 46, 40, FIELD.w - 40);
        target.y = clamp(carrier.y + (player.homeY - FIELD.h / 2) * 0.5, 36, FIELD.h - 36);
      } else if (theyHaveIt && toBall < 160) {
        target.x = ball.x;
        target.y = ball.y;
        pace = 1;
        sprint = toBall > 60;
      }
      if (player.hasBall) {
        const marked = opponent && dist(player.x, player.y, opponent.x, opponent.y) < 28;
        if (marked) pass = true;
      }
    } else {
      const sign = sideOf(player);
      // Only take a shot when genuinely close to the goal line — otherwise drive or pass.
      const toGoal = player.team === 'home' ? FIELD.w - player.x : player.x;
      const closeEnough = toGoal < PLAYER.shootRange;
      target.x = clamp(ball.x + sign * 90, 40, FIELD.w - 40);
      target.y = clamp(FIELD.h / 2 + (player.homeY - FIELD.h / 2) * 1.4, 34, FIELD.h - 34);
      if (!carrier) {
        target.x = ball.x;
        target.y = ball.y;
      }
      sprint = len(target.x - player.x, target.y - player.y) > 80;
      pace = 1;
      if (player.hasBall && inAttackPenaltyArea(player, player.x) && closeEnough) shoot = true;
      else if (player.hasBall && opponent && dist(player.x, player.y, opponent.x, opponent.y) < 24) pass = true;
    }

    actions.set(player, { target, pace, sprint, tackle, shoot, pass });
  }

  let switchTo = null;
  const userSide = players.find((player) => player.controlled);
  if (userSide) {
    const mates = players.filter((player) => player.team === userSide.team && player.role !== 'gk');
    if (control.manualSwitch && mates.length > 1) {
      const ordered = [...mates].sort((a, b) => a.number - b.number);
      const index = ordered.findIndex((player) => player.controlled);
      switchTo = ordered[(index + 1) % ordered.length];
    } else if (control.autoSwitch) {
      let best = null;
      let bestDist = Infinity;
      for (const mate of mates) {
        const gap = dist(mate.x, mate.y, ball.x, ball.y);
        if (gap < bestDist) {
          bestDist = gap;
          best = mate;
        }
      }
      if (best && best !== userSide && bestDist + 24 < dist(userSide.x, userSide.y, ball.x, ball.y)) {
        switchTo = best;
      }
    }
  }

  return { actions, switchTo };
}

/** Aim point for an AI shot: low into the corner furthest from the keeper. */
export function shotTarget(player, players) {
  const keeper = players.find((other) => other.team !== player.team && other.role === 'gk');
  const goalX = attackGoalX(player);
  const center = FIELD.h / 2;
  const corner = keeper && keeper.y > center ? GOAL_TOP + 18 : GOAL_BOTTOM - 18;
  return { x: goalX, y: corner };
}
