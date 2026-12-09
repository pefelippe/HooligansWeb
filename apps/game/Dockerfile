# Game server no Fly.io (região gru, São Paulo). Build a partir da raiz do monorepo: fly deploy (lê o fly.toml da raiz).
FROM node:24-slim
WORKDIR /app
RUN corepack enable
COPY . .
# tsx roda o TypeScript direto e é devDependency, então instala tudo antes de ligar NODE_ENV=production.
RUN CI=true pnpm install --frozen-lockfile --filter @torcidas/game...
ENV NODE_ENV=production GAME_PORT=8080
EXPOSE 8080
CMD ["pnpm", "--filter", "@torcidas/game", "start"]
