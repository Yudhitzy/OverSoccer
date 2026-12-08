// Headless probe with screenshot seeds and traced first goal
import { STEP, FIELD, PLAYER, MATCH } from './game/src/config.js';
import { createRandom } from './game/src/random.js';
import { createWorld } from './game/src/world.js';

const seeds = { kickoff: 1, action: 2, goal: 3, result: 4 };

for (const [name, seed] of Object.entries(seeds)) {
  const world = createWorld(createRandom(seed));
  world.start('home');
  
  if (name === 'kickoff') {
    console.log(`=== ${name} (seed ${seed}) ===`);
    console.log('phase:', world.match.phase);
    console.log('players on field:', world.players.length);
    continue;
  }
  
  let t = 0;
  let firstGoal = null;
  let goalCount = 0;
  const limits = { action: 20, goal: 200, result: 420 };
  const maxSteps = Math.round(limits[name] / STEP);
  
  for (let i = 0; i < maxSteps; i += 1) {
    const ev = world.step(STEP, null, false);
    t += STEP;
    if (ev & 1) {
      goalCount += 1;
      if (firstGoal === null) firstGoal = t;
    }
  }
  
  console.log(`=== ${name} (seed ${seed}) ===`);
  console.log(`time: ${t.toFixed(1)}s, goals: ${goalCount}, firstGoal: ${firstGoal ? firstGoal.toFixed(1) : 'none'}`);
  console.log('score:', JSON.stringify(world.match.score));
  console.log('phase:', world.match.phase);
  console.log('lastGoal:', JSON.stringify(world.match.lastGoal));
  console.log('shots:', JSON.stringify(world.match.stats.shots));
  console.log('possession:', JSON.stringify(world.match.stats.possession));
  console.log('');
}