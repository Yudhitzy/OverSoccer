// Frozen shared constants for OverSoccer. Every module reads its numbers from here so the
// simulation, the renderer and the screenshot scenes never drift apart.
//
// Coordinate system
// -----------------
// World units are canvas pixels at the 1280x720 logical size. The field's playing area (the
// touchlines) is FIELD.w by FIELD.h starting at (FIELD.x, FIELD.y). So a world point (0,0) is the
// top-left corner flag and (FIELD.w, FIELD.h) the bottom-right one. drawPitch translates by
// (FIELD.x, FIELD.y) once; every other module works in field-local coordinates 0..960 / 0..600.
//
// Home (blue) defends the LEFT goal and attacks +x. Away (red) defends the RIGHT goal and
// attacks -x. Both goals sit on the goal lines at x = 0 and x = FIELD.w.

/** Fixed simulation step, seconds. The loop runs whole steps of this length. */
export const STEP = 1 / 60;

/** The canvas' logical drawing size; the renderer scales it to the real canvas. */
export const CANVAS = { width: 1280, height: 720 };

/** The field's playing area on the canvas, and the world it encloses. */
export const FIELD = { x: 160, y: 60, w: 960, h: 600 };

/** Goal mouth (the gap in the goal line) and how far the net box reaches behind the line. */
export const GOAL = { mouth: 112, depth: 34, postRadius: 3.5 };

/** Markings, in field-local units. */
export const MARK = {
  centerCircleRadius: 74,
  penaltyBoxWidth: 136,
  penaltyBoxHeight: 322,
  goalBoxWidth: 50,
  goalBoxHeight: 154,
  penaltySpot: 90,
  cornerArcRadius: 17,
  lineWidth: 2.5,
};

/** Ball physics. */
export const BALL = {
  radius: 6.2,
  /** Fraction of speed kept per second while rolling (0.55 = a firm pass dies in ~2 s). */
  roll: 0.55,
  maxSpeed: 780,
  /** Speed kept when the ball bounces off a goal post or the field's ends. */
  bounce: 0.58,
  /** Air drag applied only while the ball is faster than this, so slow passes settle. */
  dragAbove: 240,
  drag: 0.9,
  spinPerUnit: 0.055,
};

/** Player movement, stamina and contact. */
export const PLAYER = {
  radius: 22,
  walkSpeed: 138,
  runSpeed: 218,
  sprintSpeed: 272,
  /** AI forwards only shoot when this close to the goal line (field units). */
  shootRange: 210,
  accel: 940,
  decel: 760,
  turnRate: 10.5,
  staminaMax: 100,
  staminaRun: 5.5,
  staminaSprint: 17,
  staminaTackle: 24,
  staminaRegen: 14,
  /** Below this stamina a player cannot sprint and moves at walk speed. */
  staminaFloor: 16,
  tackleTime: 0.44,
  tackleRecover: 0.30,
  tackleRange: 40,
  tackleSpeed: 330,
  kickTime: 0.26,
  kickRecover: 0.16,
  /** How close a player must be to a loose ball to take it. */
  controlReach: 32,
  /** A pass/shot leaves from this far in front of the kicker. */
  kickReach: 16,
  bounceRestitution: 0.42,
};

/** Match flow. */
export const MATCH = {
  halfSeconds: 90,
  halves: 2,
  /** Countdown before play resumes after a kickoff, seconds. */
  kickoffPause: 1.1,
  /** How long a goal celebration holds the game, seconds. */
  goalPause: 2.3,
  /** Seconds the full-time screen stays before the loop stops stepping. */
  fullTimeHold: 10,
};

/** Team identity: names are original, kits are two clearly different colours. */
export const TEAM = {
  home: {
    id: 'home',
    name: 'Harbour Blue',
    short: 'HBR',
    kit: '#2f6df6',
    kitAlt: '#1b3f96',
    trim: '#f4f7ff',
    text: '#eaf0ff',
    banner: '#0f1c3a',
  },
  away: {
    id: 'away',
    name: 'Delta Reds',
    short: 'DLT',
    kit: '#e0403a',
    kitAlt: '#8f1b18',
    trim: '#fff3f0',
    text: '#ffecea',
    banner: '#3a0f0d',
  },
};

/** Palette for the field, sky and chrome, so every module draws from one set. */
export const PAL = {
  grassDark: '#1e6b3a',
  grassLight: '#227a41',
  grassStripe: '#1a5f33',
  line: 'rgba(238,255,244,0.86)',
  net: 'rgba(236,248,240,0.20)',
  post: '#f2f6f3',
  shadow: 'rgba(4,14,8,0.30)',
  chrome: '#0b1220',
  chromeLine: 'rgba(255,255,255,0.10)',
  homeGlow: 'rgba(74,132,255,0.55)',
  awayGlow: 'rgba(255,96,84,0.55)',
  highlight: '#ffd headroom',
};

/** Player look variants: 4 skin tones x 4 hair styles, indexed by shirt number. */
export const LOOKS = {
  skin: ['#f2c6a0', '#dca072', '#a9703f', '#6f4425'],
  skinShade: ['#d39f78', '#bb8156', '#8c562c', '#523018'],
  hair: ['#241a12', '#5a3a1e', '#c8a45c', '#111111'],
  hairStyle: ['short', 'spiky', 'buzz', 'long'],
  boot: ['#f5f5f5', '#ffd44f', '#59e0c0', '#ff7ad9'],
};

/** Formation slots as field fractions, for the home team (attacking +x). Away mirrors x. */
export const FORMATION = [
  { role: 'gk', x: 0.045, y: 0.5 },
  { role: 'df', x: 0.225, y: 0.27 },
  { role: 'df', x: 0.225, y: 0.73 },
  { role: 'mf', x: 0.395, y: 0.5 },
  { role: 'fw', x: 0.455, y: 0.4 },
];

/** localStorage key for the best result banner. */
export const BEST_KEY = 'oversoccer.best.v1';
