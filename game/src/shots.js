// Screenshot scenes for ?shot=kickoff|action|goal|result.
// Each one drives the real simulation forward from a fresh world for a fixed number of steps,
// so the frame is what a short match really looks like and the same seed always gives the same
// frame. The kickoff and result scenes hold a phase still; the action scene lets the AI play.

import { STEP } from './config.js';
import { SCREEN_GOAL, SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

/** Advance the live match for `seconds`, letting the AI steer every player. */
function playFor(world, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) world.step(STEP, null, false);
}

export function stageShot(name, world) {
  world.reset();

  if (name === 'kickoff' || name === 'start') {
    // Both sides lined up, the taker on the ball, frozen in the kickoff pause.
    world.start('home');
    return { screen: SCREEN_PLAY, best: 0 };
  }

  if (name === 'action' || name === 'play') {
    // Let the match develop so the frame shows a move in progress, not a static lineup.
    world.start('home');
    playFor(world, 14);
    return { screen: SCREEN_PLAY, best: 0 };
  }

  if (name === 'goal') {
    // Play until the first goal, then hold the celebration frame.
    world.start('home');
    const limit = Math.round(160 / STEP);
    for (let i = 0; i < limit && world.match.phase !== 'goal'; i += 1) world.step(STEP, null, false);
    return { screen: SCREEN_GOAL, best: 0 };
  }

  if (name === 'result' || name === 'end' || name === 'over') {
    // Run the whole match out to the full-time screen.
    world.start('home');
    const limit = Math.round(420 / STEP);
    for (let i = 0; i < limit && world.match.phase !== 'fulltime'; i += 1) world.step(STEP, null, false);
    return { screen: SCREEN_OVER, best: 0 };
  }

  return { screen: SCREEN_TITLE, best: 0 };
}
