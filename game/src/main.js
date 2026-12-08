// Boot and game loop for OverSoccer.
//
// Input is read every frame, the world advances in fixed 1/60 s steps, and the renderer paints.
//
// ?seed=N fixes the PRNG seed.
// ?shot=kickoff|action|goal|result (with &seed=N) stages that screenshot scene instead of
// running the normal interactive loop, paints twice and sets window.__shotReady = true.

import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_GOAL, EVENT_HIT, EVENT_OVER, EVENT_WHISTLE } from './world.js';
import { createInput } from './input.js';
import { createRenderer, SCREEN_GOAL, SCREEN_HALFTIME, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be disabled in private mode
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();

  function announce(message) {
    if (status) status.textContent = message;
  }

  function startMatch() {
    world.start('home');
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce('Kickoff! harbour Blue vs Delta Reds.');
  }

  function handleInput() {
    const polled = input.read();
    if (screen === SCREEN_TITLE) {
      for (const edge of polled.edges ?? []) {
        if (edge.type === 'down' && (edge.key === ' ' || edge.key === 'space' || edge.key === 'enter')) {
          startMatch();
          return null;
        }
        if (edge.type === 'mouse' && edge.phase === 'up') {
          startMatch();
          return null;
        }
      }
      return null;
    }

    if (screen === SCREEN_OVER || screen === SCREEN_HALFTIME) {
      for (const edge of polled.edges ?? []) {
        if (edge.type === 'down' && (edge.key === ' ' || edge.key === 'space' || edge.key === 'enter')) {
          if (screen === SCREEN_OVER) {
            startMatch();
          } else {
            screen = SCREEN_PLAY;
          }
          return null;
        }
      }
      return null;
    }

    for (const edge of polled.edges ?? []) {
      if (edge.type === 'down' && (edge.key === 'p' || edge.key === 'escape')) {
        screen = screen === SCREEN_PLAY ? SCREEN_PAUSED : SCREEN_PLAY;
        announce(screen === SCREEN_PAUSED ? 'Paused.' : 'Resumed.');
      }
    }

    return screen === SCREEN_PLAY ? polled : null;
  }

  function updateScreenState(events) {
    if (events & EVENT_GOAL) {
      screen = SCREEN_GOAL;
      announce(`GOAL! ${world.match.lastGoal?.team === 'home' ? 'Harbour Blue' : 'Delta Reds'} scored!`);
      setTimeout(() => {
        if (screen === SCREEN_GOAL) screen = SCREEN_PLAY;
      }, 2200);
    }
    if (events & EVENT_WHISTLE) {
      if (world.match.phase === 'halftime') screen = SCREEN_HALFTIME;
      else if (world.match.phase === 'fulltime') {
        screen = SCREEN_OVER;
        const score = world.match.score.home;
        if (score > best) {
          best = score;
          saveBest(best);
        }
        announce(`Full Time! Final score: Harbour Blue ${world.match.score.home} - ${world.match.score.away} Delta Reds.`);
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;

    const polledInput = handleInput();

    if (screen === SCREEN_PLAY || screen === SCREEN_GOAL) {
      while (accumulator >= STEP) {
        const events = world.step(STEP, polledInput, false);
        updateScreenState(events);
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }

    renderer.draw(world, screen, best);
  }

  announce('OverSoccer. Press Space or click to Start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
