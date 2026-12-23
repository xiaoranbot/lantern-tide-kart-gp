// input.js — keyboard + mouse state. Arrows/WASD drive, Shift/Space drift,
// E/Ctrl/click uses the item, Enter confirms, Esc pauses, M mutes.

export function createInput() {
  const input = {
    keys: Object.create(null),
    pressed: Object.create(null),
    axis: { left: false, right: false, up: false, down: false, drift: false, item: false },
    mouse: { x: 0, y: 0, down: false, clicked: false },

    attach: function (canvas) {
      window.addEventListener('keydown', function (e) {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) e.preventDefault();
        if (!input.keys[e.code]) input.pressed[e.code] = true;
        input.keys[e.code] = true;
      });
      window.addEventListener('keyup', function (e) {
        input.keys[e.code] = false;
      });
      window.addEventListener('blur', function () {
        input.keys = Object.create(null);
      });
      canvas.addEventListener('mousemove', function (e) {
        const r = canvas.getBoundingClientRect();
        input.mouse.x = e.clientX - r.left;
        input.mouse.y = e.clientY - r.top;
      });
      canvas.addEventListener('mousedown', function (e) {
        input.mouse.down = true;
        input.mouse.clicked = true;
        e.preventDefault();
      });
      window.addEventListener('mouseup', function () {
        input.mouse.down = false;
      });
      canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    },

    updateAxes: function () {
      const k = input.keys;
      input.axis.left = !!(k.ArrowLeft || k.KeyA);
      input.axis.right = !!(k.ArrowRight || k.KeyD);
      input.axis.up = !!(k.ArrowUp || k.KeyW);
      input.axis.down = !!(k.ArrowDown || k.KeyS);
      input.axis.drift = !!(k.ShiftLeft || k.ShiftRight || k.Space);
      input.axis.item = !!(k.KeyE || k.ControlLeft || k.ControlRight);
    },

    wasPressed: function (code) { return !!input.pressed[code]; },

    endFrame: function () {
      input.pressed = Object.create(null);
      input.mouse.clicked = false;
    },
  };
  return input;
}
