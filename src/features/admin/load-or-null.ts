// What `load` gives, or null if it fails, so a page can say it couldn't load
// that part and still show the rest. (The loaders log their own failures.)
export async function loadOrNull<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch {
    return null;
  }
}
