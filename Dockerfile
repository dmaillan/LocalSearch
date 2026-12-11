FROM mcr.microsoft.com/playwright:v1.56.1-noble
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY --chown=pwuser:pwuser . .
ENV NODE_ENV=production
ENV PORT=3000
USER pwuser
EXPOSE 3000
CMD ["npm", "start"]
