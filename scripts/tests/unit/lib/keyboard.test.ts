// scrollToShow (src/lib/keyboard.ts): keeps the Midweek Mix's caption box,
// and the song you've chosen, in view above a phone's keyboard. Made-up
// elements stand in for the page: the area it scrolls in is 100px down.
import { describe, expect, it } from "vitest";
import { scrollToShow } from "@/lib/keyboard";

const element = (top: number, height: number) =>
  ({ scrollTop: 500, getBoundingClientRect: () => ({ top, bottom: top + height, height }) }) as unknown as HTMLElement;

// How far it scrolls: down is positive.
function scrolled(room: number, part: HTMLElement, first?: HTMLElement) {
  const scroller = element(100, room);
  scrollToShow(scroller, part, first);
  return scroller.scrollTop - 500;
}

describe("scrollToShow", () => {
  it("leaves things alone when all of it shows", () => {
    expect(scrolled(300, element(150, 200))).toBe(0);
  });

  it("scrolls down just enough when the bottom is hidden, with 8px to spare", () => {
    expect(scrolled(300, element(350, 200))).toBe(550 - 400 + 8);
  });

  it("scrolls up when the top is hidden", () => {
    expect(scrolled(300, element(40, 200))).toBe(40 - 100 - 8);
  });

  it("keeps the box you're typing in at the top when there isn't room for its buttons too", () => {
    // A 200px form in 150px, with its box 20px down it.
    expect(scrolled(150, element(300, 200), element(320, 90))).toBe(320 - 100 - 8);
  });

  it("then stays put", () => {
    expect(scrolled(150, element(88, 200), element(108, 90))).toBe(0);
  });
});
