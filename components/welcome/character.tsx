"use client";

import { useEffect, useId, useRef, type CSSProperties } from "react";

import { createCharacter, type Emotion } from "./character-engine";
import { BODY_D, EYE_LEFT_D, EYE_RIGHT_D, FOOT_LEFT_D, FOOT_RIGHT_D } from "./character-shapes";

/** What a tap or click plays, in turn. */
const ON_TAP: readonly Emotion[] = ["Happy", "Curious", "Confused", "Threaten"];
/** How long nobody has moved the pointer before it nods off. */
const SLEEP_AFTER_MS = 15_000;
/** When it says hello on /welcome: once the headline has settled (wsd-lp-title is 1.6s). */
const GREET_AT_MS = 1_700;

/**
 * The app's character, alive, sitting above the landing page's headline (and
 * the sign-in card) the way an app's icon sits above its name. White on the page's black, so its
 * eyes — cut out of the head through a mask — show the ground behind it.
 *
 * Its eyes follow the pointer anywhere on the page. It jumps for joy once
 * the page has arrived (`greetAtMs`), plays another emotion each time it is tapped,
 * and dozes off when nobody has moved for a while. With reduced motion it
 * stands still and only the expression changes.
 *
 * The SVG is rendered here once and then left to components/welcome/
 * character-engine.ts, which rewrites its attributes every animation frame;
 * nothing here re-renders, so React never fights it over them.
 */
export function WelcomeCharacter({
  className,
  style,
  greetAtMs = GREET_AT_MS,
}: {
  className?: string;
  style?: CSSProperties;
  /** When it jumps for joy after mounting. /login has no headline to wait for. */
  greetAtMs?: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const maskId = `wsd-character-eyes-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const character = createCharacter(svg, { rest: "IdleTracking", pointerTarget: window });

    let next = 0;
    const onTap = () => {
      character.play(ON_TAP[next % ON_TAP.length]);
      next++;
    };
    svg.addEventListener("click", onTap);

    let sleepTimer = 0;
    const wake = () => {
      window.clearTimeout(sleepTimer);
      if (character.state === "Sleepy") character.play("IdleTracking");
      sleepTimer = window.setTimeout(() => character.play("Sleepy"), SLEEP_AFTER_MS);
    };
    window.addEventListener("pointermove", wake, { passive: true });
    window.addEventListener("pointerdown", wake, { passive: true });
    wake();

    const greet = window.setTimeout(() => character.play("Happy"), greetAtMs);

    return () => {
      window.clearTimeout(greet);
      window.clearTimeout(sleepTimer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      svg.removeEventListener("click", onTap);
      character.dispose();
    };
  }, [greetAtMs]);

  return (
    <svg
      ref={ref}
      // Cropped from the 1254-unit canvas it was drawn on to the character at
      // rest, so it is drawn as large as the box allows. Its poses reach out
      // of that crop — the jump lifts it 135 units, raised ears and the
      // sleeping z's go above and right of the head — so the SVG does not
      // clip (`overflow: visible`), and the page leaves room above it.
      viewBox="300 340 654 654"
      overflow="visible"
      className={className}
      style={style}
      aria-hidden
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="1254" height="1254">
          <rect width="1254" height="1254" fill="white" />
          <g data-part="eye-follow">
            <path data-part="eye-left" fill="black" d={EYE_LEFT_D} />
            <path data-part="eye-right" fill="black" d={EYE_RIGHT_D} />
          </g>
        </mask>
      </defs>
      <g data-part="actor" fill="#fff">
        <path data-part="foot-left" d={FOOT_LEFT_D} />
        <path data-part="foot-right" d={FOOT_RIGHT_D} />
        <g data-part="head" mask={`url(#${maskId})`}>
          <path data-part="body" d={BODY_D} />
        </g>
      </g>
    </svg>
  );
}
