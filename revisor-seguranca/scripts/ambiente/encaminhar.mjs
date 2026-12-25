// Dentro do contêiner do app: o porteiro entra pela 8081, e os endereços locais
// do Supabase (os mesmos que o navegador usa) levam ao banco de teste.
import net from 'node:net';

const rotas = [
  ['0.0.0.0', 8081, '127.0.0.1', Number(process.env.REVISOR_PORTA)],
  ['127.0.0.1', 56321, process.env.REVISOR_API, 8000],
  ['127.0.0.1', 56322, process.env.REVISOR_BANCO, 5432],
  ['127.0.0.1', 56500, process.env.REVISOR_PORTEIRO, 8082]
];
for (const [host, porta, destino, portaDestino] of rotas) {
  net
    .createServer((entrada) => {
      const saida = net.connect(portaDestino, destino);
      entrada.pipe(saida).pipe(entrada);
      entrada.on('error', () => saida.destroy());
      saida.on('error', () => entrada.destroy());
    })
    .on('error', () => {})
    .listen(porta, host);
}
