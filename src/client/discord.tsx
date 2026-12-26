import { voiceCue } from "../shared/discord";

/** For the GM: who to mute on Discord right now. The game never talks to Discord itself. */
export function DiscordPanel({ phase, silent }: { phase: string; silent: string[] }) {
  const cue = voiceCue(phase, silent);
  return (
    <section className="discordPanel" role="status">
      <small>ไมค์ใน Discord</small>
      <strong>{cue.title}</strong>
      {cue.hint && <span>{cue.hint}</span>}
    </section>
  );
}
