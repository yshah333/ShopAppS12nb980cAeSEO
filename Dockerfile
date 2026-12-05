# Multi-stage build. The same image runs the web app (default CMD) or the
# background worker (`npm run worker`).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
# Headless Chromium for rendered-DOM sampling, matched to the installed
# playwright-core version (set RENDER_ENABLED=false to skip at runtime).
RUN npx playwright-core install --with-deps chromium && rm -rf /root/.npm /var/lib/apt/lists/*
EXPOSE 3000
CMD ["npm", "run", "docker-start"]
