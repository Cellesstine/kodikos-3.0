import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const BACKEND_TARGET = (process.env.VITE_BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

const apiProxy = {
  '/api': {
    target: BACKEND_TARGET,
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api/, '') || '/',
    configure: (proxy) => {
      proxy.on('proxyRes', (proxyRes) => {
        const location = proxyRes.headers?.location;
        if (typeof location === 'string') {
          if (location.startsWith(BACKEND_TARGET)) {
            const rel = location.slice(BACKEND_TARGET.length) || '/';
            proxyRes.headers.location = rel.startsWith('/api') ? rel : `/api${rel.startsWith('/') ? '' : '/'}${rel}`;
          } else if (location.startsWith('/') && !location.startsWith('/api')) {
            proxyRes.headers.location = `/api${location}`;
          }
        }
      });

      proxy.on('error', (err, _req, res) => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
        }
        res.end(
          JSON.stringify({
            error: {
              code: 'BACKEND_UNREACHABLE',
              message: `Backend Django inaccessible sur ${BACKEND_TARGET} (${err.code || err.message}). Démarrez le backend avec "./dev.sh" ou ".venv/bin/python src/manage.py runserver 127.0.0.1:8000".`,
            },
          })
        );
      });
    },
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    proxy: apiProxy,
  },
  preview: {
    host: true,
    port: 4173,
    proxy: apiProxy,
  },
});
