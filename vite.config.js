import { defineConfig, loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Saat `npm run dev`, jalankan juga /api/* (fungsi Vercel) langsung di Vite,
 * supaya bisa dicoba tanpa Vercel CLI. Di produksi, Vercel yang menjalankannya.
 */
function devApi() {
  return {
    name: 'dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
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
          const mod = await server.ssrLoadModule(`/api/${m[1]}.js`);
          await mod.default(req, res);
        } catch (e) {
          console.error(e);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'Dev API error: ' + e.message }));
        }
      });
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
