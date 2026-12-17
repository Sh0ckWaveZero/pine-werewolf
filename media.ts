type MediaKind = "audio" | "video";

type PeerState = {
  id: string;
  pc: RTCPeerConnection;
  senders: Map<MediaKind, RTCRtpSender>;
  replaceQueues: Map<MediaKind, Promise<void>>;
  remoteStream: MediaStream;
  polite: boolean;
  offerStarted: boolean;
  makingOffer: boolean;
  settingRemoteAnswer: boolean;
  ignoreOffer: boolean;
  remoteDescriptionSet: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  signalQueue: Promise<void>;
  closed: boolean;
  failedReported: boolean;
};

const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 320, max: 426 },
  height: { ideal: 240, max: 240 },
  frameRate: { ideal: 15, max: 20 },
};

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

/** A small native WebRTC mesh for a room of up to nine participants. */
export class Media {
  readonly streams = new Map<string, MediaStream>();

  private readonly sendMessage: (msg: any) => void;
  private readonly onChanged: () => void;
  private readonly onError: (msg: string) => void;
  private self = "";
  private allowed = false;
  private localStream: MediaStream | null = null;
  private audioTrack: MediaStreamTrack | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private readonly peers = new Map<string, PeerState>();
  private readonly wants: Record<MediaKind, boolean> = {
    audio: false,
    video: false,
  };
  private readonly requestVersion: Record<MediaKind, number> = {
    audio: 0,
    video: 0,
  };

  constructor(
    send: (msg: any) => void,
    changed: () => void,
    error: (msg: string) => void,
  ) {
    this.sendMessage = send;
    this.onChanged = changed;
    this.onError = error;
  }

  /** Keep peer connections aligned with the room membership and publish permission. */
  sync(self: string, peers: string[], allowed: boolean): void {
    const nextSelf = String(self ?? "");
    const nextPeers = new Set(
      nextSelf ? peers.map(String).filter((id) => id && id !== nextSelf) : [],
    );
    let streamsChanged = false;

    if (nextSelf !== this.self) {
      this.closePeers();
      this.stopLocalKinds(["audio", "video"], false);
      this.streams.clear();
      this.localStream = this.makeStream();
      this.self = nextSelf;
      if (this.localStream && this.self) {
        this.streams.set(this.self, this.localStream);
        streamsChanged = true;
      }
    } else if (!this.localStream && nextSelf) {
      this.localStream = this.makeStream();
      if (this.localStream) {
        this.streams.set(this.self, this.localStream);
        streamsChanged = true;
      }
    }

    for (const id of this.peers.keys()) {
      if (!nextPeers.has(id)) {
        this.closePeer(id);
        this.streams.delete(id);
        streamsChanged = true;
      }
    }

    const wasAllowed = this.allowed;
    this.allowed = Boolean(allowed);
    if (wasAllowed && !this.allowed) {
      this.stopLocalKinds(["audio", "video"], false);
      streamsChanged = true;
    }

    if (typeof RTCPeerConnection === "undefined") {
      if (nextPeers.size)
        this.reportError("WebRTC is unavailable in this browser.");
    } else {
      const addedPeers: PeerState[] = [];
      for (const id of nextPeers) {
        if (this.peers.has(id)) continue;
        const peer = this.createPeer(id);
        if (peer) {
          this.peers.set(id, peer);
          this.streams.set(id, peer.remoteStream);
          streamsChanged = true;
          addedPeers.push(peer);
          if (!peer.polite) void this.makeOffer(peer);
        }
      }

      if (this.allowed) {
        for (const peer of addedPeers) {
          if (this.audioTrack)
            void this.replacePeerTrack(peer, "audio", this.audioTrack);
          if (this.videoTrack)
            void this.replacePeerTrack(peer, "video", this.videoTrack);
        }
      }
    }

    if (streamsChanged) this.onChanged();
  }

  /** Accept an offer, answer, or ICE candidate forwarded by the room server. */
  signal(from: string, data: any): Promise<void> {
    const peer = this.peers.get(String(from));
    if (!peer || peer.closed || !data) return Promise.resolve();

    const next = peer.signalQueue.then(() => this.processSignal(peer, data));
    peer.signalQueue = next.catch(() => undefined);
    return next;
  }

  /** Toggle the local microphone or camera. Both start off until the player opts in. */
  async toggle(kind: MediaKind): Promise<void> {
    const next = !this.wants[kind];
    this.wants[kind] = next;
    const version = ++this.requestVersion[kind];

    if (!next) {
      this.stopLocalKind(kind, true);
      return;
    }

    if (!this.allowed) {
      this.wants[kind] = false;
      this.reportError("Camera and microphone are disabled for this phase.");
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      this.wants[kind] = false;
      this.reportError(
        "Camera and microphone access is unavailable in this browser or context.",
      );
      return;
    }

    try {
      const constraints: MediaStreamConstraints =
        kind === "audio"
          ? { audio: AUDIO_CONSTRAINTS, video: false }
          : { audio: false, video: VIDEO_CONSTRAINTS };
      const captured = await navigator.mediaDevices.getUserMedia(constraints);
      const track =
        (kind === "audio"
          ? captured.getAudioTracks()
          : captured.getVideoTracks())[0] ?? null;

      for (const extra of captured.getTracks()) {
        if (extra !== track) extra.stop();
      }

      if (!track)
        throw new Error(`No ${kind} track was returned by the browser.`);
      if (
        !this.allowed ||
        !this.wants[kind] ||
        version !== this.requestVersion[kind]
      ) {
        track.stop();
        return;
      }

      const stream = this.ensureLocalStream();
      if (!stream) {
        track.stop();
        this.wants[kind] = false;
        this.reportError("Media streams are unavailable in this browser.");
        return;
      }

      if (kind === "audio") this.audioTrack = track;
      else this.videoTrack = track;
      stream.addTrack(track);
      track.addEventListener(
        "ended",
        () => this.handleLocalTrackEnded(kind, track),
        { once: true },
      );
      await this.replaceTrack(kind, track);
      if (this.wants[kind] && version === this.requestVersion[kind])
        this.onChanged();
    } catch (error) {
      if (version !== this.requestVersion[kind] || !this.wants[kind]) return;
      this.wants[kind] = false;
      this.reportError(this.captureError(kind, error));
    }
  }

  /** Close all peer connections and release any local device tracks. */
  close(): void {
    const hadStreams =
      this.streams.size > 0 || Boolean(this.audioTrack || this.videoTrack);
    this.closePeers();
    this.stopLocalKinds(["audio", "video"], false);
    this.streams.clear();
    this.localStream = null;
    this.self = "";
    this.allowed = false;
    this.wants.audio = false;
    this.wants.video = false;
    if (hadStreams) this.onChanged();
  }

  private createPeer(id: string): PeerState | null {
    try {
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      });
      const remoteStream = this.makeStream();
      if (!remoteStream) {
        pc.close();
        this.reportError("Media streams are unavailable in this browser.");
        return null;
      }

      const senders = new Map<MediaKind, RTCRtpSender>();
      // Only the offerer creates transceivers. The answerer reuses the offered media sections.
      if (this.self < id) {
        for (const kind of ["audio", "video"] as const)
          senders.set(
            kind,
            pc.addTransceiver(kind, { direction: "sendrecv" }).sender,
          );
      }
      const peer: PeerState = {
        id,
        pc,
        senders,
        replaceQueues: new Map(),
        remoteStream,
        // Lexical ordering elects exactly one initial offerer on both clients.
        polite: this.self > id,
        offerStarted: false,
        makingOffer: false,
        settingRemoteAnswer: false,
        ignoreOffer: false,
        remoteDescriptionSet: false,
        pendingCandidates: [],
        signalQueue: Promise.resolve(),
        closed: false,
        failedReported: false,
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !this.isCurrent(peer)) return;
        this.emitSignal(id, event.candidate.toJSON());
      };

      pc.ontrack = (event) => {
        if (!this.isCurrent(peer)) return;
        const track = event.track;
        if (
          !remoteStream.getTracks().some((existing) => existing.id === track.id)
        ) {
          remoteStream.addTrack(track);
          track.addEventListener(
            "ended",
            () => {
              if (!this.isCurrent(peer)) return;
              remoteStream.removeTrack(track);
              this.onChanged();
            },
            { once: true },
          );
          track.addEventListener("mute", () => this.notifyPeerTrackState(peer));
          track.addEventListener("unmute", () =>
            this.notifyPeerTrackState(peer),
          );
          this.onChanged();
        }
      };

      pc.onconnectionstatechange = () => {
        if (!this.isCurrent(peer)) return;
        if (pc.connectionState === "failed" && !peer.failedReported) {
          peer.failedReported = true;
          this.reportError(
            `Could not establish a media connection with ${id}.`,
          );
        }
      };

      return peer;
    } catch (error) {
      this.reportError(
        `Could not create a media connection with ${id}: ${this.errorText(error)}`,
      );
      return null;
    }
  }

  private async makeOffer(peer: PeerState): Promise<void> {
    if (peer.offerStarted || !this.isCurrent(peer)) return;
    peer.offerStarted = true;
    try {
      peer.makingOffer = true;
      const offer = await peer.pc.createOffer();
      if (!this.isCurrent(peer)) return;
      await peer.pc.setLocalDescription(offer);
      if (!this.isCurrent(peer) || !peer.pc.localDescription) return;
      this.emitDescription(peer);
    } catch (error) {
      if (this.isCurrent(peer))
        this.reportError(
          `Could not start a media connection with ${peer.id}: ${this.errorText(error)}`,
        );
    } finally {
      peer.makingOffer = false;
    }
  }

  private async processSignal(peer: PeerState, data: any): Promise<void> {
    if (!this.isCurrent(peer)) return;

    try {
      if (
        typeof data.type === "string" &&
        (data.type === "offer" || data.type === "answer")
      ) {
        const description = data as RTCSessionDescriptionInit;
        const readyForOffer =
          !peer.makingOffer &&
          (peer.pc.signalingState === "stable" || peer.settingRemoteAnswer);
        const offerCollision = description.type === "offer" && !readyForOffer;
        peer.ignoreOffer = !peer.polite && offerCollision;
        if (peer.ignoreOffer) return;

        if (offerCollision && peer.polite) {
          await peer.pc.setLocalDescription({ type: "rollback" });
        }

        peer.settingRemoteAnswer = description.type === "answer";
        await peer.pc.setRemoteDescription(description);
        peer.settingRemoteAnswer = false;
        peer.remoteDescriptionSet = true;
        await this.flushCandidates(peer);

        if (description.type === "offer") {
          for (const transceiver of peer.pc.getTransceivers()) {
            const kind = transceiver.receiver.track.kind;
            if (kind !== "audio" && kind !== "video") continue;
            transceiver.direction = "sendrecv";
            peer.senders.set(kind, transceiver.sender);
            const track = kind === "audio" ? this.audioTrack : this.videoTrack;
            if (this.allowed && track)
              await this.replacePeerTrack(peer, kind, track);
          }
          await peer.pc.setLocalDescription(await peer.pc.createAnswer());
          if (this.isCurrent(peer)) this.emitDescription(peer);
        }
        return;
      }

      if ("candidate" in Object(data)) {
        const candidate = data as RTCIceCandidateInit;
        if (!peer.remoteDescriptionSet) {
          if (peer.pendingCandidates.length < 128)
            peer.pendingCandidates.push(candidate);
          return;
        }
        if (!peer.ignoreOffer) await peer.pc.addIceCandidate(candidate);
      }
    } catch (error) {
      if (this.isCurrent(peer) && !peer.ignoreOffer) {
        this.reportError(
          `Media signaling with ${peer.id} failed: ${this.errorText(error)}`,
        );
      }
    }
  }

  private async flushCandidates(peer: PeerState): Promise<void> {
    const candidates = peer.pendingCandidates.splice(0);
    for (const candidate of candidates) {
      if (!this.isCurrent(peer)) return;
      try {
        await peer.pc.addIceCandidate(candidate);
      } catch (error) {
        if (!peer.ignoreOffer) throw error;
      }
    }
  }

  private emitDescription(peer: PeerState): void {
    const description = peer.pc.localDescription;
    if (!description || !this.isCurrent(peer)) return;
    this.emitSignal(peer.id, { type: description.type, sdp: description.sdp });
  }

  private emitSignal(to: string, data: any): void {
    try {
      this.sendMessage({ type: "signal", to, data });
    } catch (error) {
      this.reportError(
        `Could not send media signaling to ${to}: ${this.errorText(error)}`,
      );
    }
  }

  private async replaceTrack(
    kind: MediaKind,
    track: MediaStreamTrack | null,
  ): Promise<void> {
    const replacements = [...this.peers.values()].map((peer) =>
      this.replacePeerTrack(peer, kind, track),
    );
    await Promise.all(replacements);
  }

  private replacePeerTrack(
    peer: PeerState,
    kind: MediaKind,
    track: MediaStreamTrack | null,
  ): Promise<void> {
    const previous = peer.replaceQueues.get(kind) ?? Promise.resolve();
    const replacement = previous
      .catch(() => undefined)
      .then(async () => {
        const sender = peer.senders.get(kind);
        if (!sender || !this.isCurrent(peer)) return;
        try {
          await sender.replaceTrack(track);
        } catch (error) {
          if (this.isCurrent(peer)) {
            this.reportError(
              `Could not send ${kind} to ${peer.id}: ${this.errorText(error)}`,
            );
          }
        }
      });
    peer.replaceQueues.set(kind, replacement);
    return replacement;
  }

  private stopLocalKind(kind: MediaKind, notify: boolean): void {
    this.wants[kind] = false;
    this.requestVersion[kind] += 1;
    const track = kind === "audio" ? this.audioTrack : this.videoTrack;
    if (!track) return;

    if (kind === "audio") this.audioTrack = null;
    else this.videoTrack = null;
    this.localStream?.removeTrack(track);
    track.stop();
    void this.replaceTrack(kind, null);
    if (notify) this.onChanged();
  }

  private stopLocalKinds(kinds: MediaKind[], notify: boolean): void {
    let changed = false;
    for (const kind of kinds) {
      this.wants[kind] = false;
      this.requestVersion[kind] += 1;
      const track = kind === "audio" ? this.audioTrack : this.videoTrack;
      if (!track) continue;
      if (kind === "audio") this.audioTrack = null;
      else this.videoTrack = null;
      this.localStream?.removeTrack(track);
      track.stop();
      void this.replaceTrack(kind, null);
      changed = true;
    }
    if (notify && changed) this.onChanged();
  }

  private handleLocalTrackEnded(
    kind: MediaKind,
    track: MediaStreamTrack,
  ): void {
    const current = kind === "audio" ? this.audioTrack : this.videoTrack;
    if (current !== track) return;
    if (kind === "audio") this.audioTrack = null;
    else this.videoTrack = null;
    this.wants[kind] = false;
    this.requestVersion[kind] += 1;
    this.localStream?.removeTrack(track);
    void this.replaceTrack(kind, null);
    this.onChanged();
    this.reportError(
      `The ${kind === "audio" ? "microphone" : "camera"} stopped unexpectedly.`,
    );
  }

  private closePeer(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.closed = true;
    peer.pc.onicecandidate = null;
    peer.pc.ontrack = null;
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    this.peers.delete(id);
  }

  private closePeers(): void {
    for (const id of [...this.peers.keys()]) this.closePeer(id);
  }

  private isCurrent(peer: PeerState): boolean {
    return !peer.closed && this.peers.get(peer.id) === peer;
  }

  private notifyPeerTrackState(peer: PeerState): void {
    if (this.isCurrent(peer)) this.onChanged();
  }

  private makeStream(): MediaStream | null {
    if (typeof MediaStream === "undefined") return null;
    return new MediaStream();
  }

  private ensureLocalStream(): MediaStream | null {
    if (!this.localStream) {
      this.localStream = this.makeStream();
      if (this.localStream && this.self)
        this.streams.set(this.self, this.localStream);
    }
    return this.localStream;
  }

  private captureError(kind: MediaKind, error: unknown): string {
    const label = kind === "audio" ? "microphone" : "camera";
    const name = this.errorName(error);
    if (name === "NotAllowedError" || name === "SecurityError") {
      return `Permission to use the ${label} was denied.`;
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return `No ${label} was found.`;
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return `The ${label} is already in use by another app.`;
    }
    return `Could not access the ${label}: ${this.errorText(error)}`;
  }

  private errorName(error: unknown): string {
    if (error && typeof error === "object" && "name" in error)
      return String(error.name);
    return "";
  }

  private errorText(error: unknown): string {
    if (error instanceof Error && error.message) return error.message;
    return String(error || "unknown error");
  }

  private reportError(message: string): void {
    this.onError(message);
  }
}
