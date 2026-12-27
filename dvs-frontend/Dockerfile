# Three stages: install, build, run. Only the small "standalone" output reaches the final image
# (about 40 MB of app files, no source code, no dev tools), and it runs as a normal user.

# --- 1. dependencies ---------------------------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# --- 2. build ----------------------------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Both are written into the build, so they must be set here (changing them later needs a rebuild):
#   NEXT_PUBLIC_API_BASE_URL  the public address of the API, as the browser sees it
#   DDVS_BACKEND_ORIGIN       where this container reaches the backend inside the Docker network
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8000/api/v1
ARG DDVS_BACKEND_ORIGIN=http://backend:8000
# Optional. When set, the sign-in page offers "Sign in with Google" (same value as the backend's GOOGLE_CLIENT_ID).
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID=
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL
ENV DDVS_BACKEND_ORIGIN=$DDVS_BACKEND_ORIGIN
ENV NEXT_PUBLIC_GOOGLE_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_CLIENT_ID
ENV NODE_ENV=production
RUN npm run build

# --- 3. run ------------------------------------------------------------------------------------
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# The server needs only node. npm, npx, corepack and yarn come with the base image, are never used here, and bring
# their own packages with known weaknesses, so they are removed.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-v* \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

RUN addgroup -g 10001 appgroup && adduser -u 10001 -G appgroup -s /bin/sh -D appuser

# The standalone output has the server and only the packages it needs; the static files and public
# folder are not part of it and are copied in next to it.
COPY --from=build --chown=appuser:appgroup /app/.next/standalone ./
COPY --from=build --chown=appuser:appgroup /app/.next/static ./.next/static
COPY --from=build --chown=appuser:appgroup /app/public ./public

USER appuser
EXPOSE 3000

# /trust is a static page, so this checks that the server is up without depending on the backend.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/trust || exit 1

CMD ["node", "server.js"]
