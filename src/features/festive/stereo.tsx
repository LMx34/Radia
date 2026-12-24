import { FairyLights } from "@/features/festive/lights";
import { SnowDrift } from "@/features/festive/snow";

// The stereo's Christmas decorations (shown only in the season): fairy lights
// wrapped round its body, snow piled along the carry handle, and a little on
// the body's two top corners, leaving the middle lights showing. Positioned
// from the drawing's own coordinates (stereo.tsx's 640×560 drawing: the body
// is x 20–620, y 130–510, the handle's top edge is at y 31), so they stay
// in place at any size.
const across = (x: number) => `${(x / 640) * 100}%`;
const down = (y: number) => `${(y / 560) * 100}%`;

// A drift's box is 26px tall with the surface it sits on 20px down.
const sittingOn = (y: number) => `calc(${down(y)} - 20px)`;

export function StereoDecorations() {
  return (
    <>
      <FairyLights
        across={10}
        down={4}
        radius={14}
        bottom="out"
        className=""
        style={{
          left: across(18),
          right: across(18),
          top: down(128),
          bottom: down(48),
        }}
      />
      <SnowDrift variant={0} className="h-[26px]" style={{ left: across(46), right: across(46), top: sittingOn(31) }} />
      <SnowDrift variant={1} className="h-[26px]" style={{ left: across(26), width: "24%", top: sittingOn(130) }} />
      <SnowDrift variant={2} className="h-[26px]" style={{ right: across(26), width: "20%", top: sittingOn(130) }} />
    </>
  );
}
