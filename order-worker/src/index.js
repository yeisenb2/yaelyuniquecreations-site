// Order requests for YaelYuniqueCreations.
//
// The My order page sends a form: "order" (JSON) plus pictures named photo-0, photo-1…
// (the number is the piece they belong to). This worker checks it, emails the request with
// the pictures to the shop, and emails a copy to the customer. It never takes payment and
// keeps nothing.
//
// Settings (wrangler.jsonc "vars"): ORDER_TO, ORDER_FROM
// Secret (wrangler secret put):      RESEND_API_KEY
import { Buffer } from 'node:buffer';

const SITE = 'https://yaelyuniquecreations.yaeleisenberg.com';
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const SHOP = 'YaelYuniqueCreations';
const MAX_ITEMS = 30, MAX_PHOTOS = 40, MAX_TOTAL = 12 * 1024 * 1024;   // same total as js/request.js
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const text = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const money = (n) => '$' + (n % 1 ? n.toFixed(2) : n);
const range = (lo, hi) => (lo === hi ? money(lo) : `${money(lo)}–${money(hi)}`);
const price = (v) => (typeof v === 'number' && v >= 0 && v < 100000 ? v : null);

class Bad extends Error {}

function readOrder(raw) {
  let o;
  try { o = JSON.parse(raw); } catch { throw new Bad('Something went wrong with the form. Please refresh the page and try again.'); }
  const items = (Array.isArray(o?.items) ? o.items : []).map((it) => {
    const lo = price(it?.lo), hi = price(it?.hi);
    return {
      name: line(it?.name, 120), page: line(it?.page, 60),
      lo: hi == null ? null : lo, hi: lo == null ? null : hi,
      qty: Math.min(100, Math.max(1, Number.parseInt(it?.qty, 10) || 1)), note: text(it?.note, 1000),
    };
  }).filter((it) => it.name);
  if (!items.length) throw new Bad('Your order is empty.');
  if (items.length > MAX_ITEMS) throw new Bad('That’s a big order! Please email us so we can help you directly.');
  const order = {
    items, name: line(o.name, 100), email: line(o.email, 150), phone: line(o.phone, 40),
    reach: ['Phone call', 'WhatsApp'].includes(o.reach) ? o.reach : 'Email',
    needed: /^\d{4}-\d\d-\d\d$/.test(o.needed) ? o.needed : '',
    pickup: o.delivery === 'pickup', zip: line(o.zip, 12), message: text(o.message, 1500), trap: line(o.website, 50),
  };
  if (!order.name) throw new Bad('Please write your name.');
  if ((order.email || order.reach === 'Email') && !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(order.email)) throw new Bad('Please check your email address.');
  if (order.reach !== 'Email' && order.phone.replace(/\D/g, '').length < 7) throw new Bad('Please add a phone number so we can reach you.');
  return order;
}

async function readPhotos(form, items) {
  const photos = [];
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    for (const f of form.getAll(`photo-${i}`)) {
      if (typeof f === 'string') continue;
      const ext = TYPES[f.type] || (/\.(hei[cf])$/i.exec(f.name || '')?.[1].toLowerCase());
      if (!ext) throw new Bad('Pictures need to be JPG, PNG, WEBP or HEIC.');
      total += f.size;
      if (total > MAX_TOTAL || photos.length >= MAX_PHOTOS) throw new Bad('Those pictures are too big to send together. Please remove one and email it to us after.');
      const n = photos.filter((p) => p.item === i).length + 1;
      const slug = items[i].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'piece';
      photos.push({ item: i, filename: `${i + 1}-${slug}-picture-${n}.${ext}`, content: Buffer.from(await f.arrayBuffer()).toString('base64') });
    }
  }
  return photos;
}

function estimate(o) {
  const priced = o.items.filter((it) => it.lo != null);
  const base = priced.length
    ? range(priced.reduce((s, it) => s + it.lo * it.qty, 0), priced.reduce((s, it) => s + it.hi * it.qty, 0))
      + (priced.length < o.items.length ? ' + quoted pieces' : '')
    : 'To be quoted';
  return base + (o.pickup ? '' : ' + shipping');
}

function details(o, photos) {
  const rows = o.items.map((it, i) => {
    const n = photos.filter((p) => p.item === i).length;
    return {
      head: `${it.qty} × ${it.name}`,
      cost: it.lo == null ? 'To be quoted' : range(it.lo * it.qty, it.hi * it.qty),
      note: it.note, photos: n ? `${n} picture${n > 1 ? 's' : ''}` : '',
    };
  });
  const day = o.needed && new Date(o.needed + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const facts = [
    ['Name', o.name], ['Email', o.email], ['Phone', o.phone], ['Best way to reach', o.reach], ['Needed by', day],
    ['Delivery', o.pickup ? 'Local pickup in Crown Heights (free)' : 'Ship' + (o.zip ? ` to ZIP ${o.zip}` : '')], ['Message', o.message],
  ].filter(([, v]) => v);
  return { rows, facts };
}

function email(intro, o, photos, outro) {
  const { rows, facts } = details(o, photos);
  const br = (s) => esc(s).replace(/\n/g, '<br>');
  const html = `<div style="font:16px/1.5 Arial,sans-serif;color:#2b2b2b;max-width:600px">
${intro.map((p) => `<p>${br(p)}</p>`).join('\n')}
<table style="width:100%;border-collapse:collapse;margin:16px 0">
${rows.map((r) => `<tr><td style="padding:10px 0;border-top:1px solid #ddd"><strong>${esc(r.head)}</strong>${r.note ? `<br>${br(r.note)}` : ''}${r.photos ? `<br><em>${esc(r.photos)}</em>` : ''}</td><td style="padding:10px 0;border-top:1px solid #ddd;text-align:right;vertical-align:top;white-space:nowrap">${esc(r.cost)}</td></tr>`).join('\n')}
<tr><td style="padding:10px 0;border-top:2px solid #333"><strong>Estimate</strong></td><td style="padding:10px 0;border-top:2px solid #333;text-align:right"><strong>${esc(estimate(o))}</strong></td></tr>
</table>
<table>${facts.map(([k, v]) => `<tr><td style="padding:2px 14px 2px 0;color:#777;vertical-align:top">${esc(k)}</td><td style="padding:2px 0">${br(v)}</td></tr>`).join('\n')}</table>
${outro.map((p) => `<p>${br(p)}</p>`).join('\n')}
</div>`;
  const plain = [
    ...intro, '',
    ...rows.flatMap((r) => [`${r.head}: ${r.cost}`, ...(r.note ? [r.note] : []), ...(r.photos ? [`(${r.photos})`] : []), '']),
    `Estimate: ${estimate(o)}`, '', ...facts.map(([k, v]) => `${k}: ${v}`), '', ...outro,
  ].join('\n');
  return { html, text: plain };
}

async function send(env, mail) {
  if (env.SEND) return env.SEND(mail);          // used by dev.mjs, which saves emails to a folder instead
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(mail),
  });
  if (!res.ok) console.log('Email service said', res.status, (await res.text()).slice(0, 300));
  return res.ok;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = origin === SITE || (env.SEND && LOCAL.test(origin));
    const reply = (status, body) => new Response(JSON.stringify(body), {
      status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': allowed ? origin : SITE, Vary: 'Origin' },
    });
    if (new URL(request.url).pathname !== '/request' || request.method !== 'POST') return reply(404, { error: 'Not found' });
    if (!allowed) return reply(403, { error: 'Please send your request from our website.' });
    if (Number(request.headers.get('Content-Length')) > MAX_TOTAL + 1024 * 1024) return reply(413, { error: 'Those pictures are too big to send together. Please remove one and email it to us after.' });
    if (!env.SEND && !env.RESEND_API_KEY) return reply(503, { error: 'Order requests aren’t switched on yet. Please email us to order.' });
    if (env.LIMITER && !(await env.LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'none' })).success) {
      return reply(429, { error: 'That’s a lot of requests at once. Please wait a minute and try again.' });
    }

    try {
      let form;
      try { form = await request.formData(); } catch { throw new Bad('Something went wrong with the form. Please refresh the page and try again.'); }
      const order = readOrder(form.get('order'));
      const number = 'YYC-' + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[b % 31]).join('');
      if (order.trap) return reply(200, { ok: true, number, copySent: false });   // a spam robot: pretend it worked
      const photos = await readPhotos(form, order.items);

      const toShop = await send(env, {
        from: env.ORDER_FROM, to: [env.ORDER_TO], ...(order.email ? { reply_to: order.email } : {}),
        subject: `Order request ${number} from ${order.name}`,
        ...email([`New order request ${number}.`], order, photos, [order.email ? 'Reply to this email to write back to the customer.' : `This customer didn’t leave an email. Reach them by ${order.reach === 'WhatsApp' ? 'WhatsApp' : 'phone'} at ${order.phone}.`]),
        ...(photos.length ? { attachments: photos.map(({ filename, content }) => ({ filename, content })) } : {}),
      });
      if (!toShop) return reply(502, { error: 'Your request didn’t go through. Your order is still saved here, so please try again in a minute, or email us.' });

      const copySent = !!order.email && await send(env, {
        from: env.ORDER_FROM, to: [order.email], reply_to: env.ORDER_TO,
        subject: `We received your order request (${number})`,
        ...email([
          `Thank you! We received your order request. Your request number is ${number}.`,
          `We’ll be in touch soon to talk over the details. This is an estimate: ${SHOP} will confirm the final price with you before you pay.`,
        ], order, photos, ['Want to change something? Just reply to this email.', SHOP]),
      }).catch(() => false);
      return reply(200, { ok: true, number, copySent: !!copySent });
    } catch (e) {
      if (e instanceof Bad) return reply(400, { error: e.message });
      console.log('Unexpected', e && e.stack);
      return reply(500, { error: 'Your request didn’t go through. Your order is still saved here, so please try again in a minute, or email us.' });
    }
  },
};
