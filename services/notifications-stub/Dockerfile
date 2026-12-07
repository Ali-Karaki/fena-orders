# Build from the repo root: docker build -f services/notifications-stub/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/notifications-stub/package.json services/notifications-stub/
RUN npm ci -w @fena/notifications-stub --include-workspace-root=false
COPY services/notifications-stub services/notifications-stub
RUN npm run build -w @fena/notifications-stub

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/notifications-stub/package.json services/notifications-stub/
RUN npm ci -w @fena/notifications-stub --include-workspace-root=false --omit=dev && npm cache clean --force
COPY --from=build /app/services/notifications-stub/dist services/notifications-stub/dist
WORKDIR /app/services/notifications-stub
USER node
EXPOSE 4200
CMD ["node", "--enable-source-maps", "dist/main.js"]
