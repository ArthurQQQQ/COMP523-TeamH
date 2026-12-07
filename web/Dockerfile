# Production image of the web app (and the CLI). See HANDOFF.md, "Run it on a server".
FROM node:22-bookworm-slim

# Prisma needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-fund --no-audit

COPY . .
RUN npx next build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

# Apply any new database migrations, then start the app.
CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]
