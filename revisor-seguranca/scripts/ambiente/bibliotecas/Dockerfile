# OSV-Scanner com versão fixa e arquivo conferido pelo checksum oficial.
FROM node:24-alpine
RUN wget -qO /usr/local/bin/osv-scanner https://github.com/google/osv-scanner/releases/download/v2.8.1/osv-scanner_linux_amd64 \
 && echo "57f5f728d1d2e5fe74c38e9e900d3ce707316b206360cfc3a798eb997d183b1f  /usr/local/bin/osv-scanner" | sha256sum -c - \
 && chmod +x /usr/local/bin/osv-scanner
COPY verificar.sh /verificar.sh
USER node
ENTRYPOINT ["sh", "/verificar.sh"]
