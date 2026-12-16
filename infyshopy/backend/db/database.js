const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const {
  AUTH_USERNAME,
  AUTH_PASSWORD,
  JWT_TOKEN_VERSION
} = require('../config/security');

const uuidv4 = () => crypto.randomUUID();

const bundledDbPath = path.join(__dirname, 'infyshopy.sqlite');
const dbPath = process.env.VERCEL
  ? path.join('/tmp', 'infyshopy.sqlite')
  : bundledDbPath;

if (process.env.VERCEL && !fs.existsSync(dbPath) && fs.existsSync(bundledDbPath)) {
  fs.copyFileSync(bundledDbPath, dbPath);
}

const db = new Database(dbPath);

// Enable WAL mode & foreign keys
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT,
      phone TEXT,
      country_code TEXT DEFAULT '+91',
      role TEXT DEFAULT 'owner',
      balance_credits INTEGER DEFAULT 20,
      seller_code TEXT DEFAULT '',
      categories_json TEXT DEFAULT '["Sarees"]',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token TEXT UNIQUE NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS brands (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      brand_name TEXT NOT NULL,
      manufacturer TEXT DEFAULT 'Faridabad Artisanal Atelier',
      packer TEXT DEFAULT 'Faridabad Artisanal Atelier',
      importer TEXT DEFAULT '',
      country_of_origin TEXT DEFAULT 'India',
      hsn_code TEXT DEFAULT '5407',
      gst_percent REAL DEFAULT 5.0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      handle TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      is_ready INTEGER DEFAULT 0,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS master_products (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      master_sku TEXT NOT NULL,
      title TEXT NOT NULL,
      base_price REAL NOT NULL,
      mrp REAL NOT NULL,
      attributes_json TEXT,
      image_urls_json TEXT,
      status TEXT DEFAULT 'draft',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS listing_batches (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      batch_name TEXT NOT NULL,
      selected_markets_json TEXT,
      products_count INTEGER DEFAULT 1,
      credits_debited INTEGER DEFAULT 1,
      output_files_json TEXT,
      status TEXT DEFAULT 'ready',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS planning_tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      assigned_to TEXT DEFAULT 'Unassigned',
      master_sku TEXT NOT NULL,
      category TEXT DEFAULT 'saree',
      status TEXT DEFAULT 'planned',
      target_price REAL,
      target_date TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS inventory_stock (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      master_sku TEXT NOT NULL,
      stock_quantity INTEGER DEFAULT 100,
      reserved_quantity INTEGER DEFAULT 0,
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      description TEXT,
      reference_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Seed default categories
  const categoriesCount = db.prepare('SELECT COUNT(*) as count FROM categories').get().count;
  if (categoriesCount === 0) {
    const insertCat = db.prepare('INSERT INTO categories (id, handle, name, symbol, is_ready, description) VALUES (?, ?, ?, ?, ?, ?)');
    const initialCategories = [
      ['saree', 'saree', 'Saree Listing', '◈', 1, 'Your current six-marketplace listing workspace'],
      ['kurti', 'kurti', 'Kurti Listing', '♧', 1, 'Six marketplaces · separate Kurti sizes, attributes and originals'],
      ['shoes', 'shoes', 'Shoes Listing', '↗', 0, 'Coming soon'],
      ['wallpaper', 'wallpaper', 'Wallpaper Listing', '▥', 0, 'Coming soon'],
      ['home', 'home', 'Home & Kitchen', '⌂', 0, 'Coming soon'],
      ['shirts', 'shirts', 'Shirts Listing', '▣', 0, 'Coming soon'],
      ['suits', 'suits', 'Suit Listing', '▧', 0, 'Coming soon'],
      ['suiting', 'suiting', 'Suiting Listing', '◇', 0, 'Coming soon'],
      ['lowers', 'lowers', 'Lower / Trousers', 'Ⅱ', 0, 'Coming soon']
    ];
    for (const cat of initialCategories) {
      insertCat.run(...cat);
    }
  }

  // Migrate legacy databases that were created before the username column existed.
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((col) => col.name);
  if (!userColumns.includes('username')) {
    db.exec('ALTER TABLE users ADD COLUMN username TEXT');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)');

  ensureAuthorizedUser();
  enforceSessionEpoch();
}

/**
 * Global logout on token-version change:
 * When JWT_TOKEN_VERSION is bumped, every stored session row is destroyed and
 * the new epoch is recorded. Combined with the `tv` claim check in the JWT
 * verifier, this invalidates every token issued under older versions.
 */
function enforceSessionEpoch() {
  const current = String(JWT_TOKEN_VERSION);
  const stored = db.prepare("SELECT value FROM app_meta WHERE key = 'jwt_token_version'").get();

  if (!stored || stored.value !== current) {
    db.prepare('DELETE FROM sessions').run();
    db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('jwt_token_version', ?)").run(current);
  }
}

/**
 * Enforce the single-account policy:
 *  - Every other account and its sessions/data are removed.
 *  - The authorized account is created (or repaired) with a bcrypt hash of the
 *    server-side configured password.
 */
function ensureAuthorizedUser() {
  const username = AUTH_USERNAME;

  // Remove any legacy / non-authorized accounts. Sessions, brands, tasks and
  // transactions are deleted via ON DELETE CASCADE.
  db.prepare('DELETE FROM users WHERE username IS NULL OR LOWER(username) != ?').run(username);

  let user = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(username);

  if (!user) {
    const userId = uuidv4();
    const hash = bcrypt.hashSync(AUTH_PASSWORD, 12);
    db.prepare(`
      INSERT INTO users (id, username, email, password_hash, full_name, phone, country_code, role, balance_credits, seller_code, categories_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      username,
      `${username}@infyshopy.local`,
      hash,
      'Aman Malik',
      '',
      '+91',
      'owner',
      20,
      'INFY-AMAN',
      JSON.stringify(['Sarees', 'Kurtis'])
    );
    user = getUserById(userId);
  } else if (!bcrypt.compareSync(AUTH_PASSWORD, user.password_hash)) {
    // Credentials are fixed by server configuration; keep the stored hash in sync.
    const hash = bcrypt.hashSync(AUTH_PASSWORD, 12);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(hash, user.id);
    user = getUserById(user.id);
  }

  // Drop any lingering sessions that do not belong to the authorized account.
  db.prepare('DELETE FROM sessions WHERE user_id != ?').run(user.id);

  // Seed initial brands for the authorized account once.
  const brandCount = db.prepare('SELECT COUNT(*) as count FROM brands WHERE user_id = ?').get(user.id).count;
  if (brandCount === 0) {
    const insertBrand = db.prepare('INSERT INTO brands (id, user_id, brand_name, manufacturer, packer, hsn_code, gst_percent) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const defaultBrands = ['Madhu Saree', 'Infyshopy', 'Being Stylo', 'Maa Ambey', 'Smart Biz'];
    for (const b of defaultBrands) {
      insertBrand.run(uuidv4(), user.id, b, 'Textile Atelier Surat / Delhi', 'Textile Atelier Surat / Delhi', '5407', 5.0);
    }
  }

  // Seed initial welcome transaction once.
  const txCount = db.prepare('SELECT COUNT(*) as count FROM wallet_transactions WHERE user_id = ?').get(user.id).count;
  if (txCount === 0) {
    db.prepare(`
      INSERT INTO wallet_transactions (id, user_id, type, amount, description, reference_id)
      VALUES (?, ?, 'credit', 20, 'Initial trial credits granted', 'SYS-WELCOME-20')
    `).run(uuidv4(), user.id);
  }
}

// User Helpers (all queries use bound parameters to prevent SQL injection)
function findUserByUsername(username) {
  return db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(String(username || ''));
}

function findUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(String(email || ''));
}

function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function updateUserCredits(userId, newBalance) {
  db.prepare('UPDATE users SET balance_credits = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(newBalance, userId);
}

// Session Helpers
function createSession(userId, token, expiresAt) {
  const id = uuidv4();
  db.prepare('INSERT INTO sessions (id, user_id, token, expires_at) VALUES (?, ?, ?, ?)').run(id, userId, token, expiresAt.toISOString());
  return { id, userId, token, expiresAt };
}

function findSessionByToken(token) {
  const session = db.prepare(`
    SELECT s.*, u.username, u.email, u.full_name, u.role, u.balance_credits, u.seller_code, u.phone, u.country_code
    FROM sessions s
    JOIN users u ON s.user_id = u.id
    WHERE s.token = ? AND datetime(s.expires_at) > datetime('now')
  `).get(token);
  return session;
}

function deleteSession(token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

// Brand Helpers
function getBrandsByUserId(userId) {
  return db.prepare('SELECT * FROM brands WHERE user_id = ? ORDER BY created_at ASC').all(userId);
}

// Categories Helpers
function getCategories() {
  return db.prepare('SELECT * FROM categories ORDER BY is_ready DESC, name ASC').all();
}

// Tasks Helpers
function getPlanningTasks(userId) {
  return db.prepare('SELECT * FROM planning_tasks WHERE user_id = ? ORDER BY created_at DESC').all(userId);
}

function createPlanningTask(userId, { master_sku, category = 'saree', target_price = 0, assigned_to = 'Unassigned', target_date = '' }) {
  const id = uuidv4();
  db.prepare(`
    INSERT INTO planning_tasks (id, user_id, assigned_to, master_sku, category, target_price, target_date)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, assigned_to, master_sku, category, target_price, target_date);
  return db.prepare('SELECT * FROM planning_tasks WHERE id = ?').get(id);
}

// Stock Helpers
function getStock(userId) {
  return db.prepare('SELECT * FROM inventory_stock WHERE user_id = ? ORDER BY last_updated DESC').all(userId);
}

function getMetrics(userId) {
  const productsCount = db.prepare('SELECT COUNT(*) as count FROM master_products WHERE user_id = ?').get(userId)?.count || 0;
  const batchesCount = db.prepare('SELECT COUNT(*) as count FROM listing_batches WHERE user_id = ?').get(userId)?.count || 0;
  const stockSum = db.prepare('SELECT SUM(stock_quantity) as total FROM inventory_stock WHERE user_id = ?').get(userId)?.total || 0;
  const tasksCount = db.prepare('SELECT COUNT(*) as count FROM planning_tasks WHERE user_id = ?').get(userId)?.count || 0;
  return {
    productsCount,
    batchesCount,
    stockSum: Number(stockSum) || 0,
    tasksCount
  };
}

function updateStock(userId, master_sku, quantity) {
  const existing = db.prepare('SELECT * FROM inventory_stock WHERE user_id = ? AND master_sku = ?').get(userId, master_sku);
  if (existing) {
    db.prepare('UPDATE inventory_stock SET stock_quantity = ?, last_updated = CURRENT_TIMESTAMP WHERE id = ?').run(quantity, existing.id);
  } else {
    db.prepare(`
      INSERT INTO inventory_stock (id, user_id, master_sku, stock_quantity)
      VALUES (?, ?, ?, ?)
    `).run(uuidv4(), userId, master_sku, quantity);
  }
}

// Transactions
function getTransactions(userId) {
  return db.prepare('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC').all(userId);
}

function addTransaction(userId, { type, amount, description, reference_id }) {
  const id = uuidv4();
  db.prepare(`
    INSERT INTO wallet_transactions (id, user_id, type, amount, description, reference_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, userId, type, amount, description, reference_id || uuidv4());
}

// Initialize tables and seeds on load
initDb();

module.exports = {
  db,
  initDb,
  findUserByUsername,
  findUserByEmail,
  getUserById,
  updateUserCredits,
  createSession,
  findSessionByToken,
  deleteSession,
  getBrandsByUserId,
  getCategories,
  getPlanningTasks,
  createPlanningTask,
  getStock,
  updateStock,
  getMetrics,
  getTransactions,
  addTransaction
};

