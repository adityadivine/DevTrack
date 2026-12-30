# Production-like runtime image for DevTrack. The same image can be used in
# local staging, a hosted container platform or a private beta environment.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./backend/
RUN npm --prefix backend ci
COPY backend ./backend
COPY frontend ./frontend
RUN npm --prefix backend run build:blink

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/backend/auth-rate-limit.js /app/backend/mailer.js /app/backend/observability.js /app/backend/server.js ./
COPY --from=build /app/backend/tools ./tools
COPY --from=build /app/frontend /app/frontend
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "tools/healthcheck.js"]
CMD ["node", "server.js"]
