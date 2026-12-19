# syntax=docker/dockerfile:1
FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json build.ts index.html ./
COPY public ./public
COPY src ./src
RUN bun run build
RUN bun build src/server/server.ts --target=bun --outfile=server.js

FROM oven/bun:1.5.0-distroless
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3210
COPY --from=build /app/server.js ./
COPY --from=build /app/dist ./dist
USER 1000:1000
EXPOSE 3210
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD ["/usr/local/bin/bun", "-e", "const r = await fetch('http://127.0.0.1:' + (process.env.PORT || 3210) + '/'); process.exit(r.ok ? 0 : 1)"]
CMD ["server.js"]
