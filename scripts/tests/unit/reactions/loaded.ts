// For tests that load a page for real and then tap what it loaded: React as it
// is while loading, and ../posts/hooks-kit.ts's stand-ins once `tapping.on` is
// set.
//
//   vi.mock("react", async (original) => (await import("./loaded")).withHooksOnceTapping(await original()));
import { withTestHooks } from "../posts/hooks-kit";

type ReactModule = typeof import("react");
type Hook = (...args: unknown[]) => unknown;

export const tapping = { on: false };

export function withHooksOnceTapping(original: ReactModule): ReactModule {
  const kit = withTestHooks(original) as unknown as Record<string, unknown>;
  const either = Object.fromEntries(
    Object.entries(original).map(([name, real]) => {
      const standIn = kit[name];
      if (typeof real !== "function" || standIn === real) return [name, real];
      return [name, (...args: unknown[]) => ((tapping.on ? standIn : real) as Hook)(...args)];
    }),
  );
  return { ...either, default: either } as unknown as ReactModule;
}
