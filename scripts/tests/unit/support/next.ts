// Stand-ins for the parts of Next.js that only work inside a real request
// (redirect, refresh, after, headers, cookies). setup.ts swaps them in for
// every test, and resetNext() clears them between tests.

// What redirect() throws, so a test can check where it was sent:
//   await expect(action()).rejects.toMatchObject({ url: "/login" })
export class Redirect extends Error {
  url: string;
  constructor(url: string) {
    super(`Redirected to ${url}`);
    this.name = "Redirect";
    this.url = url;
  }
}

export const nextState = {
  headers: new Headers(),
  cookies: new Map<string, string>(),
  afterCallbacks: [] as (() => unknown)[],
  refreshes: 0,
};

export function resetNext() {
  nextState.headers = new Headers();
  nextState.cookies = new Map();
  nextState.afterCallbacks = [];
  nextState.refreshes = 0;
}

// Runs whatever the code under test scheduled with after().
export async function runAfter() {
  const callbacks = nextState.afterCallbacks.splice(0);
  for (const callback of callbacks) await callback();
}

export function setRequestHeaders(values: Record<string, string>) {
  nextState.headers = new Headers(values);
}
