"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { recordMixSpotifyOpen } from "@/features/analytics/mix-events";
import { recordSpotifyOpen } from "@/features/analytics/spotify-opens";
import { ConnectSpotifySheet, mustConnectToOpen, mySpotifyStatusOnce } from "@/features/spotify/connect-sheet";
import { SpotifyLogo } from "@/features/spotify/logo";

// A post's small secondary "Open in Spotify" pill, with Spotify's logo. Each
// click (a tap, Ctrl/⌘-click or Enter, which the browser turns into a click)
// or middle-click counts one Spotify open for the admin centre, without ever
// stopping or delaying the link. In the Midweek Mix player, `mixAnswerId`
// makes each one count as a mix Spotify open of that answer's prompt too.
//
// With connecting Spotify switched on, someone who hasn't connected gets a
// button instead, which asks them to connect (a slide-up sheet) and opens
// nothing. Until their status is known, and if it can't be read, it's the
// link as before.
export function SpotifyPill({ href, song, mixAnswerId }: { href: string; song: string; mixAnswerId?: string }) {
  const [mustConnect, setMustConnect] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let live = true;
    mySpotifyStatusOnce().then((status) => {
      if (live) setMustConnect(mustConnectToOpen(status));
    });
    return () => {
      live = false;
    };
  }, []);

  const record = () => {
    recordSpotifyOpen();
    if (mixAnswerId) recordMixSpotifyOpen(mixAnswerId);
  };
  const content = (
    <>
      <SpotifyLogo className="size-5" />
      Open in Spotify
      <span className="sr-only">: {song}</span>
    </>
  );

  if (mustConnect) {
    return (
      <>
        <button
          type="button"
          aria-haspopup="dialog"
          data-action="spotify"
          onClick={() => setAsking(true)}
          className={PILL}
        >
          {content}
        </button>
        {asking && <ConnectSpotifySheet onClose={() => setAsking(false)} />}
      </>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-action="spotify"
      onClick={record}
      onAuxClick={(event: MouseEvent) => {
        // The middle button opens the link in a new tab; right-click doesn't.
        if (event.button === 1) record();
      }}
      className={PILL}
    >
      {content}
    </a>
  );
}

const PILL =
  "ml-auto inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line-strong pr-3 pl-1.5 text-[0.8125rem] font-medium text-text transition hover:border-focus hover:bg-surface-raised active:scale-95";
