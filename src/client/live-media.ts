import { ConnectionState, Room, RoomEvent } from "livekit-client";
import { setAudioSession } from "./audio-core";

type MediaKind = "audio" | "video";

const AUDIO_OPTIONS = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

const VIDEO_OPTIONS = {
  resolution: { width: 320, height: 240, frameRate: 15 },
  frameRate: { ideal: 15, max: 20 },
};

/** LiveKit room client that keeps the existing Feed MediaStream contract. */
export class LiveMedia {
  readonly streams = new Map<string, MediaStream>();
  /** Players whose audio we hold and who are talking right now. */
  speaking: ReadonlySet<string> = new Set();

  private readonly onChanged: () => void;
  private readonly onError: (message: string) => void;
  private self = "";
  private peers = new Set<string>();
  private allowed = false;
  private localStream: MediaStream | null = null;
  private room: Room | null = null;
  private roomVersion = 0;
  private connectTask: Promise<void> | null = null;
  private connected = false;
  private connectedOnce = false;
  private readonly wants: Record<MediaKind, boolean> = {
    audio: false,
    video: false,
  };
  /** Kinds that were on when the rules shut the media, to turn back on when they reopen. */
  private readonly resumeKinds: Record<MediaKind, boolean> = {
    audio: false,
    video: false,
  };
  private readonly requestVersion: Record<MediaKind, number> = {
    audio: 0,
    video: 0,
  };
  private readonly operations: Record<MediaKind, Promise<void>> = {
    audio: Promise.resolve(),
    video: Promise.resolve(),
  };

  constructor(
    _send: (message: any) => void,
    changed: () => void,
    error: (message: string) => void,
  ) {
    this.onChanged = changed;
    this.onError = error;
  }

  private syncAudioSession(): void {
    setAudioSession(this.wants.audio ? "play-and-record" : "playback");
  }

  /** Who may receive this player's tracks. Undefined means everyone. */
  private audience: string[] | undefined;
  private appliedAudience = "";

  /** LiveKit lets the publisher limit who subscribes, so a wolf's night talk stays among wolves. */
  private applyAudience(): void {
    const room = this.room;
    if (!room || !this.connected) return;
    const key = this.audience ? "only:" + [...this.audience].sort().join(",") : "*";
    if (key === this.appliedAudience) return;
    this.appliedAudience = key;
    try {
      if (this.audience)
        room.localParticipant.setTrackSubscriptionPermissions(
          false,
          this.audience.map((participantIdentity) => ({
            participantIdentity,
            allowAll: true,
          })),
        );
      else room.localParticipant.setTrackSubscriptionPermissions(true);
    } catch {
      this.appliedAudience = "";
    }
  }

  /**
   * Keep the displayed local and remote feeds aligned with game membership.
   * With `resume`, a mic or camera that the rules shut (dealing, night) comes
   * back on by itself when they reopen. The GM needs this, since the GM is
   * the one person who cannot stop to tap the buttons again every phase.
   * `stopTracks` clears opted-in tracks at a public-to-private transition.
   */
  sync(
    self: string,
    peers: string[],
    allowed: boolean,
    resume = false,
    audience?: string[],
    stopTracks = false,
  ): void {
    const nextSelf = String(self ?? "");
    const nextPeers = new Set(
      nextSelf ? peers.map(String).filter((id) => id && id !== nextSelf) : [],
    );
    let changed = false;

    if (nextSelf !== this.self) {
      this.retireRoom();
      this.clearStreams();
      this.self = nextSelf;
      this.localStream = nextSelf ? this.makeStream() : null;
      this.wants.audio = false;
      this.wants.video = false;
      this.resumeKinds.audio = false;
      this.resumeKinds.video = false;
      this.requestVersion.audio += 1;
      this.requestVersion.video += 1;
      this.operations.audio = Promise.resolve();
      this.operations.video = Promise.resolve();
      if (this.self && this.localStream) {
        this.streams.set(this.self, this.localStream);
        changed = true;
      }
    } else if (this.self && !this.localStream) {
      this.localStream = this.makeStream();
      this.streams.set(this.self, this.localStream);
      changed = true;
    }

    for (const id of this.peers) {
      if (!nextPeers.has(id)) {
        const participant = this.room?.remoteParticipants.get(id);
        if (participant) {
          for (const publication of participant.trackPublications.values())
            publication.setSubscribed(false);
        }
        this.removeRemoteStream(id);
        changed = true;
      }
    }
    this.peers = nextPeers;

    if (
      this.self &&
      this.localStream &&
      this.streams.get(this.self) !== this.localStream
    ) {
      this.streams.set(this.self, this.localStream);
      changed = true;
    }
    for (const id of this.peers) {
      if (!this.streams.has(id)) {
        this.streams.set(id, this.makeStream());
        changed = true;
      }
    }

    this.audience = audience;
    this.applyAudience();

    const wasAllowed = this.allowed;
    this.allowed = Boolean(allowed);
    if (wasAllowed && !this.allowed) {
      for (const kind of ["audio", "video"] as const) {
        this.resumeKinds[kind] = resume && this.wants[kind];
        this.wants[kind] = false;
        this.requestVersion[kind] += 1;
        void this.applyKind(kind);
      }
    } else if (!wasAllowed && this.allowed) {
      for (const kind of ["audio", "video"] as const) {
        if (!this.resumeKinds[kind]) continue;
        this.resumeKinds[kind] = false;
        this.wants[kind] = true;
        this.requestVersion[kind] += 1;
        void this.applyKind(kind);
      }
    }

    if (stopTracks) {
      for (const kind of ["audio", "video"] as const) {
        this.resumeKinds[kind] = false;
        this.wants[kind] = false;
        this.requestVersion[kind] += 1;
        void this.applyKind(kind);
      }
    }

    this.syncAudioSession();

    if (this.room && this.connected) {
      changed = this.syncConnectedParticipants(this.room) || changed;
      this.subscribeRemoteTracks(this.room);
    }
    if (changed) this.onChanged();
  }

  /** Join the LiveKit room. The caller can grant room permissions after this resolves. */
  async connect(url: string, token: string): Promise<void> {
    if (!url || !token) {
      const message = "ระบบสื่อยังไม่มีข้อมูลสำหรับเชื่อมต่อห้อง";
      this.reportError(message);
      throw new Error(message);
    }
    if (
      this.room &&
      (this.connectTask || this.room.state === ConnectionState.Connected)
    ) {
      if (this.connectTask) await this.connectTask;
      return;
    }

    const room = new Room({ adaptiveStream: false, dynacast: true });
    const version = ++this.roomVersion;
    this.room = room;
    this.connected = false;
    this.connectedOnce = false;
    this.bindRoom(room, version);

    const task = (async () => {
      try {
        // Subscribe manually after the server grants canSubscribe to this participant.
        await room.connect(url, token, { autoSubscribe: false });
        if (!this.isCurrentRoom(room, version)) {
          await room.disconnect(true);
          return;
        }
        this.connected = room.state === ConnectionState.Connected;
        this.connectedOnce = true;
        if (this.connected) this.onConnected(room, version);
      } catch (error) {
        if (this.isCurrentRoom(room, version)) {
          const message = this.connectError(error);
          this.reportError(message);
          this.room = null;
          this.roomVersion += 1;
          this.connected = false;
          this.connectedOnce = false;
          void room.disconnect(true).catch(() => undefined);
          throw new Error(message);
        }
      }
    })();
    this.connectTask = task;
    try {
      await task;
    } finally {
      if (this.isCurrentRoom(room, version)) this.connectTask = null;
    }
  }

  /** Toggle the local microphone or camera. Both stay off until explicitly enabled. */
  async toggle(kind: MediaKind): Promise<void> {
    const next = !this.wants[kind];
    this.wants[kind] = next;
    this.requestVersion[kind] += 1;

    if (next && !this.allowed) {
      this.wants[kind] = false;
      this.requestVersion[kind] += 1;
      this.reportError("ขณะนี้ยังไม่ได้รับอนุญาตให้เปิดกล้องหรือไมโครโฟน");
      return;
    }

    // Set before capture starts, inside the click gesture.
    this.syncAudioSession();

    const room = this.room;
    // This call runs in the click gesture and unlocks browser audio playback where needed.
    if (room && typeof room.startAudio === "function")
      void room.startAudio().catch(() => undefined);

    await this.applyKind(kind);
  }

  /** Disconnect, stop local device tracks, and release every retained stream. */
  close(): void {
    const hadStreams = this.streams.size > 0;
    this.retireRoom();
    this.clearStreams();
    this.streams.clear();
    this.localStream = null;
    this.self = "";
    this.peers.clear();
    this.allowed = false;
    this.wants.audio = false;
    this.wants.video = false;
    this.requestVersion.audio += 1;
    this.requestVersion.video += 1;
    if (hadStreams) this.onChanged();
  }

  private bindRoom(room: Room, version: number): void {
    room.on(RoomEvent.Connected, () => {
      if (!this.isCurrentRoom(room, version)) return;
      this.connected = true;
      this.connectedOnce = true;
      this.onConnected(room, version);
    });
    room.on(RoomEvent.Reconnecting, () => {
      if (!this.isCurrentRoom(room, version)) return;
      this.connected = false;
      this.onChanged();
    });
    room.on(RoomEvent.Reconnected, () => {
      if (!this.isCurrentRoom(room, version)) return;
      this.connected = true;
      this.connectedOnce = true;
      this.onConnected(room, version);
    });
    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      if (!this.isCurrentRoom(room, version)) return;
      this.connected = state === ConnectionState.Connected;
      if (this.connected) this.onConnected(room, version);
      else this.onChanged();
    });
    room.on(RoomEvent.Disconnected, () => {
      if (!this.isCurrentRoom(room, version)) return;
      const wasConnected = this.connectedOnce;
      this.connected = false;
      this.connectedOnce = false;
      if (wasConnected)
        this.reportError("การเชื่อมต่อสื่อขาดหาย กรุณาออกจากห้องแล้วเข้าใหม่");
      this.onChanged();
    });

    room.on(RoomEvent.ParticipantConnected, (participant) => {
      if (
        !this.isCurrentRoom(room, version) ||
        !this.peers.has(participant.identity)
      )
        return;
      if (!this.streams.has(participant.identity))
        this.streams.set(participant.identity, this.makeStream());
      this.subscribeParticipant(room, participant);
      this.syncConnectedParticipants(room);
      this.onChanged();
    });
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      if (!this.isCurrentRoom(room, version)) return;
      const stream = this.streams.get(participant.identity);
      if (stream) {
        for (const track of stream.getTracks()) stream.removeTrack(track);
      }
      if (!this.peers.has(participant.identity))
        this.streams.delete(participant.identity);
      this.onChanged();
    });
    room.on(RoomEvent.TrackPublished, (publication, participant) => {
      if (
        !this.isCurrentRoom(room, version) ||
        !this.peers.has(participant.identity)
      )
        return;
      if (room.localParticipant.permissions?.canSubscribe === true)
        publication.setSubscribed(true);
    });
    room.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
      if (
        !this.isCurrentRoom(room, version) ||
        !this.peers.has(participant.identity)
      )
        return;
      if (this.addRemoteTrack(participant.identity, track.mediaStreamTrack))
        this.onChanged();
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, _publication, participant) => {
      if (!this.isCurrentRoom(room, version)) return;
      if (this.removeRemoteTrack(participant.identity, track.mediaStreamTrack))
        this.onChanged();
    });
    room.on(RoomEvent.TrackSubscriptionFailed, (_trackSid, participant) => {
      if (
        !this.isCurrentRoom(room, version) ||
        !this.peers.has(participant.identity)
      )
        return;
      this.reportError("รับภาพหรือเสียงจากผู้เล่นไม่สำเร็จ");
    });
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      if (!this.isCurrentRoom(room, version)) return;
      // Only count audio this client holds, so a night-time wolf never shows as speaking to others.
      const next = new Set(
        speakers
          .map((a) => a.identity)
          .filter(
            (id) =>
              (id === this.self || this.peers.has(id)) &&
              this.streams
                .get(id)
                ?.getAudioTracks()
                .some((t) => t.enabled && t.readyState === "live"),
          ),
      );
      this.setSpeaking(next);
    });
    room.on(RoomEvent.TrackMuted, (_publication, participant) => {
      if (!this.isCurrentRoom(room, version)) return;
      if (
        participant.identity === this.self ||
        this.peers.has(participant.identity)
      )
        this.onChanged();
    });
    room.on(RoomEvent.TrackUnmuted, (_publication, participant) => {
      if (!this.isCurrentRoom(room, version)) return;
      if (
        participant.identity === this.self ||
        this.peers.has(participant.identity)
      )
        this.onChanged();
    });
    room.on(RoomEvent.LocalTrackPublished, (publication) => {
      if (!this.isCurrentRoom(room, version)) return;
      if (
        publication.track &&
        this.addLocalTrack(publication.track.mediaStreamTrack)
      )
        this.onChanged();
    });
    room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
      if (!this.isCurrentRoom(room, version)) return;
      const kind = publication.track?.mediaStreamTrack.kind;
      if (kind === "audio" || kind === "video")
        this.removeLocalTracks(kind, true);
      else {
        this.removeLocalTracks("audio", true);
        this.removeLocalTracks("video", true);
      }
      this.onChanged();
    });
    room.on(
      RoomEvent.ParticipantPermissionsChanged,
      (_previous, participant) => {
        if (
          !this.isCurrentRoom(room, version) ||
          participant.identity !== this.self
        )
          return;
        if (participant.permissions?.canSubscribe === true) {
          this.subscribeRemoteTracks(room);
        } else {
          this.unsubscribeRemoteTracks(room);
        }
        for (const kind of ["audio", "video"] as const)
          void this.applyKind(kind);
        this.onChanged();
      },
    );
  }

  private onConnected(room: Room, version: number): void {
    if (!this.isCurrentRoom(room, version)) return;
    this.connected = room.state === ConnectionState.Connected;
    this.connectedOnce = true;
    const changed = this.syncConnectedParticipants(room);
    this.subscribeRemoteTracks(room);
    this.appliedAudience = "";
    this.applyAudience();
    for (const kind of ["audio", "video"] as const) void this.applyKind(kind);
    if (changed || this.connected) this.onChanged();
  }

  private subscribeRemoteTracks(room: Room): void {
    if (room.localParticipant.permissions?.canSubscribe !== true) return;
    for (const id of this.peers) {
      const participant = room.remoteParticipants.get(id);
      if (participant) this.subscribeParticipant(room, participant);
    }
  }

  private unsubscribeRemoteTracks(room: Room): void {
    for (const id of this.peers) {
      const participant = room.remoteParticipants.get(id);
      if (participant) {
        for (const publication of participant.trackPublications.values())
          publication.setSubscribed(false);
      }
      const stream = this.streams.get(id);
      if (!stream) continue;
      for (const track of stream.getTracks()) stream.removeTrack(track);
    }
  }

  private subscribeParticipant(
    room: Room,
    participant: Room["remoteParticipants"] extends Map<string, infer P>
      ? P
      : never,
  ): void {
    if (
      room.localParticipant.permissions?.canSubscribe !== true ||
      !this.peers.has(participant.identity)
    )
      return;
    for (const publication of participant.trackPublications.values())
      publication.setSubscribed(true);
  }

  private syncConnectedParticipants(room: Room): boolean {
    if (room.localParticipant.permissions?.canSubscribe !== true) return false;
    let changed = false;
    for (const id of this.peers) {
      const participant = room.remoteParticipants.get(id);
      if (!participant) continue;
      const subscribedTracks = new Map<string, MediaStreamTrack>();
      for (const publication of participant.trackPublications.values()) {
        const track = publication.track?.mediaStreamTrack;
        if (publication.isSubscribed && track)
          subscribedTracks.set(track.id, track);
      }
      let stream = this.streams.get(id);
      if (!stream) {
        stream = this.makeStream();
        this.streams.set(id, stream);
        changed = true;
      }
      for (const track of stream.getTracks()) {
        if (!subscribedTracks.has(track.id)) {
          stream.removeTrack(track);
          changed = true;
        }
      }
      for (const track of subscribedTracks.values()) {
        if (!stream.getTracks().some((current) => current.id === track.id)) {
          stream.addTrack(track);
          changed = true;
        }
      }
    }
    return changed;
  }

  private async applyKind(kind: MediaKind): Promise<void> {
    const queued = this.operations[kind];
    const operation = queued
      .catch(() => undefined)
      .then(async () => {
        const room = this.room;
        const version = this.roomVersion;
        if (
          !room ||
          !this.connected ||
          room.state !== ConnectionState.Connected
        )
          return;

        const requestVersion = this.requestVersion[kind];
        const requested = this.allowed && this.wants[kind];
        const canPublish =
          room.localParticipant.permissions?.canPublish === true;
        // Keep an opted-in request pending until the server grants publish permission.
        if (requested && !canPublish && !this.hasLocalTrack(kind)) return;
        const enable = requested && canPublish;

        try {
          const publication =
            kind === "audio"
              ? await room.localParticipant.setMicrophoneEnabled(
                  enable,
                  AUDIO_OPTIONS,
                )
              : await room.localParticipant.setCameraEnabled(
                  enable,
                  VIDEO_OPTIONS,
                );
          if (!this.isCurrentRoom(room, version)) return;

          if (enable && publication?.track) {
            this.addLocalTrack(publication.track.mediaStreamTrack);
          } else if (!enable) {
            this.removeLocalTracks(kind, true);
          }
          this.onChanged();
        } catch (error) {
          if (!this.isCurrentRoom(room, version)) return;
          if (requestVersion === this.requestVersion[kind]) {
            if (enable) {
              this.wants[kind] = false;
              this.requestVersion[kind] += 1;
              this.syncAudioSession();
              this.removeLocalTracks(kind, true);
              this.reportError(this.captureError(kind, error));
            } else {
              this.reportError(`ปิด${this.kindLabel(kind)}ไม่สำเร็จ`);
            }
            this.onChanged();
          }
        }

        if (requestVersion !== this.requestVersion[kind])
          void this.applyKind(kind);
      });
    this.operations[kind] = operation;
    await operation;
  }

  private addLocalTrack(track: MediaStreamTrack): boolean {
    const stream = this.localStream;
    if (
      !stream ||
      stream.getTracks().some((existing) => existing.id === track.id)
    )
      return false;
    stream.addTrack(track);
    track.addEventListener(
      "ended",
      () => {
        if (
          !this.localStream
            ?.getTracks()
            .some((current) => current.id === track.id)
        )
          return;
        this.localStream.removeTrack(track);
        this.wants[track.kind as MediaKind] = false;
        this.requestVersion[track.kind as MediaKind] += 1;
        this.onChanged();
        this.reportError(
          `อุปกรณ์${this.kindLabel(track.kind as MediaKind)}หยุดทำงาน`,
        );
      },
      { once: true },
    );
    return true;
  }

  private addRemoteTrack(id: string, track: MediaStreamTrack): boolean {
    if (!this.peers.has(id)) return false;
    let stream = this.streams.get(id);
    if (!stream) {
      stream = this.makeStream();
      this.streams.set(id, stream);
    }
    if (stream.getTracks().some((existing) => existing.id === track.id))
      return false;
    stream.addTrack(track);
    track.addEventListener(
      "ended",
      () => {
        if (this.removeRemoteTrack(id, track)) this.onChanged();
      },
      { once: true },
    );
    return true;
  }

  private removeRemoteTrack(id: string, track: MediaStreamTrack): boolean {
    const stream = this.streams.get(id);
    if (
      !stream ||
      !stream.getTracks().some((current) => current.id === track.id)
    )
      return false;
    stream.removeTrack(track);
    return true;
  }

  private removeRemoteStream(id: string): void {
    const stream = this.streams.get(id);
    if (stream) {
      for (const track of stream.getTracks()) stream.removeTrack(track);
      this.streams.delete(id);
    }
  }

  private removeLocalTracks(kind: MediaKind, stop: boolean): void {
    const stream = this.localStream;
    if (!stream) return;
    for (const track of stream.getTracks()) {
      if (track.kind !== kind) continue;
      stream.removeTrack(track);
      if (stop && track.readyState === "live") track.stop();
    }
  }

  private hasLocalTrack(kind: MediaKind): boolean {
    return Boolean(
      this.localStream?.getTracks().some((track) => track.kind === kind),
    );
  }

  private setSpeaking(next: ReadonlySet<string>): void {
    const same =
      next.size === this.speaking.size &&
      [...next].every((id) => this.speaking.has(id));
    if (same) return;
    this.speaking = next;
    this.onChanged();
  }

  private clearStreams(): void {
    this.speaking = new Set();
    for (const [id, stream] of this.streams) {
      for (const track of stream.getTracks()) {
        stream.removeTrack(track);
        if (id === this.self && track.readyState === "live") track.stop();
      }
    }
    this.streams.clear();
  }

  private retireRoom(): void {
    const room = this.room;
    this.room = null;
    this.roomVersion += 1;
    this.connectTask = null;
    this.connected = false;
    this.connectedOnce = false;
    if (room) void room.disconnect(true).catch(() => undefined);
  }

  private isCurrentRoom(room: Room, version: number): boolean {
    return this.room === room && this.roomVersion === version;
  }

  private makeStream(): MediaStream {
    return new MediaStream();
  }

  private kindLabel(kind: MediaKind): string {
    return kind === "audio" ? "ไมโครโฟน" : "กล้อง";
  }

  private captureError(kind: MediaKind, error: unknown): string {
    const label = this.kindLabel(kind);
    const name =
      error && typeof error === "object" && "name" in error
        ? String(error.name)
        : "";
    if (name === "NotAllowedError" || name === "SecurityError")
      return `ไม่ได้รับอนุญาตให้ใช้${label} กรุณาตรวจสอบสิทธิ์ของเบราว์เซอร์`;
    if (name === "NotFoundError" || name === "DevicesNotFoundError")
      return `ไม่พบ${label}ในอุปกรณ์นี้`;
    if (name === "NotReadableError" || name === "TrackStartError")
      return `${label}กำลังถูกใช้งานโดยแอปอื่น`;
    return `เปิด${label}ไม่สำเร็จ กรุณาตรวจสอบอุปกรณ์แล้วลองอีกครั้ง`;
  }

  private connectError(error: unknown): string {
    const name =
      error && typeof error === "object" && "name" in error
        ? String(error.name)
        : "";
    if (name === "NotAllowedError" || name === "SecurityError")
      return "เบราว์เซอร์ไม่อนุญาตให้เชื่อมต่อระบบสื่อ";
    return "เชื่อมต่อระบบสื่อไม่สำเร็จ กรุณาตรวจสอบเครือข่ายแล้วลองอีกครั้ง";
  }

  private reportError(message: string): void {
    this.onError(message);
  }
}
