# Pinned to a concrete Node LTS + Alpine patch version, never `latest` —
# a floating tag means the image (and its vulnerability surface) can change
# out from under a deploy without anyone touching this file.
FROM node:22.11.0-alpine3.20 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22.11.0-alpine3.20 AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22.11.0-alpine3.20 AS runtime
ENV NODE_ENV=production
WORKDIR /app

# Non-root: if the process is ever compromised, it shouldn't have root
# inside the container. Fixed uid/gid keeps it deterministic across builds.
RUN addgroup -S -g 1001 app && adduser -S -u 1001 -G app app

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./

USER app
EXPOSE 8080

# Exec form, not `CMD npm start` / shell form. In shell form, `npm` (or
# `/bin/sh -c`) becomes PID 1 and Node runs as its child; npm does not
# forward SIGTERM to the child process, so `docker stop` / an ECS task stop
# would hit npm, get ignored, and eventually hard-kill Node via SIGKILL
# after the grace period — our graceful-shutdown handler would never run.
# Exec form makes `node` itself PID 1, so it receives SIGTERM directly.
CMD ["node", "dist/server.js"]
