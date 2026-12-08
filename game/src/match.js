// The match: score, clock, phase and the running totals shown on the board.
//
// Phases run TITLE -> KICKOFF -> PLAY, and PLAY is interrupted by GOAL (a celebration hold),
// HALFTIME (between the two halves) and FULLTIME. The clock counts up to halfSeconds and only
// advances during PLAY, so a goal celebration does not eat match time.
//
// Possession is sampled as time-with-ball per team and reported as a percentage of the time
// either side actually had it.

import { MATCH } from './config.js';

export const PHASE = {
  TITLE: 'title',
  KICKOFF: 'kickoff',
  PLAY: 'play',
  GOAL: 'goal',
  HALFTIME: 'halftime',
  FULLTIME: 'fulltime',
};

export function createMatch() {
  const state = {
    phase: PHASE.TITLE,
    phaseTime: 0,
    half: 1,
    time: 0,
    score: { home: 0, away: 0 },
    stats: {
      shots: { home: 0, away: 0 },
      tackles: { home: 0, away: 0 },
      possession: { home: 0, away: 0 },
      saves: { home: 0, away: 0 },
    },
    lastGoal: null,
    nextKickoffTeam: 'home', // who takes the next kickoff (conceding team gets it)
  };

  function setPhase(phase) {
    state.phase = phase;
    state.phaseTime = 0;
  }

  function start() {
    state.half = 1;
    state.time = 0;
    state.score.home = 0;
    state.score.away = 0;
    state.stats.shots.home = 0;
    state.stats.shots.away = 0;
    state.stats.tackles.home = 0;
    state.stats.tackles.away = 0;
    state.stats.possession.home = 0;
    state.stats.possession.away = 0;
    state.stats.saves.home = 0;
    state.stats.saves.away = 0;
    state.lastGoal = null;
    state.nextKickoffTeam = 'home';
    setPhase(PHASE.KICKOFF);
  }

  /** A goal. Returns the phase the match moved to, or null when goals are not live. */
  function scoreGoal(team, number = null) {
    if (state.phase !== PHASE.PLAY) return null;
    state.score[team] += 1;
    state.lastGoal = { team, half: state.half, time: state.time, number };
    state.nextKickoffTeam = team === 'home' ? 'away' : 'home'; // conceding team kicks off
    setPhase(PHASE.GOAL);
    return state.phase;
  }

  function addShot(team) {
    state.stats.shots[team] += 1;
  }

  function addSave(team) {
    state.stats.saves[team] += 1;
  }

  function addTackle(team) {
    state.stats.tackles[team] += 1;
  }

  function addPossession(team, dt) {
    state.stats.possession[team] += dt;
  }

  /**
   * Advance the clock and the phase timers. Returns the name of a phase transition when one
   * happens this step ('halftime', 'fulltime', 'kickoff'), so the world can reset positions.
   */
  function update(dt) {
    state.phaseTime += dt;
    if (state.phase === PHASE.PLAY) {
      state.time += dt;
      if (state.time >= MATCH.halfSeconds) {
        state.time = MATCH.halfSeconds;
        if (state.half >= MATCH.halves) {
          setPhase(PHASE.FULLTIME);
          return 'fulltime';
        }
        setPhase(PHASE.HALFTIME);
        return 'halftime';
      }
    } else if (state.phase === PHASE.GOAL && state.phaseTime >= MATCH.goalPause) {
      setPhase(PHASE.KICKOFF);
      return 'kickoff';
    } else if (state.phase === PHASE.HALFTIME && state.phaseTime >= MATCH.goalPause) {
      state.half += 1;
      state.time = 0;
      state.nextKickoffTeam = state.nextKickoffTeam === 'home' ? 'away' : 'home'; // swap ends swap kickoff
      setPhase(PHASE.KICKOFF);
      return 'kickoff';
    } else if (state.phase === PHASE.KICKOFF && state.phaseTime >= MATCH.kickoffPause) {
      setPhase(PHASE.PLAY);
      return 'play';
    }
    return null;
  }

  function possessionPercent(team) {
    const total = state.stats.possession.home + state.stats.possession.away;
    if (total <= 0) return 50;
    return Math.round((state.stats.possession[team] / total) * 100);
  }

  return {
    PHASE,
    get phase() { return state.phase; },
    get phaseTime() { return state.phaseTime; },
    get half() { return state.half; },
    get time() { return state.time; },
    get score() { return state.score; },
    get stats() { return state.stats; },
    get lastGoal() { return state.lastGoal; },
    get nextKickoffTeam() { return state.nextKickoffTeam; },
    get playing() { return state.phase === PHASE.PLAY; },
    setPhase,
    start,
    scoreGoal,
    addShot,
    addSave,
    addTackle,
    addPossession,
    update,
    possessionPercent,
  };
}
