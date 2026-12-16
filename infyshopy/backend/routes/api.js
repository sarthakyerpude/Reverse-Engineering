const express = require('express');
const path = require('path');
const fs = require('fs');
const {
  getBrandsByUserId,
  getCategories,
  getPlanningTasks,
  createPlanningTask,
  getStock,
  updateStock,
  updateUserCredits,
  addTransaction,
  getUserById,
  getMetrics
} = require('../db/database');
const { requireAuth } = require('../middleware/auth');
const excelService = require('../services/excelService');

const router = express.Router();

// Load persistent schema and brand config
const dataDir = path.join(__dirname, '..', 'data');
let schemaData = {};
let brandFixedConfig = {};

try {
  schemaData = JSON.parse(fs.readFileSync(path.join(dataDir, 'schema.json'), 'utf8'));
  brandFixedConfig = JSON.parse(fs.readFileSync(path.join(dataDir, 'brandFixedConfig.json'), 'utf8'));
} catch (e) {
  console.error('Warning: could not load schema.json/brandFixedConfig.json', e.message);
}

// In-memory active batches store
const activeBatches = new Map();

// All API endpoints require active authentication
router.use(requireAuth);

// GET /api/state
router.get('/state', (req, res) => {
  const rawCategory = String(req.headers['x-listing-category'] || req.query.category || 'saree');
  const category = rawCategory.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'saree';
  const brands = getBrandsByUserId(req.user.id);
  const user = getUserById(req.user.id);

  const state = {
    listingCategory: category,
    availableMarkets: ['MEESHO', 'FLIPKART', 'AMAZON', 'MYNTRA', 'SNAPDEAL', 'SMARTBIZ'],
    selectedMarkets: ['MEESHO', 'FLIPKART', 'AMAZON', 'MYNTRA', 'SNAPDEAL', 'SMARTBIZ'],
    portalImageChoices: null,
    amazonBatchChoice: null,
    snapdealRegistrations: [],
    brandFixedConfig: brandFixedConfig,
    schema: schemaData,
    products: [],
    rotations: [],
    batchDownloads: [],
    listingFiles: [],
    draft: null,
    brands: brands.map(b => ({
      id: b.id,
      name: b.brand_name,
      manufacturer: b.manufacturer,
      packer: b.packer,
      hsn: b.hsn_code,
      gst: b.gst_percent
    })),
    templates: {
      MEESHO: null,
      FLIPKART: null,
      AMAZON: null,
      MYNTRA: null,
      SNAPDEAL: null,
      SMARTBIZ: null
    },
    counters: { saree: 0, kurti: 0 },
    totalDownloads: 0,
    form: {},
    wallet: {
      balance: user ? user.balance_credits : req.user.balance,
      trial: false
    },
    preparedDownloads: {},
    wordRemoval: [],
    account: {
      username: req.user.username,
      role: req.user.role,
      sellerCode: req.user.sellerCode || 'INFY-773'
    },
    creditHistory: [],
    payment: { upi: 'infyshopy@icici', qrEnabled: true },
    creditPricing: { ratePerCredit: 10, minRecharge: 100 },
    accessPolicy: { allowMultipleDevices: true },
    accessUsage: { activeSessions: 1 },
    referenceVersion: '2.2.4'
  };

  return res.json(state);
});

// GET /api/overview
router.get('/overview', (req, res) => {
  const user = getUserById(req.user.id);
  const metrics = getMetrics(req.user.id);
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  const marketSummary = () => ({
    files: metrics.batchesCount,
    listings: metrics.productsCount,
    pending: 0,
    today: 0,
    planned: metrics.tasksCount,
    done: metrics.productsCount,
    uploaded: 0
  });

  return res.json({
    updated: now.toISOString(),
    today: todayStr,
    timeZone: 'Asia/Kolkata',
    isOwner: req.user.role === 'owner',
    balance: user ? user.balance_credits : req.user.balance,
    allListings: metrics.productsCount,
    files: metrics.batchesCount,
    totalStock: metrics.stockSum,
    creating: 0,
    inProgress: 0,
    issues: 0,
    done: metrics.productsCount,
    doneToday: 0,
    trackerToday: 0,
    trackerTotal: metrics.tasksCount,
    byMarket: {
      MEESHO: marketSummary(),
      FLIPKART: marketSummary(),
      AMAZON: marketSummary(),
      MYNTRA: marketSummary(),
      SNAPDEAL: marketSummary(),
      SMARTBIZ: marketSummary()
    }
  });
});

// GET /api/access/status
router.get('/access/status', (req, res) => {
  return res.json({
    ok: true,
    managed: false,
    sellerCode: req.user.sellerCode || 'INFY-773'
  });
});

// GET /api/cloudinary/status
router.get('/cloudinary/status', (req, res) => {
  return res.json({
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    configured: Boolean(process.env.CLOUDINARY_CLOUD_NAME),
    verifiedAt: null
  });
});

// GET /api/catalogs
router.get('/catalogs', (req, res) => {
  const brands = getBrandsByUserId(req.user.id).map(b => b.brand_name);
  const defaultList = brands.length > 0 ? brands : ['Madhu Saree', 'Infyshopy', 'Being Stylo', 'Maa Ambey'];

  return res.json({
    catalogs: [],
    targets: {
      MEESHO: defaultList,
      FLIPKART: defaultList,
      AMAZON: defaultList,
      MYNTRA: defaultList,
      SNAPDEAL: defaultList,
      SMARTBIZ: ['Smart Biz', ...defaultList]
    }
  });
});

// GET /api/portal-files
router.get('/portal-files', (req, res) => {
  const rawCategory = String(req.query.category || 'saree');
  const category = rawCategory.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'saree';
  return res.json({
    category,
    files: [],
    templates: {
      MEESHO: null,
      FLIPKART: null,
      AMAZON: null,
      MYNTRA: null,
      SNAPDEAL: null,
      SMARTBIZ: null
    }
  });
});

// GET /api/planning
router.get('/planning', (req, res) => {
  const brands = getBrandsByUserId(req.user.id);
  const tasks = getPlanningTasks(req.user.id);

  return res.json({
    isOwner: req.user.role === 'owner',
    ownerUsername: req.user.username,
    brandNames: brands.map(b => b.brand_name),
    brandProfiles: brands,
    pricingRules: null,
    tasks: tasks,
    members: [],
    device: null
  });
});

// POST /api/planning/create
router.post('/planning/create', (req, res) => {
  const { master_sku, category, target_price, assigned_to, target_date } = req.body;
  if (!master_sku || typeof master_sku !== 'string') {
    return res.status(400).json({ error: 'Master SKU is required' });
  }

  const parsedPrice = Number(target_price);
  const task = createPlanningTask(req.user.id, {
    master_sku: master_sku.slice(0, 120),
    category: (typeof category === 'string' ? category : 'saree').slice(0, 60),
    target_price: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0,
    assigned_to: (typeof assigned_to === 'string' ? assigned_to : 'Unassigned').slice(0, 120),
    target_date: (typeof target_date === 'string' ? target_date : '').slice(0, 40)
  });

  return res.json({ ok: true, task });
});

// GET /api/stock
router.get('/stock', (req, res) => {
  const items = getStock(req.user.id);
  return res.json({ ok: true, stock: items });
});

// POST /api/stock/update
router.post('/stock/update', (req, res) => {
  const { master_sku, quantity } = req.body;
  const parsedQuantity = Number(quantity);
  if (!master_sku || typeof master_sku !== 'string' || !Number.isFinite(parsedQuantity) || parsedQuantity < 0) {
    return res.status(400).json({ error: 'Valid Master SKU and non-negative quantity are required' });
  }

  const safeQuantity = Math.floor(parsedQuantity);
  updateStock(req.user.id, master_sku.slice(0, 120), safeQuantity);
  return res.json({ ok: true, message: 'Stock updated successfully', quantity: safeQuantity });
});

// POST /api/listings/sync - Universal Listing Preparation
router.post('/listings/sync', async (req, res) => {
  const { category = 'saree', form = {}, products = [], selectedMarkets } = req.body || {};
  const allowedMarketsList = ['MEESHO', 'FLIPKART', 'AMAZON', 'MYNTRA', 'SNAPDEAL', 'SMARTBIZ'];
  const requestedMarkets = Array.isArray(selectedMarkets) ? selectedMarkets : allowedMarketsList;
  const markets = [...new Set(
    requestedMarkets
      .map((m) => String(m).toUpperCase())
      .filter((m) => allowedMarketsList.includes(m))
  )];
  const safeCategory = String(category).replace(/[^a-z0-9_-]/gi, '').slice(0, 40).toLowerCase() || 'saree';
  const safeProducts = Array.isArray(products) ? products.slice(0, 2000) : [];
  const batchId = 'BATCH-' + Date.now();

  const transfers = {};
  for (const m of markets) {
    transfers[m] = {
      status: 'ready',
      error: null,
      downloadUrl: `/api/download/${m.toLowerCase()}/${batchId}`
    };
  }

  // Store batch in-memory for download streaming
  activeBatches.set(batchId, {
    category: safeCategory,
    form,
    products: safeProducts,
    markets,
    createdAt: new Date()
  });

  return res.json({
    ok: true,
    batchId,
    count: safeProducts.length,
    ready: markets.length,
    transfers,
    message: `All ${markets.length} listing files are ready. Next: Download Listing File.`
  });
});

// GET /api/download/:market/:batchId - Streams genuine marketplace Excel file
router.get('/download/:market/:batchId', async (req, res) => {
  const { market, batchId } = req.params;
  const normalizedMarket = String(market || '').toLowerCase();
  const allowedMarkets = ['meesho', 'flipkart', 'amazon', 'myntra', 'snapdeal', 'smartbiz'];

  if (!allowedMarkets.includes(normalizedMarket) || !/^BATCH-\d{10,20}$/.test(String(batchId || ''))) {
    return res.status(400).json({ error: 'Invalid marketplace or batch identifier' });
  }

  const user = getUserById(req.user.id);

  if (!user || user.balance_credits < 1) {
    return res.status(402).json({ error: 'Insufficient credits. Please recharge your wallet.' });
  }

  const batch = activeBatches.get(batchId) || {
    category: 'saree',
    form: {
      master_sku: 'INFY-SKU-' + Date.now().toString().slice(-4),
      title: 'Handcrafted Designer Pure Silk Saree with Blouse Piece',
      base_price: 1299,
      mrp: 2999,
      fabric: 'Pure Silk',
      color: 'Royal Blue',
      blouse_type: 'Separate Blouse Piece'
    }
  };

  try {
    const workbook = await excelService.generateMarketplaceWorkbook(normalizedMarket.toUpperCase(), batch.category, batch.form);
    
    // Debit 1 credit
    const newBalance = user.balance_credits - 1;
    updateUserCredits(user.id, newBalance);
    addTransaction(user.id, {
      type: 'debit',
      amount: 1,
      description: `Downloaded ${normalizedMarket.toUpperCase()} listing sheet`,
      reference_id: batchId
    });

    const safeCategory = String(batch.category || 'catalog').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'catalog';
    const filename = `${normalizedMarket}_${safeCategory}_catalog_${Date.now()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Excel compilation error:', err);
    return res.status(500).json({ error: 'Failed to compile marketplace spreadsheet: ' + err.message });
  }
});

// GET /api/gst/summary - Indian E-Commerce GST Engine
router.get('/gst/summary', (req, res) => {
  const rawTurnover = req.query.turnover !== undefined ? Number(req.query.turnover) : 50000;
  const taxableSupplies = Number.isFinite(rawTurnover) && rawTurnover >= 0
    ? Math.min(rawTurnover, 1e12)
    : 50000;
  const gstRate = 0.05; // 5% apparel GST
  const cgst = taxableSupplies * 0.025;
  const sgst = taxableSupplies * 0.025;
  const totalGstLiability = cgst + sgst;

  // 1% TCS Section 52 deduction across marketplaces
  const meeshoTcs = taxableSupplies > 0 ? (taxableSupplies * 0.4 * 0.01) : 0;
  const flipkartTcs = taxableSupplies > 0 ? (taxableSupplies * 0.35 * 0.01) : 0;
  const amazonTcs = taxableSupplies > 0 ? (taxableSupplies * 0.25 * 0.01) : 0;
  const totalTcsClaimable = meeshoTcs + flipkartTcs + amazonTcs;
  const netPayableTax = Math.max(0, totalGstLiability - totalTcsClaimable);

  return res.json({
    period: 'Current Financial Year',
    hasSales: taxableSupplies > 0,
    outputTax: {
      taxableSupplies,
      cgst,
      sgst,
      igst: 0,
      totalGstLiability
    },
    tcsUnderSection52: {
      meeshoTcs,
      flipkartTcs,
      amazonTcs,
      totalTcsClaimable
    },
    netPayableTax
  });
});

// POST /api/pnl/calculate - Net Margin & Pricing Calculator
router.post('/pnl/calculate', (req, res) => {
  const body = req.body || {};
  const toFinite = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const sellingPrice = Math.max(0, toFinite(body.sellingPrice, 999));
  const manufacturingCost = Math.max(0, toFinite(body.manufacturingCost, 350));
  const rtoPercent = Math.min(100, Math.max(0, toFinite(body.rtoPercent, 15)));
  const marketplaceInput = typeof body.marketplace === 'string' ? body.marketplace.toUpperCase() : 'FLIPKART';

  // Commission matrix (allowlist lookup — no dynamic property access from raw input)
  const commissions = {
    MEESHO: 0.0,
    FLIPKART: 0.12,
    AMAZON: 0.14,
    MYNTRA: 0.18,
    SNAPDEAL: 0.10,
    SMARTBIZ: 0.05
  };

  const marketplace = Object.prototype.hasOwnProperty.call(commissions, marketplaceInput)
    ? marketplaceInput
    : 'FLIPKART';
  const commRate = commissions[marketplace];
  const marketplaceCommission = sellingPrice * commRate;
  const packagingCost = 25;
  const forwardShipping = 65;
  const rtoReturnLoss = (forwardShipping * 1.5) * (rtoPercent / 100);

  const totalCost = manufacturingCost + packagingCost + marketplaceCommission + forwardShipping + rtoReturnLoss;
  const netProfit = sellingPrice - totalCost;
  const netMarginPercent = sellingPrice > 0 ? ((netProfit / sellingPrice) * 100).toFixed(1) : '0.0';

  return res.json({
    sellingPrice,
    manufacturingCost,
    marketplace,
    marketplaceCommission,
    packagingCost,
    forwardShipping,
    rtoLossAllocation: rtoReturnLoss.toFixed(2),
    totalCost: totalCost.toFixed(2),
    netProfit: netProfit.toFixed(2),
    netMarginPercent: Number(netMarginPercent)
  });
});

module.exports = router;

