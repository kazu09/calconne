FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY server/package*.json ./server/
COPY client/package*.json ./client/
RUN npm ci --prefix server && npm ci --prefix client
COPY shared ./shared
COPY server ./server
COPY client ./client
RUN npm --prefix server run build && npm --prefix client run build && npm prune --prefix server --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app/server
ENV NODE_ENV=production HOST=0.0.0.0 CALCONNE_HOME=/var/lib/calconne CLIENT_DIST=/app/client/dist
RUN mkdir -p /var/lib/calconne && chown node:node /var/lib/calconne
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/client/dist /app/client/dist
COPY server/config.json server/package.json ./
USER node
EXPOSE 3000
CMD ["node","dist/server/src/index.js"]
