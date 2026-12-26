import { DEFAULT_STAKES, isValidEmail, normalizeStakes, type Stakes } from "../shared/stakes.js";

export interface Session {
  email: string;
  nickname: string;
  guest: boolean;
  stakes: Stakes;
}

const KEY = "mj-session";

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed.email || !isValidEmail(parsed.email)) return null;
    return {
      email: parsed.email.trim(),
      nickname: (parsed.nickname ?? "").trim(),
      guest: Boolean(parsed.guest),
      stakes: normalizeStakes(parsed.stakes?.di, parsed.stakes?.tai),
    };
  } catch {
    return null;
  }
}

export function saveSession(session: Session): void {
  localStorage.setItem(
    KEY,
    JSON.stringify({
      email: session.email.trim(),
      nickname: session.nickname.trim(),
      guest: session.guest,
      stakes: normalizeStakes(session.stakes.di, session.stakes.tai),
    }),
  );
  localStorage.setItem("mj-nick", session.nickname.trim());
}

export function clearSession(): void {
  localStorage.removeItem(KEY);
}

export function guestEmail(): string {
  return "guest@demo.local";
}

export function emptySession(): Session {
  return { email: "", nickname: "", guest: false, stakes: { ...DEFAULT_STAKES } };
}
