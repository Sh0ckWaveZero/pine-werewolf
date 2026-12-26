import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { sharedAudio } from "./audio-core";
import { playScene, type Scene } from "./scene-audio";

export function SceneSound({ scene, started }: { scene: Scene; started?: number }) {
  const button = useRef<HTMLButtonElement>(null);
  const [origin] = useState(() => started ?? performance.now());
  const [enabled, setEnabled] = useState(() => localStorage.getItem("ww-scene-sound") !== "off");
  useEffect(() => {
    if (!enabled) return;
    const audio = sharedAudio();
    if (!audio) return;
    const dialog = button.current?.closest("dialog");
    let stop: (() => void) | undefined;
    function begin() {
      if (audio?.state === "running" && !stop) {
        stop = playScene(audio, scene, (performance.now() - origin) / 1000);
      }
    }
    function cleanup() {
      audio?.removeEventListener("statechange", begin);
      stop?.();
      stop = undefined;
    }
    begin();
    audio.addEventListener("statechange", begin);
    dialog?.addEventListener("close", cleanup);
    return () => {
      dialog?.removeEventListener("close", cleanup);
      cleanup();
    };
  }, [enabled, origin, scene]);
  return (
    <button
      ref={button}
      className="sceneSound"
      aria-label={enabled ? "ปิดเสียงฉาก" : "เปิดเสียงฉาก"}
      onClick={() => {
        if (!enabled) sharedAudio();
        localStorage.setItem("ww-scene-sound", enabled ? "off" : "on");
        setEnabled(!enabled);
      }}
    >
      {enabled ? <Volume2 /> : <VolumeX />}
    </button>
  );
}
