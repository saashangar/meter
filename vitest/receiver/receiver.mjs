// A stand-in for the founder's app, for the API tests. Runs in the compose
// stack (profile `test`) so the API reaches it on the stack's own network.
// It records every request it gets, and answers with the status it was told.
//
//   POST /_/answer {"status":503}   answer every next request with 503
//   GET  /_/got                     the requests so far, raw body included
//   POST /_/reset                   forget them, and answer 200 again
//
// Plain Node, no dependencies.
import { createServer } from 'node:http';

let got = [];
let status = 200;

createServer((req, res) => {
  let raw = '';
  req.setEncoding('utf8');
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.url === '/_/got') return send(res, 200, got);
    if (req.url === '/_/reset' && req.method === 'POST') {
      got = [];
      status = 200;
      return send(res, 200, { ok: true });
    }
    if (req.url === '/_/answer' && req.method === 'POST') {
      status = JSON.parse(raw).status;
      return send(res, 200, { status });
    }
    got.push({ method: req.method, path: req.url, headers: req.headers, raw, at: Date.now() });
    res.statusCode = status;
    res.end();
  });
}).listen(8080, () => console.log('receiver on 8080'));

function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
