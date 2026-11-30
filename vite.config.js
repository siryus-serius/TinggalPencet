import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/** Middleware yang menjalankan /api/* (fungsi server) di server lokal. */
function apiMiddleware(load) {
  return async (req, res, next) => {
    const m = req.url && req.url.match(/^\/api\/(auth|admin|superadmin)(\?.*)?$/);
    if (!m) return next();
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try {
      req.body = raw ? JSON.parse(raw) : {};
    } catch {
      req.body = {};
    }
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (obj) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(obj));
    };
    try {
      const mod = await load(m[1]);
      await mod.default(req, res);
    } catch (e) {
      console.error(e);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: 'Dev API error: ' + e.message }));
    }
  };
}

/** Header untuk "/*" dari public/_headers (format Netlify). */
function readNetlifyHeaders() {
  const out = [];
  let inAll = false;
  for (const line of fs.readFileSync('public/_headers', 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      inAll = line.trim() === '/*';
      continue;
    }
    const m = line.trim().match(/^([^:]+):\s*(.*)$/);
    if (inAll && m) out.push([m[1], m[2]]);
  }
  return out;
}

/**
 * `npm run preview` = tiruan Netlify: hasil build + header keamanan (public/_headers)
 * + /admin + /api lewat netlify/functions (adapter yang sama dengan produksi).
 */
function previewLikeNetlify() {
  return {
    name: 'preview-like-netlify',
    configurePreviewServer(server) {
      const headers = readNetlifyHeaders();
      server.middlewares.use((req, res, next) => {
        headers.forEach(([k, v]) => k !== 'Strict-Transport-Security' && res.setHeader(k, v));
        if (req.url === '/admin' || req.url.startsWith('/admin?')) req.url = req.url.replace('/admin', '/admin.html');
        next();
      });
      server.middlewares.use(async (req, res, next) => {
        const m = req.url && req.url.match(/^\/api\/(auth|admin|superadmin)(\?.*)?$/);
        if (!m) return next();
        try {
          const fn = (await import(pathToFileURL(path.resolve(`netlify/functions/${m[1]}.js`)).href)).default;
          let raw = '';
          for await (const chunk of req) raw += chunk;
          const request = new Request('http://localhost' + req.url, {
            method: req.method,
            headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string'),
            body: req.method === 'POST' ? raw : undefined,
          });
          const response = await fn(request, { ip: req.socket.remoteAddress });
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await response.text());
        } catch (e) {
          console.error(e);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'Preview API error: ' + e.message }));
        }
      });
    },
  };
}

/**
 * Saat `npm run dev`, jalankan juga /api/* langsung di Vite,
 * supaya bisa dicoba tanpa Netlify CLI. Di produksi, Netlify yang menjalankannya.
 */
function devApi() {
  return {
    name: 'dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(apiMiddleware((name) => server.ssrLoadModule(`/api/${name}.js`)));
    },
  };
}

export default defineConfig(({ mode }) => {
  // Muat SEMUA variabel .env.local ke process.env untuk /api saat dev.
  // Hanya variabel berawalan VITE_ yang masuk ke kode browser.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));

  return {
    // Firebase SDK besar (±700 KB), tapi disimpan service worker setelah dibuka pertama kali.
    build: {
      chunkSizeWarningLimit: 1000,
      // Dua halaman: aplikasi toko (/) dan halaman admin (/admin).
      rollupOptions: { input: { main: 'index.html', admin: 'admin.html' } },
    },
    plugins: [
      tailwindcss(),
      devApi(),
      previewLikeNetlify(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        manifest: {
          name: 'Rekap Penjualan Teh',
          short_name: 'Rekap Teh',
          lang: 'id',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#F3F4F6',
          theme_color: '#111827',
          icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
        },
        workbox: {
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/admin/],
          // Halaman admin tidak disimpan offline.
          globPatterns: ['**/*.{js,css,html,svg}'],
          globIgnores: ['admin.html', '**/admin-*.js'],
        },
      }),
    ],
  };
});
