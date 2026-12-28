# Camera moves in three.js

44 shots (camera, lens, rig, time, transitions).

Run it: `python3 -m http.server` in this folder, then open http://localhost:8000. ES modules don't load from `file://`.

- `moves.js`: the 44 moves. Each `run(s, t)` sets one moment of the shot; `t` goes from 0 to 1. No delta time and no state, so you can scrub, reverse or sample it.
- `stage.js`: the town and coast sets, focus/blur/transition compositor, and on-set view.
- `app.js`, `index.html`: the page.

Use a camera or lens move in your own scene (`filmGauge = 36` makes the millimetres full-frame):

```js
import { MOVES } from './moves.js';
camera.filmGauge = 36;
const move = MOVES.find((m) => m.id === 'dolly-zoom');
renderer.setAnimationLoop((ms) => {
  move.run({ cam: camera }, (ms / 1000 / move.dur) % 1);
  renderer.render(scene, camera);
});
```

Moves that also use `hero`, `town`, `action` or `post` need those from your scene, or from `createStage()` in `stage.js`.
