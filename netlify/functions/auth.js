// /api/auth di Netlify → kode yang sama dengan api/auth.js
import handler from '../../api/auth.js';
import { toNetlify } from '../adapter.js';

export default toNetlify(handler);
export const config = { path: '/api/auth' };
