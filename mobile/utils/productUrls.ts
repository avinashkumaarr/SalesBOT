/**
 * productUrls.ts — Strict store-scoped URL resolver for SalesBOT mobile app.
 * Ensures each store button only opens URLs belonging to that exact store and product,
 * rejecting mismatched legacy/cross-store URLs and falling back to that store's search page.
 */

import { BASE_URL } from './api';

const STORE_DOMAINS: Record<string, string[]> = {
  amazon: ['amazon.in', 'amazon.com', 'amzn.in', 'amzn.to'],
  flipkart: ['flipkart.com', 'fkrt.it'],
  croma: ['croma.com'],
  reliance: ['reliancedigital.in'],
  vijay: ['vijaysales.com'],
  cliq: ['tatacliq.com'],
};

// Legacy hardcoded fallback IDs from older backend versions that can be misassigned across categories
const LEGACY_MISMATCH_PATTERNS: { pattern: RegExp; requiredTokens: string[] }[] = [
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
  // Reject fabricated numeric-only hash ASINs (e.g. B020774578)
  { pattern: /\/dp\/B0\d{8}\b/i, requiredTokens: ['__never_match__'] },
];

const hasCategoryMismatch = (url: string, product: any): boolean => {
  const titleLower = (typeof product === 'string' ? product : product?.title || product?.name || '').toLowerCase();
  const catLower = (typeof product === 'object' ? product?.category || '' : '').toLowerCase();
  const urlLower = url.toLowerCase();
  const isTvProduct = catLower.includes('tv') || /\b(tv|television|qled|oled|uhd)\b/.test(titleLower);
  if (isTvProduct && /\b(laptop|notebook|macbook|smartphone|mobile|galaxy-s\d+|redmi-note|iphone|earbuds|smartwatch)\b/.test(urlLower)) {
    return true;
  }
  return false;
};

const getStoreKey = (storeName: string): string => {
  const lower = (storeName || '').toLowerCase();
  for (const key of Object.keys(STORE_DOMAINS)) {
    if (lower.includes(key)) return key;
  }
  return 'amazon';
};

const getCleanQuery = (product: any): string => {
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

export const isDirectProductUrl = (url?: string | null): boolean => {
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

export const isLinkValidForStore = (url: unknown, storeName: string, product?: any): boolean => {
  if (typeof url !== 'string' || !isDirectProductUrl(url)) return false;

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

export const buildStoreSearchUrl = (product: any, storeName: string): string => {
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

export const extractProductId = (product: any): string | null => {
  if (!product) return null;
  if (typeof product === 'string') {
    if (!product.toLowerCase().includes('amazon.')) return null;
    const m = product.match(/\/dp\/(B0[A-Z0-9]{8})\b/i);
    if (m && !/^B0\d{8}$/i.test(m[1])) return m[1].toUpperCase();
    return null;
  }
  if (typeof product.asin === 'string' && /^B0[A-Z0-9]{8}$/i.test(product.asin) && !/^B0\d{8}$/i.test(product.asin)) {
    return product.asin.toUpperCase();
  }
  const urlFields = [product.amazonLink, product.productUrl, product.link, product.url];
  for (const v of urlFields) {
    if (typeof v === 'string' && v.toLowerCase().includes('amazon.') && isLinkValidForStore(v, 'Amazon India', product)) {
      const m = v.match(/\/dp\/(B0[A-Z0-9]{8})\b/i);
      if (m && !/^B0\d{8}$/i.test(m[1])) return m[1].toUpperCase();
    }
  }
  return null;
};

export const getAmazonProductUrl = (product: any): string => {
  if (!product) return 'https://www.amazon.in';
  if (typeof product === 'string') {
    if (isLinkValidForStore(product, 'Amazon India')) return product;
    return buildStoreSearchUrl(product, 'Amazon India');
  }

  const candidates = [
    product.amazonLink,
    product.link,
    product.product_link,
    product.productUrl,
    product.url,
    ...(Array.isArray(product.stores)
      ? product.stores
          .filter((s: any) => (s?.name || s?.store || '').toLowerCase().includes('amazon'))
          .map((s: any) => s?.link)
      : []),
  ];

  for (const url of candidates) {
    if (isLinkValidForStore(url, 'Amazon India', product)) {
      return url;
    }
  }

  const asin = extractProductId(product);
  if (asin) {
    const dpUrl = `https://www.amazon.in/dp/${asin}`;
    if (isLinkValidForStore(dpUrl, 'Amazon India', product)) return dpUrl;
  }

  return buildStoreSearchUrl(product, 'Amazon India');
};

export const getFlipkartProductUrl = (product: any): string => {
  if (!product) return 'https://www.flipkart.com';
  if (typeof product === 'string') {
    if (isLinkValidForStore(product, 'Flipkart')) return product;
    return buildStoreSearchUrl(product, 'Flipkart');
  }

  const candidates = [
    product.flipkartLink,
    product.link,
    product.product_link,
    product.productUrl,
    product.url,
    ...(Array.isArray(product.stores)
      ? product.stores
          .filter((s: any) => (s?.name || s?.store || '').toLowerCase().includes('flipkart'))
          .map((s: any) => s?.link)
      : []),
  ];

  for (const url of candidates) {
    if (isLinkValidForStore(url, 'Flipkart', product)) {
      return url;
    }
  }

  return buildStoreSearchUrl(product, 'Flipkart');
};

export const getStoreProductUrl = (product: any, store: any): string => {
  if (!product && !store) return 'https://www.amazon.in';

  const storeName = typeof store === 'string' ? store : (store?.name || store?.store || 'Amazon India');
  const lowerStore = storeName.toLowerCase();

  // Only accept an inline store.link if it genuinely belongs to that store and matches the product
  if (store && typeof store === 'object' && isLinkValidForStore(store.link, storeName, product)) {
    return store.link;
  }

  if (lowerStore.includes('amazon')) return getAmazonProductUrl(product);
  if (lowerStore.includes('flipkart')) return getFlipkartProductUrl(product);

  // Check store-specific fields on the product object before falling back to that store's search URL
  const fieldMap: Record<string, string | undefined> = {
    croma: product?.cromaLink,
    reliance: product?.relianceLink,
    vijay: product?.vijayLink,
    cliq: product?.cliqLink,
  };
  const storeKey = getStoreKey(storeName);
  const directField = fieldMap[storeKey];
  if (isLinkValidForStore(directField, storeName, product)) {
    return directField as string;
  }
  if (isLinkValidForStore(product?.productUrl, storeName, product)) {
    return product.productUrl;
  }

  return buildStoreSearchUrl(product, storeName);
};

const KNOWN_BRANDS = [
  'samsung', 'lg', 'sony', 'xiaomi', 'redmi', 'oneplus', 'apple', 'lenovo',
  'asus', 'hp', 'acer', 'dell', 'msi', 'tcl', 'hisense', 'haier', 'sansui',
  'coocaa', 'vizio', 'vu', 'thomson', 'motorola', 'realme', 'iqoo', 'vivo',
  'oppo', 'google', 'nothing', 'poco', 'boat', 'jbl', 'bose',
];

const STOP_WORDS = new Set([
  'with', 'and', 'for', 'the', 'edition', 'series', 'new', 'in', 'of', 'on',
  'to', 'by', 'from', 'all', 'best', 'buy', 'online', 'india', 'price',
  'inch', 'inches', 'cm', 'smart', 'led', 'ultra', 'hd', 'full', 'pro',
]);

const ACCESSORY_WORDS = [
  'remote', 'wall mount', 'mount', 'bracket', 'stand', 'cover', 'case',
  'tempered', 'screen guard', 'protector', 'skin', 'sleeve', 'adapter',
  'charger', 'cable', 'replacement',
];

const mobileCache = new Map<string, string>();

const normalizeForScore = (text: string) =>
  text
    .toLowerCase()
    .replace(/(\d+)\s*(?:inches|inch|")/g, '$1 inch')
    .replace(/\btelevision\b/g, 'tv')
    .replace(/\buhd\b|\bultra\s*hd\b/g, '4k')
    .replace(/\bnotebook\b/g, 'laptop')
    .replace(/\bsmartphone\b|\bmobile\b/g, 'phone')
    .replace(/[^\w\s.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const scoreMatch = (targetTitle: string, candidateUrl: string, storeName: string): number => {
  if (!isLinkValidForStore(candidateUrl, storeName, targetTitle)) return -1;
  let slug = '';
  try {
    slug = new URL(candidateUrl).pathname.replace(/[/-]+/g, ' ');
  } catch {
    return -1;
  }

  const targetNorm = normalizeForScore(targetTitle);
  const candNorm = normalizeForScore(slug);

  const targetIsAcc = ACCESSORY_WORDS.some((w) => targetNorm.includes(w));
  if (!targetIsAcc && ACCESSORY_WORDS.some((w) => candNorm.includes(w))) return -1;

  const targetTokens = new Set(targetNorm.split(/\s+/).filter((t) => t.length > 1 && !STOP_WORDS.has(t)));
  const candTokens = new Set(candNorm.split(/\s+/).filter((t) => t.length > 1 && !STOP_WORDS.has(t)));

  const targetBrand = KNOWN_BRANDS.find((b) => targetNorm.includes(b)) || null;
  const candBrand = KNOWN_BRANDS.find((b) => candNorm.includes(b)) || null;
  if (targetBrand && candBrand && targetBrand !== candBrand && !candTokens.has(targetBrand)) return -1;

  let overlap = 0;
  for (const t of targetTokens) {
    if (candTokens.has(t)) overlap++;
  }
  const union = new Set([...targetTokens, ...candTokens]).size || 1;
  const recall = targetTokens.size > 0 ? overlap / targetTokens.size : 0;
  const jaccard = overlap / union;
  const textScore = 0.65 * recall + 0.35 * jaccard;

  let weighted = 0.55 * textScore;
  let weightSum = 0.55;

  if (targetBrand) {
    weighted += 0.25 * (candBrand === targetBrand || candTokens.has(targetBrand) ? 1 : 0);
    weightSum += 0.25;
  }

  const sizesTarget: string[] = targetNorm.match(/\b(\d{2})\s*(?:inch|cm)\b/g) || [];
  const sizesCand: string[] = candNorm.match(/\b(\d{2})\s*(?:inch|cm)\b/g) || [];
  if (sizesTarget.length > 0) {
    const matched = sizesTarget.some((s) => sizesCand.includes(s)) ? 1 : 0;
    weighted += 0.20 * matched;
    weightSum += 0.20;
  }

  return weighted / weightSum;
};

/**
 * Resolve a direct product detail URL asynchronously on click when the current link is a search fallback.
 */
export const resolveStoreUrlAsync = async (product: any, store: any): Promise<string> => {
  const syncUrl = getStoreProductUrl(product, store);
  const storeName = typeof store === 'string' ? store : (store?.name || store?.store || 'Amazon India');

  if (isDirectProductUrl(syncUrl) && isLinkValidForStore(syncUrl, storeName, product)) {
    return syncUrl;
  }

  const query = getCleanQuery(product);
  const storeKey = getStoreKey(storeName);
  const cacheKey = `${storeKey}:${query.toLowerCase()}`;
  const cached = mobileCache.get(cacheKey);
  if (cached) return cached;

  // 1. Ask backend direct-link resolver (?format=json) if supported
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2800);
    const backendRoot = BASE_URL.replace(/\/api$/, '');
    const res = await fetch(
      `${backendRoot}/api/products/redirect?store=${encodeURIComponent(storeName)}&title=${encodeURIComponent(query)}&format=json`,
      { signal: ctrl.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (data?.url && isLinkValidForStore(data.url, storeName, product)) {
        mobileCache.set(cacheKey, data.url);
        return data.url;
      }
    }
  } catch {
    // Fall through cleanly if backend resolver is unavailable or still deploying
  }

  // 2. Direct on-device Flipkart SSR candidate matching (works immediately without backend changes)
  if (storeKey === 'flipkart') {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3200);
      const res = await fetch(`https://www.flipkart.com/search?q=${encodeURIComponent(query)}`, {
        signal: ctrl.signal,
        headers: { 'Accept-Language': 'en-IN,en;q=0.9' },
      });
      clearTimeout(timer);
      if (res.ok) {
        const html = await res.text();
        const re = /href="(\/[^"?#]+\/p\/(itm[a-zA-Z0-9]+)([^"]*))"/g;
        const seen = new Set<string>();
        let bestUrl: string | null = null;
        let bestScore = -1;
        let m: RegExpExecArray | null;
        while ((m = re.exec(html)) !== null && seen.size < 12) {
          const full = m[1].replace(/&amp;/g, '&');
          const base = full.split('?')[0];
          const pidM = (m[3] || '').match(/(?:^\?|&)pid=([A-Z0-9]+)/i);
          const dedupe = `${m[2]}:${pidM?.[1] || ''}`;
          if (seen.has(dedupe)) continue;
          seen.add(dedupe);
          const candidateUrl = pidM ? `https://www.flipkart.com${base}?pid=${pidM[1]}` : `https://www.flipkart.com${base}`;
          const sc = scoreMatch(query, candidateUrl, 'Flipkart');
          if (sc > bestScore) {
            bestScore = sc;
            bestUrl = candidateUrl;
          }
        }
        if (bestUrl && bestScore >= 0.35) {
          mobileCache.set(cacheKey, bestUrl);
          return bestUrl;
        }
      }
    } catch {
      // Fall through to search URL
    }
  }

  return syncUrl;
};

