export {};

if (process.argv.includes("--health")) {
  const port = process.env.PORT || 3210;
  const response = await fetch(`http://127.0.0.1:${port}/health`, {
    signal: AbortSignal.timeout(2000),
  });
  process.exit(response.ok ? 0 : 1);
} else {
  await import("./server");
}
