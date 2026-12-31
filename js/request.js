// Order requests for YaelYuniqueCreations.
//
// Shoppers add pieces to "My order", see an estimate, and send it as a request. Nothing is
// charged here: YaelYuniqueCreations confirms the design and final price first.
//
// - Prices are read from the text on each product card ("Wood · $39-$60"), so changing the
//   price on the page changes the estimate too.
// - <article class="product" data-upload="picture"> adds a picture upload to that piece;
//   data-upload="logo" does the same with logo wording.
// - "Have an idea?" on the My Order page (request.html#idea) adds a piece that isn't on the
//   site, with no price: YaelYuniqueCreations quotes it.
// - The list is kept in the visitor's own browser (pictures in IndexedDB) until it is sent
//   to the order worker (order-worker/), which emails it.
(function () {
  const KEY = 'yyc-request-v1';
  const LOCAL = ['127.0.0.1', 'localhost'].includes(location.hostname);
  const SEND_URL = LOCAL
    ? 'http://127.0.0.1:8788/request'      // order-worker/dev.mjs while previewing
    : 'https://orders.yaeleisenberg.com/request';
  const MAX_NOTE = 1000, MAX_QTY = 100, MAX_PHOTOS = 5;
  const MAX_TOTAL = 12 * 1024 * 1024;      // all pictures together; must match the worker
  const IDEA_ASK = 'What would you like us to make?';
  const IDEA_HINT = 'What it is, who it’s for, colors, wording, size…';
  const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter((k) => k != null));
    return n;
  };
  const money = (n) => '$' + (n % 1 ? n.toFixed(2) : n);
  const range = (lo, hi) => lo === hi ? money(lo) : `${money(lo)}–${money(hi)}`;
  const clampQty = (v) => Math.min(MAX_QTY, Math.max(1, parseInt(v, 10) || 1));

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const save = (list) => { localStorage.setItem(KEY, JSON.stringify(list)); updateCount(); };
  function patch(uid, change) {
    const list = load();
    const it = list.find((x) => x.uid === uid);
    if (it) { Object.assign(it, change); save(list); }
  }

  function updateCount() {
    const count = load().reduce((s, it) => s + it.qty, 0);
    document.querySelectorAll('.request-count').forEach((c) => {
      c.textContent = count ? ` (${count})` : '';
    });
  }

  // ---------- pictures, kept in the browser until the request is sent ----------
  const db = () => new Promise((ok, no) => {
    const r = indexedDB.open('yyc-request', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  async function store(mode, work) {
    const d = await db();
    try {
      return await new Promise((ok, no) => {
        const tx = d.transaction('photos', mode);
        const r = work(tx.objectStore('photos'));
        tx.oncomplete = () => ok(r && r.result);
        tx.onerror = tx.onabort = () => no(tx.error);
      });
    } finally { d.close(); }
  }
  const allPhotos = () => store('readonly', (s) => s.getAll()).catch(() => []);
  const addPhoto = (p) => store('readwrite', (s) => s.put(p));
  const dropPhotos = (ids) => store('readwrite', (s) => { ids.forEach((id) => s.delete(id)); }).catch(() => {});

  // Phone photos are huge: shrink to 2400px, which is still plenty for engraving.
  async function prepare(file) {
    if (!TYPES.includes(file.type) && !/\.(jpe?g|png|webp|hei[cf])$/i.test(file.name)) {
      throw new Error(`"${file.name}" isn't a picture we can use. Please choose a JPG or PNG.`);
    }
    if (file.size < 1.5 * 1024 * 1024 && /jpeg|png|webp/.test(file.type)) return file;
    let bmp;
    try { bmp = await createImageBitmap(file); } catch {
      if (/hei[cf]/i.test(file.type + file.name) && file.size < 5 * 1024 * 1024) return file;
      throw new Error(`"${file.name}" couldn't be opened. Please try a JPG or PNG.`);
    }
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
  }

  // The upload box: used on the product cards and again on the My order page.
  function uploader(uid, kind) {
    const input = el('input', { type: 'file', accept: 'image/*,.heic,.heif', multiple: true, className: 'upload-input' });
    const thumbs = el('ul', { className: 'upload-thumbs' });
    const msg = el('p', { className: 'upload-message' });
    msg.setAttribute('role', 'status');
    const label = { logo: 'Upload a picture or logo', idea: 'Upload pictures or a sketch' }[kind] || 'Upload your pictures';
    const hint = kind === 'idea' ? 'Photos, sketches, anything that helps us picture it.' : 'The clearer the picture, the better it comes out.';
    const box = el('div', { className: 'upload' },
      el('label', { className: 'upload-label' }, el('span', { className: 'upload-button', textContent: '+ ' + label }), input),
      el('span', { className: 'upload-hint', textContent: `Up to ${MAX_PHOTOS}. ${hint}` }),
      thumbs, msg);
    let urls = [];
    box.uid = uid;
    box.refresh = async () => {
      const mine = (await allPhotos()).filter((p) => p.uid === box.uid);
      urls.forEach(URL.revokeObjectURL);
      urls = mine.map((p) => URL.createObjectURL(p.blob));
      thumbs.replaceChildren(...mine.map((p, i) => {
        const x = el('button', { type: 'button', className: 'upload-remove', textContent: '×' });
        x.setAttribute('aria-label', `Remove ${p.name}`);
        x.addEventListener('click', async () => { await dropPhotos([p.id]); msg.textContent = ''; box.refresh(); });
        const img = el('img', { src: urls[i], alt: p.name });
        img.addEventListener('error', () => img.replaceWith(el('span', { className: 'upload-file', textContent: p.name })));
        return el('li', {}, img, x);
      }));
    };
    input.addEventListener('change', async () => {
      const files = [...input.files];
      input.value = '';
      box.busy = (async () => {
        msg.textContent = 'Adding…';
        let problem = '';
        for (const f of files) {
          const all = await allPhotos();
          if (all.filter((p) => p.uid === box.uid).length >= MAX_PHOTOS) { problem = `You can add up to ${MAX_PHOTOS} pictures here.`; break; }
          try {
            const blob = await prepare(f);
            if (all.reduce((s, p) => s + p.blob.size, blob.size) > MAX_TOTAL) {
              problem = 'That is more than we can send at once. You can email us the rest after your request.'; break;
            }
            await addPhoto({ id: crypto.randomUUID(), uid: box.uid, name: f.name, blob, at: Date.now() });
          } catch (e) { problem = e.message || 'That picture could not be added.'; }
        }
        await box.refresh();
        msg.textContent = problem;
      })();
    });
    return box;
  }

  // ---------- product cards ----------
  function setUpCards() {
    const page = location.pathname.split('/').pop().replace('.html', '') || 'index';
    document.querySelectorAll('article.product').forEach((card) => {
      const name = card.querySelector('.product-name').textContent.trim();
      const prices = (card.querySelector('.product-detail')?.textContent.match(/\$\s*\d+(\.\d+)?/g) || [])
        .map((p) => Number(p.replace(/[$\s]/g, '')));
      const lo = prices.length ? Math.min(...prices) : null, hi = prices.length ? Math.max(...prices) : null;
      const kind = card.dataset.upload || '';
      let uid = crypto.randomUUID();

      const open = el('button', { type: 'button', className: 'buy-open', textContent: 'Order' });
      const note = el('textarea', { name: 'note', rows: 3, maxLength: MAX_NOTE, placeholder: 'Colors, wording, size…' });
      const qty = el('input', { type: 'number', name: 'qty', min: 1, max: MAX_QTY, value: 1 });
      const up = kind ? uploader(uid, kind) : null;
      const form = el('form', { className: 'buy-form', hidden: true },
        el('label', { className: 'buy-label' }, 'How can we make this into your dream product?', note),
        up,
        el('div', { className: 'buy-row' },
          el('label', { className: 'buy-qty' }, 'How many? ', qty),
          el('button', { type: 'submit', className: 'buy-add', textContent: 'Add to my order' })));
      open.setAttribute('aria-label', `Order: ${name}`);
      const done = el('p', { className: 'buy-done', hidden: true });
      done.setAttribute('role', 'status');

      open.addEventListener('click', () => { form.hidden = false; open.hidden = true; done.hidden = true; note.focus(); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (up && up.busy) await up.busy;
        const list = load();
        list.push({ uid, name, page, lo, hi, kind, qty: clampQty(qty.value), note: note.value.trim() });
        save(list);
        uid = crypto.randomUUID();
        if (up) { up.uid = uid; up.busy = null; up.refresh(); }
        note.value = ''; qty.value = 1;
        form.hidden = true; open.hidden = false; open.textContent = 'Order another'; open.setAttribute('aria-label', `Order another: ${name}`);
        done.replaceChildren('Added! ', el('a', { href: 'request.html', textContent: 'See my order →' }));
        done.hidden = false;
      });
      card.append(el('div', { className: 'buy' }, open, form, done));
    });
  }

  // ---------- My order page ----------
  function setUpRequestPage() {
    const root = document.getElementById('request');
    if (!root) return;
    const $ = (s) => root.querySelector(s);
    const list = $('.cart-items'), form = $('.request-form'), msg = $('.cart-message'), btn = $('.request-send');
    const val = (n) => form.elements[n].value.trim();

    function totals() {
      const cart = load();
      const priced = cart.filter((it) => it.lo != null), quoted = cart.length - priced.length;
      const lo = priced.reduce((s, it) => s + it.lo * it.qty, 0), hi = priced.reduce((s, it) => s + it.hi * it.qty, 0);
      const pickup = val('delivery') === 'pickup';
      $('.est-pieces').textContent = priced.length ? range(lo, hi) + (quoted ? ' + quoted pieces' : '') : 'To be quoted';
      $('.est-shipping-label').textContent = pickup ? 'Local pickup' : 'Shipping';
      $('.est-shipping').textContent = pickup ? 'Free' : 'To be confirmed';
      $('.est-total').textContent = (priced.length ? range(lo, hi) + (quoted ? ' + quoted pieces' : '') : 'To be quoted') + (pickup ? '' : ' + shipping');
      $('.request-zip').hidden = pickup;
    }

    function render() {
      const cart = load();
      $('.cart-empty').hidden = cart.length > 0;
      form.hidden = !cart.length;
      list.replaceChildren(...cart.map((it) => {
        const each = it.lo == null ? null : range(it.lo, it.hi);
        const price = el('span', { className: 'cart-item-price' });
        const showPrice = (q) => { price.textContent = it.lo == null ? 'We’ll quote this' : range(it.lo * q, it.hi * q); };
        const qty = el('input', { type: 'number', min: 1, max: MAX_QTY, value: it.qty });
        qty.addEventListener('change', () => { qty.value = clampQty(qty.value); patch(it.uid, { qty: +qty.value }); showPrice(+qty.value); totals(); });
        const note = el('textarea', { rows: 3, maxLength: MAX_NOTE, value: it.note, placeholder: it.kind === 'idea' ? IDEA_HINT : 'Colors, wording, size…' });
        note.addEventListener('input', () => patch(it.uid, { note: note.value.trim() }));
        const remove = el('button', { type: 'button', className: 'cart-remove', textContent: 'Remove' });
        remove.setAttribute('aria-label', `Remove ${it.name}`);
        remove.addEventListener('click', async () => {
          save(load().filter((x) => x.uid !== it.uid));
          await dropPhotos((await allPhotos()).filter((p) => p.uid === it.uid).map((p) => p.id));
          render();
        });
        const up = it.kind ? uploader(it.uid, it.kind) : null;
        if (up) up.refresh();
        showPrice(it.qty);
        return el('li', { className: 'cart-item' },
          el('div', { className: 'cart-item-head' }, el('span', { className: 'cart-item-name', textContent: it.name }), price),
          el('label', { className: 'cart-item-qty' }, 'How many? ', qty, each ? ` × ${each}` : ''),
          el('label', { className: 'cart-item-note' }, it.kind === 'idea' ? IDEA_ASK : 'How can we make this into your dream product?', note),
          up, remove);
      }));
      if (cart.length) totals();
    }

    // ---------- "Have an idea?": a piece that isn't on the site ----------
    const idea = $('.idea'), ideaOpen = $('.idea-open'), ideaForm = $('.idea-form'), ideaDone = $('.idea-done');
    const ideaNote = el('textarea', { name: 'idea', rows: 4, maxLength: MAX_NOTE, required: true, placeholder: IDEA_HINT });
    const ideaQty = el('input', { type: 'number', name: 'qty', min: 1, max: MAX_QTY, value: 1 });
    const ideaUp = uploader(crypto.randomUUID(), 'idea');
    ideaForm.append(
      el('label', { className: 'buy-label' }, IDEA_ASK, ideaNote), ideaUp,
      el('div', { className: 'buy-row' },
        el('label', { className: 'buy-qty' }, 'How many? ', ideaQty),
        el('button', { type: 'submit', className: 'buy-add', textContent: 'Add to my order' })));
    const showIdea = (on) => { ideaForm.hidden = !on; ideaOpen.hidden = on; if (on) ideaDone.hidden = true; };
    async function addIdea() {
      if (ideaUp.busy) await ideaUp.busy;
      const cart = load();
      cart.push({ uid: ideaUp.uid, name: 'Custom idea', page: 'request', lo: null, hi: null, kind: 'idea', qty: clampQty(ideaQty.value), note: ideaNote.value.trim() });
      save(cart);
      ideaUp.uid = crypto.randomUUID(); ideaUp.busy = null; ideaUp.refresh();
      ideaNote.value = ''; ideaQty.value = 1;
      showIdea(false);
      render();
    }
    ideaOpen.addEventListener('click', () => { showIdea(true); ideaNote.focus(); });
    ideaNote.addEventListener('input', () => ideaNote.setCustomValidity(''));
    ideaForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!ideaNote.value.trim()) { ideaNote.setCustomValidity('Please tell us about your idea.'); ideaNote.reportValidity(); return; }
      await addIdea();
      ideaDone.hidden = false;
      idea.scrollIntoView({ block: 'center' });
    });
    const fromLink = () => { if (location.hash === '#idea') { showIdea(true); idea.scrollIntoView(); } };
    window.addEventListener('hashchange', fromLink);

    // the way they choose to talk is required; the other one is optional
    const contactNeeded = () => {
      const byEmail = val('reach') === 'Email';
      form.elements.email.required = byEmail;
      form.elements.phone.required = !byEmail;
      $('.email-optional').hidden = byEmail;
      $('.phone-optional').hidden = !byEmail;
      $('.phone-word').textContent = val('reach') === 'WhatsApp' ? 'WhatsApp number' : 'Phone';
    };
    form.addEventListener('change', () => { totals(); contactNeeded(); });
    const t = new Date(); t.setDate(t.getDate() + 1);
    form.elements.needed.min = new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!ideaForm.hidden && ideaNote.value.trim()) await addIdea();   // typed an idea but didn't press Add
      const cart = load();
      if (!cart.length) { render(); return; }
      if (cart.some((it) => it.kind === 'idea' && !it.note)) { msg.textContent = 'Please tell us about your custom idea, or remove it.'; return; }
      btn.disabled = true;
      msg.textContent = 'Sending your request…';
      try {
        await Promise.all([...list.querySelectorAll('.upload')].map((u) => u.busy));
        const photos = await allPhotos();
        const body = new FormData();
        body.append('order', JSON.stringify({
          items: cart.map(({ name, page, lo, hi, qty, note }) => ({ name, page, lo, hi, qty, note })),
          name: val('name'), email: val('email'), phone: val('phone'), reach: val('reach'),
          needed: val('needed'), delivery: val('delivery'), zip: val('delivery') === 'ship' ? val('zip') : '',
          message: val('message'), website: val('website'),
        }));
        cart.forEach((it, i) => photos.filter((p) => p.uid === it.uid).forEach((p) => body.append(`photo-${i}`, p.blob, p.name)));
        const res = await fetch(SEND_URL, { method: 'POST', body });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || 'busy');
        await dropPhotos(photos.map((p) => p.id));
        save([]);
        $('.sent-number').textContent = data.number;
        $('.sent-email').textContent = val('email');
        $('.sent-copy').hidden = !data.copySent;
        if (data.practice) $('.sent-number').parentElement.after(el('p', { className: 'sent-practice', textContent: 'PREVIEW ONLY: no real emails were sent.' }));
        $('.request-open').hidden = true;
        const sent = $('.request-sent');
        sent.hidden = false;
        window.scrollTo(0, 0);
        sent.querySelector('h2').focus();
      } catch (err) {
        msg.textContent = err instanceof TypeError || err.message === 'busy'
          ? 'Your request didn’t go through. Your order is still saved here, so please try again in a minute, or email us.'
          : err.message;
        btn.disabled = false;
      }
    });

    contactNeeded();
    render();
    showIdea(!load().length);      // nothing in the order yet: show the idea form right away
    fromLink();
  }

  // forget pictures from forms that were started but never added (older than a day)
  allPhotos().then((ps) => {
    const kept = new Set(load().map((it) => it.uid));
    const old = ps.filter((p) => !kept.has(p.uid) && Date.now() - p.at > 864e5).map((p) => p.id);
    if (old.length) dropPhotos(old);
  });

  setUpCards();
  setUpRequestPage();
  updateCount();
})();
