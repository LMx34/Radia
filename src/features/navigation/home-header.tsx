import { Suspense } from "react";
import { MixCd } from "@/features/mix/cd";
import { HomeMixCd } from "@/features/mix/home-cd";
import { HomeSpotifyBadge } from "@/features/spotify/home-badge";
import { HeaderAvatar } from "./header-avatar";
import { HideSiteHeader } from "./hide-site-header";
import { HomeWordmark } from "./home-wordmark";

// Home's own header, in one row with everything on the same centre line: the
// Midweek Mix CD on the left, "Radia" in the middle of the screen, and your
// avatar on the right, enlarged to match the CD (with a small Spotify badge
// under it while Spotify is connected). Every other page keeps the
// layout's header, which steps aside while this one is showing
// (HideSiteHeader). It sits at the top of Home's content, clear of the
// iPhone's status bar.
export function HomeHeader() {
  return (
    <header data-home-header className="-mt-2 -mb-1 grid grid-cols-[1fr_auto_1fr] items-center pt-[max(0.75rem,env(safe-area-inset-top))]">
      <HideSiteHeader />
      <div className="justify-self-start">
        {/* Silver while the prompt loads: the CD only lights up once it's known to be open. */}
        <Suspense fallback={<MixCd state="closed" />}>
          <HomeMixCd />
        </Suspense>
      </div>
      <HomeWordmark />
      <div className="relative justify-self-end">
        <Suspense fallback={<span className="block size-12 rounded-full bg-avatar" />}>
          <HeaderAvatar size="homeHeader" />
        </Suspense>
        {/* Spotify's logo and a tick under the avatar, while Spotify is connected. */}
        <Suspense fallback={null}>
          <HomeSpotifyBadge />
        </Suspense>
      </div>
    </header>
  );
}
