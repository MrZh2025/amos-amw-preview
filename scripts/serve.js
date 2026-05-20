// Minimal local HTTP server for previewing render-test.html in a browser.
//   node scripts/serve.js [port]
const http = require('http');
const fs = require('fs');
const path = require('path');

const port = Number(process.argv[2] || 5173);
const root = path.resolve(__dirname, '..');

const types = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.css': 'text/css', '.js': 'application/javascript' };

const server = http.createServer((req, res) => {
    let url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (url === '/' || url === '') url = '/samples/render-test.html';
    const file = path.join(root, url);
    if (!file.startsWith(root)) { res.statusCode = 403; res.end('forbidden'); return; }
    fs.readFile(file, (err, data) => {
        if (err) { res.statusCode = 404; res.end(String(err)); return; }
        res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
        res.end(data);
    });
});

server.listen(port, '127.0.0.1', () => {
    console.log('[serve] http://127.0.0.1:' + port + '/');
});
