const express = require('express');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const PROD = process.env.NODE_ENV === 'production';
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) { console.error('ADMIN_PASSWORD is required'); process.exit(1); }
const ADMIN_PATH = '/mk-admin-7f3c9';
const PUB = path.join(__dirname, 'public');
const SECRET = process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update('sess|' + (process.env.DATABASE_URL || '') + '|' + ADMIN_PASSWORD).digest('hex');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '3mb' }));
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// ---------- password + session ----------
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
async function passwordState() {
  const rows = await db.query("SELECT value FROM settings WHERE key = 'admin_password'");
  return rows.length ? rows[0].value : null; // "salt:hash" when changed from env value
}
async function checkPassword(pw) {
  const stored = await passwordState();
  if (stored) {
    const [salt, h] = stored.split(':');
    return safeEq(hashPw(pw, salt), h);
  }
  return safeEq(String(pw), ADMIN_PASSWORD);
}
function safeEq(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
const sign = (data, ver) => crypto.createHmac('sha256', SECRET + ver).update(data).digest('hex');
async function makeToken() {
  const ver = (await passwordState()) || 'env';
  const exp = Date.now() + 7 * 24 * 3600 * 1000;
  const data = Buffer.from(JSON.stringify({ u: ADMIN_USER, exp })).toString('base64url');
  return data + '.' + sign(data, ver);
}
function parseCookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return o;
}
async function isAuthed(req) {
  const t = parseCookies(req).session;
  if (!t || !t.includes('.')) return false;
  const [data, sig] = t.split('.');
  const ver = (await passwordState()) || 'env';
  if (!safeEq(sig, sign(data, ver))) return false;
  try { return JSON.parse(Buffer.from(data, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
function cookieOpts(extra = {}) {
  return { httpOnly: true, secure: PROD, sameSite: 'strict', path: '/', ...extra };
}
function setCookie(res, name, value, o) {
  let s = `${name}=${encodeURIComponent(value)}; Path=${o.path}; SameSite=Strict`;
  if (o.httpOnly) s += '; HttpOnly';
  if (o.secure) s += '; Secure';
  if (o.maxAge !== undefined) s += `; Max-Age=${o.maxAge}`;
  res.append('Set-Cookie', s);
}
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'حدث خطأ في السيرفر' }); });
const requireAdmin = (req, res, next) => isAuthed(req).then(ok => ok ? next() : res.status(401).json({ error: 'غير مصرح' })).catch(() => res.status(500).json({ error: 'حدث خطأ' }));

// login rate limit: 8 failures / 15 min per IP
const fails = new Map();
function limited(ip) {
  const r = fails.get(ip); if (!r) return false;
  if (Date.now() - r.t > 15 * 60 * 1000) { fails.delete(ip); return false; }
  return r.n >= 8;
}
function fail(ip) { const r = fails.get(ip); if (!r || Date.now() - r.t > 15 * 60 * 1000) fails.set(ip, { n: 1, t: Date.now() }); else r.n++; }

// order rate limit: 10 orders / hour per IP
const orderHits = new Map();
function orderLimited(ip) {
  const now = Date.now();
  const arr = (orderHits.get(ip) || []).filter(t => now - t < 3600 * 1000);
  arr.push(now); orderHits.set(ip, arr);
  return arr.length > 10;
}

// ---------- helpers ----------
const productOut = p => ({ id: p.id, name: p.name, description: p.description, category_id: p.category_id, categoryId: p.category_id, price: Number(p.price), sale_type: p.sale_type, saleType: p.sale_type, image_data: p.image_data, image: p.image_data });
function cleanProduct(b, partial) {
  const out = {};
  const name = String(b.name ?? '').trim();
  if (!partial || b.name !== undefined) { if (!name || name.length > 120) throw new Error('اسم المنتج مطلوب'); out.name = name; }
  if (!partial || b.price !== undefined) { const p = Number(b.price); if (!(p > 0) || p > 1000000) throw new Error('السعر غير صحيح'); out.price = p; }
  if (!partial || b.saleType !== undefined) { const s = b.saleType || 'unit'; if (!['unit', 'weight'].includes(s)) throw new Error('نوع البيع غير صحيح'); out.sale_type = s; }
  if (!partial || b.description !== undefined) out.description = String(b.description ?? '').slice(0, 500);
  if (!partial || b.categoryId !== undefined) { const c = Number(b.categoryId); out.category_id = Number.isInteger(c) && c > 0 ? c : null; }
  if (b.imageData !== undefined && b.imageData !== '') {
    const img = String(b.imageData);
    if (!/^data:image\/(png|jpe?g|webp|gif);base64,/.test(img) || img.length > 2200000) throw new Error('الصورة غير صالحة');
    out.image_data = img;
  } else if (!partial) out.image_data = '';
  return out;
}
const bad = (res, e) => res.status(400).json({ error: e.message });

// ---------- public API ----------
app.get('/api/store', wrap(async (req, res) => {
  const categories = await db.query('SELECT id, name FROM categories ORDER BY sort, id');
  const products = await db.query('SELECT * FROM products ORDER BY id DESC');
  res.set('Cache-Control', 'no-store');
  res.json({ categories, products: products.map(productOut) });
}));

app.post('/api/orders', wrap(async (req, res) => {
  if (orderLimited(req.ip)) return res.status(429).json({ error: 'طلبات كتير، جرب بعد شوية' });
  const b = req.body || {};
  const customerName = String(b.customerName || '').trim();
  const phone = String(b.phone || '').trim();
  const address = String(b.address || '').trim();
  const notes = String(b.notes || '').trim().slice(0, 500);
  if (!customerName || customerName.length > 100) return res.status(400).json({ error: 'اكتب الاسم' });
  if (phone.replace(/\D/g, '').length < 8 || phone.length > 20) return res.status(400).json({ error: 'رقم الهاتف غير صحيح' });
  if (!address || address.length > 300) return res.status(400).json({ error: 'اكتب العنوان' });
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 60) return res.status(400).json({ error: 'السلة فارغة' });
  let total = 0; const lines = [];
  for (const it of b.items) {
    const rows = await db.query('SELECT * FROM products WHERE id = ?', [Number(it.productId)]);
    if (!rows.length) return res.status(400).json({ error: 'منتج غير موجود' });
    const p = rows[0]; const price = Number(p.price);
    if (p.sale_type === 'weight') {
      let grams = Number(it.grams), line;
      const amount = Number(it.amountEGP);
      if (amount > 0) { line = amount; grams = Math.round(amount / price * 1000); }
      else { if (!(grams > 0)) return res.status(400).json({ error: 'الكمية غير صحيحة' }); line = grams / 1000 * price; }
      if (grams > 100000 || line > 100000) return res.status(400).json({ error: 'الكمية كبيرة جدا' });
      grams = Math.round(grams); line = Math.round(line * 100) / 100;
      total += line; lines.push({ productId: p.id, name: p.name, grams, price, line });
    } else {
      const q = Number(it.quantity);
      if (!Number.isInteger(q) || q < 1 || q > 100) return res.status(400).json({ error: 'الكمية غير صحيحة' });
      const line = Math.round(q * price * 100) / 100;
      total += line; lines.push({ productId: p.id, name: p.name, quantity: q, price, line });
    }
  }
  total = Math.round(total * 100) / 100;
  let code;
  for (let i = 0; i < 5; i++) {
    code = 'KH-' + crypto.randomInt(100000, 999999);
    const ex = await db.query('SELECT id FROM orders WHERE order_code = ?', [code]);
    if (!ex.length) break;
  }
  await db.query('INSERT INTO orders (order_code, customer_name, phone, address, notes, total, status, items, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    [code, customerName, phone, address, notes, total, 'new', JSON.stringify(lines), new Date().toISOString()]);
  res.json({ orderCode: code, total });
}));

// ---------- admin API ----------
app.post('/api/admin/login', wrap(async (req, res) => {
  if (limited(req.ip)) return res.status(429).json({ error: 'محاولات كتير، جرب بعد ربع ساعة' });
  const { username, password } = req.body || {};
  const okUser = safeEq(String(username || ''), ADMIN_USER);
  const okPw = await checkPassword(password || '');
  if (!(okUser && okPw)) { fail(req.ip); return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غلط' }); }
  fails.delete(req.ip);
  setCookie(res, 'session', await makeToken(), cookieOpts({ maxAge: 7 * 24 * 3600 }));
  res.json({ ok: true });
}));
app.get('/api/admin/me', wrap(async (req, res) => res.json({ authenticated: await isAuthed(req) })));
app.post('/api/admin/logout', (req, res) => { setCookie(res, 'session', '', cookieOpts({ maxAge: 0 })); res.json({ ok: true }); });
app.use('/api/admin', (req, res, next) => (req.path === '/login' || req.path === '/me' || req.path === '/logout') ? next() : requireAdmin(req, res, next));

app.get('/api/admin/stats', wrap(async (req, res) => {
  const o = await db.query("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total ELSE 0 END),0) AS rev, COALESCE(SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END),0) AS fresh FROM orders");
  const p = await db.query('SELECT COUNT(*) AS n FROM products');
  res.json({ orders: Number(o[0].n), products: Number(p[0].n), new_orders: Number(o[0].fresh), revenue: Number(o[0].rev) });
}));
app.get('/api/admin/products', wrap(async (req, res) => {
  res.json((await db.query('SELECT * FROM products ORDER BY id DESC')).map(productOut));
}));
app.post('/api/admin/products', wrap(async (req, res) => {
  let d; try { d = cleanProduct(req.body || {}, false); } catch (e) { return bad(res, e); }
  const rows = await db.query('INSERT INTO products (name, description, category_id, price, sale_type, image_data, created_at) VALUES (?,?,?,?,?,?,?) RETURNING id',
    [d.name, d.description, d.category_id, d.price, d.sale_type, d.image_data, new Date().toISOString()]);
  res.json({ id: rows[0].id });
}));
app.patch('/api/admin/products/:id', wrap(async (req, res) => {
  let d; try { d = cleanProduct(req.body || {}, true); } catch (e) { return bad(res, e); }
  const keys = Object.keys(d);
  if (!keys.length) return res.status(400).json({ error: 'لا يوجد تغيير' });
  await db.query(`UPDATE products SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`, [...keys.map(k => d[k]), Number(req.params.id)]);
  res.json({ ok: true });
}));
app.delete('/api/admin/products/:id', wrap(async (req, res) => {
  await db.query('DELETE FROM products WHERE id = ?', [Number(req.params.id)]);
  res.json({ ok: true });
}));
app.get('/api/admin/orders', wrap(async (req, res) => {
  const rows = await db.query('SELECT * FROM orders ORDER BY id DESC LIMIT 300');
  res.json(rows.map(o => ({ ...o, total: Number(o.total), items: JSON.parse(o.items) })));
}));
app.patch('/api/admin/orders/:id/status', wrap(async (req, res) => {
  const s = (req.body || {}).status;
  if (!['new', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'].includes(s)) return res.status(400).json({ error: 'حالة غير صحيحة' });
  await db.query('UPDATE orders SET status = ? WHERE id = ?', [s, Number(req.params.id)]);
  res.json({ ok: true });
}));
app.post('/api/admin/change-password', wrap(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!(await checkPassword(currentPassword || ''))) return res.status(400).json({ error: 'كلمة المرور الحالية غلط' });
  if (typeof newPassword !== 'string' || newPassword.length < 8) return res.status(400).json({ error: 'كلمة المرور الجديدة لازم تكون 8 حروف على الأقل' });
  const salt = crypto.randomBytes(16).toString('hex');
  const val = salt + ':' + hashPw(newPassword, salt);
  const ex = await db.query("SELECT key FROM settings WHERE key = 'admin_password'");
  if (ex.length) await db.query("UPDATE settings SET value = ? WHERE key = 'admin_password'", [val]);
  else await db.query("INSERT INTO settings (key, value) VALUES ('admin_password', ?)", [val]);
  setCookie(res, 'session', await makeToken(), cookieOpts({ maxAge: 7 * 24 * 3600 }));
  res.json({ message: 'تم تغيير كلمة المرور' });
}));
app.use('/api', (req, res) => res.status(404).json({ error: 'غير موجود' }));

// ---------- static ----------
const page = (req, res) => res.sendFile(path.join(PUB, 'index.html'));
app.get(['/', '/index.html', ADMIN_PATH, ADMIN_PATH + '/'], (req, res) => {
  if (req.path === ADMIN_PATH + '/') return res.redirect(ADMIN_PATH);
  res.set('X-Robots-Tag', req.path.startsWith(ADMIN_PATH) ? 'noindex' : 'all');
  page(req, res);
});
app.use(express.static(PUB, { index: false, maxAge: '1h' }));
app.use((req, res) => res.status(404).send('Not found'));

const port = process.env.PORT || 3000;
db.init().then(() => {
  app.listen(port, () => console.log(`Listening on ${port} (db: ${db.mode})`));
}).catch(e => { console.error('DB init failed:', e.message); process.exit(1); });
