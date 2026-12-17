// Tiny static server for the demo preview: node dev/serve.js → http://localhost:5179
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, 'preview.html');
http.createServer((req, res) => {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(500); return res.end('Run: node dev/build-preview.js'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(buf);
  });
}).listen(5179, () => console.log('http://localhost:5179'));
