FROM node:24-alpine
WORKDIR /app
# Única etapa com internet: só baixa os pacotes, sem rodar os scripts deles.
# Vem antes do código para o Docker reaproveitar a instalação entre testes.
COPY app/package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --ignore-scripts; else npm install --ignore-scripts --no-audit --no-fund; fi
COPY app/ ./
COPY variaveis.sh /variaveis.sh
RUN --network=none . /variaveis.sh && npm run build --if-present
COPY encaminhar.mjs /encaminhar.mjs
RUN chown -R node /app
USER node
CMD [". /variaveis.sh; node /encaminhar.mjs & exec npm start"]
ENTRYPOINT ["sh", "-c"]
