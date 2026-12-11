FROM node:22-alpine@sha256:4f54fe09f270b4e0cc2883693cdda1b93f4d6d8ef4983ba7c41ea82d808d3c0b AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

ARG NEXT_PUBLIC_API_URL=http://localhost:8000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_TELEMETRY_DISABLED=1

RUN npm run build && npm prune --omit=dev

FROM node:22-alpine@sha256:4f54fe09f270b4e0cc2883693cdda1b93f4d6d8ef4983ba7c41ea82d808d3c0b

WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=build --chown=node:node /app ./

USER node

EXPOSE 3000

CMD ["node", "node_modules/next/dist/bin/next", "start"]
