// Keyboard and mouse input for OverSoccer.
//
// createInput(canvas) attaches listeners to window (keys) and the canvas (mouse), and exposes a
// polled snapshot through read() plus an edge queue through consume(). The simulation reads once
// per frame, so nothing here touches game state directly.
//
// Keys
// ----
// WASD and the arrow keys move. Shift sprints. Space tackles or kicks, whichever the controlled
// player can do. Esc and P pause. Q and E (or Tab) request a manual switch to the nearest teammate.
//
// Mouse
// -----
// The cursor is tracked relative to the canvas and scaled into the logical CANVAS space, so a
// resized canvas still reports points the renderer and the world agree on. Holding the button
// charges a kick; releasing it fires. The left button shoots, the right button passes.

import { CANVAS } from './config.js';

const KEY_LEFT = ['arrowleft', 'a'];
const KEY_RIGHT = ['arrowright', 'd'];
const KEY_UP = ['arrowup', 'w'];
const KEY_DOWN = ['arrowdown', 's'];
const KEY_SPRINT = ['shift'];
const KEY_ACTION = [' ', 'space'];
const KEY_PAUSE = ['escape', 'p'];
const KEY_SWITCH = ['q', 'e', 'tab'];

function axis(down, negative, positive) {
  const neg = negative.some((key) => down.has(key));
  const pos = positive.some((key) => down.has(key));
  if (neg === pos) return 0;
  return pos ? 1 : -1;
}

export function createInput(canvas) {
  const down = new Set();
  const edges = [];
  const pointer = { x: CANVAS.width / 2, y: CANVAS.height / 2, inside: false };
  const mouse = { down: false, button: 0, pressedAt: 0 };

  function remember(event, pressed) {
    const key = event.key.toLowerCase();
    if (pressed) {
      if (!down.has(key)) edges.push({ type: 'down', key });
      down.add(key);
    } else {
      if (down.has(key)) edges.push({ type: 'up', key });
      down.delete(key);
    }
  }

  function onKeyDown(event) {
    remember(event, true);
    const key = event.key.toLowerCase();
    if (KEY_ACTION.includes(key) || KEY_PAUSE.includes(key) || KEY_SWITCH.includes(key)) {
      event.preventDefault();
    }
  }

  function onKeyUp(event) {
    remember(event, false);
  }

  function onBlur() {
    down.clear();
    mouse.down = false;
  }

  function toCanvas(event) {
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width > 0 ? CANVAS.width / rect.width : 1;
    const sy = rect.height > 0 ? CANVAS.height / rect.height : 1;
    pointer.x = (event.clientX - rect.left) * sx;
    pointer.y = (event.clientY - rect.top) * sy;
  }

  function onMouseMove(event) {
    pointer.inside = true;
    toCanvas(event);
  }

  function onMouseLeave() {
    pointer.inside = false;
  }

  function onMouseDown(event) {
    toCanvas(event);
    mouse.down = true;
    mouse.button = event.button;
    mouse.pressedAt = performance.now();
    edges.push({ type: 'mouse', phase: 'down', button: event.button });
  }

  function onMouseUp(event) {
    toCanvas(event);
    const held = Math.max(0, (performance.now() - mouse.pressedAt) / 1000);
    mouse.down = false;
    edges.push({ type: 'mouse', phase: 'up', button: event.button, held });
  }

  function onContextMenu(event) {
    event.preventDefault();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mouseleave', onMouseLeave);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('contextmenu', onContextMenu);

  function read() {
    return {
      moveX: axis(down, KEY_LEFT, KEY_RIGHT),
      moveY: axis(down, KEY_UP, KEY_DOWN),
      sprint: KEY_SPRINT.some((key) => down.has(key)),
      action: KEY_ACTION.some((key) => down.has(key)),
      pointer: { x: pointer.x, y: pointer.y, inside: pointer.inside },
      mouseDown: mouse.down,
      mouseButton: mouse.button,
      // Drain the edge queue here so the one caller that reads per frame also gets the
      // presses/releases that happened since the last frame. Without this the world and the
      // menu loop both read an `edges` field that never existed.
      edges: consume(),
    };
  }

  /** Drain the edge queue: key presses/releases and mouse down/up since the last call. */
  function consume() {
    return edges.splice(0, edges.length);
  }

  function dispose() {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    canvas.removeEventListener('mousemove', onMouseMove);
    canvas.removeEventListener('mouseleave', onMouseLeave);
    canvas.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mouseup', onMouseUp);
    canvas.removeEventListener('contextmenu', onContextMenu);
  }

  return { read, consume, dispose };
}
