import { hasLauncher } from './runtime';

/**
 * The Client ID saved in the .env file on this computer (served at /api/settings),
 * so every browser finds it. Skip this when the launcher is unavailable.
 */
export async function loadFileClientId(): Promise<string | null | undefined> {
  if (!hasLauncher) return undefined;
  try {
    const res = await fetch('/api/settings', { cache: 'no-store', signal: AbortSignal.timeout(2000) });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { clientId?: unknown };
    return typeof json.clientId === 'string' ? json.clientId : null;
  } catch {
    return undefined;
  }
}

export async function saveFileClientId(clientId: string | null): Promise<void> {
  if (!hasLauncher) return;
  try {
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId }),
    });
  } catch {
    // The browser copy still holds it.
  }
}
