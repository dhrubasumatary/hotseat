const STORAGE_KEY = "hotseat_client_key";

export function getOrCreateClientKey(): string {
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing && existing.trim() && existing !== "anon") {
      return existing;
    }
    const uuid =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const fresh = `hs_${uuid}`;
    window.localStorage.setItem(STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return `hs_${Math.random().toString(36).slice(2, 14)}`;
  }
}
