FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY server.js build.js ./
COPY server ./server
COPY src ./src
COPY shared ./shared
COPY public/voices ./public/voices
RUN npm run build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "start"]
