import express from 'express'; import cors from 'cors'; import multer from 'multer';
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { fileURLToPath } from 'url';
import { notifyOrder, startPolling } from './telegram.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, 'data'), UP = path.join(__dirname, 'uploads');
fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(UP, { recursive: true });
const file = n => path.join(DATA, n);
const read = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return d; } };
const write = (n, v) => fs.writeFileSync(file(n), JSON.stringify(v, null, 2));

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
if (!process.env.ADMIN_PASSWORD) console.warn('⚠️  ADMIN_PASSWORD o‘rnatilmagan! Standart parol: admin123 — o‘zgartiring.');

const DEFAULTS = {
  card: { number: '8600 0000 0000 0000', holder: 'ISM FAMILIYA' },
  packages: [
    [50, 15000], [100, 24000], [200, 39000], [400, 75000], [800, 121000],
  ].map(([robux, price]) => ({ id: 'r' + robux, robux, price })),
};
if (!fs.existsSync(file('settings.json'))) write('settings.json', DEFAULTS);
if (!fs.existsSync(file('orders.json'))) write('orders.json', []);

const app = express();
app.set('trust proxy', 1);
app.use((_, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' }); next(); });
app.use(cors()); app.use(express.json({ limit: '20kb' }));
// oddiy rate limit: IP bo'yicha
const hits = new Map();
const limit = (max, ms) => (req, res, next) => {
  const k = req.path + req.ip, now = Date.now(); const a = (hits.get(k) || []).filter(t => now - t < ms);
  if (a.length >= max) return res.status(429).json({ error: 'Juda ko‘p urinish. Keyinroq qayta urinib ko‘ring.' });
  a.push(now); hits.set(k, a); next();
};
setInterval(() => hits.clear(), 3600e3);
app.use('/uploads', express.static(UP));

const upload = multer({
  storage: multer.diskStorage({
    destination: UP,
    filename: (_, f, cb) => cb(null, crypto.randomUUID() + path.extname(f.originalname).toLowerCase().slice(0, 6)),
  }),
  limits: { fileSize: 6 * 1024 * 1024 },
  fileFilter: (_, f, cb) => cb(null, /^image\/(png|jpe?g|webp)$/.test(f.mimetype)),
});

// --- public ---
app.get('/api/config', (_, res) => res.json(read('settings.json', DEFAULTS)));

app.post('/api/orders', limit(5, 3600e3), upload.single('receipt'), (req, res) => {
  const s = read('settings.json', DEFAULTS);
  const { robloxName, packageId, telegram = '', gamepass = '' } = req.body;
  const pkg = s.packages.find(p => p.id === packageId);
  if (!/^[A-Za-z0-9_]{3,20}$/.test(robloxName || '')) return res.status(400).json({ error: 'Roblox username noto‘g‘ri' });
  if (!pkg) return res.status(400).json({ error: 'Tarif topilmadi' });
  if (!req.file) return res.status(400).json({ error: 'Chek rasmi (png/jpg/webp, 6MB gacha) kerak' });
  const orders = read('orders.json', []);
  const order = {
    id: crypto.randomBytes(4).toString('hex').toUpperCase(),
    robloxName, telegram: telegram.slice(0, 40), gamepass: gamepass.slice(0, 200),
    robux: pkg.robux, price: pkg.price, receipt: '/uploads/' + req.file.filename,
    status: 'pending', note: '', createdAt: new Date().toISOString(),
  };
  orders.unshift(order); write('orders.json', orders);
  notifyOrder(order, UP);
  res.json({ id: order.id });
});

app.get('/api/orders/:id', (req, res) => {
  const o = read('orders.json', []).find(x => x.id === req.params.id.toUpperCase());
  if (!o) return res.status(404).json({ error: 'Buyurtma topilmadi' });
  res.json({ id: o.id, robux: o.robux, price: o.price, status: o.status, note: o.note, createdAt: o.createdAt });
});

// --- admin ---
const tokens = new Map();
const auth = (req, res, next) => {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  if (tokens.get(t) > Date.now()) return next();
  res.status(401).json({ error: 'Ruxsat yo‘q' });
};
app.post('/api/admin/login', limit(8, 15 * 60e3), (req, res) => {
  const a = Buffer.from(String(req.body.password || '')), b = Buffer.from(ADMIN_PASSWORD);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Parol noto‘g‘ri' });
  const t = crypto.randomBytes(24).toString('hex'); tokens.set(t, Date.now() + 12 * 3600e3);
  res.json({ token: t });
});
app.get('/api/admin/orders', auth, (_, res) => res.json(read('orders.json', [])));
app.post('/api/admin/orders/:id/status', auth, (req, res) => {
  const { status, note = '' } = req.body;
  if (!['approved', 'rejected', 'pending'].includes(status)) return res.status(400).json({ error: 'Status xato' });
  const orders = read('orders.json', []); const o = orders.find(x => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'Topilmadi' });
  o.status = status; o.note = String(note).slice(0, 200); write('orders.json', orders); res.json(o);
});
app.put('/api/admin/settings', auth, (req, res) => {
  const s = read('settings.json', DEFAULTS); const { number, holder, packages } = req.body;
  if (number) s.card.number = String(number).slice(0, 30);
  if (holder) s.card.holder = String(holder).slice(0, 60);
  if (Array.isArray(packages)) s.packages = packages.map(p => ({ id: 'r' + +p.robux, robux: +p.robux, price: +p.price }));
  write('settings.json', s); res.json(s);
});

// Telegram tugmalari uchun status yangilash
const setOrderStatus = (id, status, note = '') => {
  const orders = read('orders.json', []); const o = orders.find(x => x.id === id);
  if (!o) return null; o.status = status; o.note = note; write('orders.json', orders); return o;
};
startPolling(setOrderStatus);

// --- production: React build ---
const dist = path.join(__dirname, '../client/dist');
if (fs.existsSync(dist)) { app.use(express.static(dist)); app.get('*', (_, r) => r.sendFile(path.join(dist, 'index.html'))); }

app.listen(process.env.PORT || 4000, () => console.log('Server: http://localhost:' + (process.env.PORT || 4000)));
