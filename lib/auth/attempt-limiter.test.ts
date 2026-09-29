import { describe, it, expect } from "vitest";
import {
  checkAttempt,
  nextState,
  MAX_FAILURES,
  WINDOW_MS,
  MAX_KEYS,
  isLoginAllowed,
  recordLoginFailure,
  recordLoginSuccess,
} from "./attempt-limiter";

const T0 = 1_000_000;

describe("attempt-limiter — pure core", () => {
  it("allows fresh and undefined state", () => {
    expect(checkAttempt(undefined, T0)).toEqual({ blocked: false, retryAfterSec: 0 });
    expect(checkAttempt({ count: 2, resetAt: T0 + 1000 }, T0)).toEqual({ blocked: false, retryAfterSec: 0 });
  });

  it("blocks after MAX_FAILURES within the window, reporting remaining seconds", () => {
    let state: ReturnType<typeof nextState> | undefined;
    for (let i = 0; i < MAX_FAILURES; i++) state = nextState(state, T0);
    const r = checkAttempt(state, T0 + 60_000);
    expect(r.blocked).toBe(true);
    expect(r.retryAfterSec).toBe(Math.ceil((WINDOW_MS - 60_000) / 1000));
  });

  it("window is anchored at the FIRST failure and never extends", () => {
    let state = nextState(undefined, T0); // anchor at T0
    state = nextState(state, T0 + 10 * 60_000); // 10min later, still inside window
    expect(state.resetAt).toBe(T0 + WINDOW_MS);
  });

  it("expires: after resetAt a new failure re-anchors the window", () => {
    let state: ReturnType<typeof nextState> | undefined;
    for (let i = 0; i < MAX_FAILURES; i++) state = nextState(state, T0);
    expect(checkAttempt(state, T0 + WINDOW_MS).blocked).toBe(false); // at the edge
    const reanchored = nextState(state, T0 + WINDOW_MS + 1);
    expect(reanchored).toEqual({ count: 1, resetAt: T0 + WINDOW_MS + 1 + WINDOW_MS });
  });
});

describe("attempt-limiter — registry", () => {
  const key = `u-${Math.random().toString(36).slice(2)}`; // unique per test run

  it("tracks failures, blocks, and clears on success", () => {
    expect(isLoginAllowed(key, T0).blocked).toBe(false);
    for (let i = 0; i < MAX_FAILURES; i++) recordLoginFailure(key, T0);
    const r = isLoginAllowed(key, T0 + 1000);
    expect(r.blocked).toBe(true);
    expect(r.retryAfterSec).toBeGreaterThan(0);
    recordLoginSuccess(key);
    expect(isLoginAllowed(key, T0 + 1000).blocked).toBe(false);
  });

  it("fails open at the key cap instead of evicting (prune runs first)", () => {
    const t = T0 + 5_000_000; // distinct time so earlier keys are stale
    // Track the victim BEFORE the cap so it holds a live entry.
    for (let i = 0; i < MAX_FAILURES; i++) recordLoginFailure(`${key}-victim`, t);
    expect(isLoginAllowed(`${key}-victim`, t + 1).blocked).toBe(true);
    for (let i = 0; i < MAX_KEYS; i++) {
      recordLoginFailure(`${key}-fill-${i}`, t); // live keys (window from t)
    }
    // At cap with all keys live: the new key is simply not tracked…
    recordLoginFailure(`${key}-overflow`, t);
    expect(isLoginAllowed(`${key}-overflow`, t + 1).blocked).toBe(false);
    // …and the already-tracked victim stays locked — no eviction happened.
    expect(isLoginAllowed(`${key}-victim`, t + 1).blocked).toBe(true);
  });

  it("prunes expired keys on write", () => {
    const stale = `${key}-stale`;
    recordLoginFailure(stale, T0);
    recordLoginFailure(`${key}-later`, T0 + WINDOW_MS + 1); // triggers prune of stale
    expect(isLoginAllowed(stale, T0 + WINDOW_MS + 2).blocked).toBe(false);
  });
});
