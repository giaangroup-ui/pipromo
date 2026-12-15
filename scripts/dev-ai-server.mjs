// Chạy hàm pipromo-ai trên máy (Node 22.6+ có type stripping) để kiểm thử.
// Dùng: GEMINI_API_KEY=... node scripts/dev-ai-server.mjs  (mặc định cổng 8787)
import http from 'node:http';
const { handler } = await import('../supabase/functions/pipromo-ai/handler.ts');
const port = Number(process.env.PORT || 8787);
http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  headers.set('x-forwarded-for', req.socket.remoteAddress || 'local');
  const r = await handler(new Request('http://localhost' + req.url, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log('pipromo-ai dev server: http://localhost:' + port));
