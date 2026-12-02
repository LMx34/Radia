import type { CurrentUser } from "@/features/auth/current-user";

// Who getCurrentUser() says is logged in during a test (setup.ts swaps the
// real one out). Everyone starts logged in as `testUser`; use signOut() for
// a logged-out visitor.
export const testUser: CurrentUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@example.com",
  displayName: "Test Person",
  photo: null,
};

export const userState: { user: CurrentUser | null } = { user: testUser };

export function signIn(changes: Partial<CurrentUser> = {}) {
  userState.user = { ...testUser, ...changes };
}

export function signOut() {
  userState.user = null;
}

export function resetUser() {
  userState.user = testUser;
}
