import { isIP } from "node:net";

function normalizeAddress(value: string): string | undefined {
  let address = value.trim();
  if (address.startsWith("[")) {
    const end = address.indexOf("]");
    if (end < 0 || !/^(:\d+)?$/.test(address.slice(end + 1))) return;
    address = address.slice(1, end);
  }
  if (address.toLowerCase().startsWith("::ffff:")) {
    const ipv4 = address.slice(7);
    if (isIP(ipv4) === 4) address = ipv4;
  }
  return isIP(address) ? address.toLowerCase() : undefined;
}

export function parseTrustedProxyIPs(value = ""): Set<string> {
  return new Set(
    value
      .split(",")
      .map(normalizeAddress)
      .filter((address): address is string => !!address),
  );
}

/** Only trust X-Forwarded-For when the immediate socket peer is configured. */
export function resolveClientIP(
  remoteAddress: string | undefined,
  forwardedFor: string | null,
  trustedProxies: ReadonlySet<string>,
): string | undefined {
  const peer = remoteAddress && normalizeAddress(remoteAddress);
  if (!peer) return;
  if (!trustedProxies.has(peer) || !forwardedFor) return peer;

  const chain = forwardedFor.split(",");
  let client = peer;
  for (let index = chain.length - 1; index >= 0; index--) {
    if (!trustedProxies.has(client)) break;
    const next = normalizeAddress(chain[index]);
    // A malformed nearest hop makes the chain unreliable; keep the safe peer IP.
    if (!next) return peer;
    client = next;
  }
  return client;
}
