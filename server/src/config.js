import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const VERSION = '1.0.0';
export const ROOT = path.resolve(__dirname, '../..');
export const DATA_DIR = process.env.LANBOX_DATA ? path.resolve(process.env.LANBOX_DATA) : path.join(ROOT, 'data');
export const WEB_DIST = path.join(ROOT, 'web', 'dist');
export const PORT = Number(process.env.LANBOX_PORT || process.env.PORT || 8080);
export const HOST = process.env.HOST || '0.0.0.0';
