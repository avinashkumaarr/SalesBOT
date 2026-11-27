/**
 * Utility: productUrls.js
 * Strict store-scoped URL resolver for SalesBOT web frontend.
 * Ensures each store button only opens URLs belonging to that exact store and product,
 * rejecting mismatched legacy/cross-store URLs and falling back to that store's search page.
 */

import { API_BASE } from './apiConfig';

const STORE_DOMAINS = {
  amazon: ['amazon.in', 'amazon.com', 'amzn.in', 'amzn.to'],
  flipkart: ['flipkart.com', 'fkrt.it'],
  croma: ['croma.com'],
  reliance: ['reliancedigital.in'],
  vijay: ['vijaysales.com'],
  cliq: ['tatacliq.com'],
};

const LEGACY_MISMATCH_PATTERNS = [
  { pattern: /\bB0CQG5C384\b/i, requiredTokens: ['redmi', 'note 13'] },
  { pattern: /\bB0CYT2PKZ7\b/i, requiredTokens: ['oneplus', 'nord'] },
  { pattern: /\bB0CHX1W1XY\b/i, requiredTokens: ['iphone'] },
  { pattern: /\bB0B3ULKYFT\b/i, requiredTokens: ['macbook'] },
  { pattern: /\bB0C81NJ93V\b/i, requiredTokens: ['bravia', 'c81nj93v'] },
  { pattern: /\bB0B5LVPNGX\b/i, requiredTokens: ['watch'] },
  { pattern: /\bB09XS7JWHH\b/i, requiredTokens: ['sony', 'wh-1000xm', 'headphone', 'earbud'] },
  { pattern: /\bB0C8PYZ6PZ\b/i, requiredTokens: ['aspire go'] },
  { pattern: /\bB0C1GGPRQ6\b/i, requiredTokens: ['vivobook go'] },
  { pattern: /\bB09U55H2LN\b/i, requiredTokens: ['hp 15s'] },
  { pattern: /\bB0BY8MCQDF\b/i, requiredTokens: ['ideapad slim 3'] },
  { pattern: /\bB0C1GJX9S6\b/i, requiredTokens: ['vivobook 16x'] },
  { pattern: /\bB032932428\b/i, requiredTokens: ['lenovo v15'] },
  { pattern: /\bB0C1GHKX58\b/i, requiredTokens: ['vivobook 15'] },
  { pattern: /\bB0C3RGT964\b/i, requiredTokens: ['pavilion 15'] },
  { pattern: /\bB0CS5X85D3\b/i, requiredTokens: ['galaxy book'] },
  { pattern: /\bB0C4TW7328\b/i, requiredTokens: ['tuf gaming'] },
  { pattern: /\bitm170d9f8c2ec9c\b/i, requiredTokens: ['s24'] },
  { pattern: /\bitm53406323a31c5\b/i, requiredTokens: ['redmi', 'note 13'] },
  { pattern: /\bitm5a09089114afb\b/i, requiredTokens: ['nord'] },
  { pattern: /\bitmc2732c112aeb1\b/i, requiredTokens: ['macbook'] },
  { pattern: /\bitm6ac6226162310\b/i, requiredTokens: ['iphone 15'] },
  { pattern: /\bitmc758509c31406\b/i, requiredTokens: ['iphone 15'] },
  { pattern: /\bitmce4a7a94d0b35\b/i, requiredTokens: ['xiaomi', 'x series'] },
  { pattern: /\bitm0da6a82c011e2\b/i, requiredTokens: ['ideapad slim 3'] },
  { pattern: /\bitm078f4ceaf6192\b/i, requiredTokens: ['ideapad slim 5'] },
  { pattern: /\bitm6d6cfd664548d\b/i, requiredTokens: ['lenovo v15'] },
  { pattern: /\bitm1a5d0f3c186e9\b/i, requiredTokens: ['vivobook 15'] },
  { pattern: /\bitm0401d7a79d36b\b/i, requiredTokens: ['hp', '15s'] },
  { pattern: /\bitmced48723a6140\b/i, requiredTokens: ['victus'] },
  { pattern: /\bitm41805e11ae84c\b/i, requiredTokens: ['aspire lite'] },
  { pattern: /\/dp\/B0\d{8}\b/i, requiredTokens: ['__never_match__'] },
];

const hasCategoryMismatch = (url, product) => {
  const titleLower = (typeof product === 'string' ? product : product?.title || product?.name || '').toLowerCase();
  const catLower = (typeof product === 'object' ? product?.category || '' : '').toLowerCase();
  const urlLower = url.toLowerCase();
  const isTvProduct = catLower.includes('tv') || /\b(tv|television|qled|oled|uhd)\b/.test(titleLower);
  if (isTvProduct && /\b(laptop|notebook|macbook|smartphone|mobile|galaxy-s\d+|redmi-note|iphone|earbuds|smartwatch)\b/.test(urlLower)) {
    return true;
  }
  return false;
};

const getStoreKey = (storeName) => {
  const lower = (storeName || '').toLowerCase();
  for (const key of Object.keys(STORE_DOMAINS)) {
    if (lower.includes(key)) return key;
  }
  return 'amazon';
};

const getCleanQuery = (product) => {
  const raw =
    typeof product === 'string'
      ? product
      : product?.title || product?.name || product?.productName || 'electronics';
  return raw
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 12)
    .join(' ')
    .replace(/\s+-\s*\d*$/g, '')
    .trim();
};

export const isDirectProductUrl = (url) => {
  if (!url || typeof url !== 'string' || !url.startsWith('http')) return false;

  const lower = url.toLowerCase();
  if (lower.includes('localhost') || lower.includes('127.0.0.1') || lower.includes('/redirect')) {
    return false;
  }
  if (
    (lower.includes('amazon.') && (lower.includes('/s?k=') || lower.includes('/s/ref=') || lower.includes('/search'))) ||
    (lower.includes('flipkart.') && (lower.includes('/search?q=') || lower.includes('/search?p='))) ||
    (lower.includes('reliancedigital.') && (lower.includes('/products?q=') || lower.includes('/search'))) ||
    lower.includes('/search')
  ) {
    return false;
  }

  const cleanUrl = lower.replace(/https?:\/\//, '').replace(/www\./, '').replace(/\/$/, '');
  const roots = ['amazon.in', 'amazon.com', 'flipkart.com', 'croma.com', 'reliancedigital.in', 'vijaysales.com', 'tatacliq.com'];
  return !roots.includes(cleanUrl);
};

export const isLinkValidForStore = (url, storeName, product) => {
  if (!url || typeof url !== 'string' || !isDirectProductUrl(url)) return false;

  let hostname = '';
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }

  const storeKey = getStoreKey(storeName);
  const allowedDomains = STORE_DOMAINS[storeKey] || [];
  if (!allowedDomains.some((d) => hostname === d || hostname.endsWith(`.${d}`))) {
    return false;
  }

  const titleLower = (typeof product === 'string' ? product : product?.title || product?.name || '').toLowerCase();
  if (titleLower) {
    if (hasCategoryMismatch(url, product)) return false;
    for (const rule of LEGACY_MISMATCH_PATTERNS) {
      if (rule.pattern.test(url)) {
        const matchesExpected = rule.requiredTokens.every((t) => titleLower.includes(t));
        if (!matchesExpected) return false;
      }
    }
  }

  return true;
};

export const extractProductId = (product) => {
  if (!product) return null;
  if (typeof product === 'string') {
    if (!product.toLowerCase().includes('amazon.')) return null;
    const m = product.match(/\/dp\/(B0[0-9A-Z]{8})\b/i);
    if (m && !/^B0\d{8}$/i.test(m[1])) return m[1].toUpperCase();
    return null;
  }
  if (typeof product.asin === 'string' && /^B0[0-9A-Z]{8}$/i.test(product.asin) && !/^B0\d{8}$/i.test(product.asin)) {
    return product.asin.toUpperCase();
  }

  const urlsToCheck = [
    product.amazonLink,
    product.link,
    product.product_link,
    product.productUrl,
    ...(Array.isArray(product.stores) ? product.stores.map((s) => s?.link) : []),
  ].filter(Boolean);

  for (const url of urlsToCheck) {
    if (typeof url !== 'string') continue;
    if (url.toLowerCase().includes('amazon.') && isLinkValidForStore(url, 'Amazon India', product)) {
      const asinMatch = url.match(/\/dp\/(B0[0-9A-Z]{8})\b/i);
      if (asinMatch && !/^B0\d{8}$/i.test(asinMatch[1])) return asinMatch[1].toUpperCase();
    }
  }
  return null;
};

export const extractFlipkartId = (product) => {
  if (!product) return null;
  if (product.flipkartId) return product.flipkartId;
  if (product.id && String(product.id).startsWith('itm')) return product.id;

  const urlsToCheck = [
    product.flipkartLink,
    product.link,
    product.product_link,
    product.productUrl,
    ...(Array.isArray(product.stores) ? product.stores.map((s) => s?.link) : []),
  ].filter(Boolean);

  for (const url of urlsToCheck) {
    if (typeof url !== 'string') continue;
    if (isLinkValidForStore(url, 'Flipkart', product)) {
      const itmMatch = url.match(/\b(itm[0-9a-z]{10,20})\b/i);
      if (itmMatch) return { id: itmMatch[1], url };
    }
  }
  return null;
};

export const generateCanonicalStoreUrl = (product, storeName) => {
  if (!product) return 'https://www.amazon.in';
  const q = encodeURIComponent(getCleanQuery(product));
  const storeKey = getStoreKey(storeName);

  switch (storeKey) {
    case 'flipkart':
      return `https://www.flipkart.com/search?q=${q}`;
    case 'croma':
      return `https://www.croma.com/searchB?q=${q}%3Arelevance`;
    case 'reliance':
      return `https://www.reliancedigital.in/products?q=${q}`;
    case 'vijay':
      return `https://www.vijaysales.com/search?q=${q}`;
    case 'cliq':
      return `https://www.tatacliq.com/search/?searchCategory=all&text=${q}`;
    case 'amazon':
    default:
      return `https://www.amazon.in/s?k=${q}`;
  }
};

export const getAmazonProductUrl = (product) => {
  if (!product) return 'https://www.amazon.in';
  if (typeof product === 'string') {
    if (isLinkValidForStore(product, 'Amazon India')) return product;
    return generateCanonicalStoreUrl(product, 'Amazon India');
  }

  const stores = product.stores || product.multiStorePrices || [];
  const amazonStoreLinks = Array.isArray(stores)
    ? stores.filter((s) => (s.name || s.store || '').toLowerCase().includes('amazon')).map((s) => s.link)
    : [];

  const candidates = [
    product.amazonLink,
    product.link,
    product.product_link,
    product.productUrl,
    product.url,
    ...amazonStoreLinks,
  ];

  for (const url of candidates) {
    if (isLinkValidForStore(url, 'Amazon India', product)) return url;
  }

  const asin = extractProductId(product);
  if (asin) {
    const dpUrl = `https://www.amazon.in/dp/${asin}`;
    if (isLinkValidForStore(dpUrl, 'Amazon India', product)) return dpUrl;
  }

  return generateCanonicalStoreUrl(product, 'Amazon India');
};

export const getFlipkartProductUrl = (product) => {
  if (!product) return 'https://www.flipkart.com';
  if (typeof product === 'string') {
    if (isLinkValidForStore(product, 'Flipkart')) return product;
    return generateCanonicalStoreUrl(product, 'Flipkart');
  }

  const stores = product.stores || product.multiStorePrices || [];
  const flipkartStoreLinks = Array.isArray(stores)
    ? stores.filter((s) => (s.name || s.store || '').toLowerCase().includes('flipkart')).map((s) => s.link)
    : [];

  const candidates = [
    product.flipkartLink,
    product.link,
    product.product_link,
    product.productUrl,
    product.url,
    ...flipkartStoreLinks,
  ];

  for (const url of candidates) {
    if (isLinkValidForStore(url, 'Flipkart', product)) return url;
  }

  const flipkartInfo = extractFlipkartId(product);
  if (flipkartInfo?.url && isLinkValidForStore(flipkartInfo.url, 'Flipkart', product)) {
    return flipkartInfo.url;
  }

  return generateCanonicalStoreUrl(product, 'Flipkart');
};

export const getStoreProductUrl = (product, store) => {
  if (!product && !store) return 'https://www.amazon.in';

  const storeName = typeof store === 'string' ? store : (store?.name || store?.store || 'Amazon India');
  const lowerName = storeName.toLowerCase();

  if (store && typeof store === 'object' && isLinkValidForStore(store.link, storeName, product)) {
    return store.link;
  }

  if (lowerName.includes('amazon')) return getAmazonProductUrl(product);
  if (lowerName.includes('flipkart')) return getFlipkartProductUrl(product);

  const storeKey = getStoreKey(storeName);
  const directMap = {
    croma: product?.cromaLink,
    reliance: product?.relianceLink,
    vijay: product?.vijayLink,
    cliq: product?.cliqLink,
  };
  if (isLinkValidForStore(directMap[storeKey], storeName, product)) {
    return directMap[storeKey];
  }
  if (isLinkValidForStore(product?.productUrl, storeName, product)) {
    return product.productUrl;
  }

  return generateCanonicalStoreUrl(product, storeName);
};

const resolvedUrlCache = new Map();

/**
 * Resolve the direct store product page via backend `/api/products/redirect-store`
 * whenever the synchronous store URL is only a search fallback.
 */
export const resolveStoreUrlAsync = async (product, store, timeoutMs = 4500) => {
  const storeName = typeof store === 'string' ? store : (store?.name || store?.store || 'Amazon India');
  const syncUrl = getStoreProductUrl(product, store);
  if (isDirectProductUrl(syncUrl)) return syncUrl;

  const productName = getCleanQuery(product);
  const genericSingleWord = productName.split(/\s+/).filter(Boolean).length < 2;
  if (!productName || genericSingleWord) return syncUrl;

  const cacheKey = `${productName.toLowerCase()}::${getStoreKey(storeName)}`;
  if (resolvedUrlCache.has(cacheKey)) {
    return resolvedUrlCache.get(cacheKey);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const endpoint = `${API_BASE}/products/redirect-store?productName=${encodeURIComponent(productName)}&store=${encodeURIComponent(storeName)}&format=json`;
    const res = await fetch(endpoint, { signal: controller.signal });
    if (res.ok) {
      const data = await res.json();
      const candidate = data?.url;
      if (candidate && isLinkValidForStore(candidate, storeName, product)) {
        resolvedUrlCache.set(cacheKey, candidate);
        return candidate;
      }
    }
  } catch {
    // Fall back gracefully to store-scoped search URL
  } finally {
    clearTimeout(timer);
  }

  return syncUrl;
};
