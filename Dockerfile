# syntax=docker/dockerfile:1
FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json build.ts index.html ./
COPY public ./public
COPY src ./src
RUN bun run build
RUN bun build src/server/standalone.ts --compile --trim --outfile=werewolf
RUN mkdir -p /app/data && chmod 700 /app/data

FROM gcr.io/distroless/cc-debian12:nonroot
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3210
COPY --from=build /app/werewolf ./
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
COPY --from=build --chown=1000:1000 /app/data ./data
USER 1000:1000
EXPOSE 3210
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD ["/app/werewolf", "--health"]
ENTRYPOINT ["/app/werewolf"]
