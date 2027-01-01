"use client";

import { createContext } from "react";

// True while something is open over the Feed that the reveal should wait for:
// no post unveils until it's false (see RevealSequence).
export const RevealHeld = createContext(false);
