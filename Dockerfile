# ── Stage 1: Build Frontend SPA + Server Bundle + Native SQLite Addon ────────
FROM node:20-alpine AS builder

RUN apk add --no-cache python3 make g++

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ── Stage 2: Lean Sovereign Production Container ─────────────────────────────
FROM node:20-alpine AS runner

RUN apk add --no-cache su-exec wget

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=6767
ENV DATA_DIR=/app/data

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY migrations ./migrations
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /app/data

EXPOSE 6767

HEALTHCHECK --interval=15s --timeout=10s --retries=5 --start-period=15s \
  CMD sh -c 'case "$(printf "%s" "${TLS_ENABLED:-true}" | tr "[:upper:]" "[:lower:]")" in false|0|no) wget -qO- "http://localhost:${PORT:-6767}/api/health" ;; *) wget --no-check-certificate -qO- "https://localhost:${PORT:-6767}/api/health" ;; esac' || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "dist/server.cjs"]
