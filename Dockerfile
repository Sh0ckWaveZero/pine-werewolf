# syntax=docker/dockerfile:1
FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json build.ts index.html ./
COPY public ./public
COPY src ./src
RUN bun run build

FROM oven/bun:1.5.0 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3210
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY --from=build /app/dist ./dist
USER bun
EXPOSE 3210
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD bun -e "const r = await fetch('http://127.0.0.1:' + (process.env.PORT || 3210) + '/'); process.exit(r.ok ? 0 : 1)"
CMD ["bun", "src/server/server.ts"]
