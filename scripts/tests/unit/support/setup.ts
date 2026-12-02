// Runs before every unit test file (see vitest.config.mts). It swaps in the
// stand-ins from next.ts, fake-supabase.ts and user.ts, and resets them
// before each test, so tests never affect each other.
import { beforeEach, vi } from "vitest";
import { resetFake } from "./fake-supabase";
import { resetNext } from "./next";
import { resetUser } from "./user";

vi.mock("next/navigation", async () => {
  const { Redirect } = await import("./next");
  return {
    redirect: (url: string) => {
      throw new Redirect(url);
    },
    notFound: () => {
      throw new Error("notFound");
    },
  };
});

vi.mock("next/cache", async () => {
  const { nextState } = await import("./next");
  return {
    refresh: () => {
      nextState.refreshes += 1;
    },
    io: async () => {},
  };
});

vi.mock("next/headers", async () => {
  const { nextState } = await import("./next");
  return {
    headers: async () => nextState.headers,
    cookies: async () => ({
      get: (name: string) =>
        nextState.cookies.has(name) ? { name, value: nextState.cookies.get(name) } : undefined,
      getAll: () => [...nextState.cookies].map(([name, value]) => ({ name, value })),
      set: (name: string, value: string) => nextState.cookies.set(name, value),
    }),
  };
});

// The real next/server (NextRequest, NextResponse), except after(), which is
// collected so a test can run it with runAfter().
vi.mock("next/server", async (importOriginal) => {
  const { nextState } = await import("./next");
  const original = await importOriginal<typeof import("next/server")>();
  return {
    ...original,
    after: (callback: () => unknown) => {
      nextState.afterCallbacks.push(callback);
    },
  };
});

vi.mock("@/lib/supabase/server", async () => {
  const { fake } = await import("./fake-supabase");
  return { createClient: async () => fake().client };
});

vi.mock("@/lib/supabase/admin", async () => {
  const { fake } = await import("./fake-supabase");
  return { createAdminClient: () => fake().client };
});

vi.mock("@/features/auth/current-user", async () => {
  const { userState } = await import("./user");
  return { getCurrentUser: async () => userState.user };
});

beforeEach(() => {
  resetFake();
  resetNext();
  resetUser();
});
