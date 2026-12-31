FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
COPY tsconfig.json ./
RUN npm ci
COPY src/ ./src/
RUN npm run build
RUN npm prune --omit=dev
# Vercel's container runtime injects PORT (default 80) and routes to it;
# do not pin PORT here. For a direct local run: docker run -e PORT=3100 -p 3100:3100 ...
EXPOSE 80
CMD ["node", "dist/index.js"]