// The 44 camera moves. Each run(s, t) is a pure function of t (0..1):
// it sets the world for that moment, and the stage resets it before every call.
import * as THREE from 'three';

export const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smootherstep(x) {
  return x * x * x * (x * (x * 6 - 15) + 10);
}

// Eased 0..1 over the shot, with a short hold at each end.
export function ease(t) {
  return smootherstep(clamp01((t - 0.08) / 0.8));
}

// 0 to 1 and back to 0: rises over .08-.42, holds, falls over .58-.92.
export function pingpong(t) {
  return smootherstep(clamp01((t - 0.08) / 0.34)) - smootherstep(clamp01((t - 0.58) / 0.34));
}

// Smoothstep from a to b: 0 before a, 1 after b.
export function span(t, a, b) {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}

// Three sines at unrelated rates, scaled into -1..1. Different seeds give different shakes.
function wobble(t, seed) {
  const p = seed * 2.1;
  return (Math.sin(TAU * 1.3 * t + p) + Math.sin(TAU * 2.9 * t + 1.7 + p) + Math.sin(TAU * 4.7 * t + 3.1 + p)) / 3;
}

// Hour (0..24) as HH:MM for the readouts.
function clock(h) {
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// Gimbal path: a slow curve in front of the hero, built once.
const GIMBAL = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-4, 1.6, 10),
  new THREE.Vector3(-1.8, 1.3, 6),
  new THREE.Vector3(2.4, 1.5, 3.6),
  new THREE.Vector3(3.4, 1.8, -1.5),
]);

// FPV route: dives over the hills, down the street and round the corner, built once.
const FPV = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 22, 62),
  new THREE.Vector3(0, 5, 42),
  new THREE.Vector3(2, 1.6, 22),
  new THREE.Vector3(-2, 1.1, 7),
  new THREE.Vector3(-1.6, 1.4, -4),
  new THREE.Vector3(2, 2.4, -20),
  new THREE.Vector3(10, 3.6, -27),
  new THREE.Vector3(26, 7, -28),
  new THREE.Vector3(44, 13, -28),
]);

// Bank angle for the FPV turn: heading change between two nearby path points, clamped.
function fpvBank(u) {
  const heading = (v) => Math.atan2(v.x, v.z);
  const a = heading(FPV.getTangentAt(u));
  const b = heading(FPV.getTangentAt(Math.min(1, u + 0.05)));
  const turn = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return Math.max(-0.5, Math.min(0.5, 2 * turn));
}

// Jump cut takes: hero start x, facing, and the hour of day for each take.
const TAKES = [
  { x: -1.5, turn: 0.5, hour: 9 },
  { x: 0.3, turn: -0.4, hour: 14 },
  { x: 1.5, turn: 0.1, hour: 20 },
];

function takeAt(t) {
  return TAKES[Math.min(2, Math.floor(t * 3))];
}

// Everything a run() may call. The page adds the ones a move needs to the code it shows.
export const HELPERS = { clamp01, lerp, smootherstep, ease, pingpong, span, wobble, fpvBank, takeAt };
export const CONSTANTS = { DEG, TAU, GIMBAL, FPV, TAKES };

export const FAMILIES = [
  { id: 'camera', name: 'Camera moves' },
  { id: 'lens', name: 'Lens and focus' },
  { id: 'rig', name: 'Rigs and angles' },
  { id: 'time', name: 'Speed and time' },
  { id: 'cut', name: 'Transitions' },
];

export const MOVES = [
  // Camera moves
  {
    id: 'pan', n: 1, name: 'Pan', aka: '', family: 'camera',
    text: 'The camera stays in one place and turns on its vertical axis, so the scene slides across the frame.',
    use: 'Survey a space from one spot.',
    prompt: 'Slow pan left to right across a sunlit town square, five seconds, calm and wistful.',
    dur: 5, view: 'top',
    tag: (t) => `${Math.round(lerp(0.6, -0.6, ease(t)) / DEG)}°`,
    run({ cam }, t) {
      cam.position.set(0, 1.6, 7);
      cam.rotation.set(0, lerp(0.6, -0.6, ease(t)), 0); // replaces the reset lookAt
    },
  },
  {
    id: 'tilt', n: 2, name: 'Tilt', aka: '', family: 'camera',
    text: 'The camera pivots up or down on its horizontal axis, so the view climbs a tall subject or drops to the ground.',
    use: 'Show height or the scale of something tall.',
    prompt: 'Camera tilts slowly up a red-coated figure to the sky, five seconds, quiet and hopeful.',
    dur: 5, view: 'side',
    tag: (t) => `${Math.round(lerp(-0.35, 0.5, ease(t)) / DEG)}°`,
    run({ cam }, t) {
      cam.position.set(0, 1.5, 5.5);
      cam.rotation.set(lerp(-0.35, 0.5, ease(t)), 0, 0);
    },
  },
  {
    id: 'roll', n: 3, name: 'Roll', aka: 'Barrel roll', family: 'camera',
    text: 'The camera turns around its lens axis, so the horizon spins through a full circle while the subject stays framed.',
    use: 'Add energy or a sense of disorientation.',
    prompt: 'Barrel roll around a runner in a sunny street, five seconds, playful and fast.',
    dur: 5, view: 'iso',
    tag: (t) => `${Math.round(360 * ease(t))}°`,
    run({ cam }, t) {
      cam.position.set(0, 1.6, 7);
      cam.lookAt(0, 1.2, 0);
      cam.rotateZ(TAU * ease(t)); // roll after the lookAt
    },
  },
  {
    id: 'dolly-in', n: 4, name: 'Dolly in', aka: 'Push in', family: 'camera',
    text: 'The whole camera travels toward the subject. Near things grow faster than far ones, so you feel the depth change, which a zoom cannot do.',
    use: 'Build attention or intimacy on a face or object.',
    prompt: 'Slow push in toward a woman at a cafe window, five seconds, tender and tense.',
    dur: 5, view: 'top',
    tag: (t) => `${lerp(9, 2.6, ease(t)).toFixed(1)} m`,
    run({ cam }, t) {
      cam.position.set(0, 1.6, lerp(9, 2.6, ease(t)));
      cam.lookAt(0, 1.45, 0);
    },
  },
  {
    id: 'dolly-out', n: 5, name: 'Dolly out', aka: 'Pull out', family: 'camera',
    text: 'The camera backs away from the subject, widening the scene and showing what surrounds it.',
    use: 'End a close moment or show someone alone in a place.',
    prompt: 'Pull out slowly from a lone figure on a pier, five seconds, lonely and quiet.',
    dur: 5, view: 'top',
    tag: (t) => `${lerp(2.6, 12, ease(t)).toFixed(1)} m`,
    run({ cam }, t) {
      cam.position.set(0, 1.6, lerp(2.6, 12, ease(t)));
      cam.lookAt(0, 1.45, 0);
    },
  },
  {
    id: 'truck', n: 6, name: 'Truck', aka: 'Crab', family: 'camera',
    text: 'The camera slides sideways past a row of planters in the foreground, so near objects pass faster than the far scene.',
    use: 'Reveal a line of objects or a long layout.',
    prompt: 'Truck sideways past potted plants with a runner in the distance, five seconds, bright and easy.',
    dur: 5, view: 'top',
    tag: (t) => `${lerp(-5, 5, ease(t)).toFixed(1)} m`,
    run({ cam, town }, t) {
      town.foreground.visible = true;
      cam.position.set(lerp(-5, 5, ease(t)), 1.6, 6.4);
      cam.rotation.set(0, 0, 0);
    },
  },
  {
    id: 'pedestal', n: 7, name: 'Pedestal', aka: 'Ped up, ped down', family: 'camera',
    text: 'The camera rises or drops straight up without tilting, so the framing stays level while the height changes.',
    use: 'Change height without changing the angle.',
    prompt: 'Pedestal up behind a low hedge to reveal the town rooftops, five seconds, calm and open.',
    dur: 5, view: 'side',
    tag: (t) => `${lerp(0.5, 2.4, ease(t)).toFixed(1)} m`,
    run({ cam, town }, t) {
      town.hedge.visible = true;
      cam.position.set(0, lerp(0.5, 2.4, ease(t)), 6.4);
      cam.rotation.set(0, 0, 0);
    },
  },
  {
    id: 'crane-up', n: 8, name: 'Crane up', aka: 'Boom up, jib up', family: 'camera',
    text: 'The camera rises on a crane while it moves back, keeping its aim on the subject as the setting opens up below.',
    use: 'Lift away from a character to show the setting.',
    prompt: 'Crane up and back from a figure standing in the street, six seconds, slow and epic.',
    dur: 6, view: 'side',
    tag: (t) => `${lerp(1.4, 10, ease(t)).toFixed(1)} m`,
    run({ cam }, t) {
      const e = ease(t);
      cam.position.set(0, lerp(1.4, 10, e), lerp(6, 11, e));
      cam.lookAt(0, 1.1, 0); // keep the hero in the middle
    },
  },
  {
    id: 'crane-down', n: 9, name: 'Crane down', aka: '', family: 'camera',
    text: 'The reverse of a crane up: the camera drops and moves in while it keeps its aim on the subject.',
    use: 'Bring the viewer back down to eye level with a character.',
    prompt: 'Crane down toward a figure in an empty plaza, six seconds, gentle and reflective.',
    dur: 6, view: 'side',
    tag: (t) => `${lerp(10, 1.4, ease(t)).toFixed(1)} m`,
    run({ cam }, t) {
      const e = ease(t);
      cam.position.set(0, lerp(10, 1.4, e), lerp(11, 5, e));
      cam.lookAt(0, 1.1, 0);
    },
  },
  {
    id: 'arc', n: 10, name: 'Arc', aka: 'Half orbit', family: 'camera',
    text: 'The camera swings in a half circle around the subject at a fixed distance, so the background changes as the view turns.',
    use: 'Show a subject from the other side and reveal depth.',
    prompt: 'Half orbit around a standing figure in a town street, six seconds, steady and cinematic.',
    dur: 6, view: 'top',
    tag: (t) => `${Math.round(lerp(-90, 90, ease(t)))}°`,
    run({ cam }, t) {
      const a = lerp(-90, 90, ease(t)) * DEG; // angle around the hero
      cam.position.set(5 * Math.sin(a), 1.6, 5 * Math.cos(a));
      cam.lookAt(0, 1.2, 0);
    },
  },
  {
    id: 'orbit-360', n: 11, name: 'Orbit 360', aka: 'Full orbit', family: 'camera',
    text: 'The camera circles the subject all the way round at a steady pace, always aimed at the centre.',
    use: 'Show every side of a character or object.',
    prompt: 'Full orbit around a red-coated figure in a park, eight seconds, calm and immersive.',
    dur: 8, view: 'top',
    tag: (t) => `${Math.round(360 * t)}°`,
    run({ cam }, t) {
      const a = TAU * t; // steady circle, no easing
      cam.position.set(5 * Math.sin(a), 1.6, 5 * Math.cos(a));
      cam.lookAt(0, 1.2, 0);
    },
  },
  {
    id: 'tracking', n: 12, name: 'Tracking', aka: 'Follow shot', family: 'camera',
    text: 'The camera moves alongside the subject at the same speed, so the subject holds its place in the frame while the world passes.',
    use: 'Follow a walking character through a space.',
    prompt: 'Tracking shot beside a walking figure on a sunny street, six seconds, warm and purposeful.',
    dur: 6, view: 'top',
    tag: (t) => `${lerp(-6, 6, t).toFixed(1)} m`,
    run({ cam, hero, town, action }, t) {
      town.foreground.visible = true;
      hero.position.x = lerp(-6, 6, t);
      hero.rotation.y = Math.PI / 2; // face +x
      action('walk', t * 6);
      cam.position.set(hero.position.x, 1.5, 5.8); // rides level with the hero
      cam.rotation.set(0, 0, 0);
    },
  },
  {
    id: 'leading', n: 13, name: 'Leading', aka: 'Lead shot', family: 'camera',
    text: 'The camera moves ahead of the subject and faces back toward it, so the viewer watches the subject come closer.',
    use: 'Show a character\'s face as they walk toward us.',
    prompt: 'Lead shot of a walking figure approaching the camera, six seconds, determined and warm.',
    dur: 6, view: 'top',
    tag: (t) => `${lerp(-14, 0, t).toFixed(1)} m`,
    run({ cam, hero, action }, t) {
      hero.position.z = lerp(-14, 0, t);
      action('walk', t * 6);
      // Camera stays 3.6 m ahead of the hero and aims back at the chest
      cam.position.set(0, 1.6, hero.position.z + 3.6);
      cam.lookAt(0, 1.2, hero.position.z);
    },
  },

  // Lens and focus
  {
    id: 'zoom-in', n: 14, name: 'Zoom in', aka: '', family: 'lens',
    text: 'The lens lengthens over the shot, so the frame narrows onto the subject while the camera stays where it is.',
    use: 'Draw attention to a detail without moving the camera.',
    prompt: 'Slow zoom in on a town clock tower in afternoon light, five seconds, quiet and focused.',
    dur: 5, view: 'top',
    tag: (t) => `${Math.round(lerp(24, 70, ease(t)))}mm`,
    run({ cam }, t) {
      cam.position.set(0, 1.6, 7);
      cam.lookAt(0, 1.2, 0);
      cam.setFocalLength(lerp(24, 70, ease(t)));
    },
  },
  {
    id: 'zoom-out', n: 15, name: 'Zoom out', aka: '', family: 'lens',
    text: 'The lens shortens over the shot, widening the frame to show more of the scene from the same spot.',
    use: 'Reveal the context around a subject.',
    prompt: 'Slow zoom out from a cafe sign to the full street, five seconds, bright and easy.',
    dur: 5, view: 'top',
    tag: (t) => `${Math.round(lerp(70, 24, ease(t)))}mm`,
    run({ cam }, t) {
      cam.position.set(0, 1.6, 7);
      cam.lookAt(0, 1.2, 0);
      cam.setFocalLength(lerp(70, 24, ease(t)));
    },
  },
  {
    id: 'crash-zoom', n: 16, name: 'Crash zoom', aka: 'Snap zoom', family: 'lens',
    text: 'A very fast zoom that lands on the face in a fraction of a second, so the frame snaps tight.',
    use: 'Jolt the viewer or mark a sudden reaction.',
    prompt: 'Snap zoom onto a startled woman\'s face in a crowded market, four seconds, sharp and tense.',
    dur: 4, view: 'top',
    tag: (t) => `${Math.round(lerp(24, 200, span(t, 0.42, 0.49)))}mm`,
    run({ cam }, t) {
      const k = span(t, 0.42, 0.49); // the snap takes about 0.3 s
      cam.position.set(0, 1.6, 7);
      cam.lookAt(0, lerp(1.2, 1.62, k), 0); // aim moves up to the face
      cam.setFocalLength(lerp(24, 200, k));
    },
  },
  {
    id: 'dolly-zoom', n: 17, name: 'Dolly zoom', aka: 'Zolly, contra-zoom', family: 'lens',
    text: 'The camera moves toward or away from the subject while the lens changes to keep the subject the same size. The background stretches or shrinks as a result.',
    use: 'Show unease or a sudden shift in how the scene feels.',
    prompt: 'Dolly zoom on a figure at the end of a corridor, seven seconds, uneasy and disorienting.',
    dur: 7, view: 'top',
    tag: (t) => `${Math.round((24 * lerp(2, 7.1, pingpong(t))) / 2)}mm`,
    run({ cam }, t) {
      const d = lerp(2, 7.1, pingpong(t)); // camera distance
      const mm = (24 * d) / 2; // lens grows with distance so the subject keeps its size
      cam.position.set(0, 1.3, d);
      cam.lookAt(0, 1.3, 0);
      cam.setFocalLength(mm);
    },
  },
  {
    id: 'rack-focus', n: 18, name: 'Rack focus', aka: 'Focus pull', family: 'lens',
    text: 'Focus moves from a near subject to a far one, with a wide aperture so the rest of the frame blurs.',
    use: 'Shift attention between two people in one frame.',
    prompt: 'Rack focus from a friend in the foreground to a figure in the background, six seconds, intimate and soft.',
    dur: 6, view: 'top',
    tag: (t) => `Focus ${lerp(1.9, 7.2, pingpong(t)).toFixed(1)}m`,
    run({ cam, hero, friend, post }, t) {
      friend.visible = true;
      friend.position.set(-0.6, 0, 4.3);
      friend.rotation.set(0, 0, 0); // faces the camera
      hero.position.set(0.75, 0, -1);
      cam.position.set(0, 1.55, 6.2);
      cam.rotation.set(0, 0, 0);
      cam.setFocalLength(50);
      post.aperture = 1;
      const near = 6.2 - 4.3; // friend depth, 1.9 m
      const far = 6.2 + 1; // hero depth, 7.2 m
      post.focus = lerp(near, far, pingpong(t));
    },
  },

  // Rigs and angles
  {
    id: 'static', n: 19, name: 'Static', aka: 'Locked off', family: 'rig',
    text: 'The camera does not move at all. The subject walks through the frame while the viewer holds still.',
    use: 'Let the action carry the shot.',
    prompt: 'Locked-off wide shot of a figure walking left to right across a town street, six seconds, neutral and steady.',
    dur: 6, view: 'top',
    tag: (t) => `${lerp(-5, 5, t).toFixed(1)} m`,
    run({ hero, action }, t) {
      // The camera is left alone, so the reset frame holds
      hero.position.x = lerp(-5, 5, t);
      hero.rotation.y = Math.PI / 2;
      action('walk', t * 6);
    },
  },
  {
    id: 'handheld', n: 20, name: 'Handheld', aka: '', family: 'rig',
    text: 'The camera drifts and jitters the way a hand-held rig does, with small, irregular moves in position and angle.',
    use: 'Add rawness or a documentary feel.',
    prompt: 'Handheld shot following a nervous figure through a crowded market, six seconds, raw and urgent.',
    dur: 6, view: 'iso',
    tag: (t) => `${(0.05 * wobble(t, 0) * 100).toFixed(1)} cm`,
    run({ cam }, t) {
      cam.position.set(0.05 * wobble(t, 0), 1.6 + 0.05 * wobble(t, 1), lerp(5.2, 4.6, t));
      cam.lookAt(0, 1.2, 0);
      cam.rotateX(0.02 * wobble(t, 2)); // pitch
      cam.rotateY(0.02 * wobble(t, 3)); // yaw
      cam.rotateZ(0.02 * wobble(t, 4)); // roll
    },
  },
  {
    id: 'gimbal', n: 21, name: 'Gimbal', aka: 'Stabilised float', family: 'rig',
    text: 'The camera glides along a smooth curve with no shake, keeping its aim on the subject.',
    use: 'Float past a subject with a weightless feel.',
    prompt: 'Gimbal float along a curved path toward a standing figure, eight seconds, dreamy and smooth.',
    dur: 8, view: 'iso',
    tag: (t) => `${Math.round(ease(t) * 100)}%`,
    run({ cam }, t) {
      cam.position.copy(GIMBAL.getPointAt(ease(t))); // constant-speed walk along the curve
      cam.lookAt(0, 1.2, 0);
    },
  },
  {
    id: 'dutch', n: 22, name: 'Dutch', aka: 'Canted angle', family: 'rig',
    text: 'The camera is tilted sideways, so the horizon leans and the scene looks off balance. The tilt swings back and forth.',
    use: 'Suggest tension, danger or a character who is unsteady.',
    prompt: 'Dutch angle slowly tilting on a worried figure in a dim alley, five seconds, tense and unsettled.',
    dur: 5, view: 'iso',
    tag: (t) => `${Math.round(15 * pingpong(t))}°`,
    run({ cam }, t) {
      cam.position.set(0, 1.6, 4.6);
      cam.lookAt(0, 1.2, 0);
      cam.rotateZ(15 * DEG * pingpong(t)); // roll after the lookAt
    },
  },
  {
    id: 'pov', n: 23, name: 'POV', aka: 'First person', family: 'rig',
    text: 'The camera takes the place of a character\'s eyes. Hands show at the bottom of the frame, and the view bobs a little with each step.',
    use: 'Put the viewer inside a character\'s view.',
    prompt: 'First-person walk toward a friend waving in a sunny town square, six seconds, open and warm.',
    dur: 6, view: 'iso',
    tag: (t) => `${(lerp(9, 0.6, ease(t)) + 2).toFixed(1)} m`,
    run({ cam, hero, friend, town }, t) {
      const e = ease(t);
      hero.visible = false;
      town.hands.visible = true; // hands hang from the camera
      friend.visible = true;
      friend.position.set(0, 0, -2);
      friend.rotation.set(0, 0, 0);
      friend.wave(t * 4);
      // Two small bumps per stride, plus a slight sway
      const steps = t * 8;
      cam.position.set(
        0.02 * Math.sin(TAU * steps / 2),
        1.65 + 0.03 * Math.abs(Math.sin(Math.PI * steps)),
        lerp(9, 0.6, e),
      );
      cam.lookAt(0, 1.1, -2);
    },
  },
  {
    id: 'overhead', n: 24, name: 'Overhead', aka: 'Top-down, bird\'s-eye', family: 'rig',
    text: 'The camera looks straight down from above, so the figure moves across the scene like a map.',
    use: 'Show layout or movement from above.',
    prompt: 'Overhead bird\'s-eye shot of a figure walking across a town grid, six seconds, clean and graphic.',
    dur: 6, view: 'side',
    tag: (t) => `${lerp(-5, 5, t).toFixed(1)} m`,
    run({ cam, hero, action }, t) {
      action('city', t * 6);
      action('walk', t * 6);
      hero.position.x = lerp(-5, 5, t);
      hero.rotation.y = Math.PI / 2;
      cam.up.set(0, 0, -1); // set before lookAt, so the far side of the town is at the top
      cam.position.set(0, 13, 0);
      cam.lookAt(0, 0, 0);
    },
  },
  {
    id: 'aerial', n: 25, name: 'Aerial', aka: 'Drone shot', family: 'rig',
    text: 'The camera flies forward high above the town, tilted slightly down so the horizon stays near the top of the frame.',
    use: 'Establish a place and its scale.',
    prompt: 'Drone shot flying over a town with traffic moving below, eight seconds, golden and expansive.',
    dur: 8, view: 'side',
    tag: (t) => `${Math.round(lerp(90, 10, ease(t)))} m`,
    run({ cam, action }, t) {
      action('city', t * 8);
      cam.position.set(0, 42, lerp(90, 10, ease(t)));
      cam.rotation.set(-0.22, 0, 0); // slight tilt down, horizon stays high
    },
  },
  {
    id: 'fpv', n: 26, name: 'FPV', aka: '', family: 'rig',
    text: 'The camera flies a winding route through the scene and leans into each turn, like a drone pilot.',
    use: 'Show fast travel through a space.',
    prompt: 'FPV drone dive through hills and streets at golden hour, seven seconds, fast and exhilarating.',
    dur: 7, view: 'iso',
    tag: (t) => `bank ${Math.round(fpvBank(t) / DEG)}°`,
    run({ cam }, t) {
      cam.setFocalLength(20);
      cam.position.copy(FPV.getPointAt(t));
      cam.lookAt(FPV.getPointAt(Math.min(1, t + 0.03))); // look a little ahead
      cam.rotateZ(fpvBank(t)); // bank into the turn
    },
  },

  // Speed and time
  {
    id: 'slow-motion', n: 27, name: 'Slow motion', aka: '', family: 'time',
    text: 'The action plays at a fraction of normal speed, so each movement stretches out and the arc of a jump is easy to read.',
    use: 'Stress a moment of power or grace.',
    prompt: 'Slow motion of a figure leaping over a puddle, eight seconds, graceful and dramatic.',
    dur: 8, view: 'side',
    tag: () => '0.25x',
    run({ cam, action }, t) {
      cam.position.set(0, 1.4, 7.5);
      cam.lookAt(0, 1.65, 0); // headroom for the leap
      action('jump', 0.6 + t * 2); // two seconds of jump over eight
    },
  },
  {
    id: 'speed-ramp', n: 28, name: 'Speed ramp', aka: '', family: 'time',
    text: 'Playback speed changes inside one shot: fast at the start, slow in the middle and fast again at the end.',
    use: 'Mark the peak of a moment without cutting.',
    prompt: 'Speed ramp on a figure leaping a puddle, 2x then 0.2x then 2x, four seconds, kinetic.',
    dur: 4.2, view: 'side',
    tag: (t) => (t < 1 / 7 || t >= 6 / 7 ? '2x' : '0.2x'),
    run({ cam, action }, t) {
      cam.position.set(0, 1.4, 7.5);
      cam.lookAt(0, 1.65, 0); // headroom for the leap
      // Three segments: 0 to 1.2 s, then 1.2 to 1.8 s (slow), then 1.8 to 3 s
      let sec;
      if (t < 1 / 7) sec = 8.4 * t;
      else if (t < 6 / 7) sec = 1.2 + 0.84 * (t - 1 / 7);
      else sec = 1.8 + 8.4 * (t - 6 / 7);
      action('jump', sec);
    },
  },
  {
    id: 'time-lapse', n: 29, name: 'Time-lapse', aka: '', family: 'time',
    text: 'Hours of change are squeezed into a few seconds. The sun crosses the sky, traffic fills the streets and the lights come on.',
    use: 'Show time passing through a place.',
    prompt: 'Time-lapse of a town from dawn to late night, seven seconds, fluid and calm.',
    dur: 7, view: 'side',
    tag: (t) => clock(lerp(5, 21.5, t)),
    run({ cam, town, action }, t) {
      town.setHour(lerp(5, 21.5, t));
      action('city', t * 60);
      cam.setFocalLength(24);
      cam.position.set(0, 3, 13);
      cam.lookAt(0, 5, 0);
    },
  },
  {
    id: 'hyperlapse', n: 30, name: 'Hyperlapse', aka: '', family: 'time',
    text: 'A moving time-lapse. The camera travels forward in short steps while time passes, with a small jitter from step to step.',
    use: 'Show a long journey or a day passing while moving.',
    prompt: 'Hyperlapse driving toward a town from far away as the day turns to dusk, seven seconds, steady and rhythmic.',
    dur: 7, view: 'side',
    tag: (t) => clock(lerp(12, 19, Math.floor(t * 40) / 40)),
    run({ cam, town, action }, t) {
      // 40 still frames: the step index picks the position and the hour
      const step = Math.floor(t * 40);
      const k = step / 40;
      town.setHour(lerp(12, 19, k));
      action('city', k * 7);
      // Fixed sideways jitter per frame, the same on every run
      cam.position.set(0.06 * Math.sin(step * 2.7), 3, lerp(48, 7, k));
      cam.lookAt(0, 2, 0);
    },
  },
  {
    id: 'freeze-frame', n: 31, name: 'Freeze frame', aka: '', family: 'time',
    text: 'The action plays, freezes for a beat, then plays on. The freeze holds one moment long enough to read it.',
    use: 'Hold a moment for emphasis.',
    prompt: 'Freeze frame on a figure mid-leap for a beat, then play on, five seconds, dramatic and sharp.',
    dur: 5, view: 'side',
    tag: (t) => (t >= 0.4 && t < 0.72 ? 'Frozen' : 'Play'),
    run({ cam, action }, t) {
      cam.position.set(0, 1.4, 7.5);
      cam.lookAt(0, 1.65, 0); // headroom for the leap
      let sec;
      if (t < 0.4) sec = lerp(0.5, 1.5, t / 0.4); // play in
      else if (t < 0.72) sec = 1.5; // freeze
      else sec = lerp(1.5, 2.6, (t - 0.72) / 0.28); // play on
      action('jump', sec);
    },
  },
  {
    id: 'time-slice', n: 32, name: 'Time-slice', aka: 'Frozen-moment orbit', family: 'time',
    text: 'The action stops at one moment while the camera circles it, so the frozen body can be seen from many sides.',
    use: 'Show a split second from every angle.',
    prompt: 'Frozen-moment orbit around a figure at the top of a jump, seven seconds, suspended and striking.',
    dur: 7, view: 'top',
    tag: (t) => `${Math.round(lerp(-120, 120, ease(t)))}°`,
    run({ cam, action }, t) {
      action('jump', 1.5); // frozen at the top of the leap
      const a = lerp(-120, 120, ease(t)) * DEG;
      cam.position.set(6 * Math.sin(a), 2, 6 * Math.cos(a));
      cam.lookAt(0, 2, 0);
    },
  },
  {
    id: 'reverse', n: 33, name: 'Reverse', aka: '', family: 'time',
    text: 'The action plays backwards, so the scene rewinds and the pieces return to where they started.',
    use: 'Undo a moment, or add a surprise.',
    prompt: 'Reverse of crates toppling and stacking back into a tower, five seconds, eerie and playful.',
    dur: 5, view: 'side',
    tag: (t) => `${(2.4 * (1 - t)).toFixed(1)} s`,
    run({ action }, t) {
      action('spill', (1 - t) * 2.4); // the spill played from its end
    },
  },

  // Transitions (A is the town, B is the coast; both cameras keep the default frame)
  {
    id: 'cut', n: 34, name: 'Cut', aka: '', family: 'cut',
    text: 'A straight change from one shot to the next with no transition. The picture jumps at the moment the cut lands.',
    use: 'The default way to join two shots.',
    prompt: 'Hard cut from a town street to a night shore, four seconds, abrupt and clear.',
    dur: 4, view: 'iso',
    tag: (t) => (t < 0.5 ? 'Shot A' : 'Shot B'),
    run({ post }, t) {
      post.mix = t < 0.5 ? 0 : 1;
    },
  },
  {
    id: 'jump-cut', n: 35, name: 'Jump cut', aka: '', family: 'cut',
    text: 'Three takes of the same action are joined with hard cuts. The subject shifts position and the time of day changes between takes.',
    use: 'Compress time or show several attempts.',
    prompt: 'Jump cut through three takes of a figure at a market stall as the light changes, five seconds, playful and quick.',
    dur: 5, view: 'iso',
    tag: (t) => clock(takeAt(t).hour),
    run({ hero, town }, t) {
      const take = takeAt(t);
      hero.position.x = take.x;
      hero.rotation.y = take.turn;
      town.setHour(take.hour);
    },
  },
  {
    id: 'match-cut', n: 36, name: 'Match cut', aka: '', family: 'cut',
    text: 'A cut between two shots that share a matching shape and screen position, so one object seems to turn into another.',
    use: 'Link two scenes through a visual echo.',
    prompt: 'Match cut from a rising ball to a rising moon of the same size, five seconds, dreamy and clean.',
    dur: 5, view: 'side',
    tag: (t) => `${lerp(1.5, 2.6, t).toFixed(1)} m`,
    run({ cam, camB, hero, heroB, town, coast, post }, t) {
      const y = lerp(1.5, 2.6, t); // ball height
      hero.visible = false;
      heroB.visible = false;
      town.ball.visible = true;
      town.ball.position.set(0, y, 0);
      cam.position.set(0, 1.6, 5);
      cam.rotation.set(0, 0, 0);
      camB.position.set(0, 1.6, 5);
      camB.rotation.set(0, 0, 0);
      // The moon is 100 m away, so its height is scaled by 20 to match the ball's angle and size
      coast.moon.position.set(0, 1.6 + (y - 1.6) * 20, -95);
      post.mix = t < 0.5 ? 0 : 1;
    },
  },
  {
    id: 'whip-pan', n: 37, name: 'Whip pan', aka: 'Swish pan', family: 'cut',
    text: 'The camera whips sideways so fast the image blurs, and the next shot begins on that blur.',
    use: 'Carry energy from one scene into the next.',
    prompt: 'Whip pan from a town square to the coast with motion blur, four seconds, fast and energetic.',
    dur: 4, view: 'top',
    tag: (t) => `${Math.round((-1.7 * span(t, 0.4, 0.6)) / DEG)}°`,
    run({ cam, camB, post }, t) {
      const k = span(t, 0.4, 0.6);
      cam.rotation.set(0, -1.7 * k, 0); // A whips to the right
      camB.rotation.set(0, 1.7 * (1 - k), 0); // B arrives still turning right
      post.blur = Math.sin(Math.PI * k);
      post.mix = k >= 0.5 ? 1 : 0;
    },
  },
  {
    id: 'cross-dissolve', n: 38, name: 'Cross dissolve', aka: '', family: 'cut',
    text: 'The first shot fades out while the second fades in over it, so the two images overlap for a moment.',
    use: 'Show time passing or a soft change of place.',
    prompt: 'Cross dissolve from a sunny town to the moonlit coast, five seconds, soft and reflective.',
    dur: 5, view: 'iso',
    tag: (t) => `${Math.round(span(t, 0.3, 0.7) * 100)}% B`,
    run({ post }, t) {
      post.mix = span(t, 0.3, 0.7);
    },
  },
  {
    id: 'fade-black', n: 39, name: 'Fade to black', aka: '', family: 'cut',
    text: 'The picture fades to black, then fades up in the next shot. It is a clean break between scenes.',
    use: 'End a scene or mark time passing.',
    prompt: 'Fade through black from a town street to a night coast, five seconds, somber and clean.',
    dur: 5, view: 'iso',
    tag: (t) => `${Math.round((span(t, 0.3, 0.47) - span(t, 0.53, 0.7)) * 100)}% black`,
    run({ post }, t) {
      // Up to black between .3 and .47, down from black between .53 and .7; the picture swaps at .5
      post.fade = span(t, 0.3, 0.47) - span(t, 0.53, 0.7);
      post.mix = t < 0.5 ? 0 : 1;
    },
  },
  {
    id: 'wipe', n: 40, name: 'Wipe', aka: '', family: 'cut',
    text: 'The second shot slides in behind a hard edge that travels across the frame from left to right.',
    use: 'Mark a change of scene with a graphic edge.',
    prompt: 'Left-to-right wipe from a town street to a coastal pier, five seconds, retro and bright.',
    dur: 5, view: 'iso',
    tag: (t) => `${Math.round(span(t, 0.25, 0.75) * 100)}% B`,
    run({ post }, t) {
      post.wipe = span(t, 0.25, 0.75); // reveal of B, left to right
    },
  },
  {
    id: 'smash-cut', n: 41, name: 'Smash cut', aka: '', family: 'cut',
    text: 'A calm shot is cut hard to a loud, shaking one, so the change of mood hits at once.',
    use: 'Startle the viewer with a sudden change of mood.',
    prompt: 'Smash cut from a calm town push-in to a violent storm on the coast, five seconds, sudden and loud.',
    dur: 5, view: 'side',
    tag: (t) => (t < 0.55 ? 'Shot A' : 'Shot B'),
    run({ cam, camB, coast, audio, post }, t) {
      post.mix = t < 0.55 ? 0 : 1;
      if (t < 0.55) {
        // Very slow push on the quiet town shot
        cam.position.set(0, 1.6, lerp(7, 6.4, t));
        cam.lookAt(0, 1.2, 0);
        audio.a = 0.15;
      } else {
        // Storm shot: 20 mm, with a hard shake that repeats the same way every run
        const sec = (t - 0.55) * 5; // seconds since the cut
        camB.setFocalLength(20);
        camB.position.set(0.06 * Math.sin(sec * 61), 1.5 + 0.05 * Math.sin(sec * 47 + 1), 2.3);
        camB.lookAt(0, 1.2, 0);
        coast.storm(1, sec);
        audio.b = 1;
      }
    },
  },
  {
    id: 'morph', n: 42, name: 'Morph', aka: '', family: 'cut',
    text: 'One object changes its shape over time, and the two shots blend as the change happens.',
    use: 'Show one shape turning into another.',
    prompt: 'Morph from a pine tree into a rocket over six seconds, slow and magical.',
    dur: 6, view: 'side',
    tag: (t) => `${Math.round(span(t, 0.25, 0.75) * 100)}%`,
    run(s, t) {
      const m = span(t, 0.25, 0.75);
      s.totem(m); // pine at 0, rocket at 1
      s.post.mix = m; // blend the two worlds with the same value
      // Both cameras follow the same sine arc
      const x = 0.4 * Math.sin(Math.PI * t);
      for (const c of [s.cam, s.camB]) {
        c.position.set(x, 1.7, 6.5);
        c.lookAt(0, 1.7, 0);
      }
    },
  },
  {
    id: 'j-cut', n: 43, name: 'J-cut', aka: '', family: 'cut',
    text: 'The sound of the next shot starts before its picture does, so the audio leads into the cut.',
    use: 'Pull the viewer into the next scene early.',
    prompt: 'J-cut where the sound of waves starts over a town street before the picture changes, six seconds, flowing and smooth.',
    dur: 6, view: 'iso',
    tag: (t) => (t < 0.5 ? 'A picture' : 'B picture'),
    run({ post, audio }, t) {
      post.mix = t < 0.5 ? 0 : 1; // picture flips at the midpoint
      audio.b = span(t, 0.3, 0.36); // B's sound comes in early
      audio.a = t < 0.5 ? 1 : 0; // A's sound stops at the cut
    },
  },
  {
    id: 'l-cut', n: 44, name: 'L-cut', aka: '', family: 'cut',
    text: 'The sound of the first shot carries on over the start of the next one, so the audio trails the cut.',
    use: 'Let a moment linger after the picture changes.',
    prompt: 'L-cut where street chatter carries over into a quiet coast scene, six seconds, lingering and warm.',
    dur: 6, view: 'iso',
    tag: (t) => (t < 0.5 ? 'A picture' : 'B picture'),
    run({ post, audio }, t) {
      post.mix = t < 0.5 ? 0 : 1; // picture flips at the midpoint
      audio.a = 1 - span(t, 0.66, 0.72); // A's sound lingers into B
      audio.b = t < 0.5 ? 0 : 1; // B's sound starts with its picture
    },
  },
];
