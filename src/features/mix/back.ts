"use client";

import { createContext, useContext, useEffect } from "react";

// Going back one layer in the Midweek Mix pop-out: Home > rack > stories.
// The pop-out's back arrow (and Esc, and Android's back button) first asks
// whatever is open inside it to step back; only if nothing does does the
// pop-out close. Swiping it down always closes it, straight to Home.

// A "step back": returns true if it stepped back, false if there was nothing
// to step back from.
export type StepBack = () => boolean;

// The pop-out gives its children a way to tell it the current step back (or
// null when there's none).
export const MixBackContext = createContext<((stepBack: StepBack | null) => void) | null>(null);

// While `stepBack` is given, the pop-out's back arrow calls it first.
export function useMixBack(stepBack: StepBack | null) {
  const register = useContext(MixBackContext);
  useEffect(() => {
    if (!register || !stepBack) return;
    register(stepBack);
    return () => register(null);
  }, [register, stepBack]);
}
