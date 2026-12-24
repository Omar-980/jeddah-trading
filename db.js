'use strict';
/* =========================================================
   Jeddah Trading — Data layer (zero-dependency, node:sqlite)
   ========================================================= */
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

// DATA_DIR can be overridden by an env var so a host's persistent volume can be used.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'store.db');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

/* ---------- Schema ---------- */
db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  icon TEXT DEFAULT 'grid',
  grad TEXT DEFAULT 'linear-gradient(135deg,#10502f,#1c7d4a)',
  image TEXT,
  parent_id INTEGER,
  sort_order INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_slug TEXT NOT NULL,
  icon TEXT DEFAULT 'grid',
  image TEXT,
  images TEXT DEFAULT '[]',
  sku TEXT,
  barcode TEXT,
  brand TEXT DEFAULT '',
  price REAL NOT NULL DEFAULT 0,
  discount_price REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  wholesale_price REAL NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  min_stock INTEGER NOT NULL DEFAULT 0,
  batch_no TEXT DEFAULT '',
  expiry_date TEXT DEFAULT '',
  supplier_id INTEGER,
  status TEXT DEFAULT 'active',
  is_featured INTEGER DEFAULT 0,
  is_bestseller INTEGER DEFAULT 0,
  is_new INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1,
  name_en TEXT NOT NULL,
  name_ar TEXT DEFAULT '',
  desc_en TEXT DEFAULT '',
  desc_ar TEXT DEFAULT '',
  use_en TEXT DEFAULT '',
  use_ar TEXT DEFAULT '',
  benefits_en TEXT DEFAULT '[]',
  benefits_ar TEXT DEFAULT '[]',
  ingredients_en TEXT DEFAULT '',
  ingredients_ar TEXT DEFAULT '',
  warnings_en TEXT DEFAULT '',
  warnings_ar TEXT DEFAULT '',
  weight TEXT DEFAULT '',
  dimensions TEXT DEFAULT '',
  video_url TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS delivery_zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_en TEXT NOT NULL,
  name_ar TEXT DEFAULT '',
  fee REAL NOT NULL DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  product_name TEXT DEFAULT '',
  qty_change INTEGER NOT NULL,
  stock_after INTEGER NOT NULL,
  reason TEXT NOT NULL,            -- order | sale | purchase | adjustment | damaged | expired | count | manual | return
  ref TEXT DEFAULT '',             -- order number / PO number / free note
  by_user TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_moves_product ON stock_moves(product_id);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  po_number TEXT UNIQUE NOT NULL,
  supplier_id INTEGER,
  supplier_name TEXT DEFAULT '',
  status TEXT DEFAULT 'ordered',   -- ordered | partial | received | cancelled
  expected_date TEXT DEFAULT '',
  shipment_ref TEXT DEFAULT '',    -- container / shipment tracking reference
  notes TEXT DEFAULT '',
  total_cost REAL DEFAULT 0,
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  received_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS po_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  po_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  product_name TEXT DEFAULT '',
  qty_ordered INTEGER NOT NULL DEFAULT 0,
  qty_received INTEGER NOT NULL DEFAULT 0,
  unit_cost REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,        -- digits only; the customer's login ID
  email TEXT DEFAULT '',
  pass_hash TEXT NOT NULL,
  address TEXT DEFAULT '',
  zone_id INTEGER,
  points INTEGER NOT NULL DEFAULT 0,
  referral_code TEXT UNIQUE,
  referred_by INTEGER,               -- customer id of the referrer
  referral_paid INTEGER DEFAULT 0,   -- referrer bonus granted after first delivered order
  notes TEXT DEFAULT '',
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customer_sessions (
  token TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customer_wishlist (
  customer_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (customer_id, product_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,            -- digits only
  customer_email TEXT DEFAULT '',
  customer_id INTEGER,                     -- linked account, when signed in
  product_id INTEGER,                      -- "ask about this product"
  order_id INTEGER,                        -- "ask about this order"
  assigned_staff_id INTEGER,
  status TEXT NOT NULL DEFAULT 'open',     -- open | pending | resolved | closed
  source TEXT NOT NULL DEFAULT 'website',  -- website | product_page | order_page | checkout_page
  staff_notes TEXT DEFAULT '',             -- internal only, never sent to the customer
  cust_token TEXT UNIQUE,                  -- secret; only the holder can read this thread
  account_nudge INTEGER DEFAULT 0,         -- 1 after we've suggested creating an account
  investor_id INTEGER,                     -- set when this thread belongs to an investor (portal enquiries)
  last_message TEXT DEFAULT '',
  last_message_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- ===== Investor profit tracking =====
CREATE TABLE IF NOT EXISTS investors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,        -- digits only; the investor's login ID
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  pass_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',   -- active | inactive
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS investor_sessions (
  token TEXT PRIMARY KEY,
  investor_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS investments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  investor_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  batch_no TEXT DEFAULT '',
  purchase_order_id INTEGER,               -- optional link to a PO / supplier order / shipment
  qty_funded INTEGER NOT NULL,
  cost_per_unit REAL NOT NULL,
  amount REAL NOT NULL,                    -- total investment = qty_funded × cost_per_unit
  sell_price_ref REAL DEFAULT 0,           -- selling price at the time of investment (for expectations)
  investor_pct REAL NOT NULL DEFAULT 50,   -- share of PROFIT, not revenue
  status TEXT NOT NULL DEFAULT 'active',   -- active | completed | settled | cancelled
  invested_at TEXT NOT NULL,
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS investor_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  investment_id INTEGER NOT NULL,
  investor_id INTEGER NOT NULL,
  order_id INTEGER,
  order_number TEXT DEFAULT '',
  product_id INTEGER NOT NULL,
  qty INTEGER NOT NULL,                    -- negative rows are reversals (cancelled / returned orders)
  unit_price REAL NOT NULL,                -- ACTUAL selling price from the order (discounts included)
  revenue REAL NOT NULL,
  cost REAL NOT NULL,
  gross_profit REAL NOT NULL,
  investor_profit REAL NOT NULL,
  business_profit REAL NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_invsales_investment ON investor_sales(investment_id);
CREATE INDEX IF NOT EXISTS idx_invsales_order ON investor_sales(order_id);

CREATE TABLE IF NOT EXISTS investor_payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  investor_id INTEGER NOT NULL,
  investment_id INTEGER,                   -- optional: payout against a specific investment
  amount REAL NOT NULL,
  method TEXT DEFAULT 'cash',
  reference TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  paid_at TEXT NOT NULL,
  by_user TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  direction TEXT NOT NULL DEFAULT 'given',  -- given: customer/friend owes the store | taken: the store owes (e.g. supplier)
  party_name TEXT NOT NULL,
  party_phone TEXT DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'cash',        -- cash | product
  product_id INTEGER,
  product_name TEXT DEFAULT '',
  qty INTEGER DEFAULT 0,
  amount REAL NOT NULL DEFAULT 0,           -- cash amount, or the value of the loaned goods
  paid_amount REAL NOT NULL DEFAULT 0,
  date_taken TEXT NOT NULL,
  date_due TEXT,
  status TEXT NOT NULL DEFAULT 'active',    -- active | paid | returned
  settle_mode TEXT DEFAULT '',              -- how it was closed: cash | returned
  notes TEXT DEFAULT '',
  by_user TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  sender_type TEXT NOT NULL,               -- customer | staff | system
  sender_id INTEGER,
  sender_name TEXT DEFAULT '',
  message_text TEXT DEFAULT '',
  attachment_url TEXT DEFAULT '',
  attachment_type TEXT DEFAULT '',         -- image
  read_at TEXT,                            -- staff msg: when customer saw it; customer msg: when staff saw it
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_msgs_conv ON chat_messages(conversation_id, id);

CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  kind TEXT DEFAULT 'percent',       -- percent | fixed
  value REAL NOT NULL DEFAULT 0,
  min_subtotal REAL DEFAULT 0,
  max_uses INTEGER DEFAULT 0,        -- 0 = unlimited
  used_count INTEGER DEFAULT 0,
  expires TEXT DEFAULT '',
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  image TEXT NOT NULL,
  title_en TEXT DEFAULT '',
  title_ar TEXT DEFAULT '',
  link TEXT DEFAULT '',              -- e.g. #product=5 or #shop
  sort_order INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user TEXT DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL,
  po_id INTEGER,
  amount REAL NOT NULL DEFAULT 0,
  method TEXT DEFAULT 'cash',
  note TEXT DEFAULT '',
  paid_on TEXT DEFAULT (date('now')),
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number TEXT UNIQUE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  delivery_method TEXT DEFAULT 'home',
  delivery_address TEXT DEFAULT '',
  delivery_area TEXT DEFAULT '',
  payment_method TEXT DEFAULT 'cod',
  payment_status TEXT DEFAULT 'unpaid',
  status TEXT DEFAULT 'new',
  subtotal REAL DEFAULT 0,
  delivery_fee REAL DEFAULT 0,
  total REAL DEFAULT 0,
  notes TEXT DEFAULT '',
  language TEXT DEFAULT 'en',
  channel TEXT DEFAULT 'online',
  staff TEXT DEFAULT '',
  items_json TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spent_on TEXT DEFAULT (date('now')),
  category TEXT DEFAULT 'General',
  description TEXT DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  name TEXT DEFAULT '',
  pass_hash TEXT NOT NULL,
  role TEXT DEFAULT 'staff',
  permissions TEXT DEFAULT '[]',
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  q_en TEXT NOT NULL,
  a_en TEXT NOT NULL,
  q_ar TEXT DEFAULT '',
  a_ar TEXT DEFAULT '',
  sort_order INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  location TEXT DEFAULT '',
  rating INTEGER DEFAULT 5,
  text_en TEXT NOT NULL,
  product_id INTEGER,
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS newsletter (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
`);

/* ---------- Lightweight migrations (for databases created before these columns existed) ---------- */
function columnExists(table, col) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col);
}
if (!columnExists('products', 'cost')) db.exec('ALTER TABLE products ADD COLUMN cost REAL NOT NULL DEFAULT 0');
if (!columnExists('sessions', 'user_id')) db.exec('ALTER TABLE sessions ADD COLUMN user_id INTEGER');
if (!columnExists('orders', 'channel')) db.exec("ALTER TABLE orders ADD COLUMN channel TEXT DEFAULT 'online'");
if (!columnExists('orders', 'staff')) db.exec("ALTER TABLE orders ADD COLUMN staff TEXT DEFAULT ''");
if (!columnExists('categories', 'image')) db.exec('ALTER TABLE categories ADD COLUMN image TEXT');
if (!columnExists('categories', 'parent_id')) db.exec('ALTER TABLE categories ADD COLUMN parent_id INTEGER'); // scalability: subcategories
if (!columnExists('products', 'sku')) db.exec('ALTER TABLE products ADD COLUMN sku TEXT');                  // scalability: inventory/accounting
/* Phase 2 — inventory & product management (additive; safe on the live database) */
if (!columnExists('products', 'images'))          db.exec("ALTER TABLE products ADD COLUMN images TEXT DEFAULT '[]'");
if (!columnExists('products', 'barcode'))         db.exec('ALTER TABLE products ADD COLUMN barcode TEXT');
if (!columnExists('products', 'wholesale_price')) db.exec('ALTER TABLE products ADD COLUMN wholesale_price REAL NOT NULL DEFAULT 0');
if (!columnExists('products', 'min_stock'))       db.exec('ALTER TABLE products ADD COLUMN min_stock INTEGER NOT NULL DEFAULT 0');
if (!columnExists('products', 'batch_no'))        db.exec("ALTER TABLE products ADD COLUMN batch_no TEXT DEFAULT ''");
if (!columnExists('products', 'expiry_date'))     db.exec("ALTER TABLE products ADD COLUMN expiry_date TEXT DEFAULT ''");
if (!columnExists('products', 'supplier_id'))     db.exec('ALTER TABLE products ADD COLUMN supplier_id INTEGER');
if (!columnExists('products', 'status'))          db.exec("ALTER TABLE products ADD COLUMN status TEXT DEFAULT 'active'");
if (!columnExists('products', 'is_bestseller'))   db.exec('ALTER TABLE products ADD COLUMN is_bestseller INTEGER DEFAULT 0');
if (!columnExists('products', 'is_new'))          db.exec('ALTER TABLE products ADD COLUMN is_new INTEGER DEFAULT 0');
/* Phase 3 — orders, checkout & payments (additive) */
if (!columnExists('orders', 'payment_proof'))     db.exec("ALTER TABLE orders ADD COLUMN payment_proof TEXT DEFAULT ''");
if (!columnExists('orders', 'delivery_zone'))     db.exec("ALTER TABLE orders ADD COLUMN delivery_zone TEXT DEFAULT ''");
/* delivery role — assign an order to a courier */
if (!columnExists('orders', 'courier_id'))        db.exec('ALTER TABLE orders ADD COLUMN courier_id INTEGER');
if (!columnExists('orders', 'courier_name'))      db.exec("ALTER TABLE orders ADD COLUMN courier_name TEXT DEFAULT ''");
/* CRM & marketing phase (additive) */
if (!columnExists('orders', 'customer_id'))    db.exec('ALTER TABLE orders ADD COLUMN customer_id INTEGER');
if (!columnExists('orders', 'coupon_code'))    db.exec("ALTER TABLE orders ADD COLUMN coupon_code TEXT DEFAULT ''");
if (!columnExists('orders', 'discount'))       db.exec('ALTER TABLE orders ADD COLUMN discount REAL NOT NULL DEFAULT 0');
if (!columnExists('orders', 'points_awarded')) db.exec('ALTER TABLE orders ADD COLUMN points_awarded INTEGER DEFAULT 0');
if (!columnExists('conversations', 'account_nudge')) db.exec('ALTER TABLE conversations ADD COLUMN account_nudge INTEGER DEFAULT 0');
if (!columnExists('conversations', 'investor_id')) db.exec('ALTER TABLE conversations ADD COLUMN investor_id INTEGER');
/* Storefront & catalog phase (additive) */
if (!columnExists('products', 'brand'))           db.exec("ALTER TABLE products ADD COLUMN brand TEXT DEFAULT ''");
if (!columnExists('products', 'discount_price'))  db.exec('ALTER TABLE products ADD COLUMN discount_price REAL NOT NULL DEFAULT 0');
if (!columnExists('products', 'ingredients_en'))  db.exec("ALTER TABLE products ADD COLUMN ingredients_en TEXT DEFAULT ''");
if (!columnExists('products', 'ingredients_ar'))  db.exec("ALTER TABLE products ADD COLUMN ingredients_ar TEXT DEFAULT ''");
if (!columnExists('products', 'warnings_en'))     db.exec("ALTER TABLE products ADD COLUMN warnings_en TEXT DEFAULT ''");
if (!columnExists('products', 'warnings_ar'))     db.exec("ALTER TABLE products ADD COLUMN warnings_ar TEXT DEFAULT ''");
if (!columnExists('products', 'weight'))          db.exec("ALTER TABLE products ADD COLUMN weight TEXT DEFAULT ''");
if (!columnExists('products', 'dimensions'))      db.exec("ALTER TABLE products ADD COLUMN dimensions TEXT DEFAULT ''");
if (!columnExists('products', 'video_url'))       db.exec("ALTER TABLE products ADD COLUMN video_url TEXT DEFAULT ''");
if (!columnExists('reviews', 'product_id'))       db.exec('ALTER TABLE reviews ADD COLUMN product_id INTEGER');

/* ---------- Product sizes / variants phase (additive) ----------
   One product (e.g. Ajwa dates) can be sold in several sizes (500g, 1000g), each with its own
   price, cost, stock and barcode. A product with NO rows here behaves exactly as it always has:
   every existing product keeps working untouched, and sizes are opt-in per product. */
db.exec(`
CREATE TABLE IF NOT EXISTS product_variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  label_en TEXT NOT NULL DEFAULT '',        -- e.g. "500g"
  label_ar TEXT NOT NULL DEFAULT '',        -- e.g. "٥٠٠ جرام"
  price REAL NOT NULL DEFAULT 0,
  discount_price REAL NOT NULL DEFAULT 0,   -- flash-deal price for THIS size (0 = none)
  cost REAL NOT NULL DEFAULT 0,             -- what this size costs you (drives profit + investor share)
  stock INTEGER NOT NULL DEFAULT 0,
  sku TEXT DEFAULT '',
  barcode TEXT DEFAULT '',
  min_stock INTEGER NOT NULL DEFAULT 0,   -- low-stock alert level for THIS size (0 = shop default)
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_variants_barcode ON product_variants(barcode);
`);
// Which size a stock movement / investment / profit row refers to. NULL = the product itself,
// which is what every row written before this feature existed means.
/* ---------- Investor deposited capital (additive) ----------
   The money an investor actually hands over, which the system otherwise never learns about:
   until now it only knew about capital once it had been allocated to a product. One row per
   payment in — and a negative amount when capital is handed back — so the total is a running
   record with dates behind it rather than a number someone retyped. Kept separate from
   investor_payouts, which is PROFIT paid out, not capital. */
db.exec(`
CREATE TABLE IF NOT EXISTS investor_deposits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  investor_id INTEGER NOT NULL,
  amount REAL NOT NULL,                    -- positive = paid in, negative = capital returned
  method TEXT DEFAULT 'cash',
  reference TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  deposited_at TEXT NOT NULL,
  by_user TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_deposits_investor ON investor_deposits(investor_id);
`);

// Each size carries its own low-stock minimum: 6 × 1kg bags left is not the same worry as
// 6 × 500g sachets. 0 means "use the shop-wide threshold", exactly like products.min_stock.
if (!columnExists('product_variants', 'min_stock')) db.exec('ALTER TABLE product_variants ADD COLUMN min_stock INTEGER NOT NULL DEFAULT 0');
if (!columnExists('stock_moves', 'variant_id'))     db.exec('ALTER TABLE stock_moves ADD COLUMN variant_id INTEGER');
if (!columnExists('stock_moves', 'variant_label'))  db.exec("ALTER TABLE stock_moves ADD COLUMN variant_label TEXT DEFAULT ''");
if (!columnExists('investments', 'variant_id'))     db.exec('ALTER TABLE investments ADD COLUMN variant_id INTEGER');
if (!columnExists('investor_sales', 'variant_id'))  db.exec('ALTER TABLE investor_sales ADD COLUMN variant_id INTEGER');

/* ---------- Counter (POS) final discount phase (additive) ----------
   Kept in its own column rather than reusing orders.discount, because that one holds customer
   coupon discounts from the website. Separating them keeps reports honest about which is which. */
/* When an online order actually became a sale. A counter sale is paid on the spot, but an
   online order is placed one day and delivered another, and the day's takings should follow the
   delivery, not the order. Orders already delivered before this column existed are backfilled
   from created_at — the best date on record for them. */
if (!columnExists('orders', 'delivered_at')) {
  db.exec("ALTER TABLE orders ADD COLUMN delivered_at TEXT");
  db.exec("UPDATE orders SET delivered_at = created_at WHERE status='delivered' AND (delivered_at IS NULL OR delivered_at='')");
}
if (!columnExists('orders', 'staff_discount'))   db.exec('ALTER TABLE orders ADD COLUMN staff_discount REAL NOT NULL DEFAULT 0');
if (!columnExists('orders', 'discount_reason'))  db.exec("ALTER TABLE orders ADD COLUMN discount_reason TEXT DEFAULT ''");
if (!columnExists('orders', 'discounted_by'))    db.exec("ALTER TABLE orders ADD COLUMN discounted_by TEXT DEFAULT ''");

/* ---------- Selling into the United Kingdom ----------
   The UK is a second market, not a second shop. A product carries its own UK price and its own
   UK stock, held by the partner in Britain, and sells only if it has been switched on for the
   UK — so anything that cannot lawfully be sent there simply never appears to a UK shopper.
   Every column below defaults to "no UK selling", so an existing shop is untouched until
   somebody fills these in. */
if (!columnExists('products', 'uk_active'))   db.exec('ALTER TABLE products ADD COLUMN uk_active INTEGER DEFAULT 0');
if (!columnExists('products', 'gbp_price'))   db.exec('ALTER TABLE products ADD COLUMN gbp_price REAL DEFAULT 0');
if (!columnExists('products', 'gbp_sale'))    db.exec('ALTER TABLE products ADD COLUMN gbp_sale REAL DEFAULT 0');
if (!columnExists('products', 'uk_stock'))    db.exec('ALTER TABLE products ADD COLUMN uk_stock INTEGER DEFAULT 0');
if (!columnExists('products', 'weight_g'))    db.exec('ALTER TABLE products ADD COLUMN weight_g INTEGER DEFAULT 0');
if (!columnExists('product_variants', 'gbp_price')) db.exec('ALTER TABLE product_variants ADD COLUMN gbp_price REAL DEFAULT 0');
if (!columnExists('product_variants', 'gbp_sale'))  db.exec('ALTER TABLE product_variants ADD COLUMN gbp_sale REAL DEFAULT 0');
if (!columnExists('product_variants', 'uk_stock'))  db.exec('ALTER TABLE product_variants ADD COLUMN uk_stock INTEGER DEFAULT 0');
// A promotion's sale price can carry an end time (UTC, 'YYYY-MM-DD HH:MM:SS'; '' = no end).
// Past it the sale price simply stops counting, everywhere prices are read.
if (!columnExists('products', 'promo_until'))         db.exec("ALTER TABLE products ADD COLUMN promo_until TEXT DEFAULT ''");
if (!columnExists('product_variants', 'promo_until')) db.exec("ALTER TABLE product_variants ADD COLUMN promo_until TEXT DEFAULT ''");
/* Bulk stock by weight. A product with bulk_mode=1 keeps ONE stock in grams (or millilitres when
   bulk_unit='l') and every size sells from it: a size's pack_g is its weight, and the packs
   available are worked out (floor(bulk_g / pack_g)), never stored. Products without it keep
   counting stock per size exactly as before; the per-size stock column is simply left alone, so
   switching bulk off again brings the old counts back. */
if (!columnExists('products', 'bulk_mode'))  db.exec('ALTER TABLE products ADD COLUMN bulk_mode INTEGER DEFAULT 0');
if (!columnExists('products', 'bulk_unit'))  db.exec("ALTER TABLE products ADD COLUMN bulk_unit TEXT DEFAULT 'kg'");
if (!columnExists('products', 'bulk_g'))     db.exec('ALTER TABLE products ADD COLUMN bulk_g INTEGER DEFAULT 0');
if (!columnExists('products', 'bulk_min_g')) db.exec('ALTER TABLE products ADD COLUMN bulk_min_g INTEGER DEFAULT 0');
if (!columnExists('products', 'bulk_cost'))  db.exec('ALTER TABLE products ADD COLUMN bulk_cost REAL DEFAULT 0');   // per kg / litre
if (!columnExists('product_variants', 'pack_g')) db.exec('ALTER TABLE product_variants ADD COLUMN pack_g INTEGER DEFAULT 0');
// the weight behind a stock movement / an investor's share of a sale (bulk products only)
if (!columnExists('stock_moves', 'grams'))       db.exec('ALTER TABLE stock_moves ADD COLUMN grams INTEGER DEFAULT 0');
if (!columnExists('stock_moves', 'grams_after')) db.exec('ALTER TABLE stock_moves ADD COLUMN grams_after INTEGER');
if (!columnExists('investor_sales', 'grams'))    db.exec('ALTER TABLE investor_sales ADD COLUMN grams REAL DEFAULT 0');
/* Investor loans: cash or goods an investor takes from the shop. The loan row says which investor
   owes it; paying it back out of their profit is a payout row pointing at the loan, so their
   profit balance and their statement both show it. */
if (!columnExists('loans', 'investor_id'))           db.exec('ALTER TABLE loans ADD COLUMN investor_id INTEGER');
if (!columnExists('investor_payouts', 'loan_id'))    db.exec('ALTER TABLE investor_payouts ADD COLUMN loan_id INTEGER');
/* A goods loan can hold many products and sizes, recorded together. The loan row keeps the total,
   a summary of what was taken (product_name) and the item count (qty); each line is in loan_items.
   has_items marks such a loan — older goods loans keep their single product_id. */
if (!columnExists('loans', 'has_items'))             db.exec('ALTER TABLE loans ADD COLUMN has_items INTEGER NOT NULL DEFAULT 0');
db.exec(`CREATE TABLE IF NOT EXISTS loan_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  variant_id INTEGER,
  label TEXT NOT NULL DEFAULT '',          -- product name with its size, as taken
  qty INTEGER NOT NULL,
  unit_price REAL NOT NULL,
  returned_qty INTEGER NOT NULL DEFAULT 0, -- brought back so far
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_loan_items_loan ON loan_items(loan_id);`);
// An order remembers which market and which money it was taken in, so a pound order is never
// added to a dalasi total by accident.
if (!columnExists('orders', 'market'))        db.exec("ALTER TABLE orders ADD COLUMN market TEXT DEFAULT 'gm'");
if (!columnExists('orders', 'currency'))      db.exec("ALTER TABLE orders ADD COLUMN currency TEXT DEFAULT 'GMD'");
if (!columnExists('orders', 'customer_email')) db.exec("ALTER TABLE orders ADD COLUMN customer_email TEXT DEFAULT ''");
if (!columnExists('orders', 'postcode'))      db.exec("ALTER TABLE orders ADD COLUMN postcode TEXT DEFAULT ''");
// A signed-in shopper's basket, so it follows them from the phone to the laptop. Ids, sizes
// and quantities only — never a price; those are always read fresh from the catalogue.
if (!columnExists('customers', 'cart_json'))  db.exec("ALTER TABLE customers ADD COLUMN cart_json TEXT DEFAULT ''");
if (!columnExists('customers', 'cart_at'))    db.exec("ALTER TABLE customers ADD COLUMN cart_at TEXT DEFAULT ''");

/* ---------- Paying online through Modem Pay ----------
   The order carries the payment's reference so a webhook arriving minutes later can find it,
   and the moment it was actually paid. Nothing about money is taken from the customer's
   browser: the order is priced here, and only Modem Pay's signed webhook may mark it paid. */
if (!columnExists('orders', 'payment_ref'))   db.exec("ALTER TABLE orders ADD COLUMN payment_ref TEXT DEFAULT ''");
if (!columnExists('orders', 'paid_at'))       db.exec("ALTER TABLE orders ADD COLUMN paid_at TEXT DEFAULT ''");
// Modem Pay's own id for the payment, which is what its webhook names — the order number we
// attach as metadata is not always echoed back. payment_ref keeps the intent secret, which is
// what their verify call takes.
if (!columnExists('orders', 'payment_intent_id')) db.exec("ALTER TABLE orders ADD COLUMN payment_intent_id TEXT DEFAULT ''");
/* Every webhook that arrives, kept by the provider's own event id. A payment provider may
   deliver the same event more than once — on a retry, or if our reply was slow — and without
   this an order could be marked paid, or a notification sent, twice over. The raw body is
   kept so a disputed payment can be read back exactly as it was received. */
db.exec(`CREATE TABLE IF NOT EXISTS payment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL DEFAULT 'modempay',
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT '',
  order_id INTEGER,
  order_number TEXT DEFAULT '',
  amount REAL DEFAULT 0,
  currency TEXT DEFAULT 'GMD',
  outcome TEXT DEFAULT '',
  raw TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
)`);
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_events_unique ON payment_events(provider, event_id)');

/* ---------- WhatsApp assistant ----------
   One row per WhatsApp number that has talked to the shop's assistant: where they are in the
   conversation (browsing, choosing a quantity, checking out), their basket, and whether the bot
   or a member of staff is answering them. `simulated` marks the test phones used from the admin
   simulator, whose replies are shown on screen and never sent to Meta. */
db.exec(`CREATE TABLE IF NOT EXISTS wa_sessions (
  phone TEXT PRIMARY KEY,                    -- digits only, country code first (2207093900)
  name TEXT DEFAULT '',
  state TEXT NOT NULL DEFAULT 'menu',
  data_json TEXT NOT NULL DEFAULT '{}',      -- basket + checkout answers in progress
  mode TEXT NOT NULL DEFAULT 'bot',          -- bot | human
  conversation_id INTEGER,                   -- the Chat inbox thread, once staff are involved
  simulated INTEGER NOT NULL DEFAULT 0,
  last_in_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
)`);
/* Every message in and out, kept so staff can read what the bot said, so the simulator can
   draw the chat, and so a message Meta delivers twice is only answered once (wa_id). */
db.exec(`CREATE TABLE IF NOT EXISTS wa_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  direction TEXT NOT NULL,                   -- in | out
  kind TEXT NOT NULL DEFAULT 'text',         -- text | buttons | list | image | media
  body TEXT DEFAULT '',
  payload_json TEXT DEFAULT '',
  wa_id TEXT DEFAULT '',
  status TEXT DEFAULT '',                    -- received | sent | delivered | read | failed | simulated
  error TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
)`);
db.exec("CREATE INDEX IF NOT EXISTS idx_wa_messages_phone ON wa_messages(phone, id)");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_messages_waid ON wa_messages(wa_id) WHERE wa_id != ''");
// What an outgoing message was for, e.g. "order:JT-2026-0042:delivered" — so an order update is
// never sent twice, and the admin page can list the updates customers received.
if (!columnExists('wa_messages', 'tag')) db.exec("ALTER TABLE wa_messages ADD COLUMN tag TEXT DEFAULT ''");
db.exec("CREATE INDEX IF NOT EXISTS idx_wa_messages_tag ON wa_messages(tag) WHERE tag != ''");

/* ---------- Yobal Express deliveries ----------
   Yobal Express (a LUBEZZ company) can carry the shop's home deliveries: it prices by map
   position, books a courier when the order is confirmed and reports each step back by signed
   webhook. The shop's own couriers stay available — Settings chooses which one delivers.
   Contract: the same business API OneSac uses (quotes, deliveries, cancel, webhooks). */
// Each zone's centre, used to price an address when the customer has not shared their location.
if (!columnExists('delivery_zones', 'lat')) db.exec('ALTER TABLE delivery_zones ADD COLUMN lat REAL');
if (!columnExists('delivery_zones', 'lng')) db.exec('ALTER TABLE delivery_zones ADD COLUMN lng REAL');
// How the centre was found — never typed by staff: 'list' (built-in area centres), 'map'
// (OpenStreetMap, inside Yobal's area), 'none' (too vague to place, e.g. "Other"), '' = not yet.
if (!columnExists('delivery_zones', 'point_src')) db.exec("ALTER TABLE delivery_zones ADD COLUMN point_src TEXT DEFAULT ''");
// Where the customer said they are (their phone's location), when they shared it.
if (!columnExists('orders', 'delivery_lat'))        db.exec('ALTER TABLE orders ADD COLUMN delivery_lat REAL');
if (!columnExists('orders', 'delivery_lng'))        db.exec('ALTER TABLE orders ADD COLUMN delivery_lng REAL');
// 'gps' = the customer's own location; 'code' = their digital address; 'zone' = only their zone's centre (approximate)
if (!columnExists('orders', 'delivery_loc_src'))    db.exec("ALTER TABLE orders ADD COLUMN delivery_loc_src TEXT DEFAULT ''");
/* Resellers (dropshipping): another shop lists our products on its own site and sends each
   order to us by API; we pack and deliver to its customer. The reseller collects from its
   customer and owes us its reseller price plus the delivery fee for every order; it pays us
   from time to time. Only a hash of its API key is kept. The webhook secret signs the order
   updates we send to its site, so it is kept as is. */
db.exec(`CREATE TABLE IF NOT EXISTS resellers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  discount_pct REAL NOT NULL DEFAULT 20,
  api_key_hash TEXT DEFAULT '',
  api_key_prefix TEXT DEFAULT '',
  webhook_url TEXT DEFAULT '',
  webhook_secret TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
)`);
db.exec(`CREATE TABLE IF NOT EXISTS reseller_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reseller_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  method TEXT DEFAULT 'cash',
  reference TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  paid_at TEXT NOT NULL,
  by_user TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
)`);
// Advertising spend: which platform an ad expense went to (Facebook, TikTok…). Blank for other expenses.
if (!columnExists('expenses', 'ad_platform')) db.exec("ALTER TABLE expenses ADD COLUMN ad_platform TEXT DEFAULT ''");
if (!columnExists('orders', 'reseller_id'))  db.exec('ALTER TABLE orders ADD COLUMN reseller_id INTEGER');
if (!columnExists('orders', 'reseller_ref')) db.exec("ALTER TABLE orders ADD COLUMN reseller_ref TEXT DEFAULT ''");
// One order per reseller reference — sending the same order twice returns the first.
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_reseller_ref ON orders(reseller_id, reseller_ref) WHERE reseller_id IS NOT NULL');

/* Loans can be changed after they are recorded: more lent or some taken back, several loans to
   one person merged into one, a mistaken record deleted. A merged or deleted loan keeps its row
   (status 'merged' / 'deleted', hidden from the list and totals) and every change is kept here. */
db.exec(`CREATE TABLE IF NOT EXISTS loan_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                 -- add | reduce | edit | merge_in | merged | delete
  amount_change REAL NOT NULL DEFAULT 0,
  qty_change INTEGER NOT NULL DEFAULT 0,
  other_loan_id INTEGER,
  note TEXT DEFAULT '',
  by_user TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
)`);
/* Editing an order after it was placed (customer adds or drops something).
   amount_paid: what the customer has actually paid so far. 0 on older rows — for those a 'paid'
   order counts as paid in full (its total), so nothing changes for them.
   payment_status 'partial' = paid something, but the edited order now costs more.
   yobal_ref_seq: Yobal keeps one delivery per reference, so a re-booking after an edit goes out
   as JT-2026-0042-1, -2 … */
if (!columnExists('orders', 'amount_paid'))   db.exec('ALTER TABLE orders ADD COLUMN amount_paid REAL NOT NULL DEFAULT 0');
if (!columnExists('orders', 'edit_count'))    db.exec('ALTER TABLE orders ADD COLUMN edit_count INTEGER NOT NULL DEFAULT 0');
if (!columnExists('orders', 'edited_at'))     db.exec("ALTER TABLE orders ADD COLUMN edited_at TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_ref_seq')) db.exec('ALTER TABLE orders ADD COLUMN yobal_ref_seq INTEGER NOT NULL DEFAULT 0');
// Every change to an order's items: who, when, what it was and what it became.
db.exec(`CREATE TABLE IF NOT EXISTS order_edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  order_number TEXT DEFAULT '',
  by_user TEXT DEFAULT '',
  note TEXT DEFAULT '',
  before_json TEXT DEFAULT '[]',
  after_json TEXT DEFAULT '[]',
  old_total REAL NOT NULL DEFAULT 0,
  new_total REAL NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
)`);
// The customer's digital address — a full Google Plus Code, e.g. 7C55C8VC+RC ('' = none given).
if (!columnExists('orders', 'delivery_plus_code'))  db.exec("ALTER TABLE orders ADD COLUMN delivery_plus_code TEXT DEFAULT ''");
// Who carries this order: '' or 'own' = the shop's couriers, 'yobal' = Yobal Express.
if (!columnExists('orders', 'delivery_provider'))   db.exec("ALTER TABLE orders ADD COLUMN delivery_provider TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_quote_id'))      db.exec("ALTER TABLE orders ADD COLUMN yobal_quote_id TEXT DEFAULT ''");
// Yobal's fare in dalasi — what the shop owes Yobal, even when the customer got free delivery.
if (!columnExists('orders', 'yobal_fare'))          db.exec('ALTER TABLE orders ADD COLUMN yobal_fare REAL NOT NULL DEFAULT 0');
if (!columnExists('orders', 'yobal_cod'))           db.exec('ALTER TABLE orders ADD COLUMN yobal_cod REAL NOT NULL DEFAULT 0');
if (!columnExists('orders', 'yobal_delivery_id'))   db.exec("ALTER TABLE orders ADD COLUMN yobal_delivery_id TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_status'))        db.exec("ALTER TABLE orders ADD COLUMN yobal_status TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_code'))          db.exec("ALTER TABLE orders ADD COLUMN yobal_code TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_tracking_url'))  db.exec("ALTER TABLE orders ADD COLUMN yobal_tracking_url TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_courier_name'))  db.exec("ALTER TABLE orders ADD COLUMN yobal_courier_name TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_courier_phone')) db.exec("ALTER TABLE orders ADD COLUMN yobal_courier_phone TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_error'))         db.exec("ALTER TABLE orders ADD COLUMN yobal_error TEXT DEFAULT ''");
if (!columnExists('orders', 'yobal_booked_at'))     db.exec("ALTER TABLE orders ADD COLUMN yobal_booked_at TEXT DEFAULT ''");
db.exec("CREATE INDEX IF NOT EXISTS idx_orders_yobal ON orders(yobal_delivery_id) WHERE yobal_delivery_id != ''");
/* Every quote Yobal gave a shopper at checkout, so the order can cite it (Yobal honours a
   quote for an hour) and the server can check the fare was really Yobal's, never the browser's. */
db.exec(`CREATE TABLE IF NOT EXISTS yobal_quotes (
  quote_id TEXT PRIMARY KEY,
  fare REAL NOT NULL,                        -- dalasi
  lat REAL, lng REAL,
  zone_id INTEGER,
  eta_minutes INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
)`);
// Yobal retries webhooks; each event id is applied once.
db.exec(`CREATE TABLE IF NOT EXISTS yobal_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT '',
  delivery_id TEXT DEFAULT '',
  order_id INTEGER,
  outcome TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
)`);

/* ---------- Default settings ---------- */
function getSetting(key, def) {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return row ? row.value : def;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, String(value));
}
const DEFAULT_SETTINGS = {
  whatsapp_number: '2207093900',
  store_name: 'Jeddah Trading',
  admin_password: 'jeddah2026',          // legacy owner password (used to seed the owner user)
  free_delivery_over: '2500',
  delivery_fee: '150',
  low_stock_threshold: '5',
  // Largest final discount a salesperson may give at the counter, as a percent of the sale.
  // The owner is never capped. Enforced on the server, not in the browser.
  max_staff_discount_pct: '10',
  contact_address_en: 'Bundungka Kunda, Near Jammeh Foundation Hospital, The Gambia',
  contact_address_ar: 'بوندونغكا كوندا، بالقرب من مستشفى مؤسسة جامع، غامبيا',
  contact_hours_en: 'Mon – Sat: 9am – 10pm · Sun: 9am – 8pm',
  contact_hours_ar: 'الاثنين–السبت: ٩ص – ١٠م · الأحد: ٩ص – ٨م',
  announce_en: '🌙 Free delivery in Greater Banjul on orders over D2,500 · Order on WhatsApp anytime',
  announce_ar: '🌙 توصيل مجاني في منطقة بانجول الكبرى للطلبات فوق ٢٬٥٠٠ دلاسي · اطلب عبر واتساب في أي وقت',
  // Phase 3 — payment account details shown to customers at checkout
  pay_account_name: 'Jeddah Trading',
  pay_wave_number: '2207093900',
  pay_afri_number: '2207093900',
  pay_qmoney_number: '2207093900',
  pay_bank_name: '',
  pay_bank_account: '',
  pay_note_en: 'Send the exact total to the number above, then upload your payment screenshot. We confirm every order on WhatsApp.',
  pay_note_ar: 'أرسل المبلغ الإجمالي بالضبط إلى الرقم أعلاه، ثم ارفع صورة إثبات الدفع. نؤكد كل طلب عبر واتساب.',
  // Storefront & catalog phase
  // CRM & marketing
  loyalty_earn_per: '100',        // customer earns 1 point per D100 spent (on delivered orders)
  loyalty_point_value: '1',       // 1 point = D1 discount at checkout
  loyalty_max_redeem_pct: '30',   // points can cover at most 30% of the subtotal
  referral_bonus_points: '50',    // referrer bonus after the referred friend's first delivered order
  est_delivery_en: 'Greater Banjul: same or next day · Other regions: 1–3 days',
  est_delivery_ar: 'بانجول الكبرى: نفس اليوم أو اليوم التالي · المناطق الأخرى: ١–٣ أيام',
  // ---- built-in live chat ----
  chat_online: 'auto',            // auto = online while staff are active | on | off
  chat_welcome_en: 'Salaam! 👋 Welcome to Jeddah Trading — how can we help you today?',
  chat_welcome_ar: 'السلام عليكم! 👋 أهلاً بك في جدة تريدنغ — كيف نستطيع مساعدتك؟',
  chat_offline_en: 'Thanks for your message! We are away right now but we reply to every message — usually within a few hours (9:00–20:00, Sat–Thu).',
  chat_offline_ar: 'شكراً لرسالتك! نحن غير متواجدين حالياً لكننا نرد على كل الرسائل — عادةً خلال ساعات قليلة (٩:٠٠–٢٠:٠٠، السبت–الخميس).',
  chat_hours: '9:00–20:00 Sat–Thu',
  chat_upload: '1',               // allow image / payment-proof attachments
  chat_maxmb: '4',
  // ---- Facebook / Instagram ads ----
  meta_pixel_id: '',              // empty = no tracking code is sent to shoppers at all
  catalog_currency: 'GMD',        // the currency written into the product feed
  site_url: '',                   // public address, e.g. https://shopjeddahtrading.com (blank = work it out from the request)
  // ---- United Kingdom ----
  uk_enabled: '0',                // the UK side stays invisible until this is switched on
  // Filled in once the Play app is signed: they make /.well-known/assetlinks.json appear,
  // which is what removes the browser address bar from the top of the Android app.
  /* Modem Pay. The two secrets never leave the server: they are stripped from the public
     settings and masked in the admin, so a stolen admin session cannot read them out. */
  /* Which of the manual payment methods the checkout offers. A blank value means all of
     them, so an older database and a cleared box both behave as they always did. */
  pay_methods: 'wave,afri,qmoney,bank,cod,wachat',
  modempay_enabled: '0',
  modempay_public_key: '',
  modempay_secret_key: '',
  // WhatsApp assistant (Meta WhatsApp Cloud API). Off until the owner connects it.
  wa_enabled: '0',
  wa_phone_number_id: '',
  wa_access_token: '',
  wa_app_secret: '',
  wa_verify_token: '',
  wa_graph_version: 'v21.0',
  wa_waba_id: '',
  // Facebook Messenger on the shop's Page — same assistant, off until connected
  msg_enabled: '0',
  msg_page_id: '',
  msg_page_token: '',
  wa_welcome_en: 'Assalamu alaikum 👋 Welcome to Jeddah Trading! I can show you our products, take your order and track deliveries — any time, day or night.',
  wa_offer_pickup: '1',
  // Automatic order updates on WhatsApp
  wa_notify_on: '1',
  wa_notify_scope: 'whatsapp',            // whatsapp = orders placed through the bot | all = website orders too
  wa_notify_events: 'confirmed,paid,out_for_delivery,delivered,cancelled',
  wa_notify_tpl: '',                      // approved template used after WhatsApp's 24-hour window
  wa_notify_tpl_lang: 'en',
  modempay_webhook_secret: '',
  android_package: '',
  android_cert_sha256: '',
  uk_delivery_fee: '3.95',        // £ — Royal Mail tracked, paid by the buyer
  uk_free_over: '45',             // £ — free delivery above this
  uk_business_name: '',           // the UK partner or importer named on the label and the site
  uk_business_address: '',        // their full UK postal address — required by UK food labelling law
  uk_returns_address: '',         // where a UK customer sends something back
  uk_vat_number: '',              // shown once HMRC registration is through
  uk_bank_account_name: '',
  uk_bank_name: '',
  uk_sort_code: '',
  uk_account_number: '',
  uk_paypal_link: '',             // e.g. https://paypal.me/yourname
  uk_dispatch_note: 'Posted from our UK partner by Royal Mail Tracked — usually 2–3 working days.',
  // Yobal Express. 'own' keeps today's couriers; switch to 'yobal' once the account is set up.
  delivery_provider: 'own',               // own | yobal
  yobal_mode: 'test',                     // test = built-in practice Yobal (nothing leaves the shop) | live
  yobal_api_url: 'https://api.144-126-204-16.sslip.io/v1/business',
  yobal_api_key: '',
  yobal_webhook_secret: '',
  yobal_prep_minutes: '30',               // time to pack an order; the courier is timed to arrive then
  yobal_pickup_lat: '',                   // the shop's map position (Bundung Kakunda)
  yobal_pickup_lng: '',
  yobal_pickup_area: 'Bundung',
  yobal_pickup_landmark: 'Jeddah Trading, Bundung Kakunda',
  yobal_pickup_phone: '+2207093900',
  checkout_area_list: '0',               // 1 = checkout also offers "Choose from the list of areas instead"
  uk_returns_policy: 'You may cancel within 14 days of receiving your order, for any reason, and send it back within 14 days of telling us. Return postage is paid by you unless the item arrived damaged or wrong. We refund within 14 days of the goods coming back, including the standard delivery you paid. Sealed food cannot be returned once opened.',
};
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
  if (getSetting(k, null) === null) setSetting(k, v);
}

/* ---------- Password hashing (scrypt) ---------- */
const crypto = require('node:crypto');
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex'), b = Buffer.from(test, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- All permission keys (owner always has every one) ---------- */
// Which expenses count as advertising: the "Advertising" category (also "Ads" / "Marketing", used before it existed).
const AD_EXPENSE_SQL = "lower(trim(category)) IN ('advertising','ads','advert','adverts','marketing')";
const ALL_PERMS = ['products', 'orders', 'sales', 'expenses', 'reviews', 'faqs', 'profit', 'users', 'settings', 'delivery', 'chat'];

/* ---------- Seed the owner user (once) ---------- */
if (db.prepare('SELECT COUNT(*) c FROM users').get().c === 0) {
  db.prepare('INSERT INTO users(username,name,pass_hash,role,permissions,is_active) VALUES(?,?,?,?,?,1)')
    .run('owner', 'Store Owner', hashPassword(getSetting('admin_password', 'jeddah2026')), 'owner', JSON.stringify(ALL_PERMS));
}

/* ---------- Seed FAQs (once) ---------- */
const FAQ_SEED = [
  ['How do I place an order?', 'You can add items to your cart and checkout, or tap "Order on WhatsApp" on any product. We confirm every order on WhatsApp before delivery.',
   'كيف أقدّم طلباً؟', 'يمكنك إضافة المنتجات إلى السلة وإتمام الطلب، أو الضغط على "اطلب عبر واتساب" على أي منتج. نؤكد كل طلب عبر واتساب قبل التوصيل.'],
  ['What payment methods do you accept?', 'We accept WAVE, AfriMoney, QMoney, bank transfer, and cash on delivery. You confirm payment details with us on WhatsApp.',
   'ما طرق الدفع المتاحة؟', 'نقبل WAVE و AfriMoney و QMoney والتحويل البنكي والدفع عند الاستلام. تؤكد تفاصيل الدفع معنا عبر واتساب.'],
  ['Do you deliver across The Gambia?', 'Yes. Delivery in Greater Banjul is fast and free over D2,500. We also ship to other regions — delivery fees vary by location.',
   'هل توصلون إلى كل غامبيا؟', 'نعم. التوصيل في بانجول الكبرى سريع ومجاني للطلبات فوق ٢٬٥٠٠ دلاسي. نوصل أيضاً لباقي المناطق برسوم تختلف حسب الموقع.'],
  ['Are your products authentic?', 'Absolutely. We source genuine, quality products and stand behind everything we sell.',
   'هل منتجاتكم أصلية؟', 'بالتأكيد. نوفر منتجات أصلية وعالية الجودة ونضمن كل ما نبيعه.'],
  ['Can I return an item?', "If an item arrives damaged or incorrect, contact us within 48 hours on WhatsApp and we'll make it right.",
   'هل يمكنني إرجاع منتج؟', 'إذا وصل المنتج تالفاً أو خاطئاً، تواصل معنا خلال ٤٨ ساعة عبر واتساب وسنصلح الأمر.'],
];
if (db.prepare('SELECT COUNT(*) c FROM faqs').get().c === 0) {
  const ins = db.prepare('INSERT INTO faqs(q_en,a_en,q_ar,a_ar,sort_order) VALUES(?,?,?,?,?)');
  FAQ_SEED.forEach((f, i) => ins.run(f[0], f[1], f[2], f[3], i));
}

/* ---------- Seed a few approved reviews (once) ---------- */
const REVIEW_SEED = [
  ['Aminata Ceesay', 'Serrekunda', 5, 'The Ajwa dates and oud perfume were excellent quality. Delivery was fast and WhatsApp ordering is so easy!'],
  ['Modou Njie', 'Banjul', 5, 'I bought a thobe and prayer mat for Eid. Beautiful items and great prices. My go-to shop now.'],
  ['Fatou Bah', 'Brikama', 5, 'Paid easily with AfriMoney and chose cash on delivery for my second order. Trustworthy and professional.'],
];
if (db.prepare('SELECT COUNT(*) c FROM reviews').get().c === 0) {
  const ins = db.prepare("INSERT INTO reviews(name,location,rating,text_en,status) VALUES(?,?,?,?,'approved')");
  REVIEW_SEED.forEach(r => ins.run(r[0], r[1], r[2], r[3]));
}

/* ---------- Seed delivery zones (once) — editable in admin Settings ---------- */
const ZONE_SEED = [
  ['Serrekunda', 'سيريكوندا', 100],
  ['Bakau / Fajara', 'باكاو / فجارا', 150],
  ['Kanifing / Bundung', 'كانيفينغ / بوندونغ', 150],
  ['Banjul', 'بانجول', 200],
  ['Sukuta / Farato', 'سوكوتا / فاراتو', 200],
  ['Brusubi / Brufut', 'بروسوبي / بروفوت', 250],
  ['Brikama', 'بريكاما', 300],
  ['Other (Greater Banjul)', 'أخرى (بانجول الكبرى)', 250],
  ['Upcountry / Other regions', 'المناطق الأخرى', 500],
];
if (db.prepare('SELECT COUNT(*) c FROM delivery_zones').get().c === 0) {
  const ins = db.prepare('INSERT INTO delivery_zones(name_en,name_ar,fee,sort_order,is_active) VALUES(?,?,?,?,1)');
  ZONE_SEED.forEach((z, i) => ins.run(z[0], z[1], z[2], i));
}

/* ---------- Seed (only when empty) ---------- */
const CATS = [
  ['herbs','Herbs & Natural','الأعشاب والطبيعية','leaf','linear-gradient(135deg,#10502f,#1c7d4a)'],
  ['islamic','Islamic Products','منتجات إسلامية','book','linear-gradient(135deg,#072617,#10502f)'],
  ['perfumes','Perfumes & Oud','العطور والعود','perfume','linear-gradient(135deg,#9a7b1f,#d4af37)'],
  ['dates','Dates & Foods','التمور والأطعمة','date','linear-gradient(135deg,#7a4a12,#bd9526)'],
  ['men',"Men's Clothing",'ملابس رجالية','shirt','linear-gradient(135deg,#0c3b22,#16653c)'],
  ['women',"Women's Clothing",'ملابس نسائية','dress','linear-gradient(135deg,#5a3b6b,#8a5fa3)'],
  ['electronics','Electronics','الإلكترونيات','device','linear-gradient(135deg,#1d3a5f,#2f6db0)'],
  ['household','Household Items','أدوات منزلية','home','linear-gradient(135deg,#10502f,#3ca06b)'],
  ['hajj','Hajj & Umrah Gifts','هدايا الحج والعمرة','gift','linear-gradient(135deg,#072617,#9a7b1f)'],
  ['packaging','Packaging Materials','مواد التغليف','box','linear-gradient(135deg,#5c4326,#9a7b1f)'],
  ['general','General Goods','بضائع عامة','grid','linear-gradient(135deg,#3a4a40,#6b7a70)'],
];

// [cat, icon, price, stock, feat, name_en, name_ar, desc_en, desc_ar, use_en, use_ar, ben_en[], ben_ar[]]
const PRODS = [
  ['herbs','leaf',350,40,1,'Pure Moringa Powder 250g','مسحوق المورينجا النقي ٢٥٠غ','Nutrient-rich moringa leaf powder, locally sourced and sun-dried.','مسحوق أوراق المورينجا الغني بالعناصر الغذائية، مجفف بالشمس.','Mix 1 teaspoon into water, juice, or porridge daily.','اخلط ملعقة صغيرة في الماء أو العصير يومياً.',['Boosts energy & immunity','Rich in iron, calcium & vitamins','100% natural, no additives'],['يعزز الطاقة والمناعة','غني بالحديد والكالسيوم والفيتامينات','طبيعي ١٠٠٪ بدون إضافات']],
  ['herbs','oil',500,25,1,'Black Seed Oil (Habbatus Sauda) 100ml','زيت الحبة السوداء ١٠٠مل','Cold-pressed black seed oil, prized in prophetic medicine.','زيت حبة البركة المعصور على البارد، من الطب النبوي.','Take 1 teaspoon daily or apply to skin and hair.','تناول ملعقة صغيرة يومياً أو ادهن البشرة والشعر.',['Supports immune system','Good for skin & hair','Traditional remedy'],['يدعم جهاز المناعة','مفيد للبشرة والشعر','علاج تقليدي']],
  ['herbs','leaf',280,0,0,'Dried Hibiscus (Wonjo) 200g','الكركديه المجفف ٢٠٠غ','Premium dried hibiscus flowers for refreshing wonjo juice.','أزهار الكركديه المجففة الفاخرة لعصير منعش.','Boil with water and sugar, chill and serve.','اغلِ مع الماء والسكر، ثم برّد وقدّم.',['Rich in antioxidants','Supports healthy blood pressure','Refreshing & natural'],['غني بمضادات الأكسدة','يدعم ضغط الدم الصحي','منعش وطبيعي']],
  ['herbs','oil',420,18,0,'Pure Honey 500g','عسل نقي ٥٠٠غ','Raw, unfiltered honey from local beekeepers.','عسل خام غير مصفى من النحالين المحليين.','Take a spoonful daily or sweeten drinks naturally.','تناول ملعقة يومياً أو حلِّ المشروبات طبيعياً.',['Natural energy source','Soothes throat & cough','No added sugar'],['مصدر طاقة طبيعي','يهدئ الحلق والسعال','بدون سكر مضاف']],
  ['islamic','book',650,30,1,'The Holy Quran (Hardcover, Uthmani)','المصحف الشريف (غلاف صلب، عثماني)','Beautifully printed mushaf with clear Uthmani script.','مصحف مطبوع بخط عثماني واضح وجميل.','Keep in a clean, respectful place for daily recitation.','احفظه في مكان نظيف للتلاوة اليومية.',['Clear, large print','Durable hardcover','Ideal gift'],['طباعة واضحة وكبيرة','غلاف صلب متين','هدية مثالية']],
  ['islamic','beads',120,60,0,'Tasbih Prayer Beads (99 beads)','مسبحة (٩٩ حبة)','Elegant 99-bead misbaha for dhikr, in assorted colours.','مسبحة أنيقة من ٩٩ حبة للذكر بألوان متنوعة.','Use for counting dhikr after prayers.','تُستخدم لعدّ الأذكار بعد الصلاة.',['Smooth, quality beads','Helps focus in dhikr','Comes in a gift pouch'],['حبات ناعمة وعالية الجودة','تساعد على التركيز في الذكر','تأتي في كيس هدية']],
  ['islamic','home',900,12,1,'Premium Prayer Mat (Padded)','سجادة صلاة فاخرة (مبطنة)','Thick, padded prayer mat with Islamic arch design.','سجادة صلاة سميكة مبطنة بتصميم المحراب الإسلامي.','Roll out on a clean surface for comfortable salah.','افرشها على سطح نظيف لصلاة مريحة.',['Extra cushioning for knees','Non-slip backing','Elegant design'],['بطانة إضافية للركبتين','ظهر مانع للانزلاق','تصميم أنيق']],
  ['islamic','oil',180,45,0,'Bakhoor Incense (Assorted)','بخور (متنوع)','Fragrant bakhoor chips to perfume your home and clothes.','رقائق بخور عطرية لتعطير المنزل والملابس.','Burn a small piece on charcoal in a burner.','احرق قطعة صغيرة على الفحم في المبخرة.',['Long-lasting aroma','Traditional fragrance','Great for gatherings'],['رائحة تدوم طويلاً','عبق تقليدي','مثالي للمناسبات']],
  ['perfumes','perfume',1200,20,1,'Royal Oud Perfume 50ml','عطر العود الملكي ٥٠مل','Long-lasting alcohol-free attar with rich oud notes.','عطر زيتي خالٍ من الكحول يدوم طويلاً بنفحات العود.','Apply to wrists and neck; a little goes a long way.','ضعه على المعصمين والرقبة؛ القليل يكفي.',['Alcohol-free (halal)','Rich, premium scent','Lasts all day'],['خالٍ من الكحول (حلال)','رائحة فاخرة وغنية','يدوم طوال اليوم']],
  ['perfumes','oil',450,35,0,'Musk Al Tahara Roll-on 10ml','مسك الطهارة رول ١٠مل','Clean, pure white musk roll-on, gentle on skin.','مسك أبيض نقي لطيف على البشرة.','Roll lightly onto pulse points.','مرره بخفة على مواضع النبض.',['Subtle, clean fragrance','Skin-friendly','Pocket size'],['رائحة نظيفة وخفيفة','لطيف على البشرة','حجم صغير للجيب']],
  ['perfumes','perfume',800,0,0,'Arabian Body Spray Gift Set','طقم بخاخ معطر عربي','Set of 3 long-lasting Arabian-inspired body sprays.','مجموعة من ٣ بخاخات معطرة عربية تدوم طويلاً.','Spray onto clothes and body after dressing.','رشها على الملابس والجسم بعد ارتداء الثياب.',['Great value gift set','Three signature scents','Elegant packaging'],['طقم هدية بقيمة ممتازة','ثلاث روائح مميزة','تغليف أنيق']],
  ['dates','date',600,50,1,'Premium Ajwa Dates 500g','تمر العجوة الفاخر ٥٠٠غ','Soft, sweet Ajwa dates — a Sunnah favourite.','تمر العجوة الطري والحلو — من السنة.','Enjoy daily, especially to break your fast.','تناوله يومياً، خاصة عند الإفطار.',['Naturally sweet & nutritious','Loved in Sunnah','Perfect for Ramadan'],['حلو ومغذٍ طبيعياً','محبوب في السنة','مثالي لرمضان']],
  ['dates','date',400,40,0,'Medjool Dates 1kg','تمر المجدول ١كغ','Large, juicy Medjool dates packed with energy.','تمر مجدول كبير وعصيري مليء بالطاقة.','A wholesome snack any time of day.','وجبة خفيفة صحية في أي وقت.',['Big and soft','High in fibre & energy','Family pack'],['كبير وطري','غني بالألياف والطاقة','عبوة عائلية']],
  ['dates','box',750,22,0,'Mixed Dates & Nuts Gift Box','علبة هدايا تمر ومكسرات','Assorted premium dates with almonds — ideal for gifting.','تشكيلة تمور فاخرة مع اللوز — مثالية للإهداء.','Present at gatherings or gift to loved ones.','قدمها في المناسبات أو أهدها لأحبابك.',['Elegant gift box','Variety of flavours','Ready to gift'],['علبة هدية أنيقة','تشكيلة نكهات','جاهزة للإهداء']],
  ['men','shirt',850,28,1,'Premium Cotton Thobe (Jubba)','ثوب قطني فاخر (جبة)','Classic men\'s thobe in breathable cotton, multiple sizes.','ثوب رجالي كلاسيكي من القطن المسامي، بمقاسات متعددة.','Wear for prayers, Jumu\'ah and special occasions.','يُلبس للصلاة والجمعة والمناسبات.',['Breathable cotton','Smart, modest fit','Available in many sizes'],['قطن مسامي','قصة محتشمة وأنيقة','متوفر بمقاسات عديدة']],
  ['men','shirt',300,55,0,'Cotton Kufi Prayer Cap','طاقية قطنية مطرزة','Comfortable embroidered kufi cap for daily wear.','طاقية مريحة مطرزة للاستخدام اليومي.','Wear during prayer and everyday.','تُلبس أثناء الصلاة وكل يوم.',['Soft & breathable','Elegant embroidery','One size fits most'],['ناعمة ومريحة','تطريز أنيق','مقاس واحد يناسب الجميع']],
  ['men','perfume',550,30,0,'Men\'s Ghutra & Agal Set','طقم غترة وعقال رجالي','Premium white ghutra headscarf with black agal.','غترة بيضاء فاخرة مع عقال أسود.','Wear for formal and religious occasions.','تُلبس في المناسبات الرسمية والدينية.',['Crisp premium fabric','Complete set','Classic style'],['قماش فاخر','طقم كامل','أناقة كلاسيكية']],
  ['women','dress',1100,24,1,'Elegant Abaya (Embroidered)','عباءة أنيقة (مطرزة)','Flowing black abaya with subtle gold embroidery.','عباءة سوداء انسيابية بتطريز ذهبي راقٍ.','Wear over clothing for modest, elegant style.','تُلبس فوق الملابس لإطلالة محتشمة وأنيقة.',['Premium flowing fabric','Tasteful gold detail','Comfortable & modest'],['قماش انسيابي فاخر','تفاصيل ذهبية راقية','مريحة ومحتشمة']],
  ['women','dress',350,48,0,'Soft Jersey Hijab (Set of 3)','حجاب جيرسيه ناعم (٣ قطع)','Breathable jersey hijabs in neutral everyday tones.','حجابات جيرسيه مسامية بألوان يومية هادئة.','Style for daily wear and occasions.','للاستخدام اليومي والمناسبات.',['Stretchy & non-slip','Three colours included','All-day comfort'],['مطاطي وغير منزلق','ثلاثة ألوان','راحة طوال اليوم']],
  ['women','dress',650,20,0,'Two-Piece Prayer Khimar','خمار صلاة قطعتين','Comfortable one-piece prayer garment for women.','ثوب صلاة مريح للنساء.','Slip on quickly for salah at home or travel.','ارتديه بسرعة للصلاة في البيت أو السفر.',['Quick & easy to wear','Full coverage','Soft fabric'],['سهل وسريع الارتداء','تغطية كاملة','قماش ناعم']],
  ['electronics','device',2800,15,1,'Digital Azan Clock','ساعة أذان رقمية','Auto prayer-time clock with Azan for The Gambia.','ساعة مواقيت الصلاة مع الأذان لغامبيا.','Set your city; it calls the Azan automatically.','اضبط مدينتك؛ تؤذن تلقائياً.',['Automatic prayer alerts','Clear Azan audio','Wall or desk mount'],['تنبيهات صلاة تلقائية','صوت أذان واضح','تعليق على الحائط أو المكتب']],
  ['electronics','device',1500,18,0,'Bluetooth Speaker (Portable)','مكبر صوت بلوتوث (محمول)','Powerful portable speaker with deep bass.','مكبر صوت محمول قوي بصوت جهير عميق.','Pair via Bluetooth and play for hours.','اقرنه عبر البلوتوث واستمع لساعات.',['Long battery life','Rich sound','Compact & portable'],['بطارية تدوم طويلاً','صوت غني','صغير ومحمول']],
  ['electronics','device',450,0,0,'Fast USB-C Charger + Cable','شاحن USB-C سريع + كابل','20W fast charger with durable braided cable.','شاحن سريع ٢٠ واط مع كابل مجدول متين.','Plug in for rapid, safe charging.','وصّله لشحن سريع وآمن.',['20W fast charging','Durable braided cable','Universal USB-C'],['شحن سريع ٢٠ واط','كابل مجدول متين','USB-C عالمي']],
  ['household','home',1800,16,1,'Stainless Steel Cookware Set','طقم أواني طهي ستانلس','5-piece non-stick stainless cookware for the family kitchen.','طقم من ٥ قطع غير لاصق لمطبخ العائلة.','Use for daily cooking; easy to clean.','للطهي اليومي؛ سهل التنظيف.',['Durable stainless steel','Non-stick coating','Family size set'],['ستانلس متين','طلاء غير لاصق','حجم عائلي']],
  ['household','home',650,30,0,'Insulated Water Flask 1.5L','ترمس ماء معزول ١.٥ل','Keeps water cold or hot for hours — great for travel.','يحافظ على الماء بارداً أو ساخناً لساعات.','Fill and seal; ideal for journeys and the mosque.','املأه وأحكم إغلاقه؛ مثالي للسفر والمسجد.',['Keeps temperature for hours','Leak-proof seal','Large capacity'],['يحافظ على الحرارة لساعات','إغلاق مانع للتسرب','سعة كبيرة']],
  ['household','box',280,40,0,'Microfibre Cleaning Set','طقم تنظيف ميكروفايبر','Pack of 6 absorbent microfibre cloths for home cleaning.','عبوة من ٦ قطع ماصة لتنظيف المنزل.','Use dry or damp on any surface.','استخدمها جافة أو مبللة على أي سطح.',['Highly absorbent','Lint-free shine','Reusable & washable'],['ماص للغاية','لمعان بلا وبر','قابل لإعادة الاستخدام']],
  ['hajj','gift',2200,14,1,'Complete Hajj & Umrah Kit','طقم الحج والعمرة الكامل','Ihram, belt, travel mat, mini Quran & toiletries in one bag.','إحرام، حزام، سجادة سفر، مصحف صغير ومستلزمات في حقيبة.','Everything a pilgrim needs for the journey.','كل ما يحتاجه الحاج للرحلة.',['All essentials in one bag','Lightweight for travel','Thoughtful pilgrim gift'],['كل الأساسيات في حقيبة','خفيف للسفر','هدية مثالية للحاج']],
  ['hajj','perfume',950,20,0,'Zamzam-Style Gift Hamper','سلة هدايا فاخرة','Elegant hamper with dates, attar, tasbih and a card.','سلة أنيقة بها تمر وعطر ومسبحة وبطاقة.','Present to returning pilgrims or loved ones.','قدمها للحجاج العائدين أو للأحباب.',['Ready-to-give hamper','Premium contents','Personalised card'],['سلة جاهزة للإهداء','محتويات فاخرة','بطاقة شخصية']],
  ['packaging','box',150,200,0,'Kraft Gift Boxes (Pack of 10)','علب كرافت للهدايا (١٠ قطع)','Sturdy brown kraft boxes for gifts and small business.','علب كرافت بنية متينة للهدايا والأعمال الصغيرة.','Assemble and fill for products or gifts.','ركّبها واملأها بالمنتجات أو الهدايا.',['Eco-friendly kraft','Bulk pack value','Perfect for resellers'],['كرافت صديق للبيئة','عبوة بالجملة','مثالية للتجار']],
  ['packaging','box',200,150,0,'Clear Gift Bags & Ribbon Set','أكياس هدايا شفافة وشريط','50 clear bags with gold ribbon for packaging treats.','٥٠ كيساً شفافاً مع شريط ذهبي للتغليف.','Fill, tie with ribbon and gift.','املأها واربطها بالشريط وأهدها.',['Clear, food-safe bags','Includes gold ribbon','Great for small business'],['أكياس شفافة آمنة للطعام','يشمل شريطاً ذهبياً','رائع للأعمال الصغيرة']],
  ['general','grid',900,26,1,'Solar LED Lantern','فانوس LED يعمل بالطاقة الشمسية','Rechargeable solar lantern — reliable light during outages.','فانوس شمسي قابل للشحن — إضاءة موثوقة عند انقطاع الكهرباء.','Charge in sun or by USB; use anywhere.','اشحنه بالشمس أو USB؛ استخدمه في أي مكان.',['Solar + USB charging','Bright, long runtime','Ideal for power cuts'],['شحن شمسي و USB','إضاءة ساطعة تدوم','مثالي لانقطاع الكهرباء']],
  ['general','grid',350,60,0,'School Stationery Bundle','حزمة قرطاسية مدرسية','Notebooks, pens and essentials for students.','دفاتر وأقلام ومستلزمات للطلاب.','Ready for the school term.','جاهزة للفصل الدراسي.',['Great back-to-school value','Quality notebooks & pens','Everything in one pack'],['قيمة ممتازة للعودة للمدرسة','دفاتر وأقلام جيدة','كل شيء في حزمة']],
];

function seedIfEmpty() {
  const catCount = db.prepare('SELECT COUNT(*) c FROM categories').get().c;
  if (catCount === 0) {
    const ins = db.prepare('INSERT INTO categories(slug,name_en,name_ar,icon,grad,sort_order) VALUES(?,?,?,?,?,?)');
    CATS.forEach((c, i) => ins.run(c[0], c[1], c[2], c[3], c[4], i));
  }
  const prodCount = db.prepare('SELECT COUNT(*) c FROM products').get().c;
  if (prodCount === 0) {
    const ins = db.prepare(`INSERT INTO products
      (category_slug,icon,price,cost,stock,is_featured,name_en,name_ar,desc_en,desc_ar,use_en,use_ar,benefits_en,benefits_ar)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    // demo cost ≈ 60% of price so the profit feature shows real numbers; edit per product in admin.
    PRODS.forEach(p => ins.run(p[0],p[1],p[2],Math.round(p[2]*0.6),p[3],p[4],p[5],p[6],p[7],p[8],p[9],p[10],JSON.stringify(p[11]),JSON.stringify(p[12])));
    // a few demo flash deals (~20% off) so the storefront section has content; edit per product in admin.
    db.exec('UPDATE products SET discount_price = ROUND(price*0.8) WHERE id IN (1, 9, 12)');
  }
}
seedIfEmpty();

/* ---------- Helpers ---------- */
// Bulk settings of a product, or null when it counts stock per size / per piece as usual.
function bulkOf(productId) {
  const r = db.prepare('SELECT bulk_mode,bulk_unit,bulk_g,bulk_min_g,bulk_cost FROM products WHERE id=?').get(Number(productId));
  if (!r || !Number(r.bulk_mode)) return null;
  return { unit: r.bulk_unit === 'l' ? 'l' : 'kg', g: Math.max(0, Number(r.bulk_g) || 0),
           minG: Math.max(0, Number(r.bulk_min_g) || 0), cost: Number(r.bulk_cost) || 0 };
}
// A size that sells from its product's bulk stock: { pid, packG, bulk } — else null.
function bulkSize(variantId) {
  if (!variantId) return null;
  const v = db.prepare('SELECT product_id, pack_g FROM product_variants WHERE id=?').get(Number(variantId));
  if (!v || !(Number(v.pack_g) > 0)) return null;
  const b = bulkOf(v.product_id);
  return b ? { pid: v.product_id, packG: Number(v.pack_g), bulk: b } : null;
}
// Shop stock (not UK) of a product or one of its sizes, in pieces/packs.
function stockOf(productId, variantId) {
  if (variantId) {
    const bs = bulkSize(variantId);
    if (bs) return Math.floor(bs.bulk.g / bs.packG);
    const v = db.prepare('SELECT stock FROM product_variants WHERE id=?').get(Number(variantId));
    return Math.max(0, Number(v && v.stock) || 0);
  }
  const p = db.prepare('SELECT stock FROM products WHERE id=?').get(Number(productId));
  return Math.max(0, Number(p && p.stock) || 0);
}
/* The one place stock moves for a sale, a cancel, a return or an order edit: qty > 0 puts
   pieces back, qty < 0 takes them. A bulk size moves its product's weight (qty × pack weight);
   UK stock is always counted per size/product. */
function moveStock(productId, variantId, qty, uk) {
  qty = Number(qty) || 0;
  if (!qty) return;
  if (uk) {
    if (variantId) db.prepare('UPDATE product_variants SET uk_stock = MAX(0, uk_stock + ?) WHERE id=?').run(qty, Number(variantId));
    else db.prepare('UPDATE products SET uk_stock = MAX(0, uk_stock + ?) WHERE id=?').run(qty, Number(productId));
    return;
  }
  if (variantId) {
    const bs = bulkSize(variantId);
    if (bs) { db.prepare('UPDATE products SET bulk_g = MAX(0, bulk_g + ?) WHERE id=?').run(Math.round(qty * bs.packG), bs.pid); return; }
    db.prepare('UPDATE product_variants SET stock = MAX(0, stock + ?) WHERE id=?').run(qty, Number(variantId));
  } else db.prepare('UPDATE products SET stock = MAX(0, stock + ?) WHERE id=?').run(qty, Number(productId));
}
// A change to a bulk product's weight itself (a delivery, a recount), logged in grams.
function moveBulk(productId, grams, reason, ref, byUser) {
  const b = bulkOf(productId);
  if (!b) return null;
  const next = Math.max(0, b.g + Math.round(Number(grams) || 0));
  db.prepare('UPDATE products SET bulk_g=?, updated_at=datetime(\'now\') WHERE id=?').run(next, Number(productId));
  const name = (db.prepare('SELECT name_en FROM products WHERE id=?').get(Number(productId)) || {}).name_en || '';
  if (next !== b.g)
    db.prepare('INSERT INTO stock_moves(product_id,product_name,qty_change,stock_after,reason,ref,by_user,grams,grams_after) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(Number(productId), name, 0, 0, String(reason || 'adjustment').slice(0, 30), String(ref || '').slice(0, 160), byUser || '', next - b.g, next);
  return next;
}
const nowUtc = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
// The live sale price of a product or size row, or null: below the normal price and not past its end.
function saleOf(dp, price, until) {
  dp = Number(dp) || 0;
  if (!(dp > 0 && dp < Number(price))) return null;
  if (until && String(until) <= nowUtc()) return null;
  return dp;
}
function rowToProduct(r, includeCost) {
  const gallery = safeArr(r.images);
  const dp = Number(r.discount_price) || 0;
  const p = {
    id: r.id, cat: r.category_slug, icon: r.icon, image: r.image || null,
    images: gallery,
    price: r.price, stock: r.stock, feat: !!r.is_featured, active: !!r.is_active,
    isNew: !!r.is_new,                       // "New Arrival" badge (public)
    status: r.status || 'active',
    brand: r.brand || '',
    sale: saleOf(dp, r.price, r.promo_until),   // active discount price ("flash deal")
    weight: r.weight || '', dims: r.dimensions || '', video: r.video_url || '',
    /* The UK side of the same product. `ukActive` false means it never reaches a UK shopper —
       which is how honey and anything else that cannot lawfully be sent is kept out. */
    ukActive: !!r.uk_active,
    ukPrice: Number(r.gbp_price) || 0,
    ukSale: (Number(r.gbp_sale) > 0 && Number(r.gbp_sale) < Number(r.gbp_price)) ? Number(r.gbp_sale) : null,
    ukStock: Number(r.uk_stock) || 0,
    weightG: Number(r.weight_g) || 0,
    en: { name: r.name_en, desc: r.desc_en, use: r.use_en, benefits: safeArr(r.benefits_en), ingredients: r.ingredients_en || '', warnings: r.warnings_en || '' },
    ar: { name: r.name_ar, desc: r.desc_ar, use: r.use_ar, benefits: safeArr(r.benefits_ar), ingredients: r.ingredients_ar || '', warnings: r.warnings_ar || '' },
  };
  /* Sizes. A product with no variant rows is left exactly as it was — same price, same stock,
     same behaviour — so nothing that already exists in the shop changes. When a product DOES
     have sizes, the product-level price and stock become a summary of its sizes, because that
     is what the card, the search and the "sold out" check all need to read. */
  const vrows = variantRows(r.id, includeCost);
  if (vrows.length) {
    p.variants = vrows;
    const live = vrows.filter(v => v.active);
    if (live.length) {
      p.hasSizes = true;
      const eff = live.map(v => v.sale || v.price);
      p.priceFrom = Math.min(...eff);
      p.priceTo = Math.max(...eff);
      const cheapest = live[eff.indexOf(p.priceFrom)];
      p.price = cheapest.price;                 // list price of the cheapest size
      p.sale = cheapest.sale;                   // its flash-deal price, if it has one
      p.stock = live.reduce((s, v) => s + v.stock, 0);
      // A bulk product's sizes all draw on one weight, so adding their packs up would count the
      // same goods several times; its stock is the packs of its smallest size instead.
      const bk = bulkOf(r.id);
      if (bk) { const packs = live.filter(v => v.packG > 0).map(v => v.stock); p.stock = packs.length ? Math.max(...packs) : 0; }
      // The same summary again in pounds, from the sizes that actually have a UK price.
      const ukLive = live.filter(v => v.ukPrice > 0);
      if (ukLive.length) {
        const ukEff = ukLive.map(v => v.ukSale || v.ukPrice);
        p.ukPriceFrom = Math.min(...ukEff);
        p.ukPriceTo = Math.max(...ukEff);
        const ukCheapest = ukLive[ukEff.indexOf(p.ukPriceFrom)];
        p.ukPrice = ukCheapest.ukPrice;
        p.ukSale = ukCheapest.ukSale;
      } else { p.ukPrice = 0; p.ukSale = null; }
      p.ukStock = live.reduce((s, v) => s + v.ukStock, 0);
    }
  }
  if (includeCost) {   // the bulk weight is for staff only — customers just see in / out of stock
    const bk = bulkOf(r.id);
    p.bulk = bk ? { on: true, unit: bk.unit, g: bk.g, minG: bk.minG, cost: bk.cost } : { on: false, unit: r.bulk_unit === 'l' ? 'l' : 'kg', g: Number(r.bulk_g) || 0, minG: Number(r.bulk_min_g) || 0, cost: Number(r.bulk_cost) || 0 };
  }
  if (includeCost) {   // admin-only inventory + costing fields
    p.cost = r.cost || 0;
    p.sku = r.sku || '';
    p.barcode = r.barcode || '';
    p.wholesale = r.wholesale_price || 0;
    p.minStock = r.min_stock || 0;
    p.batchNo = r.batch_no || '';
    p.expiry = r.expiry_date || '';
    p.supplierId = r.supplier_id || null;
    p.bestsellerManual = !!r.is_bestseller;
  }
  return p;
}
function safeArr(s){ try { const a = JSON.parse(s||'[]'); return Array.isArray(a)?a:[]; } catch { return []; } }

/* ---------- Product sizes (variants) ---------- */
// Shapes one size row for the API. `includeAll` (admin) also returns switched-off sizes and cost.
function variantRows(productId, includeAll) {
  const rows = db.prepare(
    'SELECT * FROM product_variants WHERE product_id=?' + (includeAll ? '' : ' AND is_active=1') +
    ' ORDER BY sort_order ASC, id ASC').all(productId);
  const bulk = bulkOf(productId);
  return rows.map(v => {
    const dp = Number(v.discount_price) || 0;
    const packG = Number(v.pack_g) || 0;
    const out = {
      id: v.id, productId: v.product_id,
      label_en: v.label_en || '', label_ar: v.label_ar || '',
      price: Number(v.price) || 0,
      sale: saleOf(dp, v.price, v.promo_until),
      stock: (bulk && packG > 0) ? Math.floor(bulk.g / packG) : (Number(v.stock) || 0),
      packG,
      active: !!v.is_active,
      sort: v.sort_order || 0,
      ukPrice: Number(v.gbp_price) || 0,
      ukSale: (Number(v.gbp_sale) > 0 && Number(v.gbp_sale) < Number(v.gbp_price)) ? Number(v.gbp_sale) : null,
      ukStock: Number(v.uk_stock) || 0,
    };
    if (includeAll) { out.cost = Number(v.cost) || 0; out.sku = v.sku || ''; out.barcode = v.barcode || '';
                      out.discount_price = dp; out.promoUntil = v.promo_until || ''; out.minStock = Number(v.min_stock) || 0; }
    return out;
  });
}
// The authoritative lookup used whenever money or stock is involved: always read from the
// database, never trust a price or a label sent by a browser.
function variantById(id) {
  const v = db.prepare('SELECT * FROM product_variants WHERE id=?').get(Number(id));
  if (!v) return null;
  const dp = Number(v.discount_price) || 0;
  return { id: v.id, productId: v.product_id, label_en: v.label_en || '', label_ar: v.label_ar || '',
           price: Number(v.price) || 0, sale: saleOf(dp, v.price, v.promo_until),
           cost: Number(v.cost) || 0, stock: stockOf(v.product_id, v.id), packG: Number(v.pack_g) || 0, minStock: Number(v.min_stock) || 0,
           ukPrice: Number(v.gbp_price) || 0,
           ukSale: (Number(v.gbp_sale) > 0 && Number(v.gbp_sale) < Number(v.gbp_price)) ? Number(v.gbp_sale) : null,
           ukStock: Number(v.uk_stock) || 0,
           sku: v.sku || '', barcode: v.barcode || '', active: !!v.is_active };
}
function variantByCode(code) {
  const c = String(code || '').trim();
  if (!c) return null;
  const v = db.prepare('SELECT id FROM product_variants WHERE is_active=1 AND (barcode=? OR sku=?) LIMIT 1').get(c, c);
  return v ? variantById(v.id) : null;
}

// Units sold per product across all non-cancelled orders (online + on-site shop sales).
function soldCounts() {
  const counts = {};
  for (const o of db.prepare("SELECT items_json FROM orders WHERE status NOT IN ('cancelled','returned','refunded')").all()) {
    try { JSON.parse(o.items_json).forEach(i => { counts[i.id] = (counts[i.id] || 0) + (i.qty || 0); }); } catch {}
  }
  return counts;
}
// Best sellers = products with the most units sold.
function bestSellerIds(limit = 8) {
  return Object.entries(soldCounts()).filter(([, q]) => q > 0)
    .sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => Number(id));
}

// How many registered customers have each product on their wishlist.
function wishCounts() {
  const map = {};
  db.prepare('SELECT product_id pid, COUNT(*) c FROM customer_wishlist GROUP BY product_id').all().forEach(r => map[r.pid] = r.c);
  return map;
}

// Real star ratings per product, from approved customer reviews.
function productRatings() {
  const map = {};
  for (const row of db.prepare("SELECT product_id pid, COUNT(*) c, AVG(rating) a FROM reviews WHERE status='approved' AND product_id IS NOT NULL GROUP BY product_id").all()) {
    map[row.pid] = { avg: Math.round(row.a * 10) / 10, count: row.c };
  }
  return map;
}

/* ---------- Activity log (who did what, when) ---------- */
function logAct(user, action, detail) {
  db.prepare('INSERT INTO activity_logs(user,action,detail) VALUES(?,?,?)')
    .run(String(user || ''), String(action), String(detail || '').slice(0, 240));
  // keep the log bounded so it never bloats the database
  db.prepare("DELETE FROM activity_logs WHERE id <= (SELECT MAX(id) FROM activity_logs) - 5000").run();
}

/* ---------- Stock ledger: record every stock change with the resulting level ---------- */
const r2 = x => Math.round((Number(x) || 0) * 100) / 100;

/* ===== Investor profit engine =====
   When investor-funded products sell, the sold quantity is allocated to open investments
   (oldest first) and profit is split on PROFIT ONLY, at the actual selling price of the order. */
/* ---------- Erasing a customer, on their own request ----------
   Both app stores require a customer to be able to delete their account and their personal
   details, from inside the app and from a web page that works without it.

   What that must NOT do is tear a hole in the accounts. An order is a financial record: the
   shop's takings, the stock that left the shelf and an investor's share of the profit are all
   anchored to it, and some of those people are owed money on the strength of it. So this
   erases the PERSON and keeps the TRANSACTION: every field that identifies a human being is
   emptied, while order numbers, dates, items and totals stay exactly as they were. Nothing in
   any report, any investor's statement or any payout changes by a single dalasi.

   Returns a plain tally of what was done, which the customer is shown. */
function deleteCustomerData(customerId) {
  const c = db.prepare('SELECT * FROM customers WHERE id=?').get(customerId);
  if (!c) return null;
  const phone = String(c.phone || '').replace(/[^0-9]/g, '');
  const tally = { orders: 0, chats: 0, messages: 0 };

  // node:sqlite has no transaction() helper, so the statements are wrapped by hand.
  db.exec('BEGIN');
  try {
    // Orders: scrub the person, keep the money. Matched by account id and by the phone the
    // order was placed with, so guest orders made before they had an account go too.
    const orders = db.prepare(
      `SELECT id FROM orders WHERE customer_id=? OR replace(replace(customer_phone,'+',''),' ','')=?`
    ).all(c.id, phone);
    tally.orders = orders.length;
    const scrub = db.prepare(`UPDATE orders SET customer_name='Deleted customer', customer_phone='',
      customer_email='', delivery_address='', delivery_area='', postcode='', notes='',
      delivery_plus_code='', delivery_lat=NULL, delivery_lng=NULL,
      payment_proof='', customer_id=NULL WHERE id=?`);
    for (const o of orders) scrub.run(o.id);

    // Support conversations are correspondence, not records — they go completely.
    const convs = db.prepare(
      `SELECT id FROM conversations WHERE customer_id=? OR replace(replace(customer_phone,'+',''),' ','')=?`
    ).all(c.id, phone);
    tally.chats = convs.length;
    for (const cv of convs) {
      tally.messages += db.prepare('SELECT COUNT(*) n FROM chat_messages WHERE conversation_id=?').get(cv.id).n;
      db.prepare('DELETE FROM chat_messages WHERE conversation_id=?').run(cv.id);
      db.prepare('DELETE FROM conversations WHERE id=?').run(cv.id);
    }

    // Anyone they referred keeps their own account; it simply no longer points at a person.
    db.prepare('UPDATE customers SET referred_by=NULL WHERE referred_by=?').run(c.id);
    if (c.email) db.prepare('DELETE FROM newsletter WHERE lower(email)=lower(?)').run(c.email);
    db.prepare('DELETE FROM customer_wishlist WHERE customer_id=?').run(c.id);
    db.prepare('DELETE FROM customer_sessions WHERE customer_id=?').run(c.id);
    db.prepare('DELETE FROM customers WHERE id=?').run(c.id);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  return tally;
}

/* A sale of a size that sells from a bulk weight. All stakes in the product share the one bag:
   the sale goes first to the stakes in the size that was sold, then — when those are used up —
   to the other stakes in the same product, by weight, so the bag is always fully shared between
   its investors. Each stake keeps counting in its OWN unit (packs of its size, or kg/litres for a
   stake in the whole product), which is what the investor sees: a 1 kg sale that lands in a stake
   of 100g packs shows there as 10 packs. The money is always that sale's real price and cost. */
function recordBulkInvestorLine(orderId, orderNumber, it, vid, bs) {
  let leftG = (Number(it.qty) || 0) * bs.packG;
  if (leftG <= 0) return;
  const packPrice = Number(it.price) || 0;            // what one pack of the size sold was charged
  const stakes = db.prepare(`SELECT i.*, v.pack_g vpack FROM investments i LEFT JOIN product_variants v ON v.id=i.variant_id
      WHERE i.product_id=? AND i.status IN ('active','completed')
      ORDER BY CASE WHEN i.variant_id = ? THEN 0 ELSE 1 END, i.id`).all(it.id, vid);
  for (const inv of stakes) {
    if (leftG <= 0.0001) break;
    const unitG = inv.variant_id ? (Number(inv.vpack) || 0) : 1000;
    if (!(unitG > 0)) continue;                         // a size without a weight can't share by weight
    const soldG = Number(db.prepare('SELECT COALESCE(SUM(CASE WHEN grams<>0 THEN grams ELSE qty*? END),0) g FROM investor_sales WHERE investment_id=?')
      .get(unitG, inv.id).g) || 0;
    const capG = inv.qty_funded * unitG - soldG;
    if (capG <= 0.0001) continue;
    const takeG = Math.min(capG, leftG); leftG -= takeG;
    const q = Math.round(takeG / unitG * 10000) / 10000;
    const revenue = r2(packPrice * takeG / bs.packG);
    const cost = r2(inv.cost_per_unit * q);
    const gross = r2(revenue - cost);
    const ip = r2(gross * inv.investor_pct / 100);
    db.prepare(`INSERT INTO investor_sales(investment_id,investor_id,order_id,order_number,product_id,variant_id,qty,unit_price,revenue,cost,gross_profit,investor_profit,business_profit,grams)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(inv.id, inv.investor_id, orderId, orderNumber || '', it.id, vid, q, q ? r2(revenue / q) : 0, revenue, cost, gross, ip, r2(gross - ip), takeG);
    if (soldG + takeG >= inv.qty_funded * unitG - 0.0001 && inv.status === 'active')
      db.prepare("UPDATE investments SET status='completed' WHERE id=?").run(inv.id);
  }
}
function recordInvestorSalesForOrder(orderId, orderNumber, items, byRef = '') {
  for (const it of items) {
    let left = Number(it.qty) || 0;
    if (left <= 0) continue;
    const bs = it.variantId ? bulkSize(it.variantId) : null;
    if (bs && !it.uk) { recordBulkInvestorLine(orderId, orderNumber, it, Number(it.variantId), bs); continue; }
    /* Which investments may absorb this line.
       - A line with a size can be funded by an investment in THAT size, or by an older
         product-level investment (variant_id IS NULL) so existing stakes keep earning.
         Size-specific stakes are consumed first, then FIFO by id within each group.
       - A line with no size can only be funded by a product-level investment; a stake in
         "Ajwa 1000g" must not quietly absorb the sale of something else. */
    const vid = Number(it.variantId) || 0;
    const open = vid
      ? db.prepare(`SELECT i.*, COALESCE((SELECT SUM(qty) FROM investor_sales s WHERE s.investment_id=i.id),0) sold
          FROM investments i WHERE i.product_id=? AND i.status IN ('active','completed')
          AND (i.variant_id = ? OR i.variant_id IS NULL)
          ORDER BY CASE WHEN i.variant_id = ? THEN 0 ELSE 1 END, i.id`).all(it.id, vid, vid)
      : db.prepare(`SELECT i.*, COALESCE((SELECT SUM(qty) FROM investor_sales s WHERE s.investment_id=i.id),0) sold
          FROM investments i WHERE i.product_id=? AND i.status IN ('active','completed')
          AND i.variant_id IS NULL ORDER BY i.id`).all(it.id);
    for (const inv of open) {
      if (left <= 0) break;
      const capacity = inv.qty_funded - inv.sold;
      if (capacity <= 0) continue;
      const q = Math.min(capacity, left); left -= q;
      const unit = Number(it.price) || 0;              // actual charged price (flash deals included)
      const revenue = r2(unit * q);
      const cost = r2(inv.cost_per_unit * q);
      const gross = r2(revenue - cost);
      const ip = r2(gross * inv.investor_pct / 100);
      db.prepare(`INSERT INTO investor_sales(investment_id,investor_id,order_id,order_number,product_id,variant_id,qty,unit_price,revenue,cost,gross_profit,investor_profit,business_profit)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(inv.id, inv.investor_id, orderId, orderNumber || '', it.id, vid || null, q, unit, revenue, cost, gross, ip, r2(gross - ip));
      if (inv.sold + q >= inv.qty_funded && inv.status === 'active')
        db.prepare("UPDATE investments SET status='completed' WHERE id=?").run(inv.id);
    }
  }
}
/* Order cancelled / returned / refunded, or its items edited → take back the profit it still
   holds. It reverses what is left standing (each stake, at each price), so calling it twice
   reverses nothing the second time, and an order that was edited and later cancelled is
   reversed exactly once in total. */
function reverseInvestorSalesForOrder(orderId) {
  const rows = db.prepare(`SELECT investment_id, investor_id, order_number, product_id, variant_id, unit_price,
      SUM(qty) qty, SUM(revenue) revenue, SUM(cost) cost, SUM(gross_profit) gross_profit,
      SUM(investor_profit) investor_profit, SUM(business_profit) business_profit, SUM(grams) grams
    FROM investor_sales WHERE order_id=?
    GROUP BY investment_id, investor_id, product_id, COALESCE(variant_id,0), unit_price
    HAVING SUM(qty) > 0`).all(orderId);
  for (const s of rows) {
    db.prepare(`INSERT INTO investor_sales(investment_id,investor_id,order_id,order_number,product_id,variant_id,qty,unit_price,revenue,cost,gross_profit,investor_profit,business_profit,grams)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(s.investment_id, s.investor_id, orderId, s.order_number, s.product_id, s.variant_id || null, -s.qty, s.unit_price,
           -r2(s.revenue), -r2(s.cost), -r2(s.gross_profit), -r2(s.investor_profit), -r2(s.business_profit), -(Number(s.grams) || 0));
    db.prepare("UPDATE investments SET status='active' WHERE id=? AND status='completed'").run(s.investment_id);
  }
}

// `variantId` is optional and defaults to the old behaviour (a movement of the product itself).
// When given, the ledger records that size's remaining stock rather than the product's.
function logMove(productId, qtyChange, reason, ref, byUser, variantId) {
  const p = db.prepare('SELECT stock, name_en FROM products WHERE id=?').get(productId);
  if (!p) return;
  let after = p.stock, label = '';
  let grams = 0, gramsAfter = null;
  if (variantId) {
    const v = db.prepare('SELECT stock, label_en FROM product_variants WHERE id=?').get(Number(variantId));
    if (v) { after = v.stock; label = v.label_en || ''; }
    const bs = bulkSize(variantId);
    if (bs) { after = Math.floor(bs.bulk.g / bs.packG); grams = Math.round(Number(qtyChange) * bs.packG); gramsAfter = bs.bulk.g; }
  }
  db.prepare('INSERT INTO stock_moves(product_id,product_name,qty_change,stock_after,reason,ref,by_user,variant_id,variant_label,grams,grams_after) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(productId, p.name_en, qtyChange, after, String(reason), String(ref || ''), String(byUser || ''),
         variantId ? Number(variantId) : null, label, grams, gramsAfter);
}
function newReferralCode() {
  for (let i = 0; i < 20; i++) {
    const code = 'JT' + crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
    if (!db.prepare('SELECT id FROM customers WHERE referral_code=?').get(code)) return code;
  }
  return 'JT' + Date.now().toString(36).toUpperCase();
}
function nextPoNumber() {
  const n = (db.prepare('SELECT COUNT(*) c FROM purchase_orders').get().c + 1).toString().padStart(4, '0');
  return `PO-2026-${n}`;
}

const queries = {
  activeProducts: () => { const best = new Set(bestSellerIds(8)); const rt = productRatings(); const sold = soldCounts(); const wish = wishCounts(); return db.prepare("SELECT * FROM products WHERE is_active=1 AND status NOT IN ('archived','draft') ORDER BY is_featured DESC, id ASC").all().map(r => { const p = rowToProduct(r); p.bestseller = !!r.is_bestseller || best.has(r.id); p.rating = rt[r.id] || null; p.sold = sold[r.id] || 0; p.wishers = wish[r.id] || 0; return p; }); },
  allProducts:    () => { const best = new Set(bestSellerIds(8)); const wish = wishCounts(); return db.prepare('SELECT * FROM products ORDER BY id DESC').all().map(r => { const p = rowToProduct(r, true); p.bestseller = !!r.is_bestseller || best.has(r.id); p.wishers = wish[r.id] || 0; return p; }); },
  productById:    (id) => { const r = db.prepare('SELECT * FROM products WHERE id=?').get(id); if(!r) return null; const p = rowToProduct(r, true); p.bestseller = !!r.is_bestseller || bestSellerIds(8).includes(r.id); const rt = productRatings(); p.rating = rt[r.id] || null; return p; },
  bestSellerIds,
  productReviews: (pid) => db.prepare("SELECT id,name,location,rating,text_en,created_at FROM reviews WHERE status='approved' AND product_id=? ORDER BY id DESC LIMIT 30").all(pid),
  // Newsletter
  addSubscriber: (email, name) => db.prepare('INSERT INTO newsletter(email,name) VALUES(?,?) ON CONFLICT(email) DO NOTHING').run(String(email).toLowerCase(), name || ''),
  allSubscribers: () => db.prepare('SELECT * FROM newsletter ORDER BY id DESC').all(),
  // Suppliers
  allSuppliers:    () => db.prepare('SELECT * FROM suppliers ORDER BY is_active DESC, name ASC').all(),
  activeSuppliers: () => db.prepare('SELECT id,name,phone FROM suppliers WHERE is_active=1 ORDER BY name ASC').all(),
  supplierById:    (id) => db.prepare('SELECT * FROM suppliers WHERE id=?').get(id),
  // Inventory alerts — low stock uses the per-product minimum, falling back to the global threshold.
  // Products sold in sizes are skipped here: each of their sizes has its own alert level and is
  // reported separately, so comparing the summed stock to a product-level minimum would mislead.
  lowStockProducts: () => { const gt = Number(getSetting('low_stock_threshold', '5')) || 5; return db.prepare('SELECT * FROM products WHERE is_active=1').all().map(r => rowToProduct(r, true)).filter(p => !p.hasSizes && p.stock <= (p.minStock > 0 ? p.minStock : gt)); },
  // Every size that has fallen to or below its own alert level (or the shop-wide threshold).
  lowStockVariants: () => { const gt = Number(getSetting('low_stock_threshold', '5')) || 5;
    return db.prepare(`SELECT p.name_en, p.id product_id, v.* FROM product_variants v
      JOIN products p ON p.id=v.product_id WHERE p.is_active=1 AND v.is_active=1`).all()
      .filter(v => v.stock <= (v.min_stock > 0 ? v.min_stock : gt))
      .map(v => ({ id: v.id, productId: v.product_id, product: v.name_en, label: v.label_en,
                   stock: v.stock, min: v.min_stock > 0 ? v.min_stock : gt })); },

  /* ---- Product sizes (variants) ---- */
  variantsOf:    (productId) => variantRows(Number(productId), true),
  variantById:   (id) => variantById(id),
  variantByCode: (code) => variantByCode(code),
  addVariant: (productId, b) => {
    const info = db.prepare(`INSERT INTO product_variants
      (product_id,label_en,label_ar,price,discount_price,cost,stock,min_stock,sku,barcode,sort_order,is_active,gbp_price,gbp_sale,uk_stock,pack_g)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        Number(productId), String(b.label_en || '').slice(0, 60), String(b.label_ar || '').slice(0, 60),
        Number(b.price) || 0, Number(b.discount_price) || 0, Number(b.cost) || 0,
        Math.max(0, Math.trunc(Number(b.stock) || 0)), Math.max(0, Math.trunc(Number(b.min_stock) || 0)),
        String(b.sku || '').slice(0, 60),
        String(b.barcode || '').slice(0, 60), Number(b.sort_order) || 0, b.is_active === false ? 0 : 1,
        Number(b.gbp_price) || 0, Number(b.gbp_sale) || 0, Math.max(0, Math.trunc(Number(b.uk_stock) || 0)),
        Math.max(0, Math.round(Number(b.pack_g) || 0)));
    return info.lastInsertRowid;
  },
  updateVariant: (id, b) => {
    const cur = db.prepare('SELECT * FROM product_variants WHERE id=?').get(Number(id));
    if (!cur) return false;
    const pick = (k, fallback) => (b[k] === undefined ? fallback : b[k]);
    db.prepare(`UPDATE product_variants SET label_en=?,label_ar=?,price=?,discount_price=?,cost=?,stock=?,min_stock=?,
      sku=?,barcode=?,sort_order=?,is_active=?,gbp_price=?,gbp_sale=?,uk_stock=?,pack_g=? WHERE id=?`).run(
        String(pick('label_en', cur.label_en) || '').slice(0, 60),
        String(pick('label_ar', cur.label_ar) || '').slice(0, 60),
        Number(pick('price', cur.price)) || 0,
        Number(pick('discount_price', cur.discount_price)) || 0,
        Number(pick('cost', cur.cost)) || 0,
        Math.max(0, Math.trunc(Number(pick('stock', cur.stock)) || 0)),
        Math.max(0, Math.trunc(Number(pick('min_stock', cur.min_stock)) || 0)),
        String(pick('sku', cur.sku) || '').slice(0, 60),
        String(pick('barcode', cur.barcode) || '').slice(0, 60),
        Number(pick('sort_order', cur.sort_order)) || 0,
        (b.is_active === undefined ? cur.is_active : (b.is_active ? 1 : 0)),
        Number(pick('gbp_price', cur.gbp_price)) || 0,
        Number(pick('gbp_sale', cur.gbp_sale)) || 0,
        Math.max(0, Math.trunc(Number(pick('uk_stock', cur.uk_stock)) || 0)),
        Math.max(0, Math.round(Number(pick('pack_g', cur.pack_g)) || 0)),
        Number(id));
    return true;
  },
  // Sizes are switched off rather than deleted once they have been sold, so past sales,
  // stock movements and investor profit rows never lose what they point at.
  variantWasSold: (id) => db.prepare('SELECT COUNT(*) c FROM investor_sales WHERE variant_id=?').get(Number(id)).c > 0
                       || db.prepare('SELECT COUNT(*) c FROM stock_moves WHERE variant_id=?').get(Number(id)).c > 0,
  deleteVariant: (id) => db.prepare('DELETE FROM product_variants WHERE id=?').run(Number(id)),
  deactivateVariant: (id) => db.prepare('UPDATE product_variants SET is_active=0 WHERE id=?').run(Number(id)),
  expiringProducts: (days = 60) => db.prepare("SELECT * FROM products WHERE is_active=1 AND expiry_date IS NOT NULL AND expiry_date!='' AND date(expiry_date) <= date('now', ?)").all(String('+' + (Number(days) || 60) + ' days')).map(r => rowToProduct(r, true)),
  activeCategories: () => db.prepare('SELECT * FROM categories WHERE is_active=1 ORDER BY sort_order ASC').all().map(c => ({ id:c.slug, slug:c.slug, en:c.name_en, ar:c.name_ar, icon:c.icon, grad:c.grad, image:c.image||null, parent_id:c.parent_id||null })),
  allCategories:  () => db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all(),
  allExpenses:    () => db.prepare('SELECT * FROM expenses ORDER BY spent_on DESC, id DESC').all(),
  totalExpenses:  () => db.prepare('SELECT COALESCE(SUM(amount),0) s FROM expenses').get().s,
  adSpendMonth:   () => db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE ${AD_EXPENSE_SQL} AND strftime('%Y-%m',spent_on)=strftime('%Y-%m','now')`).get().s,
  // FAQs
  activeFaqs:  () => db.prepare('SELECT * FROM faqs WHERE is_active=1 ORDER BY sort_order ASC, id ASC').all(),
  allFaqs:     () => db.prepare('SELECT * FROM faqs ORDER BY sort_order ASC, id ASC').all(),
  // Reviews
  approvedReviews: () => db.prepare("SELECT id,name,location,rating,text_en,created_at FROM reviews WHERE status='approved' ORDER BY id DESC LIMIT 12").all(),
  allReviews:  () => db.prepare("SELECT * FROM reviews ORDER BY (status='pending') DESC, id DESC").all(),
  // Users (never return pass_hash)
  allUsers:    () => db.prepare('SELECT id,username,name,role,permissions,is_active,created_at FROM users ORDER BY id ASC').all(),
  // Couriers = active users allowed to deliver
  couriers: () => db.prepare('SELECT id,username,name,role,permissions FROM users WHERE is_active=1').all()
    .filter(u => { if (u.role === 'owner') return true; try { return JSON.parse(u.permissions||'[]').includes('delivery'); } catch { return false; } })
    .map(u => ({ id: u.id, username: u.username, name: u.name || u.username })),
  // Active orders assigned to a specific courier (not yet delivered/cancelled/failed)
  deliveriesFor: (courierId) => {
    const rows = db.prepare("SELECT * FROM orders WHERE courier_id=? AND status NOT IN ('delivered','cancelled','failed') ORDER BY (status='out_for_delivery') DESC, id DESC").all(courierId);
    rows.forEach(o => { o.items = (() => { try { return JSON.parse(o.items_json); } catch { return []; } })(); delete o.items_json; });
    return rows;
  },
  // Inventory: ledger, purchase orders, supplier balances, valuation
  stockMoves: (productId, limit = 120) => productId
    ? db.prepare('SELECT * FROM stock_moves WHERE product_id=? ORDER BY id DESC LIMIT ?').all(productId, limit)
    : db.prepare('SELECT * FROM stock_moves ORDER BY id DESC LIMIT ?').all(limit),
  allPOs: () => {
    const pos = db.prepare('SELECT * FROM purchase_orders ORDER BY id DESC').all();
    const items = db.prepare('SELECT * FROM po_items').all();
    pos.forEach(po => { po.items = items.filter(i => i.po_id === po.id); });
    return pos;
  },
  poById: (id) => {
    const po = db.prepare('SELECT * FROM purchase_orders WHERE id=?').get(id);
    if (po) po.items = db.prepare('SELECT * FROM po_items WHERE po_id=?').all(id);
    return po;
  },
  supplierBalances: () => {
    const owed = {}, paid = {};
    db.prepare("SELECT supplier_id sid, COALESCE(SUM(total_cost),0) s FROM purchase_orders WHERE status!='cancelled' AND supplier_id IS NOT NULL GROUP BY supplier_id").all()
      .forEach(r => owed[r.sid] = r.s);
    db.prepare('SELECT supplier_id sid, COALESCE(SUM(amount),0) s FROM supplier_payments GROUP BY supplier_id').all()
      .forEach(r => paid[r.sid] = r.s);
    const out = {};
    for (const sid of new Set([...Object.keys(owed), ...Object.keys(paid)]))
      out[sid] = { purchased: owed[sid] || 0, paid: paid[sid] || 0, balance: (owed[sid] || 0) - (paid[sid] || 0) };
    return out;
  },
  supplierPayments: (sid) => sid
    ? db.prepare('SELECT * FROM supplier_payments WHERE supplier_id=? ORDER BY id DESC').all(sid)
    : db.prepare('SELECT * FROM supplier_payments ORDER BY id DESC').all(),
  inventoryReport: () => {
    const rows = db.prepare("SELECT id,name_en,category_slug,stock,cost,price,min_stock,expiry_date FROM products WHERE is_active=1 AND status!='archived'").all();
    // units sold in the last 30 days from the order ledger
    const sold30 = {};
    db.prepare("SELECT product_id pid, COALESCE(SUM(-qty_change),0) q FROM stock_moves WHERE reason IN ('order','sale') AND created_at >= datetime('now','-30 days') GROUP BY product_id").all()
      .forEach(r => sold30[r.pid] = r.q);
    const gt = Number(getSetting('low_stock_threshold', '5')) || 5;
    let costValue = 0, retailValue = 0, low = 0, out = 0;
    const items = rows.map(r => {
      costValue += r.stock * (r.cost || 0); retailValue += r.stock * (r.price || 0);
      const min = r.min_stock > 0 ? r.min_stock : gt;
      if (r.stock <= 0) out++; else if (r.stock <= min) low++;
      return { id: r.id, name: r.name_en, cat: r.category_slug, stock: r.stock, cost: r.cost || 0, price: r.price || 0,
               value_cost: r.stock * (r.cost || 0), value_retail: r.stock * (r.price || 0),
               sold30: sold30[r.id] || 0, min, expiry: r.expiry_date || '' };
    });
    return { items, totals: { products: rows.length, units: rows.reduce((s, r) => s + r.stock, 0), costValue, retailValue, low, out } };
  },
  // Customers (CRM)
  customerByPhone: (phone) => db.prepare('SELECT * FROM customers WHERE phone=?').get(String(phone).replace(/[^0-9]/g, '')),
  customerById: (id) => db.prepare('SELECT * FROM customers WHERE id=?').get(id),
  customerByToken: (token) => {
    const s = db.prepare('SELECT customer_id FROM customer_sessions WHERE token=?').get(token);
    return s ? db.prepare('SELECT * FROM customers WHERE id=? AND is_active=1').get(s.customer_id) : null;
  },
  customerOrders: (c) => {
    const rows = db.prepare("SELECT * FROM orders WHERE customer_id=? OR replace(replace(customer_phone,'+',''),' ','')=? ORDER BY id DESC LIMIT 40").all(c.id, c.phone);
    rows.forEach(o => { o.items = (() => { try { return JSON.parse(o.items_json); } catch { return []; } })(); delete o.items_json; });
    return rows;
  },
  allCustomers: () => {
    const custs = db.prepare('SELECT id,name,phone,email,points,referral_code,referred_by,notes,is_active,created_at FROM customers ORDER BY id DESC').all();
    const agg = {};
    db.prepare("SELECT customer_id cid, COUNT(*) c, COALESCE(SUM(total),0) s FROM orders WHERE customer_id IS NOT NULL AND market='gm' AND status NOT IN ('cancelled','returned','refunded') GROUP BY customer_id").all()
      .forEach(r => agg[r.cid] = r);
    const refs = {};
    db.prepare('SELECT referred_by rb, COUNT(*) c FROM customers WHERE referred_by IS NOT NULL GROUP BY referred_by').all().forEach(r => refs[r.rb] = r.c);
    return custs.map(c => ({ ...c, orders: (agg[c.id] || {}).c || 0, spent: (agg[c.id] || {}).s || 0, referrals: refs[c.id] || 0 }));
  },
  // ---- Investor module ----
  investorByPhone: (phone) => db.prepare('SELECT * FROM investors WHERE phone=?').get(String(phone).replace(/[^0-9]/g, '')),
  investorById: (id) => db.prepare('SELECT * FROM investors WHERE id=?').get(id),
  investorByToken: (token) => {
    const s = db.prepare('SELECT investor_id FROM investor_sessions WHERE token=?').get(String(token || ''));
    return s ? db.prepare("SELECT * FROM investors WHERE id=? AND status='active'").get(s.investor_id) : null;
  },
  allInvestors: () => db.prepare('SELECT * FROM investors ORDER BY id DESC').all().map(v => {
    const inv = db.prepare('SELECT COALESCE(SUM(amount),0) a, COUNT(*) n FROM investments WHERE investor_id=? AND status!=\'cancelled\'').get(v.id);
    /* Money still tied up in unsold stock. This is NOT the same as the lifetime total: an
       investor who puts in D15,000, sells it all and funds the same product again has a
       lifetime total of D30,000 but only ever had D15,000 at risk. Both are shown. */
    const atWork = db.prepare(`SELECT COALESCE(SUM(MAX(0, i.qty_funded - COALESCE(s.sold,0)) * i.cost_per_unit),0) a
      FROM investments i
      LEFT JOIN (SELECT investment_id, SUM(qty) sold FROM investor_sales GROUP BY investment_id) s ON s.investment_id=i.id
      WHERE i.investor_id=? AND i.status!='cancelled'`).get(v.id).a;
    const pr = db.prepare('SELECT COALESCE(SUM(investor_profit),0) p FROM investor_sales WHERE investor_id=?').get(v.id).p;
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) a FROM investor_payouts WHERE investor_id=?').get(v.id).a;
    // The capital actually handed over, net of any capital handed back.
    const dep = db.prepare('SELECT COALESCE(SUM(amount),0) a, COUNT(*) n FROM investor_deposits WHERE investor_id=?').get(v.id);
    return { id: v.id, name: v.name, phone: v.phone, email: v.email, address: v.address, status: v.status, created_at: v.created_at,
             invested: inv.a, capital_at_work: r2(atWork), investments: inv.n,
             capital_deposited: r2(dep.a), deposit_count: dep.n,
             profit_earned: r2(pr), paid_out: r2(paid), balance: r2(pr - paid) };
  }),
  investmentMetrics: (i) => {
    const agg = db.prepare(`SELECT COALESCE(SUM(qty),0) q, COALESCE(SUM(revenue),0) rev, COALESCE(SUM(cost),0) c,
      COALESCE(SUM(gross_profit),0) g, COALESCE(SUM(investor_profit),0) ip, COALESCE(SUM(business_profit),0) bp
      FROM investor_sales WHERE investment_id=?`).get(i.id);
    const expRevenue = (i.sell_price_ref || 0) * i.qty_funded;
    const expGross = expRevenue - i.amount;
    return { ...i,
      qty_sold: agg.q, qty_remaining: Math.max(0, i.qty_funded - agg.q),
      revenue: r2(agg.rev), actual_cost: r2(agg.c), gross_profit: r2(agg.g),
      investor_profit: r2(agg.ip), business_profit: r2(agg.bp),
      expected_revenue: r2(expRevenue), expected_gross: r2(expGross),
      expected_investor: r2(expGross * i.investor_pct / 100), expected_business: r2(expGross * (100 - i.investor_pct) / 100) };
  },
  // The size is part of what was funded: "Ajwa Dates 250g" is a different stake from
  // "Ajwa Dates 1kg", so the name carries it everywhere an investment is shown.
  /* `round_no` tells one funding round apart from the next when the same investor puts money
     into the same product and size again: the first stake is Round 1, the next Round 2, and so
     on, counted per investor + product + size. `rounds_total` lets the screens hide the label
     entirely when there has only ever been one round. */
  allInvestments: () => db.prepare(`SELECT i.*, v.name investor_name,
        p.name_en || COALESCE(' ' || pv.label_en, '') product_name,
        pv.label_en variant_label,
        (SELECT COUNT(*) FROM investments e WHERE e.investor_id=i.investor_id AND e.product_id=i.product_id
           AND COALESCE(e.variant_id,0)=COALESCE(i.variant_id,0) AND e.status!='cancelled' AND e.id<=i.id) round_no,
        (SELECT COUNT(*) FROM investments e WHERE e.investor_id=i.investor_id AND e.product_id=i.product_id
           AND COALESCE(e.variant_id,0)=COALESCE(i.variant_id,0) AND e.status!='cancelled') rounds_total
      FROM investments i JOIN investors v ON v.id=i.investor_id JOIN products p ON p.id=i.product_id
      LEFT JOIN product_variants pv ON pv.id = i.variant_id
      ORDER BY i.id DESC`).all().map(i => queries.investmentMetrics(i)),
  investorLedger: (investorId, limit = 60) => db.prepare(`
    SELECT * FROM (
      SELECT 'investment' type, i.created_at at, -0.0 amount, '' note,
        'Invested D'||i.amount||' — '||p.name_en||COALESCE(' '||pv.label_en,'')||' ×'||i.qty_funded
          ||CASE WHEN (SELECT COUNT(*) FROM investments e WHERE e.investor_id=i.investor_id AND e.product_id=i.product_id
                AND COALESCE(e.variant_id,0)=COALESCE(i.variant_id,0) AND e.status!='cancelled') > 1
            THEN ' (Round '||(SELECT COUNT(*) FROM investments e2 WHERE e2.investor_id=i.investor_id AND e2.product_id=i.product_id
                AND COALESCE(e2.variant_id,0)=COALESCE(i.variant_id,0) AND e2.status!='cancelled' AND e2.id<=i.id)||')'
            ELSE '' END descr, i.id ref
        FROM investments i JOIN products p ON p.id=i.product_id
        LEFT JOIN product_variants pv ON pv.id=i.variant_id
        WHERE i.investor_id=? AND i.status!='cancelled'
      UNION ALL
      SELECT CASE WHEN s.qty>=0 THEN 'sale_profit' ELSE 'reversal' END, s.created_at, s.investor_profit, '',
        CASE WHEN s.qty>=0 THEN 'Profit share' ELSE 'Reversal' END||' — '||p.name_en||COALESCE(' '||sv.label_en,'')||' ×'||abs(s.qty)||' @ D'||s.unit_price||CASE WHEN s.order_number!='' THEN ' ('||s.order_number||')' ELSE '' END, s.id
        FROM investor_sales s JOIN products p ON p.id=s.product_id
        LEFT JOIN product_variants sv ON sv.id=s.variant_id
        WHERE s.investor_id=?
      UNION ALL
      SELECT CASE WHEN po.loan_id IS NOT NULL THEN 'loan_paid' ELSE 'payout' END, po.paid_at, -po.amount, COALESCE(po.notes,''),
        CASE WHEN po.loan_id IS NOT NULL
          THEN 'Loan paid from your profit — '||COALESCE((SELECT CASE WHEN ln.kind='product' THEN
                   CASE WHEN ln.has_items=1 THEN ln.product_name ELSE ln.product_name||' ×'||ln.qty END ELSE 'cash loan' END
                 FROM loans ln WHERE ln.id=po.loan_id),'loan')
          ELSE 'Payout — '||po.method||CASE WHEN po.reference!='' THEN ' ('||po.reference||')' ELSE '' END END, po.id
        FROM investor_payouts po WHERE po.investor_id=?
      UNION ALL
      /* Capital paid in, and capital handed back. The investor sees a running figure for this
         at the top of their page; these rows are where it came from. */
      SELECT CASE WHEN d.amount>=0 THEN 'deposit' ELSE 'capital_return' END, d.deposited_at, d.amount,
        COALESCE(d.notes,''),
        CASE WHEN d.amount>=0 THEN 'Capital received — ' ELSE 'Capital returned to you — ' END||d.method
          ||CASE WHEN d.reference!='' THEN ' ('||d.reference||')' ELSE '' END, d.id
        FROM investor_deposits d WHERE d.investor_id=?
    ) ORDER BY at DESC LIMIT ?`).all(investorId, investorId, investorId, investorId, limit),
  // Loans (credit given to customers/friends, and credit the store takes from suppliers/lenders)
  // Merged and deleted loans stay in the database for the record but are not listed.
  allLoans: () => db.prepare('SELECT * FROM loans WHERE status NOT IN (\'merged\',\'deleted\') ORDER BY (status=\'active\') DESC, date_due ASC, id DESC').all()
    .map(l => ({ ...l, overdue: l.status === 'active' && l.date_due && l.date_due < new Date().toISOString().slice(0, 10) })),
  loanById: (id) => db.prepare('SELECT * FROM loans WHERE id=?').get(id),
  // Profit an investor has earned and not yet been paid (paid includes loan deductions).
  investorProfitBalance: (investorId) => {
    const earned = db.prepare('SELECT COALESCE(SUM(investor_profit),0) p FROM investor_sales WHERE investor_id=?').get(investorId).p;
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) a FROM investor_payouts WHERE investor_id=?').get(investorId).a;
    return Math.round((earned - paid) * 100) / 100;
  },
  // What an investor sees of their loans: everything except merged/deleted records.
  investorLoans: (investorId) => db.prepare(`SELECT id,kind,product_name,qty,amount,paid_amount,date_taken,date_due,status,settle_mode,notes,has_items
      FROM loans WHERE investor_id=? AND status NOT IN ('merged','deleted') ORDER BY (status='active') DESC, date_taken DESC, id DESC`).all(investorId)
      .map(l => queries.loanWithItems(l)),
  loanItems: (loanId) => db.prepare('SELECT * FROM loan_items WHERE loan_id=? ORDER BY id').all(loanId),
  /* Adds `items` (for a many-product loan) and `what`: one line saying what was taken, counting only
     what has not come back yet ("Black Seeds 1kg ×3 · Honey 500g ×2", or "Cash"). */
  loanWithItems: (l) => {
    if (l.kind !== 'product') return { ...l, what: 'Cash' };
    if (!l.has_items) return { ...l, what: `${l.product_name} ×${l.qty}` };
    const items = queries.loanItems(l.id);
    const out = items.filter(i => i.qty - i.returned_qty > 0);
    const what = (out.length ? out : items).map(i => `${i.label} ×${out.length ? i.qty - i.returned_qty : i.qty}`).join(' · ');
    return { ...l, items, what, products: items.length };
  },
  loansDue: (days = 3) => db.prepare(`SELECT * FROM loans WHERE status='active' AND date_due IS NOT NULL AND date_due!=''
    AND date(date_due) <= date('now', '+' || ? || ' days') ORDER BY date_due ASC`).all(days),
  // Coupons
  couponByCode: (code) => db.prepare('SELECT * FROM coupons WHERE upper(code)=upper(?)').get(String(code).trim()),
  allCoupons: () => db.prepare('SELECT * FROM coupons ORDER BY id DESC').all(),
  // Banners
  activeBanners: () => db.prepare('SELECT id,image,title_en,title_ar,link FROM banners WHERE is_active=1 ORDER BY sort_order ASC, id ASC').all(),
  allBanners: () => db.prepare('SELECT * FROM banners ORDER BY sort_order ASC, id ASC').all(),
  // Activity log
  activityLog: (limit = 100) => db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT ?').all(Math.min(300, limit)),
  // Dashboard metrics (single call feeds the redesigned Overview)
  dashboard: () => {
    const one = (sql, ...a) => db.prepare(sql).get(...a) || {};
    const today = one("SELECT COUNT(*) c, COALESCE(SUM(total),0) s FROM orders WHERE market='gm' AND status NOT IN ('cancelled','returned','refunded') AND date(created_at)=date('now')");
    const month = one("SELECT COUNT(*) c, COALESCE(SUM(total),0) s FROM orders WHERE market='gm' AND status NOT IN ('cancelled','returned','refunded') AND strftime('%Y-%m',created_at)=strftime('%Y-%m','now')");
    const pending = one("SELECT COUNT(*) c FROM orders WHERE status='new'").c;
    // last 30 days sales series
    const series = db.prepare(`SELECT date(created_at) d, COALESCE(SUM(total),0) s, COUNT(*) c FROM orders
      WHERE market='gm' AND status NOT IN ('cancelled','returned','refunded') AND created_at >= datetime('now','-30 days') GROUP BY date(created_at) ORDER BY d ASC`).all();
    // customer growth: first order date per phone
    const firsts = db.prepare("SELECT MIN(date(created_at)) f FROM orders WHERE customer_phone!='' GROUP BY customer_phone").all().map(r => r.f);
    const newThisMonth = firsts.filter(f => f && f.slice(0, 7) === new Date().toISOString().slice(0, 7)).length;
    const totalCustomers = firsts.length;
    // profit month-to-date (from snapshotted item prices/costs)
    let profitMonth = 0;
    db.prepare("SELECT items_json FROM orders WHERE status NOT IN ('cancelled','returned','refunded') AND strftime('%Y-%m',created_at)=strftime('%Y-%m','now')").all()
      .forEach(o => { try { JSON.parse(o.items_json).forEach(i => profitMonth += ((i.price || 0) - (i.cost || 0)) * (i.qty || 0)); } catch {} });
    const expMonth = one("SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE strftime('%Y-%m',spent_on)=strftime('%Y-%m','now')").s;
    const recent = db.prepare('SELECT id,order_number,customer_name,total,status,created_at FROM orders ORDER BY id DESC LIMIT 6').all();
    const pendingReviews = one("SELECT COUNT(*) c FROM reviews WHERE status='pending'").c;
    const loansDue = db.prepare(`SELECT id,direction,party_name,kind,amount,paid_amount,date_due FROM loans
      WHERE status='active' AND date_due IS NOT NULL AND date_due!='' AND date(date_due) <= date('now','+3 days')
      ORDER BY date_due ASC LIMIT 8`).all();
    return { today, month, pending, series, newThisMonth, totalCustomers, profitMonth, expMonth, recent, pendingReviews, loansDue };
  },
  // Reports with a date range (from/to inclusive, ISO dates)
  report: (type, from, to) => {
    const F = from || '2000-01-01', T = to || '2100-01-01';
    const ordersIn = () => db.prepare(`SELECT * FROM orders WHERE status NOT IN ('cancelled') AND date(created_at) BETWEEN ? AND ?`).all(F, T);
    if (type === 'sales') {
      const rows = db.prepare(`SELECT date(created_at) d, COUNT(*) orders, COALESCE(SUM(total),0) revenue,
        SUM(CASE WHEN channel='onsite' THEN 1 ELSE 0 END) shop, SUM(CASE WHEN channel!='onsite' THEN 1 ELSE 0 END) online
        FROM orders WHERE market='gm' AND status NOT IN ('cancelled','returned','refunded') AND date(created_at) BETWEEN ? AND ?
        GROUP BY date(created_at) ORDER BY d DESC`).all(F, T);
      return { rows, totals: { orders: rows.reduce((s, r) => s + r.orders, 0), revenue: rows.reduce((s, r) => s + r.revenue, 0) } };
    }
    if (type === 'pl') {
      /* Dalasi only, like every other money report. Without market='gm' a UK order would be
         added here as though £9.50 were D9.50, and the profit figure would quietly drift the
         day the UK side is switched on. */
      let revenue = 0, cogs = 0, delivery = 0;
      db.prepare(`SELECT items_json,total,delivery_fee FROM orders WHERE market='gm' AND status NOT IN ('cancelled','returned','refunded') AND date(created_at) BETWEEN ? AND ?`).all(F, T)
        .forEach(o => {
          revenue += o.total;
          delivery += Number(o.delivery_fee) || 0;
          try { JSON.parse(o.items_json).forEach(i => cogs += (i.cost || 0) * (i.qty || 0)); } catch {}
        });
      /* Delivery money is shown on its own line. It is the shop's — no investor shares in it,
         because an investor's cut is worked out per product line, from the selling price less
         what that stock cost. But nothing here knows what a rider was paid, so whatever is
         handed to a courier has to be entered under Expenses or this reads too well. */
      const goods = r2(revenue - delivery);
      const expRows = db.prepare('SELECT category, COALESCE(SUM(amount),0) amount FROM expenses WHERE spent_on BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC').all(F, T);
      const expenses = expRows.reduce((s, r) => s + r.amount, 0);
      /* Advertising is split out so the owner can see whether the ads pay for themselves:
         profit before ads, what the ads cost, and profit after them (= net profit). */
      const adRows = db.prepare(`SELECT COALESCE(NULLIF(ad_platform,''),'Not given') platform, COALESCE(SUM(amount),0) amount
        FROM expenses WHERE ${AD_EXPENSE_SQL} AND spent_on BETWEEN ? AND ? GROUP BY platform ORDER BY amount DESC`).all(F, T);
      const adSpend = r2(adRows.reduce((s, r) => s + r.amount, 0));
      const netProfit = r2(revenue - cogs - expenses);
      return { revenue: r2(revenue), goods, delivery: r2(delivery), cogs: r2(cogs),
               grossProfit: r2(revenue - cogs), expRows, expenses, netProfit,
               adRows, adSpend, profitBeforeAds: r2(netProfit + adSpend),
               // Goods sold for every D1 spent on ads (all sales, not only those the ads brought in).
               salesPerAdDalasi: adSpend > 0 ? r2(goods / adSpend) : null };
    }
    if (type === 'purchases') {
      const rows = db.prepare(`SELECT po_number, supplier_name, status, total_cost, created_at, received_at FROM purchase_orders
        WHERE status!='cancelled' AND date(created_at) BETWEEN ? AND ? ORDER BY id DESC`).all(F, T);
      return { rows, totals: { count: rows.length, cost: rows.reduce((s, r) => s + r.total_cost, 0) } };
    }
    if (type === 'expenses') {
      const rows = db.prepare(`SELECT spent_on, category || CASE WHEN ad_platform!='' THEN ' · ' || ad_platform ELSE '' END category, description, amount, created_by FROM expenses WHERE spent_on BETWEEN ? AND ? ORDER BY spent_on DESC, id DESC`).all(F, T);
      return { rows, totals: { count: rows.length, amount: rows.reduce((s, r) => s + r.amount, 0) } };
    }
    if (type === 'customers') {
      const map = {};
      ordersIn().forEach(o => {
        if (o.status === 'returned' || o.status === 'refunded') return;
        const k = (o.customer_phone || '').replace(/[^0-9]/g, '') || o.customer_name;
        if (!map[k]) map[k] = { name: o.customer_name, phone: o.customer_phone, orders: 0, spent: 0, last: '' };
        map[k].orders++; map[k].spent += o.total; if (o.created_at > map[k].last) { map[k].last = o.created_at; map[k].name = o.customer_name; }
      });
      const rows = Object.values(map).sort((a, b) => b.spent - a.spent).slice(0, 100);
      return { rows, totals: { customers: rows.length, spent: rows.reduce((s, r) => s + r.spent, 0) } };
    }
    if (type === 'suppliers') {
      const bal = {};
      db.prepare("SELECT supplier_id sid, COALESCE(SUM(total_cost),0) s, COUNT(*) c FROM purchase_orders WHERE status!='cancelled' AND supplier_id IS NOT NULL GROUP BY supplier_id").all().forEach(r => bal[r.sid] = { purchased: r.s, pos: r.c, paid: 0 });
      db.prepare('SELECT supplier_id sid, COALESCE(SUM(amount),0) s FROM supplier_payments GROUP BY supplier_id').all().forEach(r => { (bal[r.sid] = bal[r.sid] || { purchased: 0, pos: 0, paid: 0 }).paid = r.s; });
      const rows = db.prepare('SELECT id,name,phone FROM suppliers').all().map(su => ({ name: su.name, phone: su.phone,
        pos: (bal[su.id] || {}).pos || 0, purchased: (bal[su.id] || {}).purchased || 0, paid: (bal[su.id] || {}).paid || 0,
        balance: ((bal[su.id] || {}).purchased || 0) - ((bal[su.id] || {}).paid || 0) })).sort((a, b) => b.balance - a.balance);
      return { rows, totals: { purchased: rows.reduce((s, r) => s + r.purchased, 0), paid: rows.reduce((s, r) => s + r.paid, 0), balance: rows.reduce((s, r) => s + r.balance, 0) } };
    }
    if (type === 'payments') {
      const rows = db.prepare(`SELECT payment_method method, COUNT(*) orders, COALESCE(SUM(total),0) revenue,
        SUM(CASE WHEN payment_status='paid' THEN 1 ELSE 0 END) paid_count
        FROM orders WHERE market='gm' AND status NOT IN ('cancelled','returned','refunded') AND date(created_at) BETWEEN ? AND ?
        GROUP BY payment_method ORDER BY revenue DESC`).all(F, T);
      return { rows, totals: { orders: rows.reduce((s, r) => s + r.orders, 0), revenue: rows.reduce((s, r) => s + r.revenue, 0) } };
    }
    return null;
  },
  // Delivery zones
  activeZones: () => db.prepare('SELECT id,name_en,name_ar,fee FROM delivery_zones WHERE is_active=1 ORDER BY sort_order ASC, id ASC').all(),
  allZones:    () => db.prepare('SELECT * FROM delivery_zones ORDER BY sort_order ASC, id ASC').all(),
  zoneById:    (id) => db.prepare('SELECT * FROM delivery_zones WHERE id=?').get(id),
};

module.exports = { bulkOf, bulkSize, stockOf, moveStock, moveBulk, saleOf, nowUtc, db, DB_PATH, DATA_DIR, queries, getSetting, setSetting, rowToProduct, DEFAULT_SETTINGS, hashPassword, verifyPassword, ALL_PERMS, logMove, nextPoNumber, logAct, newReferralCode, deleteCustomerData, recordInvestorSalesForOrder, reverseInvestorSalesForOrder, variantById, variantByCode, r2 };
