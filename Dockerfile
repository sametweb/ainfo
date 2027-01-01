FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=node:node dist ./dist
COPY --chown=node:node data/latest ./data/latest
COPY --chown=node:node config ./config
COPY --chown=node:node LICENSE ./LICENSE

USER node

ENV PORT=8080
EXPOSE 8080

CMD ["node", "--no-warnings=ExperimentalWarning", "dist/server/index.js"]
