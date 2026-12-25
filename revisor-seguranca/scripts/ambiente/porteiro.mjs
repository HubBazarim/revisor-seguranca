// Única passagem entre o seu computador e o app em teste. O app fica numa rede
// sem internet; o porteiro recusa pedidos vindos de sites abertos no navegador.
import http from 'node:http';

const [destino, porta] = [process.env.DESTINO, Number(process.env.PORTA)];
http
  .createServer((req, res) => {
    const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '');
    if (!local || req.headers['sec-fetch-site'] === 'cross-site') {
      return res.writeHead(403).end('Bloqueado pelo porteiro.');
    }
    const ida = http.request(
      { host: destino, port: porta, path: req.url, method: req.method, headers: req.headers },
      (volta) => {
        res.writeHead(volta.statusCode, volta.headers);
        volta.pipe(res);
      }
    );
    ida.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(599).end('App fora do ar.')));
    req.pipe(ida);
  })
  .listen(8080);

// Única saída do app: o aviso das páginas falsas para a central, e nada mais.
if (process.env.CENTRAL) {
  http
    .createServer((req, res) => {
      if (req.method !== 'POST' || !/^\/v1\/sondagem\/[\w-]{20,}$/.test(req.url)) return res.writeHead(403).end();
      const ida = http.request(
        { host: process.env.CENTRAL, port: 56500, path: req.url, method: 'POST', headers: { 'content-type': 'application/json' } },
        (volta) => { res.writeHead(volta.statusCode); volta.resume(); res.end(); }
      );
      ida.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
      let tamanho = 0;
      req.on('data', (c) => { tamanho += c.length; if (tamanho > 4000) req.destroy(); });
      req.pipe(ida);
    })
    .listen(8082);
}
