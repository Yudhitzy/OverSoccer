// Headless probe: does the sim actually reach the goal / fulltime phases, and are all 10
// players on the pitch at kickoff? Run: node debug.mjs
import { STEP, FIELD, PLAYER, MATCH } from './game/src/config.js';
import { createRandom } from './game/src/random.js';
import { createWorld } from './game/src/world.js';

const world = createWorld(createRandom(3));
world.start('home');

console.log('players:', world.players.length);
console.log('phase at start:', world.match.phase, 'half:', world.match.half);
for (const p of world.players) {
  console.log(`  ${p.team} #${p.number} ${p.role}  x=${p.x.toFixed(0)} y=${p.y.toFixed(0)}  hasBall=${p.hasBall} ctrl=${p.controlled}`);
}

// how long until the first goal?
let t = 0;
let firstGoal = null;
let goals = 0;
let fulltime = null;
const maxSteps = Math.round(600 / STEP);
for (let i = 0; i < maxSteps; i += 1) {
  const ev = world.step(STEP, null, false);
  t += STEP;
  if (ev & 1) { goals += 1; if (firstGoal === null) firstGoal = t; }
  if (world.match.phase === 'fulltime') { fulltime = t; break; }
}
console.log('---');
console.log('first goal at simulated second:', firstGoal);
console.log('goals total:', goals, 'score:', JSON.stringify(world.match.score));
console.log('fulltime at:', fulltime, 'phase now:', world.match.phase);
console.log('possession:', JSON.stringify(world.match.stats.possession));
console.log('shots:', JSON.stringify(world.match.stats.shots), 'tackles:', JSON.stringify(world.match.stats.tackles));
console.log('lastGoal:', JSON.stringify(world.match.lastGoal));

// sanity: ball anywhere sane?
console.log('ball:', world.ball.x.toFixed(1), world.ball.y.toFixed(1), 'possessed:', world.ball.possessed);
const outOfBounds = world.players.filter((p) => p.x < 0 || p.x > FIELD.w || p.y < 0 || p.y > FIELD.h);
console.log('players out of bounds:', outOfBounds.length);
