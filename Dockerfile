FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY dist ./dist
COPY data ./data

ENV PORT=8080
EXPOSE 8080

CMD ["node", "--no-warnings=ExperimentalWarning", "dist/server/index.js"]
