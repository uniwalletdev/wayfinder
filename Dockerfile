# Wayfinder / Findway (Next.js) — one container for Azure Container Apps or any
# Docker host. Same app Railway builds with Nixpacks today.
#
# Build:
#   docker build \
#     --build-arg NEXT_PUBLIC_SITE_URL=https://findway.ai \
#     --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_... \
#     -t wayfinder .
# Run:
#   docker run -p 3000:3000 --env-file .env wayfinder
#
# Server-side secrets (DATABASE_URL, CLERK_SECRET_KEY, ANTHROPIC_API_KEY, ...)
# are read at runtime, so pass them to the container, not the build.
#
# The routes read data/ and public/ from disk at runtime (process.cwd()), so
# both ship in the image. The Android/iOS shells are not part of this image.

# --- build ---
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# NEXT_PUBLIC_* values are compiled into the client bundle at build time.
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_APP_STORE_PROVIDER_TOKEN
ARG NEXT_PUBLIC_SUPPORT_EMAIL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY \
    NEXT_PUBLIC_APP_STORE_PROVIDER_TOKEN=$NEXT_PUBLIC_APP_STORE_PROVIDER_TOKEN \
    NEXT_PUBLIC_SUPPORT_EMAIL=$NEXT_PUBLIC_SUPPORT_EMAIL \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build && npm prune --omit=dev

# --- runtime ---
FROM node:22-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app ./
USER node
EXPOSE 3000
# next start reads PORT from the environment.
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0"]
