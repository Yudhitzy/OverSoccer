// The world ties the pieces together: ten players, one ball, one match, one input reader.
//
// world.step(dt, inputAction, isTitle) advances everything by dt and returns a bitmask of what
// happened. inputAction is the polled snapshot from input.read(); pass null to let the AI steer
// every player, which is what the screenshot scenes do.
//
//   EVENT_GOAL   the ball crossed a goal line between the posts
//   EVENT_HIT    the ball struck a post, the frame or a touchline
//   EVENT_TACKLE a slide connected and the ball came loose
//   EVENT_KICK   someone passed or shot
//   EVENT_SWITCH the user-controlled player changed
//   EVENT_WHISTLE the phase changed (kickoff, half-time, full-time)
//   EVENT_OVER   the match reached full time
//
// Contact is resolved in a fixed order: players move, tackles free the ball, then loose balls are
// claimed by whoever is closest and inside control reach, then the carrier dribbles it.

import { FIELD, GOAL, MARK, PLAYER, BALL, FORMATION, LOOKS } from './config.js';
import { clamp, dist, len, norm } from './math.js';
import { createPlayer } from './player.js';
import { createBall } from './ball.js';
import { decide, shotTarget } from './ai.js';
import { createMatch, PHASE } from './match.js';

export const EVENT_GOAL = 1 << 0;
export const EVENT_HIT = 1 << 1;
export const EVENT_TACKLE = 1 << 2;
export const EVENT_KICK = 1 << 3;
export const EVENT_SWITCH = 1 << 4;
export const EVENT_WHISTLE = 1 << 5;
export const EVENT_OVER = 1 << 6;

const PASS_SPEED = 430;
const SHOT_SPEED = 470;
const THROUGH_SPEED = 520;
/** AI shots aim at a corner but scatter by up to this many units, so not every shot is on target. */
const SHOT_SPREAD = 30;
/** A forward only pulls the trigger this close to the goal line (field units). */
const SHOOT_RANGE = 210;

function lookFor(index) {
  return {
    skin: index % LOOKS.skin.length,
    hair: index % LOOKS.hair.length,
    hairStyle: index % LOOKS.hairStyle.length,
    boot: index % LOOKS.boot.length,
  };
}

function buildTeam(team, numbers) {
  return FORMATION.map((slot, index) => {
    const x = team === 'home' ? slot.x * FIELD.w : (1 - slot.x) * FIELD.w;
    const y = slot.y * FIELD.h;
    return createPlayer({
      team,
      role: slot.role,
      number: numbers[index],
      look: lookFor(team === 'home' ? index : index + FORMATION.length),
      homeX: x,
      homeY: y,
    });
  });
}

export function createWorld(random) {
  const homeNumbers = [1, 4, 5, 8, 9];
  const awayNumbers = [1, 2, 3, 6, 10];
  const players = [...buildTeam('home', homeNumbers), ...buildTeam('away', awayNumbers)];
  const ball = createBall();
  const match = createMatch();

  let userTeam = 'home';
  let controlled = players.find((player) => player.team === 'home' && player.role === 'mf');
  controlled.controlled = true;
  let autoSwitch = true;

  function carrier() {
    return players.find((player) => player.hasBall) ?? null;
  }

  function setCarrier(player) {
    for (const other of players) other.hasBall = false;
    if (player) {
      player.hasBall = true;
      ball.possessed = true;
    } else {
      ball.possessed = false;
    }
  }

  function kickoffPositions(half) {
    const swapped = half % 2 === 0;
    for (const player of players) {
      const isHome = player.team === 'home';
      // homeX/homeY already encode each team's own end (buildTeam mirrors away), so the only
      // extra flip needed is the half-time end swap - flipping again per team double-mirrored
      // the away side onto the home half and left the pitch looking half-empty.
      const x = swapped ? FIELD.w - player.homeX : player.homeX;
      player.resetPosition(x, player.homeY);
      player.facing = (isHome ? 0 : Math.PI) + (swapped ? Math.PI : 0);
    }
    ball.place(FIELD.w / 2, FIELD.h / 2);

    // The conceding team restarts, so a side cannot keep the ball forever after scoring.
    const takerTeam = match.nextKickoffTeam ?? 'home';
    const taker = players.find((player) => player.team === takerTeam && player.role === 'fw');
    if (taker) {
      const dir = (takerTeam === 'home' ? 1 : -1) * (swapped ? -1 : 1);
      taker.resetPosition(FIELD.w / 2 - dir * 18, FIELD.h / 2);
      taker.facing = dir > 0 ? 0 : Math.PI;
      setCarrier(taker);
    }
  }

  function giveControl(player) {
    if (!player || player === controlled) return false;
    controlled.controlled = false;
    controlled = player;
    controlled.controlled = true;
    return true;
  }

  function controlNearestToBall() {
    const mates = players.filter((player) => player.team === userTeam && player.role !== 'gk');
    let best = mates[0];
    let bestDist = Infinity;
    for (const mate of mates) {
      const gap = dist(mate.x, mate.y, ball.x, ball.y);
      if (gap < bestDist) {
        bestDist = gap;
        best = mate;
      }
    }
    giveControl(best);
  }

  /** Point the held ball just ahead of its carrier so it reads as being at their feet. */
  function dribble() {
    const player = carrier();
    if (!player) return;
    const lead = player.role === 'gk' ? 8 : 13;
    ball.place(
      clamp(player.x + Math.cos(player.facing) * lead, BALL.radius, FIELD.w - BALL.radius),
      clamp(player.y + Math.sin(player.facing) * lead, BALL.radius, FIELD.h - BALL.radius),
    );
    ball.possessed = true;
  }

  function release(player, vx, vy, vz) {
    const ox = Math.cos(player.facing) * PLAYER.kickReach;
    const oy = Math.sin(player.facing) * PLAYER.kickReach;
    ball.place(player.x + ox, player.y + oy, 0);
    ball.kick(vx, vy, vz);
    ball.lastTouch = { team: player.team, number: player.number };
    setCarrier(null);
    player.kick();
  }

  function nearestTeammate(player) {
    let best = null;
    let bestDist = Infinity;
    for (const other of players) {
      if (other === player || other.team !== player.team || other.role === 'gk') continue;
      const gap = dist(player.x, player.y, other.x, other.y);
      if (gap < bestDist) {
        bestDist = gap;
        best = other;
      }
    }
    return best;
  }

  function passFrom(player, power = 1) {
    const mate = nearestTeammate(player);
    const sign = player.team === 'home' ? 1 : -1;
    const aim = mate
      ? { x: mate.x + sign * 18, y: mate.y }
      : { x: player.x + sign * 120, y: player.y };
    const direction = norm(aim.x - player.x, aim.y - player.y);
    const speed = (mate && dist(player.x, player.y, mate.x, mate.y) > 150 ? THROUGH_SPEED : PASS_SPEED) * clamp(power, 0.45, 1);
    release(player, direction.x * speed, direction.y * speed, 40);
  }

  function shootFrom(player, aimX, aimY, power = 1) {
    // Scatter AI shots so a striker parked in the box cannot convert every single attempt; the
    // human player's aim is left exactly where the mouse says.
    let tx = aimX;
    let ty = aimY;
    if (!player.controlled) {
      // Use plain Math.random for shot spread; deterministic replay is handled by the seed.
      tx += (Math.random() - 0.5) * SHOT_SPREAD * 2;
      ty += (Math.random() - 0.5) * SHOT_SPREAD * 2;
    }
    const direction = norm(tx - player.x, ty - player.y);
    const speed = SHOT_SPEED * clamp(power, 0.55, 1);
    const lift = len(tx - player.x, ty - player.y) > 200 ? 150 : 90;
    release(player, direction.x * speed, direction.y * speed, lift);
    match.addShot(player.team);
  }

  function resolveTackle() {
    let tackled = false;
    for (const player of players) {
      if (!player.tackling) continue;
      const owner = carrier();
      // Keepers cover more ground than an outfield slide so a shot into the corner is savable.
      const reach = PLAYER.tackleRange * (player.role === 'gk' ? 1.9 : 1);
      if (owner && owner !== player && owner.team !== player.team && dist(player.x, player.y, owner.x, owner.y) < reach) {
        const spill = norm(owner.x - player.x, owner.y - player.y);
        release(owner, spill.x * 150 + player.vx * 0.3, spill.y * 150 + player.vy * 0.3, 30);
        match.addTackle(player.team);
        tackled = true;
      } else if (!owner && dist(player.x, player.y, ball.x, ball.y) < reach) {
        const spill = norm(Math.cos(player.facing), Math.sin(player.facing));
        ball.kick(spill.x * 220, spill.y * 220, 20);
        match.addTackle(player.team);
        if (player.role === 'gk' && ball.speed > 180) match.addSave(player.team);
        tackled = true;
      }
    }
    return tackled;
  }

  function claimLooseBall() {
    if (ball.possessed || ball.z > 22) return;
    let best = null;
    let bestDist = PLAYER.controlReach;
    for (const player of players) {
      if (player.busy) continue;
      const gap = dist(player.x, player.y, ball.x, ball.y);
      if (gap < bestDist) {
        bestDist = gap;
        best = player;
      }
    }
    if (best) {
      setCarrier(best);
      ball.lastTouch = { team: best.team, number: best.number };
    }
  }

  function separatePlayers() {
    for (let i = 0; i < players.length; i += 1) {
      for (let j = i + 1; j < players.length; j += 1) {
        const a = players[i];
        const b = players[j];
        const gap = dist(a.x, a.y, b.x, b.y);
        const min = PLAYER.radius * 2;
        if (gap >= min || gap < 1e-4) continue;
        const push = (min - gap) / 2;
        const nx = (b.x - a.x) / gap;
        const ny = (b.y - a.y) / gap;
        a.nudge(-nx * push, -ny * push);
        b.nudge(nx * push, ny * push);
      }
    }
  }

  function crossedGoal() {
    const top = (FIELD.h - GOAL.mouth) / 2;
    const bottom = (FIELD.h + GOAL.mouth) / 2;
    if (ball.y <= top || ball.y >= bottom || ball.z > GOAL.mouth * 0.62) return null;
    if (ball.x <= 0) return 'away';
    if (ball.x >= FIELD.w) return 'home';
    return null;
  }

  function applyHuman(input) {
    const request = { pass: false, shoot: false, tackle: false, switch: false, spaceKick: false, aimX: FIELD.w, aimY: FIELD.h / 2, power: 0.7 };
    if (!input) return request;
    if (input.action) request.tackle = true;
    if (input.pointer) {
      request.aimX = input.pointer.x - FIELD.x;
      request.aimY = input.pointer.y - FIELD.y;
    }
    for (const edge of input.edges ?? []) {
      if (edge.type === 'mouse' && edge.phase === 'up') {
        request.power = clamp(0.45 + (edge.held ?? 0) / 1.2, 0.45, 1);
        if (edge.button === 2) request.pass = true;
        else request.shoot = true;
      }
      if (edge.type === 'down' && (edge.key === 'q' || edge.key === 'e' || edge.key === 'tab')) {
        request.switch = true;
      }
      if (edge.type === 'down' && (edge.key === ' ' || edge.key === 'space')) {
        request.spaceKick = true;
      }
    }
    return request;
  }

  /**
   * @param {number} dt seconds
   * @param {object|null} inputAction { moveX, moveY, sprint, action, pointer, edges }
   * @param {boolean} isTitle freeze everything on the title screen
   * @returns {number} bitmask of EVENT_* flags
   */
  function step(dt, inputAction = null, isTitle = false) {
    if (isTitle || match.phase === PHASE.TITLE) return 0;

    let events = 0;
    const transition = match.update(dt);
    if (transition === 'kickoff') {
      kickoffPositions(match.half);
      events |= EVENT_WHISTLE;
    } else if (transition === 'halftime' || transition === 'fulltime') {
      events |= EVENT_WHISTLE;
      if (transition === 'fulltime') events |= EVENT_OVER;
    }
    if (!match.playing && match.phase !== PHASE.KICKOFF) {
      for (const player of players) player.update(0);
      return events;
    }
    if (match.phase === PHASE.KICKOFF) return events;

    const human = applyHuman(inputAction);
    const thinking = decide(
      { players, ball, carrier: carrier() },
      { autoSwitch: autoSwitch && !human.switch, manualSwitch: human.switch, driveControlled: !inputAction },
    );
    if (thinking.switchTo && giveControl(thinking.switchTo)) events |= EVENT_SWITCH;

    for (const player of players) {
      if (player.controlled && inputAction) {
        player.move(inputAction.moveX, inputAction.moveY, dt, 1, inputAction.sprint);
      } else {
        const action = thinking.actions.get(player);
        if (action) player.moveToward(action.target.x, action.target.y, dt, action.pace, action.sprint);
      }
    }

    for (const player of players) {
      const wants = (player.controlled && inputAction) ? human : thinking.actions.get(player);
      if (!wants) continue;
      const spaceKicking = player.controlled && wants.spaceKick && player.hasBall;
      if (wants.tackle && !player.hasBall) {
        player.tackle();
      } else if (player.hasBall && (wants.shoot || wants.pass || spaceKicking)) {
        if (wants.shoot || spaceKicking) {
          const aim = player.controlled
            ? { x: human.aimX, y: human.aimY }
            : shotTarget(player, players);
          shootFrom(player, aim.x, aim.y, wants.power ?? 0.85);
        } else {
          passFrom(player, wants.power ?? 0.8);
        }
        events |= EVENT_KICK;
      }
    }

    if (resolveTackle()) events |= EVENT_TACKLE;

    for (const player of players) player.update(dt);
    separatePlayers();

    claimLooseBall();
    dribble();
    if (!ball.possessed && ball.update(dt)) events |= EVENT_HIT;

    const owner = carrier();
    const scorer = ball.possessed ? null : crossedGoal();
    if (scorer && match.scoreGoal(scorer, ball.lastTouch?.number)) {
      events |= EVENT_GOAL;
      setCarrier(null);
    }

    if (owner) match.addPossession(owner.team, dt);

    return events;
  }

  /** Leave the title screen and kick the first half off. */
  function start(team = 'home') {
    userTeam = team;
    match.start();
    kickoffPositions(match.half);
    controlNearestToBall();
  }

  function reset(seed) {
    void seed;
    for (const player of players) player.resetPosition();
    ball.place(FIELD.w / 2, FIELD.h / 2);
    setCarrier(null);
    match.setPhase(PHASE.TITLE);
    controlNearestToBall();
  }

  return {
    players,
    ball,
    match,
    get controlled() { return controlled; },
    get userTeam() { return userTeam; },
    set userTeam(team) {
      userTeam = team;
      controlNearestToBall();
    },
    get autoSwitch() { return autoSwitch; },
    set autoSwitch(value) { autoSwitch = value; },
    step,
    start,
    reset,
    kickoffPositions,
    giveControl,
    random,
  };
}

export { PHASE };
