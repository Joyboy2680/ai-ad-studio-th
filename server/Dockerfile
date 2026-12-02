FROM node:22-alpine

WORKDIR /app

COPY index.html styles.css minimal-theme.css manifest.webmanifest sw.js ./
COPY js ./js
COPY server ./server

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV STUDIO_DATA_DIR=/app/data

EXPOSE 3000

CMD ["node", "server/index.mjs"]
