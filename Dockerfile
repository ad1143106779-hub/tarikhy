FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY src ./src
COPY public ./public
COPY adapters ./adapters
COPY scripts ./scripts

# Render (and any PaaS) injects PORT; the app defaults to 8080 locally.
ENV PORT=8080
EXPOSE 8080
CMD ["node", "adapters/node.js"]
