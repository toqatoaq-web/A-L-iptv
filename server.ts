import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import proxyHandler from './api/proxy.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', true);

  // Mount metadata-only proxy locally so AI Studio preview & local dev behave identically to Vercel
  app.all('/api/proxy', (req, res) => {
    proxyHandler(req, res);
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NovaStream IPTV server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
