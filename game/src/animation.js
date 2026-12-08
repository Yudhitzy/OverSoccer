// Animation state helpers for player rendering. Computes limb positions, facing directions,
// and procedural motion for walk/run/sprint/tackle/kick/celebrate states.

import { TAU, len, clamp, clamp01 } from './math.js';

/** Animation state constants. */
export const IDLE = 'idle';
export const WALK = 'walk';
export const RUN = 'run';
export const SPRINT = 'sprint';
export const TACKLE = 'tackle';
export const KICK = 'kick';
export const CELEBRATE = 'celebrate';

/** 8-way cardinal directions for sprite selection. */
export const DIR_N = 0;
export const DIR_NE = 1;
export const DIR_E = 2;
export const DIR_SE = 3;
export const DIR_S = 4;
export const DIR_SW = 5;
export const DIR_W = 6;
export const DIR_NW = 7;

/**
 * Calculate 8-way facing direction from velocity or facing angle.
 * @param {number} vx - Velocity X (or cos of angle for idle)
 * @param {number} vy - Velocity Y (or sin of angle for idle)
 * @returns {number} DIR_N..DIR_NW (0..7)
 */
export function getFacingDir(vx, vy) {
  const angle = Math.atan2(vy, vx);
  // Map angle to 8 sectors: 0° = E, 45° = SE, 90° = S, etc.
  const octant = Math.round((angle / TAU) * 8) % 8;
  return (octant + 8) % 8;
}

/**
 * Determine animation state from player movement.
 * @param {number} speed - Current speed magnitude
 * @param {number} walkSpeed - Walk threshold
 * @param {number} runSpeed - Run threshold
 * @param {number} sprintSpeed - Sprint threshold
 * @param {boolean} isTackling - True if in tackle state
 * @param {boolean} isKicking - True if in kick state
 * @param {boolean} isCelebrating - True if celebrating
 * @returns {string} Animation state constant
 */
export function getAnimationState(speed, walkSpeed, runSpeed, sprintSpeed, isTackling, isKicking, isCelebrating) {
  if (isCelebrating) return CELEBRATE;
  if (isTackling) return TACKLE;
  if (isKicking) return KICK;
  if (speed < walkSpeed * 0.3) return IDLE;
  if (speed < runSpeed * 0.8) return WALK;
  if (speed < sprintSpeed * 0.9) return RUN;
  return SPRINT;
}

/**
 * Calculate procedural limb offsets for a player.
 * Returns positions for legs, arms, torso tilt, and head bob relative to player center.
 * 
 * @param {string} state - Animation state (IDLE, WALK, RUN, SPRINT, TACKLE, KICK, CELEBRATE)
 * @param {number} time - Game time in seconds (for cyclic animation)
 * @param {number} speed - Current player speed
 * @param {number} dir - Facing direction (DIR_N..DIR_NW)
 * @param {number} kickPhase - Kick animation phase 0..1 (0 = start, 1 = complete)
 * @param {number} tacklePhase - Tackle animation phase 0..1
 * @param {number} celebratePhase - Celebrate animation phase 0..1
 * @returns {Object} Limb offsets and angles
 */
export function calculateLimbOffsets(state, time, speed, dir, kickPhase = 0, tacklePhase = 0, celebratePhase = 0) {
  const result = {
    // Leg positions (left and right, relative to body center)
    leftLeg: { x: 0, y: 0, angle: 0 },
    rightLeg: { x: 0, y: 0, angle: 0 },
    
    // Arm positions
    leftArm: { x: 0, y: 0, angle: 0 },
    rightArm: { x: 0, y: 0, angle: 0 },
    
    // Body tilt and head bob
    torsoTilt: 0,  // Forward lean angle
    headBob: 0,    // Vertical head offset
    bodyRotation: 0, // Body rotation for tackles/kicks
  };

  // Animation frequency scales with speed
  const cycleFreq = clamp(speed * 0.012, 1.5, 4.5);
  const phase = (time * cycleFreq) % TAU;

  switch (state) {
    case IDLE:
      // Gentle breathing animation
      result.headBob = Math.sin(time * 1.8) * 0.4;
      result.leftArm.y = -6 + Math.sin(time * 1.8) * 0.3;
      result.rightArm.y = -6 + Math.sin(time * 1.8 + 0.5) * 0.3;
      result.leftArm.x = -4;
      result.rightArm.x = 4;
      result.leftLeg.y = 8;
      result.rightLeg.y = 8;
      result.leftLeg.x = -2.5;
      result.rightLeg.x = 2.5;
      break;

    case WALK:
      // Slower gait, less pronounced stride
      result.leftLeg.y = 8 + Math.sin(phase) * 3;
      result.rightLeg.y = 8 + Math.sin(phase + Math.PI) * 3;
      result.leftLeg.x = -2.5 + Math.sin(phase) * 1.2;
      result.rightLeg.x = 2.5 + Math.sin(phase + Math.PI) * 1.2;
      result.leftLeg.angle = Math.sin(phase) * 0.25;
      result.rightLeg.angle = Math.sin(phase + Math.PI) * 0.25;
      
      result.leftArm.y = -6 + Math.sin(phase + Math.PI) * 2.5;
      result.rightArm.y = -6 + Math.sin(phase) * 2.5;
      result.leftArm.x = -4 + Math.sin(phase + Math.PI) * 0.8;
      result.rightArm.x = 4 + Math.sin(phase) * 0.8;
      result.leftArm.angle = Math.sin(phase + Math.PI) * 0.3;
      result.rightArm.angle = Math.sin(phase) * 0.3;
      
      result.headBob = Math.abs(Math.sin(phase)) * 0.8;
      result.torsoTilt = Math.sin(phase * 2) * 0.03;
      break;

    case RUN:
      // Moderate running stride
      result.leftLeg.y = 8 + Math.sin(phase) * 5;
      result.rightLeg.y = 8 + Math.sin(phase + Math.PI) * 5;
      result.leftLeg.x = -2.5 + Math.sin(phase) * 2;
      result.rightLeg.x = 2.5 + Math.sin(phase + Math.PI) * 2;
      result.leftLeg.angle = Math.sin(phase) * 0.4;
      result.rightLeg.angle = Math.sin(phase + Math.PI) * 0.4;
      
      result.leftArm.y = -6 + Math.sin(phase + Math.PI) * 4;
      result.rightArm.y = -6 + Math.sin(phase) * 4;
      result.leftArm.x = -4 + Math.sin(phase + Math.PI) * 1.5;
      result.rightArm.x = 4 + Math.sin(phase) * 1.5;
      result.leftArm.angle = Math.sin(phase + Math.PI) * 0.5;
      result.rightArm.angle = Math.sin(phase) * 0.5;
      
      result.headBob = Math.abs(Math.sin(phase)) * 1.4;
      result.torsoTilt = 0.08 + Math.sin(phase * 2) * 0.05;
      break;

    case SPRINT:
      // Aggressive running form with exaggerated motion
      result.leftLeg.y = 8 + Math.sin(phase) * 7;
      result.rightLeg.y = 8 + Math.sin(phase + Math.PI) * 7;
      result.leftLeg.x = -2.5 + Math.sin(phase) * 3;
      result.rightLeg.x = 2.5 + Math.sin(phase + Math.PI) * 3;
      result.leftLeg.angle = Math.sin(phase) * 0.6;
      result.rightLeg.angle = Math.sin(phase + Math.PI) * 0.6;
      
      result.leftArm.y = -6 + Math.sin(phase + Math.PI) * 6;
      result.rightArm.y = -6 + Math.sin(phase) * 6;
      result.leftArm.x = -4 + Math.sin(phase + Math.PI) * 2;
      result.rightArm.x = 4 + Math.sin(phase) * 2;
      result.leftArm.angle = Math.sin(phase + Math.PI) * 0.7;
      result.rightArm.angle = Math.sin(phase) * 0.7;
      
      result.headBob = Math.abs(Math.sin(phase)) * 2;
      result.torsoTilt = 0.15 + Math.sin(phase * 2) * 0.08;
      break;

    case TACKLE:
      // Sliding tackle: body low, legs extended
      const slideT = clamp01(tacklePhase);
      const slideAngle = slideT * 0.4; // Rotation during slide
      
      result.bodyRotation = slideAngle;
      result.torsoTilt = 0.3 * slideT;
      
      // Legs extended forward
      result.leftLeg.x = -3 + slideT * 8;
      result.rightLeg.x = 2 + slideT * 6;
      result.leftLeg.y = 8 + slideT * 4;
      result.rightLeg.y = 8 + slideT * 6;
      result.leftLeg.angle = slideT * 0.5;
      result.rightLeg.angle = slideT * 0.3;
      
      // Arms out for balance
      result.leftArm.x = -6 - slideT * 4;
      result.rightArm.x = 6 + slideT * 4;
      result.leftArm.y = -4 + slideT * 2;
      result.rightArm.y = -4 + slideT * 2;
      result.leftArm.angle = -slideT * 0.6;
      result.rightArm.angle = slideT * 0.6;
      
      result.headBob = -slideT * 3;
      break;

    case KICK:
      // Kicking: plant leg stable, kicking leg extends
      const kickT = clamp01(kickPhase);
      const kickPower = Math.sin(kickT * Math.PI); // 0 -> 1 -> 0 smooth curve
      
      // Right leg kicks (can be mirrored based on dominant foot)
      result.leftLeg.x = -3;
      result.rightLeg.x = 3 + kickPower * 6;
      result.leftLeg.y = 8;
      result.rightLeg.y = 8 - kickPower * 4;
      result.leftLeg.angle = 0;
      result.rightLeg.angle = kickPower * 0.8;
      
      // Arms out for balance
      result.leftArm.x = -6 - kickPower * 2;
      result.rightArm.x = 6 + kickPower * 2;
      result.leftArm.y = -6 + kickPower * 2;
      result.rightArm.y = -6 - kickPower * 3;
      result.leftArm.angle = -kickPower * 0.4;
      result.rightArm.angle = kickPower * 0.5;
      
      result.torsoTilt = -kickPower * 0.1;
      result.headBob = -kickPower * 1;
      break;

    case CELEBRATE:
      // Jump celebration with arms raised
      const jumpT = clamp01(celebratePhase);
      const jumpHeight = Math.sin(jumpT * Math.PI * 2) * 8; // Bounce effect
      
      result.headBob = -jumpHeight;
      
      // Arms raised high
      result.leftArm.x = -5;
      result.rightArm.x = 5;
      result.leftArm.y = -12 - jumpHeight * 0.5;
      result.rightArm.y = -12 - jumpHeight * 0.5;
      result.leftArm.angle = -0.8;
      result.rightArm.angle = 0.8;
      
      // Legs together for jump
      result.leftLeg.x = -2;
      result.rightLeg.x = 2;
      result.leftLeg.y = 8 + jumpHeight * 0.3;
      result.rightLeg.y = 8 + jumpHeight * 0.3;
      result.leftLeg.angle = -0.1;
      result.rightLeg.angle = 0.1;
      
      result.torsoTilt = Math.sin(jumpT * TAU) * 0.05;
      break;
  }

  return result;
}

/**
 * Get animation cycle progress for smooth transitions.
 * @param {number} time - Current time in seconds
 * @param {number} frequency - Cycle frequency
 * @returns {number} Phase 0..1
 */
export function getAnimationCycle(time, frequency = 2) {
  return ((time * frequency) % 1);
}

/**
 * Calculate shadow properties based on ball height.
 * @param {number} z - Ball height
 * @param {number} maxZ - Maximum expected height
 * @returns {Object} { offsetX, offsetY, scale, alpha }
 */
export function calculateShadow(z, maxZ = 100) {
  const heightRatio = clamp01(z / maxZ);
  return {
    offsetX: heightRatio * 4,
    offsetY: heightRatio * 6,
    scale: 1 - heightRatio * 0.6,
    alpha: 0.3 - heightRatio * 0.15,
  };
}
