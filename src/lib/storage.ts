const PREFIX = 'sm.';

export async function loadJSON<T>(key: string): Promise<T | null> {
  const raw = localStorage.getItem(PREFIX + key);
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function saveJSON(key: string, value: unknown): Promise<void> {
  localStorage.setItem(PREFIX + key, JSON.stringify(value));
}

export async function remove(key: string): Promise<void> {
  localStorage.removeItem(PREFIX + key);
}
