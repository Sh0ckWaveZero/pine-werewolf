import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: {
    // Upstream livekit-client ships a single pre-bundled ~640 kB ESM file;
    // it is lazy-loaded only after entering a room.
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      onLog(level, log, defaultHandler) {
        const file = log.id ?? log.loc?.file ?? "";
        if (
          log.code === "MODULE_LEVEL_DIRECTIVE" &&
          log.message.includes('"use client"') &&
          (file.includes("node_modules") ||
            log.message.includes("node_modules"))
        ) {
          return;
        }
        defaultHandler(level, log);
      },
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            {
              name: "livekit",
              test: /node_modules[\\/]livekit-client[\\/]/,
            },
          ],
        },
      },
    },
  },
});
