FROM node:24-alpine AS build
WORKDIR /lab
RUN apk add --no-cache build-base
COPY package.json package-lock.json ./
RUN npm ci
COPY Makefile ./
COPY native ./native
RUN npm run build

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /lab
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY --from=build /lab/bin ./bin
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "src/server.mjs", "serve"]
