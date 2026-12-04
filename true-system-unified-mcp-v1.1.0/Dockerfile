FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server ./server
COPY data ./data
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/http.js"]
