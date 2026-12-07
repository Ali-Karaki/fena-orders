# The SPA, built and served by nginx, which also forwards /api and /stub.
# Build from the repo root: docker build -f web/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/
RUN npm ci -w @fena/web --include-workspace-root=false
COPY web web
RUN npm run build -w @fena/web

FROM nginx:1.29-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
