import {
  AccessToken,
  RoomServiceClient,
  TrackSource,
} from "livekit-server-sdk";
import { MAX_PLAYERS } from "../shared/roles";
const {
  LIVEKIT_URL: url,
  LIVEKIT_API_KEY: key,
  LIVEKIT_API_SECRET: secret,
} = process.env;
if (
  !url ||
  !key ||
  !secret ||
  (!/^wss:\/\//.test(url) && !/^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url))
)
  throw Error(
    "Configure LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET first",
  );
// Browsers get LIVEKIT_URL; the server may reach the SFU through another address (Docker network).
const apiUrl = process.env.LIVEKIT_INTERNAL_URL ?? url;
const service = new RoomServiceClient(apiUrl.replace(/^ws/, "http"), key, secret, {
  requestTimeout: 6,
});
const sources = [TrackSource.CAMERA, TrackSource.MICROPHONE];
export class Conference {
  readonly name = "ww-" + crypto.randomUUID();
  private setup?: Promise<unknown>;
  private queues = new Map<string, Promise<void>>();
  private access = new Map<string, string>();
  private closed = false;
  private closeTask?: Promise<void>;
  async ticket(identity: string) {
    this.setup ??= service
      .createRoom({
        name: this.name,
        // The largest table plus the GM. The game server decides who ever receives a ticket.
        maxParticipants: MAX_PLAYERS + 1,
        emptyTimeout: 180,
        departureTimeout: 120,
      })
      .catch((e) => {
        this.setup = undefined;
        throw e;
      });
    // A reload may follow the previous websocket closing immediately.
    // Finish removing its participant before reusing the same identity.
    await Promise.all([this.setup, this.queues.get(identity)]);
    if (this.closed) throw Error("Conference closed");
    const jwt = new AccessToken(key, secret, { identity, ttl: 90 });
    // A ticket alone cannot receive or publish. Only the current game socket can enable media.
    jwt.addGrant({
      roomJoin: true,
      room: this.name,
      canPublish: false,
      canSubscribe: false,
      canPublishData: false,
    });
    return { type: "ticket", url, token: await jwt.toJwt() };
  }
  private enqueue(id: string, action: () => Promise<void>) {
    const next = (this.queues.get(id) ?? Promise.resolve())
      .then(action)
      .catch(() => {
        console.warn(JSON.stringify({ event: "livekit.operation_failed" }));
      });
    this.queues.set(id, next);
    void next.then(() => {
      if (this.queues.get(id) === next) this.queues.delete(id);
    });
  }
  sync(
    id: string,
    allowed: boolean,
    ack: (ok: boolean) => void,
    joined = false,
    subscribe = true,
  ) {
    const access = [allowed, subscribe].join("/");
    if (
      this.closed ||
      (!joined && (!this.access.has(id) || this.access.get(id) === access))
    )
      return;
    this.access.set(id, access);
    this.enqueue(id, async () => {
      if (this.closed || this.access.get(id) !== access) return;
      try {
        await service.updateParticipant(this.name, id, {
          permission: {
            canPublish: allowed,
            canSubscribe: subscribe,
            canPublishData: false,
            canPublishSources: allowed ? sources : [],
          },
        });
        if (this.access.get(id) === access) ack(true);
      } catch {
        this.access.delete(id);
        await service.removeParticipant(this.name, id).catch(() => {});
        ack(false);
      }
    });
  }
  drop(id: string) {
    this.access.delete(id);
    if (!this.closed && this.setup)
      this.enqueue(id, async () => {
        await service
          .removeParticipant(this.name, id, {
            revokeTokenTs: BigInt(Math.floor(Date.now() / 1000)),
          })
          .catch(() => {});
      });
  }
  close(): Promise<void> {
    if (this.closeTask) return this.closeTask;
    this.closed = true;
    const setup = this.setup;
    if (!setup) return (this.closeTask = Promise.resolve());
    this.closeTask = (async () => {
      await setup.catch(() => undefined);
      if (this.setup !== setup) return;
      await Promise.all(this.queues.values());
      try {
        await service.deleteRoom(this.name);
      } catch {
        console.warn(JSON.stringify({ event: "livekit.room_delete_failed" }));
      }
    })();
    return this.closeTask;
  }
}
