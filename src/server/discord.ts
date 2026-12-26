import type { MicError } from "../shared/discord";

const API = "https://discord.com/api/v10";

export function botConfig() {
  const token = process.env.DISCORD_BOT_TOKEN?.trim(), server = process.env.DISCORD_SERVER_ID?.trim();
  return token && server ? { token, server } : undefined;
}

type Job = { mute: boolean; tries: number; done: ((error?: MicError) => void)[] };

/** Server-mutes people with the bot, one request at a time. A newer order for the same person replaces the one still waiting. Muted people are deafened too, so nobody listens in at night. */
export class Microphones {
  private readonly waiting = new Map<string, Job>();
  private running = false;
  constructor(private readonly bot: { token: string; server: string }) {}

  /** Resolves to nothing once Discord has done it, or to the reason it did not. */
  set(user: string, mute: boolean): Promise<MicError | undefined> {
    return new Promise((resolve) => {
      this.queue(user, { mute, tries: 0, done: [resolve] });
      void this.run();
    });
  }

  private queue(user: string, job: Job) {
    const older = this.waiting.get(user);
    this.waiting.set(user, older ? { ...job, done: [...older.done, ...job.done] } : job);
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    for (let next; (next = this.waiting.entries().next().value); ) {
      const [user, job] = next;
      this.waiting.delete(user);
      const result = await this.send(user, job.mute);
      if (typeof result === "number" && job.tries < 4) {
        const newer = this.waiting.get(user);
        if (newer) newer.done.unshift(...job.done);
        else this.waiting.set(user, { ...job, tries: job.tries + 1 });
        await Bun.sleep(result);
        continue;
      }
      for (const done of job.done) done(typeof result === "number" ? "busy" : result);
    }
    this.running = false;
  }

  /** A number means Discord wants us to wait that many milliseconds and try again. */
  private async send(user: string, mute: boolean): Promise<MicError | number | undefined> {
    try {
      const response = await fetch(`${API}/guilds/${this.bot.server}/members/${user}`, {
        method: "PATCH",
        headers: {
          Authorization: "Bot " + this.bot.token,
          "Content-Type": "application/json",
          "User-Agent": "DiscordBot (werewolf, 1.0)",
          "X-Audit-Log-Reason": "Werewolf game master",
        },
        body: JSON.stringify({ mute, deaf: mute }),
        signal: AbortSignal.timeout(8000),
      });
      if (response.ok) return undefined;
      return await this.muteFailure(response);
    } catch {
      console.warn(JSON.stringify({ event: "discord.mute_failed", status: 0, code: 0 }));
      return "failed";
    }
  }

  private async muteFailure(response: Response): Promise<MicError | number> {
    const body = (await response.json().catch(() => ({}))) as { code?: number; retry_after?: number };
    if (response.status === 429) return Math.min(10, Math.max(0.05, Number(body.retry_after) || 1)) * 1000;
    if (body.code === 40032) return "notInVoice";
    if (body.code === 10007) return "notInServer";
    console.warn(JSON.stringify({ event: "discord.mute_failed", status: response.status, code: body.code ?? 0 }));
    return response.status === 401 || response.status === 403 || body.code === 10004 ? "botRefused" : "failed";
  }
}
