// /api/superadmin di Netlify → kode yang sama dengan api/superadmin.js
import handler from '../../api/superadmin.js';
import { toNetlify } from '../adapter.js';

export default toNetlify(handler);
export const config = { path: '/api/superadmin' };
