FROM node:22-alpine

WORKDIR /app

# Hugging Face Spaces runs containers as UID 1000 (the built-in 'node' user in node:22-alpine)
COPY --chown=node:node package.json server.js ./
COPY --chown=node:node static ./static

USER node

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=7860

EXPOSE 7860

CMD ["node", "server.js"]
