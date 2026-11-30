// Jembatan: fungsi api/*.js ditulis gaya Vercel/Express (req, res).
// Netlify Functions v2 memakai (Request, context) → Response. Adapter ini menerjemahkannya,
// supaya kode server yang sama dipakai di `npm run dev`, `npm run preview`, dan Netlify.

/** @param {(req:any, res:any) => Promise<void>} handler */
export function toNetlify(handler) {
  return async (request, context) => {
    const headers = Object.fromEntries(request.headers); // nama header sudah huruf kecil
    // IP asli pengunjung dari Netlify. Menimpa x-real-ip kiriman klien supaya
    // batas percobaan per IP tidak bisa diakali dengan header palsu.
    headers['x-real-ip'] = (context && context.ip) || headers['x-nf-client-connection-ip'] || 'unknown';
    delete headers['x-forwarded-for'];

    let body = {};
    if (request.method === 'POST') {
      const text = await request.text();
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        body = {};
      }
    }

    const req = { method: request.method, headers, body, socket: {} };
    let status = 200;
    let payload = '';
    const out = new Headers();
    const res = {
      setHeader(k, v) {
        out.set(k, String(v));
      },
      status(code) {
        status = code;
        return res;
      },
      json(obj) {
        out.set('Content-Type', 'application/json; charset=utf-8');
        payload = JSON.stringify(obj);
      },
      end(s) {
        if (s != null) payload = String(s);
      },
    };
    await handler(req, res);
    return new Response(payload, { status, headers: out });
  };
}
