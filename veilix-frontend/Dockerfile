FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

ARG NEXT_PUBLIC_API_URL=http://localhost:8000
ARG NEXT_PUBLIC_WEBAUTHN_RP_ID=
ARG NEXT_PUBLIC_EXTENSION_CHROME_URL=
ARG NEXT_PUBLIC_EXTENSION_FIREFOX_URL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_WEBAUTHN_RP_ID=$NEXT_PUBLIC_WEBAUTHN_RP_ID \
    NEXT_PUBLIC_EXTENSION_CHROME_URL=$NEXT_PUBLIC_EXTENSION_CHROME_URL \
    NEXT_PUBLIC_EXTENSION_FIREFOX_URL=$NEXT_PUBLIC_EXTENSION_FIREFOX_URL \
    NEXT_TELEMETRY_DISABLED=1

RUN npm run build

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33

WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
RUN mkdir -p .next/cache && chown node:node .next/cache

USER node

EXPOSE 3000

CMD ["node", "server.js"]
