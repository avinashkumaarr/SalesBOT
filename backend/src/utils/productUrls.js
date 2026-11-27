/**
 * Utility: productUrls.js
 * Strict store-scoped URL resolver for SalesBOT backend.
 * Ensures each store only receives URLs belonging to that store and matching the product,
 * and exports generateCanonicalStoreUrl cleanly for productController.redirectStore.
 */

const STORE_DOMAINS = {
  amazon: ['amazon.in', 'amazon.com', 'amzn.in', 'amzn.to'],
  flipkart: ['flipkart.com', 'fkrt.it'],
  croma: ['croma.com'],
  reliance: ['reliancedigital.in'],
  vijay: ['vijaysales.com'],
  cliq: ['tatacliq.com'],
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

const isDirectProductUrl = (url) => {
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

const isLinkValidForStore = (url, storeName) => {
  if (!url || typeof url !== 'string' || !isDirectProductUrl(url)) return false;
  let hostname = '';
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  const storeKey = getStoreKey(storeName);
  const allowedDomains = STORE_DOMAINS[storeKey] || [];
  return allowedDomains.some((d) => hostname === d || hostname.endsWith(`.${d}`));
};

const extractProductId = (product) => {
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
    if (url.toLowerCase().includes('amazon.') && isLinkValidForStore(url, 'Amazon India')) {
      const asinMatch = url.match(/\/dp\/(B0[0-9A-Z]{8})\b/i);
      if (asinMatch && !/^B0\d{8}$/i.test(asinMatch[1])) return asinMatch[1].toUpperCase();
    }
  }
  return null;
};

const extractFlipkartId = (product) => {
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
    if (isLinkValidForStore(url, 'Flipkart')) {
      const itmMatch = url.match(/\b(itm[0-9a-z]{10,20})\b/i);
      if (itmMatch) return { id: itmMatch[1], url };
    }
  }
  return null;
};

const generateCanonicalStoreUrl = (product, storeName) => {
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

const buildExactVariantQuery = (product) => getCleanQuery(product);

const getAmazonProductUrl = (product) => {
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
    if (isLinkValidForStore(url, 'Amazon India')) return url;
  }

  const asin = extractProductId(product);
  if (asin) return `https://www.amazon.in/dp/${asin}`;

  return generateCanonicalStoreUrl(product, 'Amazon India');
};

const getFlipkartProductUrl = (product) => {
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
    if (isLinkValidForStore(url, 'Flipkart')) return url;
  }

  const flipkartInfo = extractFlipkartId(product);
  if (flipkartInfo?.url && isLinkValidForStore(flipkartInfo.url, 'Flipkart')) {
    return flipkartInfo.url;
  }

  return generateCanonicalStoreUrl(product, 'Flipkart');
};

const getStoreProductUrl = (product, store) => {
  if (!product) return 'https://www.amazon.in';

  const storeName = typeof store === 'string' ? store : (store?.name || store?.store || 'Amazon India');
  const lowerName = storeName.toLowerCase();

  if (store && typeof store === 'object' && isLinkValidForStore(store.link, storeName)) {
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
  if (isLinkValidForStore(directMap[storeKey], storeName)) {
    return directMap[storeKey];
  }
  if (isLinkValidForStore(product?.productUrl, storeName)) {
    return product.productUrl;
  }

  return generateCanonicalStoreUrl(product, storeName);
};

module.exports = {
  getAmazonProductUrl,
  getFlipkartProductUrl,
  getStoreProductUrl,
  generateCanonicalStoreUrl,
  buildExactVariantQuery,
  extractProductId,
  extractFlipkartId,
  isDirectProductUrl,
  isLinkValidForStore,
};
