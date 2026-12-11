import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;

let graph = null;
let revision = 0;
const cursors = new Map();
const participants = new Map();

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8'
};

const json = (res, data, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
};

async function body(req) {
  let text = '';
  for await (const part of req) text += part;
  return JSON.parse(text || '{}');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/state' && req.method === 'GET') {
    return json(res, { graph, revision });
  }

  if (url.pathname === '/api/state' && req.method === 'POST') {
    try {
      const data = await body(req);
      const next = data.graph;
      if (!next || typeof next.directed !== 'boolean' ||
          !Array.isArray(next.nodes) || !Array.isArray(next.edges)) {
        return json(res, { error: 'некорректный граф' }, 400);
      }
      graph = next;
      revision++;
      return json(res, { revision });
    } catch {
      return json(res, { error: 'некорректный запрос' }, 400);
    }
  }

  if (url.pathname === '/api/participants' && req.method === 'GET') {
    const now = Date.now();
    for (const [id, user] of participants) {
      if (now - user.time > 6000) participants.delete(id);
    }
    return json(res, [...participants.values()].map(({ time, ...user }) => user));
  }

  if (url.pathname === '/api/participants' && req.method === 'POST') {
    try {
      const user = await body(req);
      if (!user.id || !user.name) return json(res, { error: 'нет имени' }, 400);
      if (user.leave) participants.delete(String(user.id));
      else participants.set(String(user.id), {
        id: String(user.id),
        name: String(user.name).slice(0, 20),
        time: Date.now()
      });
      return json(res, { ok: true });
    } catch {
      return json(res, { error: 'неправильно' }, 400);
    }
  }

  if (url.pathname === '/api/cursors' && req.method === 'GET') {
    const now = Date.now();
    for (const [id, cursor] of cursors) {
      if (now - cursor.time > 3000) cursors.delete(id);
    }
    const except = url.searchParams.get('id');
    return json(res, [...cursors.values()]
      .filter((c) => c.id !== except)
      .map(({ time, ...cursor }) => cursor));
  }

  if (url.pathname === '/api/cursors' && req.method === 'POST') {
    try {
      const c = await body(req);
      if (!c.id) return json(res, { error: 'Нет ID участника' }, 400);
      if (c.visible === false) cursors.delete(c.id);
      else if (Number.isFinite(c.x) && Number.isFinite(c.y)) {
        cursors.set(c.id, {
          id: String(c.id),
          name: String(c.name || 'Участник').slice(0, 20),
          x: Math.max(0, Math.min(1, c.x)),
          y: Math.max(0, Math.min(1, c.y)),
          action: String(c.action || '').slice(0, 30),
          time: Date.now()
        });
      }
      return json(res, { ok: true });
    } catch {
      return json(res, { error: 'Некорректный запрос' }, 400);
    }
  }

  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const target = path.resolve(PUBLIC, file);
  if (!target.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  try {
    const data = await fs.readFile(target);
    res.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'text/plain' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '0.0.0.0', () => console.log(`http://localhost:${PORT}`));
