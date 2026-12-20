// The character's rig: poses, the outline deformation that moves its ears and
// tentacles, blinking, breathing, a gaze that follows the pointer, and the
// eyes' morph into happy arcs. Framework-free — it drives an SVG that
// components/welcome/character.tsx renders, by rewriting attributes every
// animation frame, and nothing else on the page re-renders for it.
//
// Ported from the emotion demo the character was animated in. The numbers
// are the demo's: the canvas is 1254 units square, the body's pivot is
// (623, 820), the eyes sit at x 557 and 691 on y 560.

import {
  BODY_D,
  DROOP_CONTOUR,
  FOOT_LEFT_D,
  FOOT_RIGHT_D,
  THREAT_CONTOUR,
} from "./character-shapes";

export type Emotion =
  | "Idle"
  | "IdleTracking"
  | "Happy"
  | "Curious"
  | "Confused"
  | "Threaten"
  | "Sleepy"
  | "MendakoEnter"
  | "MendakoIdle"
  | "MendakoExit";

const POSE_KEYS = [
  "lift",
  "tilt",
  "stretch",
  "eye",
  "sway",
  "ear",
  "foot",
  "joy",
  "squint",
  "threat",
  "earL",
  "earR",
  "droop",
  "mendako",
  "impact",
] as const;
type Pose = Record<(typeof POSE_KEYS)[number], number>;
type Frame = Pose & { t: number };

const NEUTRAL: Pose = {
  lift: 0,
  tilt: 0,
  stretch: 0,
  eye: 1,
  sway: 0,
  ear: 0,
  foot: 0,
  joy: 0,
  squint: 0,
  threat: 0,
  earL: 0,
  earR: 0,
  droop: 0,
  mendako: 0,
  impact: 0,
};
const at = (t: number, pose: Partial<Pose> = {}): Frame => ({ ...NEUTRAL, ...pose, t });

const FRAMES: Record<Emotion, Frame[]> = {
  Idle: [at(0), at(1)],
  IdleTracking: [at(0), at(1)],
  MendakoEnter: [at(0), at(0.22, { mendako: 0.35 }), at(0.55, { mendako: 1, impact: 1 }), at(1, { mendako: 1 })],
  MendakoIdle: [at(0, { mendako: 1 }), at(1, { mendako: 1 })],
  MendakoExit: [at(0, { mendako: 1 }), at(1)],
  Happy: [
    at(0),
    at(0.2, { stretch: -0.13, foot: -0.38, joy: 0.8 }),
    at(0.29, { stretch: 0.04, foot: 0.18, joy: 1, earL: 1, earR: 1 }),
    at(0.47, { lift: -135, stretch: 0.07, ear: -12, foot: -0.2, joy: 1, earL: 1, earR: 1 }),
    at(0.66, { lift: 0, stretch: 0.02, foot: 0, joy: 1, earL: 0.65, earR: 0.65 }),
    at(0.77, { stretch: -0.14, foot: -0.4, joy: 1, earL: -0.18, earR: -0.18 }),
    at(1),
  ],
  Curious: [
    at(0),
    at(0.28, { tilt: 11, eye: 1, ear: 7, squint: 1, earL: 0.35, earR: 1 }),
    at(0.68, { tilt: 11, eye: 1, ear: 7, squint: 1, earL: 0.35, earR: 1 }),
    at(1),
  ],
  Confused: [
    at(0),
    at(0.2, { tilt: -6, sway: 20, joy: 1, droop: 1 }),
    at(0.4, { tilt: 6, sway: -24, joy: 1, droop: 1 }),
    at(0.6, { tilt: -5, sway: 22, joy: 1, droop: 1 }),
    at(0.8, { tilt: 3, sway: -15, joy: 1, droop: 1 }),
    at(1),
  ],
  Threaten: [
    at(0),
    at(0.14, { stretch: -0.09, foot: -0.12, threat: 0.12 }),
    at(0.3, { stretch: 0.04, foot: -0.28, threat: 1 }),
    at(0.76, { stretch: 0.04, foot: -0.28, threat: 1 }),
    at(1),
  ],
  Sleepy: [
    at(0),
    at(0.25, { tilt: 3, stretch: -0.04, eye: 0.18 }),
    at(0.5, { tilt: 8, stretch: -0.07, eye: 0.06 }),
    at(0.75, { tilt: 4, stretch: -0.04, eye: 0.12 }),
    at(1),
  ],
};

const DURATIONS: Record<Emotion, number> = {
  Idle: 2800,
  IdleTracking: 2800,
  MendakoEnter: 750,
  MendakoIdle: 2800,
  MendakoExit: 650,
  Happy: 1300,
  Curious: 2100,
  Confused: 1900,
  Sleepy: 3500,
  Threaten: 2400,
};

/** Modes that hold until something else is asked for, instead of ending. */
const RESTING: readonly Emotion[] = ["Idle", "IdleTracking", "MendakoIdle"];

const SVG_NS = "http://www.w3.org/2000/svg";
const EYE_SAMPLES = 96;
const NUMBER_PAIR = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;

const ease = (x: number) => x * x * (3 - 2 * x);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
function mix(a: Pose, b: Pose, t: number): Pose {
  const out = { ...a };
  for (const k of POSE_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}
function sampleFrames(name: Emotion, u: number): Pose {
  const f = FRAMES[name];
  let i = 1;
  while (i < f.length - 1 && u > f[i].t) i++;
  const span = f[i].t - f[i - 1].t;
  return mix(f[i - 1], f[i], ease(clamp01((u - f[i - 1].t) / span)));
}

/**
 * The highest point (smallest y) of the body outline after it is stretched by
 * `sy` and turned by `theta` about the pivot — exact, from each cubic's own
 * extrema rather than from its control points, which overshoot.
 */
function topY(d: string, sy: number, theta: number): number {
  const n = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const y = (px: number, py: number) => 820 + (px - 623) * s + (py - 820) * sy * c;
  let p = y(n[0], n[1]);
  let min = p;
  for (let i = 2; i + 5 < n.length; i += 6) {
    const q = y(n[i], n[i + 1]);
    const r = y(n[i + 2], n[i + 3]);
    const v = y(n[i + 4], n[i + 5]);
    min = Math.min(min, v);
    const A = -p + 3 * q - 3 * r + v;
    const B = 2 * (p - 2 * q + r);
    const C = q - p;
    let roots: number[] = [];
    if (Math.abs(A) < 1e-9) {
      if (Math.abs(B) > 1e-9) roots = [-C / B];
    } else {
      const D = B * B - 4 * A * C;
      if (D >= 0) roots = [(-B + Math.sqrt(D)) / (2 * A), (-B - Math.sqrt(D)) / (2 * A)];
    }
    for (const t of roots) {
      if (t > 0 && t < 1) {
        const z = 1 - t;
        min = Math.min(min, z * z * z * p + 3 * z * z * t * q + 3 * z * t * t * r + t * t * t * v);
      }
    }
    p = v;
  }
  return min;
}

type Point = [number, number];

/** Even samples along a path, measured on a hidden copy inside the SVG. */
function samplePath(host: SVGGElement, d: string): Point[] {
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  host.append(path);
  const length = path.getTotalLength();
  const points = Array.from({ length: EYE_SAMPLES }, (_, j): Point => {
    const q = path.getPointAtLength((length * j) / EYE_SAMPLES);
    return [q.x, q.y];
  });
  path.remove();
  return points;
}

/** The happy eye: a rounded chevron, for the open eye's outline to morph into. */
function chevron(x: number, mirrored: boolean): string {
  const base: Point[] = [[-19, -28], [25, -5], [25, 5], [-19, 28], [-27, 15], [5, 0], [-27, -15]];
  const v = (mirrored ? base.map(([px, py]): Point => [-px, py]).reverse() : base).map(
    ([dx, dy]): Point => [x + dx, 560 + dy],
  );
  // Start at the uppermost point, keeping the clockwise order, so the samples
  // line up with the open eye's.
  const k = v.reduce((best, p, j) => (p[1] < v[best][1] ? j : best), 0);
  const q = v.slice(k).concat(v.slice(0, k));
  // Round every corner, the concave inner elbow included.
  const toward = (a: Point, b: Point): Point => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const f = Math.min(7, len * 0.45) / len;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const corners = q.map((p, j) => ({
    p,
    in: toward(p, q[(j + q.length - 1) % q.length]),
    out: toward(p, q[(j + 1) % q.length]),
  }));
  return (
    "M " +
    corners[0].in.join(" ") +
    corners.map((c, j) => (j ? " L " + c.in.join(" ") : "") + " Q " + c.p.join(" ") + " " + c.out.join(" ")).join("") +
    " Z"
  );
}

export type CharacterOptions = {
  /** What it goes back to after an emotion has played. */
  rest?: Emotion;
  /** Where the eyes look for the pointer: the whole window, or only the SVG. */
  pointerTarget?: Window | SVGSVGElement;
};

export type Character = {
  play(name: Emotion): void;
  sequence(names: Emotion[]): void;
  readonly state: Emotion;
  dispose(): void;
};

/**
 * Starts animating the character inside `svg`. The SVG has to carry the
 * parts by `data-part`: actor, head, body (the outline path), foot-left,
 * foot-right, eye-follow, eye-left, eye-right.
 */
export function createCharacter(svg: SVGSVGElement, options: CharacterOptions = {}): Character {
  const part = <T extends Element>(name: string) => {
    const el = svg.querySelector<T>(`[data-part="${name}"]`);
    if (!el) throw new Error(`character: missing part ${name}`);
    return el;
  };
  const actor = part<SVGGElement>("actor");
  const head = part<SVGGElement>("head");
  const body = part<SVGPathElement>("body");
  const feet = [part<SVGPathElement>("foot-left"), part<SVGPathElement>("foot-right")];
  const follow = part<SVGGElement>("eye-follow");
  const eyes = [part<SVGPathElement>("eye-left"), part<SVGPathElement>("eye-right")];
  const footContours = [FOOT_LEFT_D, FOOT_RIGHT_D];
  const rest = options.rest ?? "Idle";
  const pointerTarget = options.pointerTarget ?? svg;

  let pose: Pose = { ...NEUTRAL };
  let startPose = pose;
  let mode: Emotion = rest;
  let started = performance.now();
  const epoch = started;
  let queue: Emotion[] = [];
  let raf = 0;
  let disposed = false;
  let lastPath = "";

  // Both eye outlines, sampled into matching clockwise polygons, so an open
  // eye can morph continuously into a happy chevron or a half-closed squint.
  const scratch = document.createElementNS(SVG_NS, "g");
  scratch.setAttribute("visibility", "hidden");
  svg.append(scratch);
  const contours = eyes.map((e, i) => {
    const original = e.getAttribute("d") ?? "";
    const x = i ? 691 : 557;
    return {
      original,
      from: samplePath(scratch, original),
      to: samplePath(scratch, chevron(x, i === 1)),
      half: samplePath(scratch, `M ${x} 560 H ${x + 26} A 26 39 0 0 1 ${x - 26} 560 Z`),
    };
  });
  scratch.remove();

  const sleepGroup = document.createElementNS(SVG_NS, "g");
  sleepGroup.setAttribute("pointer-events", "none");
  sleepGroup.setAttribute("aria-hidden", "true");
  svg.append(sleepGroup);
  const letters = [0, 1, 2].map((i) => {
    const e = document.createElementNS(SVG_NS, "text");
    e.textContent = i === 2 ? "Z" : "z";
    e.setAttribute("fill", "white");
    e.setAttribute("font-family", "system-ui, sans-serif");
    e.setAttribute("font-weight", "700");
    e.setAttribute("font-size", String(30 + i * 8));
    e.setAttribute("opacity", "0");
    sleepGroup.append(e);
    return e;
  });

  let pointer: { x: number; y: number } | null = null;
  let gazeX = 0;
  let gazeY = 0;
  let sleepAlpha = 0;
  let lastTick = performance.now();
  const onMove = (e: Event) => {
    const p = e as PointerEvent;
    pointer = { x: p.clientX, y: p.clientY };
  };
  const onLeave = () => {
    pointer = null;
  };
  pointerTarget.addEventListener("pointermove", onMove);
  if (pointerTarget === svg) {
    svg.addEventListener("pointerleave", onLeave);
  } else {
    document.documentElement.addEventListener("pointerleave", onLeave);
  }
  pointerTarget.addEventListener("pointercancel", onLeave);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  function begin(name: Emotion, now: number) {
    startPose = { ...pose };
    mode = name;
    started = now;
  }

  function tick(now: number) {
    if (disposed) return;
    let u = (now - started) / DURATIONS[mode];
    if ((!RESTING.includes(mode) || queue.length) && u >= 1) {
      pose = sampleFrames(mode, 1);
      const next =
        queue.shift() ?? (mode === "MendakoEnter" || mode === "MendakoIdle" ? "MendakoIdle" : rest);
      begin(next, now);
      u = 0;
    }
    const target = sampleFrames(mode, Math.min(1, u));
    pose = mix(startPose, target, ease(Math.min(1, (now - started) / 240)));

    const t = now - epoch;
    const breath = 0.04 * (1 - Math.cos((2 * Math.PI * t) / 2800));
    const phase = (t % 4000) / 4000;
    let blink = 1;
    if (phase >= 0.44 && phase <= 0.5) blink = 1 - 0.94 * Math.sin((Math.PI * (phase - 0.44)) / 0.06) ** 2;
    const still = reduced.matches;
    const a: Pose = still ? { ...NEUTRAL, mendako: pose.mendako } : pose;
    const b = still ? 0 : breath;
    const sy = 1 + b + a.stretch - 0.13 * a.impact;
    const dt = Math.max(0, Math.min(100, now - lastTick));
    lastTick = now;

    let gx = 0;
    let gy = 0;
    if (mode === "IdleTracking" && pointer && !still) {
      const matrix = head.getScreenCTM();
      if (matrix) {
        const q = new DOMPoint(pointer.x, pointer.y).matrixTransform(matrix.inverse());
        const dx = q.x - 624;
        const dy = q.y - (560 - 260 * 0.8 * (sy - 1));
        const norm = Math.max(1, Math.hypot(dx / 42, dy / 32));
        gx = dx / norm;
        gy = dy / norm;
      }
    }
    const k = 1 - Math.exp(-dt / 95);
    gazeX += (gx - gazeX) * k;
    gazeY += (gy - gazeY) * k;
    const yaw = gazeX / 42;
    const pitch = gazeY / 32;

    // The outline keeps its shape and only its ears and tentacles move: each
    // point is weighted by how far into an ear (ew) or a tentacle (tw) it is,
    // so displacement fades out towards the roots.
    let pointIndex = 0;
    const d = BODY_D.replace(NUMBER_PAIR, (_m, xx: string, yy: string) => {
      const x = +xx;
      const y = +yy;
      const side = x < 623 ? -1 : 1;
      const ew = clamp01((Math.abs(x - 623) - 125) / 120) * clamp01(1 - Math.abs(y - 445) / 95);
      const tw = clamp01((y - 635) / 165) ** 2;
      const rootX = 623 + side * 125;
      const rootY = 445;
      const earRaise = Math.max(a.threat, side < 0 ? a.earL : a.earR);
      const angle = -side * (Math.PI / 3) * earRaise * ew;
      const ex = rootX + (x - rootX) * Math.cos(angle) - (y - rootY) * Math.sin(angle);
      const ey = rootY + (x - rootX) * Math.sin(angle) + (y - rootY) * Math.cos(angle);
      const earWave = still
        ? 0
        : Math.sin((t * 2 * Math.PI) / 1850 + side * 0.65) * 3 +
          a.threat * 9 * Math.sin((t * 2 * Math.PI) / 200 + side * 0.65);
      const tentWave = still
        ? 0
        : Math.sin((t * 2 * Math.PI) / 1270 + (x - 623) / 85) * 4 +
          a.threat * 11 * Math.sin((t * 2 * Math.PI) / 125 + (x - 623) / 85);
      const idx = pointIndex++;
      const td = THREAT_CONTOUR[idx] ?? [0, 0];
      const cd = DROOP_CONTOUR[idx] ?? [0, 0];
      const droopSwing = a.droop * ew * 5 * Math.sin((t * 2 * Math.PI) / 460 + side * 0.9);
      // Turning towards the pointer: the near side's appendages recede and
      // the far side's come forward.
      const depth = -side * yaw;
      const earDepth = ew * (depth * 0.34 * (x - rootX) + yaw * 18);
      const tentDepth = tw * (depth * 0.25 * (x - 623) + yaw * 42 + side * (a.impact * 35 + a.mendako * 8));
      const earY = ew * (depth * 16 + pitch * 20);
      const tentY = tw * (depth * 24 + pitch * 28);
      const faceWeight = clamp01(1 - Math.abs(y - 570) / 240) * (1 - ew) * (1 - tw);
      const faceShift = yaw * 12 * faceWeight;
      const px = ex + td[0] * a.threat + cd[0] * a.droop + tw * (a.sway * Math.sin((x - 623) / 100) + tentWave) + droopSwing + earDepth + tentDepth + faceShift;
      const py = ey + td[1] * a.threat + cd[1] * a.droop + ew * (a.ear + earWave) + earY + tentY;
      return `${px.toFixed(2)} ${py.toFixed(2)}`;
    });
    if (d !== lastPath) {
      body.setAttribute("d", d);
      lastPath = d;
    }

    const air = clamp01(-a.lift / 55);
    const baseDrop = -83 * a.foot * (1 - air);
    const theta = (a.tilt * Math.PI) / 180;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const zoom = 1 + 0.19 * a.threat;
    const shake = 4.5 * a.threat * Math.sin((t * 2 * Math.PI) / 68);
    const shakeY = 2 * a.threat * Math.sin((t * 2 * Math.PI) / 53);
    const normalDrop =
      Math.abs(a.tilt) > 1e-6
        ? Math.max(baseDrop, topY(BODY_D, 1 + b, 0) - topY(lastPath, sy, theta) - a.lift, Math.abs(78 * s))
        : baseDrop;
    // The outline reflected about y = 820, so its top is the body's bottom.
    const bottom = -topY(lastPath, sy, Math.PI);
    const groundDrop = 903 - (1640 + bottom);
    const drop = normalDrop * (1 - a.mendako) + groundDrop * a.mendako;
    actor.setAttribute("transform", `translate(0 ${a.lift})`);
    head.setAttribute(
      "transform",
      `translate(${shake} ${drop + shakeY}) rotate(${a.tilt} 623 820) translate(623 820) scale(${zoom}) translate(-623 -820)`,
    );
    body.setAttribute("transform", `translate(623 820) scale(1 ${sy}) translate(-623 -820)`);
    follow.setAttribute("transform", `translate(${gazeX} ${-260 * 0.8 * (sy - 1) + gazeY})`);

    sleepAlpha += ((mode === "Sleepy" ? 1 : 0) - sleepAlpha) * (1 - Math.exp(-dt / 140));
    letters.forEach((e, i) => {
      const z = still ? 0.35 : (t / 1700 + i / 3) % 1;
      e.setAttribute("x", String(810 + z * 85));
      e.setAttribute("y", String(425 - z * 120));
      e.setAttribute("opacity", String(sleepAlpha * Math.sin(Math.PI * z)));
    });

    eyes.forEach((e, i) => {
      const x = i ? 691 : 557;
      const data = contours[i];
      const perspective = 1 - (i ? 1 : -1) * yaw * 0.16;
      const wide = mode === "Happy" || mode === "Confused" || mode === "Threaten" || a.joy > 0 || a.threat > 0;
      const blinkScale = wide || still ? 1 : blink;
      const halfAmount = a.squint * (a.tilt >= 0 ? (i === 1 ? 1 : 0) : i === 0 ? 1 : 0);
      const sx = ((26 + (60 - 26) * a.threat) / 26) * perspective;
      const syEye = ((39 + (60 - 39) * a.threat) / 39) * Math.max(0.035, a.eye * blinkScale * (1 - a.threat) + a.threat);
      const ox = x + (i ? 1 : -1) * 24 * a.threat - (i ? 1 : -1) * Math.abs(yaw) * 7;
      e.setAttribute("transform", `translate(${ox} 560) scale(${sx} ${syEye}) translate(${-x} -560)`);
      e.setAttribute(
        "d",
        a.joy < 1e-6 && halfAmount < 1e-6
          ? data.original
          : "M" +
              data.from
                .map((p, j) =>
                  p
                    .map((v, kk) =>
                      (v + (data.to[j][kk] - v) * a.joy + (data.half[j][kk] - v) * halfAmount * (1 - a.joy)).toFixed(2),
                    )
                    .join(" "),
                )
                .join(" L") +
              " Z",
      );
    });

    // The feet bend rather than move: their roots follow the head, their
    // soles stay planted, and the contour between is stretched to fit.
    feet.forEach((foot, i) => {
      const side = i ? 1 : -1;
      const x = i ? 701 : 550;
      const top = 820;
      const sole = i ? 903 : 902;
      const h = sole - top;
      const dx = (x - 623) * (zoom * c - 1) + shake;
      const dy = (x - 623) * zoom * s + drop + shakeY;
      const rootX = x + dx + yaw * 10;
      const rootY = top + dy;
      const endY = sole + air * h * a.foot;
      const length = Math.max(0, endY - rootY) * (1 - a.mendako);
      const endX = x + air * side * 8 * a.foot;
      const compress = clamp01(1 - length / h);
      const extend = clamp01(length / h - 1);
      const wave = still ? 0 : Math.sin((t * 2 * Math.PI) / 1270 + side * 1.2);
      const bend = yaw * 18 + Math.sin(theta) * 55 + a.sway * 0.42 + wave * (2 + 5 * a.droop);
      const footDepth = 1 - side * yaw * 0.16;
      const dFoot = footContours[i].replace(NUMBER_PAIR, (_m, xx: string, yy: string) => {
        const fu = clamp01((+yy - top) / h);
        const mid = Math.sin(Math.PI * fu);
        const width = (1 + (compress * 0.42 - extend * 0.23 + a.threat * 0.19) * mid) * footDepth * (1 - a.mendako * 0.65);
        const center = rootX + (endX - rootX) * fu + bend * mid;
        return `${(center + (+xx - x) * width).toFixed(2)} ${(rootY + length * fu).toFixed(2)}`;
      });
      foot.setAttribute("d", dFoot);
      foot.setAttribute("opacity", String(Math.max(0, 1 - a.mendako)));
    });

    raf = requestAnimationFrame(tick);
  }

  raf = requestAnimationFrame(tick);

  return {
    play(name) {
      queue = [];
      if (pose.mendako > 0.01 && !name.startsWith("Mendako")) {
        queue = [name];
        begin("MendakoExit", performance.now());
      } else {
        begin(name, performance.now());
      }
    },
    sequence(names) {
      queue = [...names];
      begin(queue.shift() ?? rest, performance.now());
    },
    get state() {
      return mode;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      pointerTarget.removeEventListener("pointermove", onMove);
      svg.removeEventListener("pointerleave", onLeave);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      pointerTarget.removeEventListener("pointercancel", onLeave);
      sleepGroup.remove();
    },
  };
}
