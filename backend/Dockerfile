# API Node.js + Express
FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

# Instalar dependencias primero (aprovecha la caché de capas)
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src

# Carpeta para imágenes cuando no se usa S3 (montada como volumen)
RUN mkdir -p /app/uploads && chown node:node /app/uploads

# Ejecutar como usuario no root (buena práctica de seguridad)
USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://localhost:4000/api/health || exit 1

CMD ["node", "src/server.js"]
