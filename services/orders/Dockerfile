# The Orders service image: one image, three entrypoints (api, worker, migrate/seed scripts).
# Build from the repo root: docker build -f services/orders/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/orders/package.json services/orders/
RUN npm ci -w @fena/orders --include-workspace-root=false
COPY services/orders services/orders
RUN npm run build -w @fena/orders

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/orders/package.json services/orders/
RUN npm ci -w @fena/orders --include-workspace-root=false --omit=dev && npm cache clean --force
COPY --from=build /app/services/orders/dist services/orders/dist
WORKDIR /app/services/orders
USER node
EXPOSE 4100
CMD ["node", "--enable-source-maps", "dist/main.api.js"]
