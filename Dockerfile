FROM node:20-alpine AS build

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build:cloud

FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV DATA_DIR=/data
ENV CLOUD_TICKS_PER_SECOND=20
ENV CLOUD_AUTOSAVE_MS=60000
ENV CLOUD_STATS_LOG_MS=60000

COPY --from=build /app/dist ./dist
COPY --from=build /app/server-dist ./server-dist

VOLUME ["/data"]
EXPOSE 8787

CMD ["node", "server-dist/cloud-runner.mjs"]
