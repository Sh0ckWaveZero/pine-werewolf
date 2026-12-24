import { cp, rm } from "node:fs/promises";
import { basename } from "node:path";

const result = await Bun.build({
  entrypoints: ["src/client/main.tsx"],
  target: "browser",
  splitting: true,
  minify: true,
  naming: "[name]-[hash].[ext]",
  // CSS is served from assets/ under both / and /werewolf/.
  // Keep public assets external so relative URLs work from both / and /werewolf/.
  external: ["*.webp", "*.svg"],
});

function asset(ext: string, kind: "entry-point" | "asset") {
  const file = result.outputs.find((out) => out.path.endsWith(ext) && out.kind === kind);
  if (!file) throw Error(`Missing ${ext} entry`);
  return "./assets/" + basename(file.path);
}

const styles = result.outputs
  .filter((out) => out.path.endsWith(".css") && out.kind === "asset")
  .sort((a, b) => Number(basename(b.path).startsWith("main-")) - Number(basename(a.path).startsWith("main-")))
  .map((out) => `<link rel="stylesheet" href="./assets/${basename(out.path)}" />`)
  .join("\n    ");

const html = (await Bun.file("index.html").text())
  .replace("<!-- app-style -->", styles)
  .replace("<!-- app-script -->", `<script type="module" src="${asset(".js", "entry-point")}"></script>`);

await rm("dist", { recursive: true, force: true });
await cp("public", "dist", { recursive: true });
await Promise.all(result.outputs.map((file) => Bun.write("dist/assets/" + basename(file.path), file)));
await Bun.write("dist/index.html", html);
