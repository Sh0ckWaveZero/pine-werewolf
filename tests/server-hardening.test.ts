import { describe, expect, it } from "bun:test";
import { parseTrustedProxyIPs, resolveClientIP } from "../src/server/client-ip";
import { CreationQuota } from "../src/server/creation-quota";
import { reconnectDelay } from "../src/client/reconnect";

describe("client IP resolution", () => {
  it("ignores forwarding headers from an untrusted peer", () => {
    expect(
      resolveClientIP("203.0.113.8", "198.51.100.4", new Set(["10.0.0.1"])),
    ).toBe("203.0.113.8");
  });

  it("walks a trusted proxy chain from the nearest hop", () => {
    const trusted = parseTrustedProxyIPs("10.0.0.1, 10.0.0.2");
    expect(
      resolveClientIP("10.0.0.1", "198.51.100.99, 203.0.113.8, 10.0.0.2", trusted),
    ).toBe("203.0.113.8");
  });

  it("falls back to the peer if the forwarded chain is malformed", () => {
    expect(
      resolveClientIP("10.0.0.1", "198.51.100.99, unknown", new Set(["10.0.0.1"])),
    ).toBe("10.0.0.1");
  });
});

describe("room creation quota", () => {
  it("limits each IP independently and resets at the window boundary", () => {
    const quota = new CreationQuota({ limit: 2, windowMs: 1000 });
    expect(quota.consume("192.0.2.1", 100)).toBe(true);
    expect(quota.consume("192.0.2.1", 200)).toBe(true);
    expect(quota.consume("192.0.2.1", 300)).toBe(false);
    expect(quota.consume("192.0.2.2", 300)).toBe(true);
    expect(quota.consume("192.0.2.1", 1100)).toBe(true);
  });

  it("bounds tracked client IPs", () => {
    const quota = new CreationQuota({ limit: 1, maxTrackedIPs: 2 });
    quota.consume("192.0.2.1", 100);
    quota.consume("192.0.2.2", 100);
    quota.consume("192.0.2.3", 100);
    expect(quota.trackedIPCount).toBe(2);
  });
});

describe("websocket reconnect delay", () => {
  it("uses exponential ceilings with jitter and a fixed maximum", () => {
    expect(reconnectDelay(0, () => 0)).toBe(500);
    expect(reconnectDelay(1, () => 1)).toBe(2000);
    expect(reconnectDelay(4, () => 0.5)).toBe(12_000);
    expect(reconnectDelay(99, () => 1)).toBe(30_000);
  });
});
