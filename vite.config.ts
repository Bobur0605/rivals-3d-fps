import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    {
      name: 'privacy-route-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/privacy' || req.url === '/privacy/') {
            req.url = '/privacy.html';
          }
          next();
        });
      },
    },
  ],
  server: {
    port: 5173,
    host: true,
    open: false,
    proxy: {
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
      },
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
