# Multi-stage build. The same image runs the web app (default CMD) or the
# background worker (CMD ["npm", "run", "worker"]).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# Chromium for rendered-DOM sampling (optional; set RENDER_ENABLED=false to skip)
RUN npx --yes playwright@1 install --with-deps chromium && rm -rf /root/.npm
COPY --from=build /app /app
EXPOSE 3000
CMD ["npm", "run", "docker-start"]
