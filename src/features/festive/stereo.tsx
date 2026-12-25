import { FairyLights } from "@/features/festive/lights";
import { PartyHat, Tinsel } from "@/features/festive/new-year";
import { SnowDrift } from "@/features/festive/snow";
import { YearSign } from "@/features/festive/year-sign";

// The stereo's festive decorations, each shown only in its own season.
// Christmas: fairy lights wrapped round its body, snow piled along the carry
// handle, and a little on the body's two top corners, leaving the middle
// lights showing. New Year: gold tinsel round its body, a party hat on the
// handle's right-hand end and the new year on a sign hanging inside the
// handle. Positioned
// from the drawing's own coordinates (stereo.tsx's 640×560 drawing: the body
// is x 20–620, y 130–510, the handle's top edge is at y 31), so they stay
// in place at any size.
const across = (x: number) => `${(x / 640) * 100}%`;
const down = (y: number) => `${(y / 560) * 100}%`;

// The body, just outside its edge.
const BODY = { left: across(18), right: across(18), top: down(128), bottom: down(48) };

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
        style={BODY}
      />
      <SnowDrift variant={0} className="h-[26px]" style={{ left: across(46), right: across(46), top: sittingOn(31) }} />
      <SnowDrift variant={1} className="h-[26px]" style={{ left: across(26), width: "24%", top: sittingOn(130) }} />
      <SnowDrift variant={2} className="h-[26px]" style={{ right: across(26), width: "20%", top: sittingOn(130) }} />
      <Tinsel radius={14} className="" style={BODY} />
      {/* The hat's brim rests on the handle's top edge (y 31), tipped back. */}
      <PartyHat style={{ left: across(468), width: across(62), bottom: `calc(100% - ${down(37)})`, rotate: "14deg" }} />
      {/* Hanging from the handle's underside (y 53), in the middle. */}
      <YearSign style={{ left: across(250), width: across(140), top: down(53), height: down(62) }} />
    </>
  );
}
