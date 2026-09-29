// In-memory login attempt limiter for password login (no Redis — locked
// decision). Keyed by normalized username: behind docker/nginx the socket IP
// is the proxy, so per-username is the only reliable dimension; the
// victim-lockout trade-off (spraying a known name) is accepted for an internal
// tool. Window is anchored at the FIRST failure and never extended; success
// clears the key. The Map is pruned on write and hard-capped — at the cap it
// fails OPEN (stops tracking new keys) rather than evicting, because eviction
// would let an attacker churn keys to un-lock a victim. Per-process only;
// prod runs one standalone container.

export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_KEYS = 1000;

export interface AttemptState {
  count: number;
  resetAt: number; // ms epoch, fixed at first failure
}

export function checkAttempt(
  state: AttemptState | undefined,
  nowMs: number,
): { blocked: boolean; retryAfterSec: number } {
  if (!state || nowMs >= state.resetAt) return { blocked: false, retryAfterSec: 0 };
  if (state.count >= MAX_FAILURES) {
    return { blocked: true, retryAfterSec: Math.ceil((state.resetAt - nowMs) / 1000) };
  }
  return { blocked: false, retryAfterSec: 0 };
}

export function nextState(state: AttemptState | undefined, nowMs: number): AttemptState {
  if (!state || nowMs >= state.resetAt) {
    return { count: 1, resetAt: nowMs + WINDOW_MS };
  }
  return { count: state.count + 1, resetAt: state.resetAt };
}

// --- registry (globalThis singleton, cf. lib/prisma.ts; survives dev HMR) ---

interface LimiterRegistry {
  attempts: Map<string, AttemptState>;
}

const g = globalThis as typeof globalThis & { __loginAttempts?: LimiterRegistry };
const registry: LimiterRegistry = (g.__loginAttempts ??= { attempts: new Map() });

function prune(nowMs: number): void {
  for (const [key, state] of registry.attempts) {
    if (nowMs >= state.resetAt) registry.attempts.delete(key);
  }
}

export function isLoginAllowed(key: string, nowMs: number = Date.now()) {
  prune(nowMs);
  return checkAttempt(registry.attempts.get(key), nowMs);
}

export function recordLoginFailure(key: string, nowMs: number = Date.now()): void {
  prune(nowMs);
  if (!registry.attempts.has(key) && registry.attempts.size >= MAX_KEYS) return; // fail-open
  registry.attempts.set(key, nextState(registry.attempts.get(key), nowMs));
}

export function recordLoginSuccess(key: string): void {
  registry.attempts.delete(key);
}
