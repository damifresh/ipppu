#!/usr/bin/env node
/**
 * Zero-dependency static server for the IPPU demo UI.
 *
 *   node scripts/serve.js          → http://localhost:5173
 *   PORT=8080 node scripts/serve.js
 *
 * Why not Vite: the app is plain ES modules with no dependencies and no build
 * step, and `http://localhost` is a secure context, so Web Crypto works. This
 * keeps the demo reproducible offline on any machine with Node installed.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'frontend');
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    let rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const filePath = path.resolve(ROOT, rel);
    // Prevent path traversal outside ROOT.
    if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
      res.writeHead(403, { 'content-type': 'text/plain' });
      return res.end('forbidden');
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('not found: ' + rel);
    }
    const body = fs.readFileSync(filePath);
    res.writeHead(200, {
      'content-type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
      // Nice for the demo video: nothing is loaded from the network.
      'content-security-policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'",
    });
    res.end(body);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('server error: ' + err.message);
  }
});

server.listen(PORT, HOST, () => {
  console.log('IPPU demo  →  http://' + HOST + ':' + PORT + '/');
  console.log('serving    →  ' + ROOT);
});
