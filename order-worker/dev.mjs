// Preview server: runs the worker on this computer. Emails are NOT sent; they are saved in
// preview-emails/ so you can open them.   node dev.mjs
// To send REAL emails from the preview, use real-test.sh, which asks for the Resend key.
import http from 'node:http';
import fs from 'node:fs/promises';
import worker from './src/index.js';

const DIR = new URL('./preview-emails/', import.meta.url);
const REAL = process.argv.includes('--real');
const KEY = (process.env.RESEND_API_KEY || '').trim();
if (REAL && !KEY) { console.error('No key was entered. Please run it again.'); process.exit(1); }
const env = {
  ORDER_TO: 'yaelyuniquecreations@yaeleisenberg.com',
  ORDER_FROM: 'YaelYuniqueCreations <orders@mail.yaeleisenberg.com>',
  async SEND(mail) {
    const id = `${Date.now()}-${mail.subject.startsWith('We received') ? 'customer' : 'shop'}`;
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(new URL(id + '.html', DIR), '<!doctype html><meta charset="utf-8">' + mail.html);
    await fs.writeFile(new URL(id + '.json', DIR), JSON.stringify({ ...mail, attachments: mail.attachments?.map((a) => ({ filename: a.filename, bytes: Buffer.from(a.content, 'base64').length })) }, null, 1));
    for (const a of mail.attachments || []) await fs.writeFile(new URL(`${id}-${a.filename}`, DIR), Buffer.from(a.content, 'base64'));
    if (!REAL) { console.log('saved', id); return true; }
    const res = await fetch(process.env.RESEND_TEST_URL || 'https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(mail),
    });
    console.log(res.ok ? `SENT to ${mail.to}` : `NOT SENT to ${mail.to}: ${(await res.text()).slice(0, 300)}`);
    return res.ok;
  },
};
const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const r = await worker.fetch(new Request('http://127.0.0.1:8788' + req.url, {
    method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
  }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  const out = Buffer.from(await r.arrayBuffer());
  // tell the page that this was only practice, so it doesn't promise an email
  res.end(!REAL && r.status === 200 ? JSON.stringify({ ...JSON.parse(out), copySent: false, practice: true }) : out);
}).listen(8788, '127.0.0.1', () => console.log(REAL
  ? 'Ready: requests sent from the preview now send REAL emails. Press Control-C to stop.'
  : 'order preview on http://127.0.0.1:8788'));
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? 'The regular preview is still running. Ask Claude to stop it, then run this again.' : e.message); process.exit(1); });
