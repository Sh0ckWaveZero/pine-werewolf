import { RoomServiceClient, TokenVerifier } from "livekit-server-sdk";
import assert from "node:assert/strict";
import { Conference } from "../../src/server/live-server";
const {
  LIVEKIT_URL: url,
  LIVEKIT_API_KEY: key,
  LIVEKIT_API_SECRET: secret,
} = process.env;
const api = new RoomServiceClient(url!.replace(/^ws/, "http"), key, secret);
const verifier = new TokenVerifier(key!, secret!);
const conference = new Conference();
try {
  const identities = Array.from({ length: 9 }, () => crypto.randomUUID());
  const tickets = await Promise.all(
    identities.map((id) => conference.ticket(id)),
  );
  for (const [i, t] of tickets.entries()) {
    const claims = await verifier.verify(t.token);
    assert.equal(claims.sub, identities[i]);
    assert.equal(claims.video?.room, conference.name);
    assert.equal(claims.video?.roomJoin, true);
    assert.equal(claims.video?.canPublish, false);
    assert.equal(claims.video?.canSubscribe, false);
    assert.equal(claims.video?.canPublishData, false);
    assert.equal(claims.video?.roomAdmin, undefined);
  }
  const rooms = await api.listRooms([conference.name]);
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].maxParticipants, 9);
  console.log(
    "PASS: 9 scoped LiveKit tickets, default deny and SFU room capacity",
  );
} finally {
  await api.deleteRoom(conference.name);
}
