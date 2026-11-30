FROM node:22-alpine
WORKDIR /app
COPY . .
ENV PORT=8080 DATA_FILE=/app/data/db.json
EXPOSE 8080
CMD ["node", "server/server.js"]
