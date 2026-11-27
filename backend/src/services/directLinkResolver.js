/**
 * Direct Product Link Resolver & Weighted Product-Matching Algorithm
 *
 * Resolves exact direct product detail pages (Amazon /dp/..., Flipkart /p/itm...,
 * Croma, Reliance Digital, Vijay Sales, Tata CliQ) using:
 * 1. Verified merchant URLs from SerpAPI Google Immersive Product
 * 2. Live candidate extraction (Flipkart SSR search + SerpAPI site:<domain> Google search)
 * 3. Weighted Token, Brand, Model-Code & Spec Similarity Scoring with accessory/category gates
 * 4. 6-hour in-memory TTL cache to keep repeat lookups instant
 */

const {
  isDirectProductUrl,
  isLinkValidForStore,
  generateCanonicalStoreUrl,
} = require('../utils/productUrls');

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const resolvedUrlCache = new Map();

const KNOWN_BRANDS = [
  'samsung', 'lg', 'sony', 'xiaomi', 'redmi', 'oneplus', 'apple', 'lenovo',
  'asus', 'hp', 'acer', 'dell', 'msi', 'tcl', 'hisense', 'haier', 'sansui',
  'coocaa', 'vizio', 'vu', 'thomson', 'kodak', 'blaupunkt', 'toshiba',
  'panasonic', 'philips', 'motorola', 'realme', 'iqoo', 'vivo', 'oppo',
  'google', 'nothing', 'poco', 'boat', 'jbl', 'bose', 'sennheiser',
  'noise', 'fire-boltt', 'amazfit', 'garmin',
];

const STOP_WORDS = new Set([
  'with', 'and', 'for', 'the', 'edition', 'series', 'new', 'in', 'of', 'on',
  'to', 'by', 'from', 'all', 'best', 'buy', 'online', 'india', 'price',
  'inch', 'inches', 'cm', 'smart', 'led', 'ultra', 'hd', 'full', 'pro',
]);

const ACCESSORY_WORDS = [
  'remote', 'wall mount', 'mount', 'bracket', 'stand', 'cover', 'case',
  'tempered', 'screen guard', 'protector', 'skin', 'sleeve', 'adapter',
  'charger', 'cable', 'replacement', 'back cover', 'flip cover',
];

const STORE_DOMAIN_MAP = {
  amazon: 'amazon.in',
  flipkart: 'flipkart.com',
  croma: 'croma.com',
  reliance: 'reliancedigital.in',
  vijay: 'vijaysales.com',
  cliq: 'tatacliq.com',
};

const getStoreKey = (storeName = '') => {
  const lower = storeName.toLowerCase();
  for (const key of Object.keys(STORE_DOMAIN_MAP)) {
    if (lower.includes(key)) return key;
  }
  return 'amazon';
};

const normalizeText = (text = '') =>
  String(text)
    .toLowerCase()
    .replace(/(\d+)\s*(?:inches|inch|")/g, '$1 inch')
    .replace(/\btelevision\b/g, 'tv')
    .replace(/\buhd\b|\bultra\s*hd\b/g, '4k')
    .replace(/\bnotebook\b/g, 'laptop')
    .replace(/\bsmartphone\b|\bmobile\b/g, 'phone')
    .replace(/[^\w\s.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const extractSignals = (text = '') => {
  const norm = normalizeText(text);
  const rawTokens = norm.split(/\s+/).filter(Boolean);
  const tokens = new Set(rawTokens.filter((t) => t.length > 1 && !STOP_WORDS.has(t)));

  const brand = KNOWN_BRANDS.find((b) => rawTokens.includes(b) || norm.includes(`${b} `)) || null;

  // Model identifiers containing both letters & digits (e.g. ue86ah, jsw55ug23, x1504va, s24)
  const models = Array.from(
    new Set(
      (norm.match(/\b(?=[a-z0-9-]*\d)(?=[a-z0-9-]*[a-z])[a-z0-9-]{3,18}\b/g) || []).filter(
        (m) => !/^(4k|5g|4g|8gb|16gb|32gb|64gb|128gb|256gb|512gb|1tb|2tb|60hz|120hz|144hz|30w|20w|i3|i5|i7|i9)$/i.test(m)
      )
    )
  );

  // Key technical specs (sizes, RAM/storage, resolution, refresh rate)
  const specs = Array.from(
    new Set(
      norm.match(/\b(\d{2,3}\s*inch|\d{2,3}\s*cm|4k|fhd|qled|oled|amoled|5g|8gb|16gb|32gb|128gb|256gb|512gb|1tb|60hz|120hz|144hz|i3|i5|i7|ryzen\s*[3579]|m[1234])\b/g) || []
    )
  );

  // Screen sizes in inches/cm for mismatch detection
  const sizes = Array.from(new Set((norm.match(/\b(\d{2})\s*(?:inch|cm)\b/g) || []).map((s) => s.replace(/\s+/g, ''))));

  let category = 'general';
  if (/\b(tv|qled|oled|tizen|webos|bravia|roku|fire tv|google tv)\b/.test(norm)) category = 'tv';
  else if (/\b(laptop|macbook|ideapad|vivobook|pavilion|victus|inspiron|thinkpad|aspire|nitro|zenbook)\b/.test(norm)) category = 'laptop';
  else if (/\b(phone|iphone|galaxy\s*[sma]\d+|redmi\s*note|nord|pixel|iqoo)\b/.test(norm)) category = 'phone';
  else if (/\b(headphone|earbud|tws|airpods|speaker|soundbar)\b/.test(norm)) category = 'audio';
  else if (/\b(watch|smartwatch)\b/.test(norm)) category = 'watch';

  return { norm, tokens, brand, models, specs, sizes, category };
};

/**
 * Weighted Product-Entity Similarity Score in [0, 1], or -1 if rejected by hard gates.
 */
const scoreCandidateMatch = (targetTitle, candidateTitle, candidateUrl, storeName) => {
  if (!candidateUrl || !isDirectProductUrl(candidateUrl)) return -1;
  if (storeName && !isLinkValidForStore(candidateUrl, storeName)) return -1;

  const slugText = (() => {
    try {
      return new URL(candidateUrl).pathname.replace(/[/-]+/g, ' ');
    } catch {
      return '';
    }
  })();

  const target = extractSignals(targetTitle);
  const cand = extractSignals(`${candidateTitle || ''} ${slugText}`);

  // Gate 1: Reject accessories unless target explicitly asks for them
  const isAccessoryTarget = ACCESSORY_WORDS.some((w) => target.norm.includes(w));
  if (!isAccessoryTarget && ACCESSORY_WORDS.some((w) => cand.norm.includes(w))) {
    return -1;
  }

  // Gate 2: Reject explicit cross-category mismatches
  if (target.category !== 'general' && cand.category !== 'general' && target.category !== cand.category) {
    return -1;
  }

  // Gate 3: Reject conflicting brands when target specifies a known brand
  if (target.brand && cand.brand && target.brand !== cand.brand && !cand.tokens.has(target.brand)) {
    return -1;
  }

  // Signal 1: Token recall + Jaccard
  let intersection = 0;
  for (const t of target.tokens) {
    if (cand.tokens.has(t)) intersection++;
  }
  const union = new Set([...target.tokens, ...cand.tokens]).size || 1;
  const recall = target.tokens.size > 0 ? intersection / target.tokens.size : 0;
  const jaccard = intersection / union;
  const textScore = 0.65 * recall + 0.35 * jaccard;

  let weightedSum = 0.40 * textScore;
  let totalWeight = 0.40;

  // Signal 2: Brand agreement
  if (target.brand) {
    const brandScore = cand.brand === target.brand || cand.tokens.has(target.brand) ? 1 : 0;
    weightedSum += 0.20 * brandScore;
    totalWeight += 0.20;
  }

  // Signal 3: Model code overlap
  if (target.models.length > 0) {
    const matchedModels = target.models.filter((m) => cand.norm.includes(m)).length;
    const modelScore = matchedModels / target.models.length;
    weightedSum += 0.25 * modelScore;
    totalWeight += 0.25;
  }

  // Signal 4: Key spec overlap (penalizing conflicting screen sizes like 43-inch vs 55-inch)
  if (target.specs.length > 0) {
    const matchedSpecs = target.specs.filter((sp) => cand.norm.includes(sp)).length;
    let specScore = matchedSpecs / target.specs.length;
    if (target.sizes.length > 0 && cand.sizes.length > 0) {
      const sizeOverlap = target.sizes.some((sz) => cand.sizes.includes(sz));
      if (!sizeOverlap) specScore = Math.max(0, specScore - 0.5);
    }
    weightedSum += 0.15 * specScore;
    totalWeight += 0.15;
  }

  return totalWeight > 0 ? weightedSum / totalWeight : 0;
};

const pickBestCandidate = (targetTitle, candidates, storeName, minScore = 0.35) => {
  let best = null;
  let bestScore = -1;

  for (const cand of candidates) {
    const score = scoreCandidateMatch(targetTitle, cand.title, cand.url, storeName);
    if (score > bestScore) {
      bestScore = score;
      best = { ...cand, score };
    }
  }

  return best && bestScore >= minScore ? best : null;
};

const getCachedUrl = (cacheKey) => {
  const entry = resolvedUrlCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    resolvedUrlCache.delete(cacheKey);
    return null;
  }
  return entry.url;
};

const setCachedUrl = (cacheKey, url) => {
  if (!url) return;
  if (resolvedUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = resolvedUrlCache.keys().next().value;
    if (oldestKey) resolvedUrlCache.delete(oldestKey);
  }
  resolvedUrlCache.set(cacheKey, { url, ts: Date.now() });
};

/**
 * Extract canonical Amazon product URL (/dp/ASIN) when present.
 */
const canonicalizeStoreUrl = (url, storeKey) => {
  if (!url) return url;
  if (storeKey === 'amazon') {
    const m = url.match(/\/dp\/(B0[0-9A-Z]{8})\b/i);
    if (m) return `https://www.amazon.in/dp/${m[1].toUpperCase()}`;
  }
  return url;
};

/**
 * Tier 2: Live Flipkart SSR HTML candidate extractor (zero paid API calls)
 */
const fetchFlipkartCandidates = async (query) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const searchUrl = `https://www.flipkart.com/search?q=${encodeURIComponent(query)}`;
    const res = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();

    const candidates = [];
    const seen = new Set();
    const re = /href="(\/[^"?#]+\/p\/(itm[a-zA-Z0-9]+)([^"]*))"/g;
    let match;

    while ((match = re.exec(html)) !== null && candidates.length < 15) {
      const fullPath = match[1].replace(/&amp;/g, '&');
      const itmId = match[2];
      const queryPart = match[3] || '';
      const pidMatch = queryPart.match(/(?:^\?|&)pid=([A-Z0-9]+)/i);
      const pid = pidMatch ? pidMatch[1] : '';
      const dedupeKey = `${itmId}:${pid}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const basePath = fullPath.split('?')[0];
      const cleanUrl = pid ? `https://www.flipkart.com${basePath}?pid=${pid}` : `https://www.flipkart.com${basePath}`;
      const slugTitle = basePath.split('/')[1]?.replace(/-/g, ' ') || '';
      candidates.push({ title: slugTitle, url: cleanUrl });
    }
    return candidates;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Tier 3: SerpAPI Google Site-Restricted Direct Product Search (site:domain <title>)
 */
const fetchSerpSiteCandidates = async (query, storeDomain) => {
  const apiKey = process.env.SERPAPI_KEY?.trim();
  if (!apiKey) return [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const q = `site:${storeDomain} ${query}`;
    const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(q)}&gl=in&hl=en&num=5&api_key=${apiKey}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const data = await res.json();
    const results = data.organic_results || [];
    return results
      .filter((r) => r.link && r.title)
      .map((r) => ({ title: r.title, url: r.link }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Resolve the best direct product URL for a given product and store.
 * Falls back to the store's search URL only if no confident direct match exists.
 */
const resolveDirectStoreUrl = async (product, storeName = 'Amazon India') => {
  const title = typeof product === 'string' ? product : product?.title || product?.name || '';
  if (!title) return generateCanonicalStoreUrl(product, storeName);

  const storeKey = getStoreKey(storeName);
  const cleanQuery = title
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 12)
    .join(' ');

  const cacheKey = `${storeKey}:${cleanQuery.toLowerCase()}`;
  const cached = getCachedUrl(cacheKey);
  if (cached) return cached;

  // Tier 1: Existing verified direct link on the product object (passes domain & similarity check)
  const directCandidates = [];
  if (typeof product === 'object' && product) {
    const fieldMap = {
      amazon: product.amazonLink,
      flipkart: product.flipkartLink,
      croma: product.cromaLink,
      reliance: product.relianceLink,
      vijay: product.vijayLink,
      cliq: product.cliqLink,
    };
    const inlineStores = Array.isArray(product.directStores)
      ? product.directStores
      : Array.isArray(product.stores)
        ? product.stores
        : [];
    for (const s of inlineStores) {
      const sName = (s?.store || s?.name || '').toLowerCase();
      if (sName.includes(storeKey) && s?.link) {
        directCandidates.push({ title, url: s.link });
      }
    }
    if (fieldMap[storeKey]) directCandidates.push({ title, url: fieldMap[storeKey] });
    if (product.productUrl) directCandidates.push({ title, url: product.productUrl });
  }

  const tier1Best = pickBestCandidate(title, directCandidates, storeName, 0.25);
  if (tier1Best) {
    const finalUrl = canonicalizeStoreUrl(tier1Best.url, storeKey);
    setCachedUrl(cacheKey, finalUrl);
    return finalUrl;
  }

  // Tier 2: Direct Flipkart SSR search + scoring
  if (storeKey === 'flipkart') {
    const fkCandidates = await fetchFlipkartCandidates(cleanQuery);
    const fkBest = pickBestCandidate(title, fkCandidates, 'Flipkart', 0.35);
    if (fkBest) {
      setCachedUrl(cacheKey, fkBest.url);
      return fkBest.url;
    }
  }

  // Tier 3: SerpAPI Google site-restricted direct product page lookup
  const domain = STORE_DOMAIN_MAP[storeKey];
  if (domain && process.env.SERPAPI_KEY?.trim()) {
    const serpCandidates = await fetchSerpSiteCandidates(cleanQuery, domain);
    const serpBest = pickBestCandidate(title, serpCandidates, storeName, 0.35);
    if (serpBest) {
      const finalUrl = canonicalizeStoreUrl(serpBest.url, storeKey);
      setCachedUrl(cacheKey, finalUrl);
      return finalUrl;
    }
  }

  // Safe deterministic store search fallback (no wrong gadgets, no cross-store redirects)
  return generateCanonicalStoreUrl({ title: cleanQuery }, storeName);
};

module.exports = {
  resolveDirectStoreUrl,
  scoreCandidateMatch,
  pickBestCandidate,
  fetchFlipkartCandidates,
  fetchSerpSiteCandidates,
  extractSignals,
  canonicalizeStoreUrl,
};
