#!/bin/sh
# Recebe o projeto em /src (somente leitura). Sem lockfile, gera um só para a consulta.
cp -r /src /tmp/p && cd /tmp/p || exit 2
gerado=nao
if [ -f package.json ] && [ ! -f package-lock.json ] && [ ! -f yarn.lock ] && [ ! -f pnpm-lock.yaml ]; then
  npm install --package-lock-only --ignore-scripts --no-audit --no-fund >/dev/null 2>&1 && gerado=sim
fi
osv-scanner scan source -r . --format json > /tmp/saida.json 2> /tmp/erros.txt
codigo=$?
echo "LOCKFILE_GERADO=$gerado"
cat /tmp/saida.json
echo
echo "PACOTES=$(grep -oE 'found [0-9]+ packages' /tmp/erros.txt | grep -oE '[0-9]+' | awk '{s+=$1} END {print s+0}')"
echo "SAIDA_OSV=$codigo"
