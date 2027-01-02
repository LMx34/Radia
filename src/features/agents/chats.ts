import "server-only";

// Stub for /feature radia-agents-chat: replaced by the implementation.
export async function loadChats(): Promise<unknown[]> {
  return [];
}

// Stub for /feature radia-agents-chat: replaced by the implementation.
export async function loadChat(id: string): Promise<unknown> {
  void id;
  return null;
}

// Stub for /feature radia-agents-chat: replaced by the implementation.
export async function loadPlans(): Promise<unknown[]> {
  return [];
}
