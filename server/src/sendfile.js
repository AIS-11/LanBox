import fs from 'node:fs';
import path from 'node:path';
import { mimeOf, parseRange } from './util.js';
import { stats } from './stats.js';

function asciiFallback(name) {
  return String(name).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
}

/**
 * 带 Range / HEAD 支持的文件响应。
 * @returns {{ ok: boolean, start?: number, end?: number, size?: number, stat?: fs.Stats }}
 */
export function serveFile(req, res, abs, { inline = false, name, type } = {}) {
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    res.status(404).json({ error: '文件不存在' });
    return { ok: false };
  }
  if (st.isDirectory()) {
    res.status(400).json({ error: '这是一个目录，无法直接下载' });
    return { ok: false };
  }
  const filename = name || path.basename(abs);
  const ctype = type || mimeOf(filename);
  const headers = {
    'Content-Type': ctype,
    'Accept-Ranges': 'bytes',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${asciiFallback(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Cache-Control': 'private, max-age=0, must-revalidate',
    'Last-Modified': st.mtime.toUTCString(),
  };
  let start = 0;
  let end = st.size - 1;
  let status = 200;
  const range = st.size > 0 ? parseRange(req.headers.range, st.size) : null;
  if (range === 'invalid') {
    res.status(416).set('Content-Range', `bytes */${st.size}`).end();
    return { ok: false };
  }
  if (range && range !== null) {
    start = range.start;
    end = range.end;
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  const length = st.size === 0 ? 0 : end - start + 1;
  headers['Content-Length'] = length;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || st.size === 0) {
    res.end();
    return { ok: true, start, end, size: st.size, stat: st };
  }
  const stream = fs.createReadStream(abs, { start, end });
  let finished = false;
  res.on('finish', () => { finished = true; stats.bytesOut += length; });
  res.on('close', () => { if (!finished) stream.destroy(); });
  stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
  stream.pipe(res);
  return { ok: true, start, end, size: st.size, stat: st };
}
