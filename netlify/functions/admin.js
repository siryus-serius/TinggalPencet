// /api/admin di Netlify → kode yang sama dengan api/admin.js
import handler from '../../api/admin.js';
import { toNetlify } from '../adapter.js';

export default toNetlify(handler);
export const config = { path: '/api/admin' };
