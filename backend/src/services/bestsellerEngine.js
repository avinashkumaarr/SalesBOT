const { canonicalizeStoreUrl } = require('./directLinkResolver');
const { getStoreProductUrl, isLinkValidForStore } = require('../utils/productUrls');

const CURRENT_YEAR = new Date().getFullYear();

const CATEGORY_BRAND_TIERS = {
  tv: {
    tier1: ['samsung', 'lg', 'sony', 'xiaomi', 'mi', 'redmi', 'tcl', 'hisense', 'vu', 'oneplus'],
    tier2: ['acer', 'acerpure', 'toshiba', 'motorola', 'realme', 'panasonic', 'haier', 'philips', 'bpl', 'blaupunkt'],
    foreignReject: ['vizio', 'roku', 'insignia', 'onn', 'westinghouse', 'sceptre', 'element', 'magnavox', 'philco', 'jvc', 'dynex'],
    lowTrust: ['foxsky', 'coocaa', 'wobble', 'vw', 'beethosol', 'dyanora', 'cornea', 'skystar', 'marq', 'daiwa', 'lumio', 'nu'],
  },
  laptop: {
    tier1: ['apple', 'lenovo', 'asus', 'hp', 'dell', 'acer', 'msi'],
    tier2: ['samsung', 'lg', 'gigabyte', 'honor', 'infinix', 'realme', 'xiaomi', 'mi'],
    foreignReject: ['gateway', 'evoo', 'onn'],
    lowTrust: ['walker', 'chuwi', 'avita', 'ultimus', 'coconics', 'rdp', 'primebook', 'jiobook', 'neopticon', 'warnercann', 'bazargpt'],
  },
  phone: {
    tier1: ['apple', 'samsung', 'oneplus', 'xiaomi', 'redmi', 'poco', 'iqoo', 'realme', 'vivo', 'oppo', 'nothing', 'motorola', 'google', 'pixel'],
    tier2: ['cmf', 'lava', 'tecno', 'infinix', 'nokia', 'hmd', 'honor'],
    foreignReject: ['blu', 'cricket', 'tracfone', 'straight talk'],
    lowTrust: ['itel', 'karbonn', 'micromax', 'ikall', 'snexian', 'kechaoda'],
  },
  audio: {
    tier1: ['sony', 'apple', 'samsung', 'jbl', 'sennheiser', 'bose', 'oneplus', 'realme', 'boat', 'anker', 'soundcore', 'nothing', 'marshall', 'harman', 'oppo', 'cmf'],
    tier2: ['noise', 'boult', 'mivi', 'hammer', 'skullcandy', 'audio-technica', 'edifier', 'creative', 'portronics'],
    foreignReject: ['onn', 'jlab'],
    lowTrust: ['ptron', 'zebronics', 'fingers'],
  },
  watch: {
    tier1: ['apple', 'samsung', 'garmin', 'amazfit', 'oneplus', 'huawei', 'fitbit', 'cmf', 'nothing'],
    tier2: ['noise', 'boat', 'fire-boltt', 'realme', 'xiaomi', 'fastrack', 'titan', 'fossil'],
    foreignReject: [],
    lowTrust: ['punnkfunnk', 't55', 't800', 'ultra clone'],
  },
  tablet: {
    tier1: ['apple', 'samsung', 'xiaomi', 'oneplus', 'lenovo', 'realme', 'redmi', 'honor'],
    tier2: ['oppo', 'motorola', 'acer', 'nokia'],
    foreignReject: ['onn'],
    lowTrust: ['ikall', 'domo', 'fusion5', 'alcatel'],
  },
};

const REFURBISHED_TERMS = [
  'refurbished', 'renewed', 'pre-owned', 'preowned', 'open box', 'open-box',
  'second hand', '2nd hand', 'unboxed', 'demo piece', 'display unit', 'used ',
];

const ACCESSORY_TERMS = [
  'remote control', 'smart remote', 'voice remote', 'wall mount', 'tv stand',
  'table top stand', 'bracket', 'dust cover', 'screen protector', 'tempered glass',
  'protective case', 'back cover', 'flip cover', 'silicone cover', 'skin',
  'sleeve', 'carrying bag', 'laptop bag', 'cooling pad', 'hdmi cable',
  'power adapter', 'power cord', 'charger', 'usb cable', 'ear tips',
  'watch strap', 'replacement band', 'stylus nib', 'keyboard cover', 'stabilizer',
];

const WRONG_SUBDEVICE_FOR_TV = [
  'fire tv stick', 'tv stick', 'streaming stick', 'android tv box', 'set top box',
  'setup box', 'projector', 'soundbar', 'home theatre', 'home theater', 'bluetooth speaker',
  'computer monitor', 'gaming monitor', 'lcd monitor', 'voltage stabilizer',
  'laptop', 'notebook', 'smartphone', 'mobile phone', 'tablet',
];

const STOP_TOKENS = new Set([
  'with', 'from', 'under', 'best', 'good', 'latest', 'india', 'indian', 'edition',
  'series', 'smart', 'ultra', 'full', 'google', 'android', 'tizen', 'webos', 'vidaa',
  'fire', 'led', 'display', 'screen', 'inch', 'inches', 'black', 'grey', 'gray',
  'silver', 'blue', 'white', 'green', 'new', 'plus', 'pro', 'max', 'built',
  'dolby', 'vision', 'atmos', 'audio', 'sound', 'speakers', 'speaker', 'hdr',
  'hdr10', 'memc', 'warranty', 'year', 'years', 'storage', 'bezel', 'less',
]);

const normalizeCategoryKey = (category = '', query = '') => {
  const combined = `${category || ''} ${query || ''}`.toLowerCase();
  if (/\b(smart tv|tv|television|qled|oled|4k tv|uhd tv)\b/.test(combined)) return 'tv';
  if (/\b(laptop|notebook|macbook|ultrabook|chromebook)\b/.test(combined)) return 'laptop';
  if (/\b(phone|smartphone|mobile|iphone)\b/.test(combined)) return 'phone';
  if (/\b(tablet|ipad)\b/.test(combined)) return 'tablet';
  if (/\b(smartwatch|smart watch|watch|wearable)\b/.test(combined)) return 'watch';
  if (/\b(headphone|earphone|earbud|tws|neckband|airpods|buds|speaker|soundbar|audio)\b/.test(combined)) return 'audio';
  return 'general';
};

const parsePriceNum = (val) => {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (!val) return null;
  const cleaned = String(val).replace(/[^\d.]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? Math.round(n) : null;
};

const formatFlipkartImage = (rawUrl = '') => {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  return rawUrl
    .replace(/^http:\/\//i, 'https://')
    .replace(/\{@width\}/gi, '416')
    .replace(/\{@height\}/gi, '416')
    .replace(/\{@quality\}/gi, '80');
};

const inferBrandFromTitle = (title = '', rawBrand = '', catKey = 'general') => {
  const cleanedRaw = (rawBrand || '').trim();
  const isMerchant = /amazon|flipkart|croma|reliance|vijay|tatacliq|cliq|jiomart|generic/i.test(cleanedRaw);
  if (cleanedRaw && !isMerchant) return cleanedRaw;

  const lower = (title || '').toLowerCase();
  const tierInfo = CATEGORY_BRAND_TIERS[catKey];
  const brandPool = tierInfo
    ? [...tierInfo.tier1, ...tierInfo.tier2, ...tierInfo.lowTrust, ...tierInfo.foreignReject]
    : ['apple', 'samsung', 'lg', 'sony', 'xiaomi', 'redmi', 'oneplus', 'tcl', 'hisense', 'lenovo', 'asus', 'hp', 'dell', 'acer', 'msi', 'realme', 'vivo', 'oppo', 'iqoo', 'poco', 'nothing', 'motorola', 'boat', 'jbl'];

  for (const b of brandPool) {
    const regex = new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(lower)) {
      if (b === 'mi') return 'Xiaomi';
      if (b === 'hp') return 'HP';
      if (b === 'lg') return 'LG';
      if (b === 'tcl') return 'TCL';
      if (b === 'jbl') return 'JBL';
      if (b === 'msi') return 'MSI';
      if (b === 'cmf') return 'CMF';
      if (b === 'vu') return 'Vu';
      if (b === 'iqoo') return 'iQOO';
      return b.charAt(0).toUpperCase() + b.slice(1);
    }
  }
  const firstWord = (title || '').trim().split(/\s+/)[0] || 'Generic';
  return firstWord.replace(/[^a-zA-Z0-9-]/g, '') || 'Generic';
};

const extractRequestedBrand = (query = '', explicitBrand = null, catKey = 'general') => {
  if (explicitBrand && typeof explicitBrand === 'string' && explicitBrand.trim()) {
    return explicitBrand.trim().toLowerCase();
  }
  const lower = (query || '').toLowerCase();
  const tierInfo = CATEGORY_BRAND_TIERS[catKey];
  const pool = tierInfo
    ? [...tierInfo.tier1, ...tierInfo.tier2, ...tierInfo.lowTrust, ...tierInfo.foreignReject]
    : ['samsung', 'lg', 'sony', 'xiaomi', 'oneplus', 'tcl', 'hisense', 'apple', 'lenovo', 'asus', 'hp', 'dell', 'acer', 'realme', 'iqoo', 'poco', 'nothing', 'motorola'];
  for (const b of pool) {
    if (b === 'mi' && !/\bmi\b/.test(lower)) continue;
    if (new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)) {
      return b;
    }
  }
  return null;
};

const GENERIC_CATEGORY_WORDS = new Set([
  'laptop', 'laptops', 'notebook', 'notebooks', 'computer', 'pc', 'tv', 'tvs',
  'television', 'phone', 'phones', 'smartphone', 'smartphones', 'mobile', 'mobiles',
  'tablet', 'tablets', 'watch', 'watches', 'smartwatch', 'headphones', 'earbuds',
  'speaker', 'audio', 'electronics', 'device', 'gadget', 'item', 'product', 'official',
  'smart', 'best', 'good', 'top', 'budget', 'gaming', 'thin', 'light', 'latest', 'new',
]);

const SPAM_AGGREGATOR_MERCHANTS = [
  'bazargpt', 'indiamart', 'tradeindia', 'olx', 'quikr', 'justdial',
  'sahivalue', 'recycledevice', 'cashify', '2gud',
];

/**
 * Hard-filter junk, accessories, refurbished listings, wrong categories, generic placeholders, and foreign brands.
 */
const shouldRejectCandidate = (candidate, { catKey, queryLower, maxBudget }) => {
  const titleLower = (candidate?.title || '').toLowerCase().trim();
  if (!titleLower || titleLower.length < 14) return 'empty-or-too-short-title';

  if (candidate?.inStock === false) return 'out-of-stock';

  // Reject vague generic titles like "Laptop", "Best Gaming Laptop", "Smart TV"
  const meaningfulWords = titleLower
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !GENERIC_CATEGORY_WORDS.has(w) && !STOP_TOKENS.has(w));
  if (meaningfulWords.length < 2) {
    return 'generic-placeholder-title';
  }

  // Reject low-credibility / marketplace aggregator merchants unless explicitly requested
  const sellerBrandBlob = `${candidate?.seller || ''} ${candidate?.brand || ''}`.toLowerCase();
  const wantsRefurb = REFURBISHED_TERMS.some((t) => queryLower.includes(t.trim()));
  if (!wantsRefurb && SPAM_AGGREGATOR_MERCHANTS.some((m) => sellerBrandBlob.includes(m) || titleLower.includes(m))) {
    return 'spam-aggregator-merchant';
  }

  // Reject refurbished/renewed unless user explicitly requested it
  if (!wantsRefurb && REFURBISHED_TERMS.some((t) => titleLower.includes(t))) {
    return 'refurbished';
  }

  // Reject accessories unless user explicitly asked for one
  const wantsAccessory = ACCESSORY_TERMS.some((t) => queryLower.includes(t));
  if (!wantsAccessory && ACCESSORY_TERMS.some((t) => titleLower.includes(t))) {
    // Allow bundles that say "with wall mount" for TVs ("With ... Wall Mount" in Acerpure/TCL titles)
    const isTvWithMountOnly =
      catKey === 'tv' &&
      /\b(cm|inch)\b/.test(titleLower) &&
      /\b(4k|qled|oled|smart tv|google tv|led)\b/.test(titleLower) &&
      /(with|free|includes|and).*wall mount/.test(titleLower);
    if (!isTvWithMountOnly) return 'accessory';
  }

  // Category-specific guards
  if (catKey === 'tv') {
    if (WRONG_SUBDEVICE_FOR_TV.some((t) => titleLower.includes(t)) && !/\b(cm|inch).*(led|qled|oled|uhd|4k)\s*(smart|google|tizen|webos)?\s*tv\b/.test(titleLower)) {
      return 'wrong-category-tv';
    }
    const looksLikeTv = /\b(tv|television|qled|oled|tizen|webos|google tv|fire tv|vidaa)\b/.test(titleLower);
    if (!looksLikeTv) return 'not-a-tv';
  } else if (catKey === 'laptop') {
    if (!/\b(laptop|notebook|macbook|chromebook|thinkpad|ideapad|vivobook|zenbook|pavilion|victus|inspiron|vostro|aspire|nitro|tuf|rog|loq|probook|elitebook|latitude|modern|prestige|book)\b/.test(titleLower)) {
      return 'not-a-laptop';
    }
    if (maxBudget && maxBudget >= 28000) {
      const wantsAltOs = /\b(primebook|jiobook|android|chromebook|chromeos|mediatek)\b/.test(queryLower);
      if (!wantsAltOs && /\b(primebook|jiobook|android\s*1[2-6]|mediatek helio|chromebook)\b/.test(titleLower)) {
        return 'non-standard-laptop-os';
      }
      const wantsBudgetCpu = /\b(celeron|pentium|athlon|dual core)\b/.test(queryLower);
      if (!wantsBudgetCpu && /\b(celeron|pentium|athlon|n4500|n4020|n6000|dual core|[4-9]th gen|10th gen)\b/.test(titleLower)) {
        return 'obsolete-laptop-cpu';
      }
      if (!/\b4\s*gb\b/.test(queryLower) && /\b4\s*gb\b/.test(titleLower)) {
        return 'under-specced-4gb-ram';
      }
    }
  } else if (catKey === 'phone') {
    if (/\b(laptop|television|smart tv|back cover|case|tempered glass|smartwatch|tablet)\b/.test(titleLower) && !/\b(5g|4g|smartphone|mobile|iphone|gb\s+ram)\b/.test(titleLower)) {
      return 'not-a-phone';
    }
  }

  // Foreign US-only brands not stocked cleanly on Indian retail (Vizio, Roku, Onn, Insignia...)
  const foreignList = CATEGORY_BRAND_TIERS[catKey]?.foreignReject || [];
  for (const fb of foreignList) {
    if (new RegExp(`\\b${fb}\\b`, 'i').test(titleLower) && !queryLower.includes(fb)) {
      return `foreign-brand:${fb}`;
    }
  }

  // Reject unbranded / spam titles
  if (/^(unbranded|generic|assorted|oem)\b/i.test(titleLower)) {
    return 'unbranded';
  }

  // Reject US-style generic no-brand TV listings like "32-Inch 720p HD LED Roku Smart TV"
  if (catKey === 'tv' && /^\d{2}[\s-]*(inch|in)\b/.test(titleLower)) {
    const brandInferred = inferBrandFromTitle(candidate.title, candidate.brand, catKey).toLowerCase();
    const knownTvs = [
      ...(CATEGORY_BRAND_TIERS.tv.tier1 || []),
      ...(CATEGORY_BRAND_TIERS.tv.tier2 || []),
    ];
    if (!knownTvs.includes(brandInferred)) {
      return 'unbranded-leading-size';
    }
  }

  // Strict budget guard & decoy-price guard
  const price = parsePriceNum(candidate?.price);
  if (maxBudget && Number.isFinite(maxBudget) && maxBudget > 0 && price) {
    if (price > maxBudget) return `over-budget:${price}>${maxBudget}`;
    if (['tv', 'laptop', 'phone', 'tablet'].includes(catKey) && price < maxBudget * 0.22) {
      return `decoy-low-price:${price}`;
    }
  }

  // Reject unreviewed obscure white-labels & poorly rated items
  const rating = parseFloat(candidate?.rating) || 0;
  const ratingCount = parseInt(candidate?.ratingCount || candidate?.reviewCount || 0, 10) || 0;
  const brandInferred = inferBrandFromTitle(candidate.title, candidate.brand, catKey).toLowerCase();
  const isLowTrustBrand = (CATEGORY_BRAND_TIERS[catKey]?.lowTrust || []).some((b) => brandInferred.includes(b) || titleLower.includes(b));
  const isTier1Brand = (CATEGORY_BRAND_TIERS[catKey]?.tier1 || []).some((b) => brandInferred.includes(b));

  if (rating > 0 && rating < 3.6) return `low-rating:${rating}`;
  if (rating > 0 && rating < 3.85 && ratingCount > 0 && ratingCount < 50) return `weak-social-proof`;
  if (isLowTrustBrand && ratingCount < 50) return `unreviewed-low-trust-brand`;
  if (!isTier1Brand && rating === 0 && ratingCount === 0 && candidate?.source === 'FLIPKART_BESTSELLER') {
    return 'unreviewed-unknown-brand';
  }

  return null;
};

/**
 * Extract structured product candidates directly from Flipkart's live `sort=popularity` SSR page.
 */
const fetchFlipkartBestsellers = async ({ query, category, budget, limit = 24 }) => {
  const catKey = normalizeCategoryKey(category, query);
  const rawQuery = (query || category || 'electronics')
    .replace(/\b(under|below|upto|up to|within)\s*₹?\s*\d[\d,k.]*\b/gi, '')
    .replace(/\bbest\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim() || category || 'electronics';

  const maxB = parsePriceNum(budget);
  let searchUrl = `https://www.flipkart.com/search?q=${encodeURIComponent(rawQuery)}&sort=popularity`;
  if (maxB && maxB >= 10000) {
    const minRatio = catKey === 'laptop' ? 0.56 : 0.45;
    const minB = Math.max(5000, Math.round((maxB * minRatio) / 1000) * 1000);
    searchUrl += `&p%5B%5D=${encodeURIComponent(`facets.price_range.from=${minB}`)}&p%5B%5D=${encodeURIComponent(`facets.price_range.to=${Math.round(maxB)}`)}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);

  try {
    const res = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });
    if (!res.ok) return [];

    const html = await res.text();
    const marker = 'window.__INITIAL_STATE__ = ';
    const idx = html.indexOf(marker);
    if (idx === -1) return [];

    const start = idx + marker.length;
    const end = html.indexOf(';</script>', start);
    if (end === -1) return [];

    const state = JSON.parse(html.slice(start, end));
    const slotMap = state?.pageDataV4?.page?.data || {};
    const allSlots = Object.values(slotMap).filter(Array.isArray).flat();

    const candidates = [];
    const seenIds = new Set();

    for (const slot of allSlots) {
      const products = slot?.widget?.data?.products;
      if (!Array.isArray(products)) continue;

      for (const entry of products) {
        const v = entry?.productInfo?.value;
        if (!v || !v.titles?.title || !v.baseUrl) continue;

        const id = v.id || v.itemId || v.baseUrl.split('?')[0];
        if (seenIds.has(id)) continue;

        const price =
          parsePriceNum(v.pricing?.finalPrice?.value) ||
          parsePriceNum(v.pricing?.finalPrice?.decimalValue) ||
          parsePriceNum((v.pricing?.prices || []).find((p) => !p.strikeOff)?.value);
        if (!price) continue;

        const mrp = parsePriceNum(v.pricing?.mrp?.value);
        const discount = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : null;
        const rating = parseFloat(v.rating?.average) || 0;
        const ratingCount = parseInt(v.rating?.count, 10) || 0;
        const reviewCount = parseInt(v.rating?.reviewCount, 10) || ratingCount;
        const isAssured = Array.isArray(v.productCardTagDetails)
          && v.productCardTagDetails.some((t) => /F_ASSURED/i.test(t?.type || t?.text || ''));
        const inStock = (v.availability?.displayState || '') !== 'OUT_OF_STOCK';
        const rawUrl = `https://www.flipkart.com${v.baseUrl}`;
        const flipkartLink = canonicalizeStoreUrl(rawUrl, 'flipkart');
        const keySpecs = Array.isArray(v.keySpecs) ? v.keySpecs : [];
        const brand = inferBrandFromTitle(v.titles.title, v.productBrand, catKey);
        const image = formatFlipkartImage(v.media?.images?.[0]?.url || '');

        seenIds.add(id);
        candidates.push({
          id: `fk-${id}`,
          title: v.titles.title.trim(),
          brand,
          category: category || catKey,
          price,
          originalPrice: mrp && mrp > price ? mrp : null,
          discount,
          rating: rating || 4.1,
          hasVerifiedRating: rating > 0 && ratingCount > 0,
          ratingCount,
          reviewCount: ratingCount || reviewCount || 0,
          image,
          seller: 'Flipkart',
          productUrl: flipkartLink,
          flipkartLink,
          directStores: [{ store: 'Flipkart', price, link: flipkartLink }],
          description: keySpecs.length > 0 ? `${v.titles.title}. ${keySpecs.join(' • ')}` : v.titles.title,
          keySpecs,
          specifications: buildSpecsFromKeySpecs(keySpecs, v.titles.title, catKey),
          isAssured,
          inStock,
          isAd: Boolean(entry.adInfo),
          popularityRank: candidates.length + 1,
          source: 'FLIPKART_BESTSELLER',
        });

        if (candidates.length >= limit * 2) break;
      }
      if (candidates.length >= limit * 2) break;
    }

    return candidates;
  } catch (err) {
    console.warn(`⚠️ [BestsellerEngine] Flipkart bestseller fetch skipped: ${err.message}`);
    return [];
  } finally {
    clearTimeout(timeout);
  }
};

const buildSpecsFromKeySpecs = (keySpecs = [], title = '', catKey = 'general') => {
  const specs = {};
  const combined = `${title} ${keySpecs.join(' ')}`;

  for (const ks of keySpecs) {
    if (/launch year/i.test(ks)) specs.launchYear = ks.replace(/launch year:\s*/i, '').trim();
    else if (/model id/i.test(ks)) specs.model = ks.replace(/model id:\s*/i, '').trim();
    else if (/sound output/i.test(ks)) specs.sound = ks.replace(/total sound output:\s*/i, '').trim();
    else if (/ultra hd|full hd|hd ready|qled|oled|led/i.test(ks)) specs.display = ks.trim();
  }

  if (catKey === 'tv' && !specs.display) {
    const inchMatch = combined.match(/(\d{2})\s*inch/i);
    const panel = /qled/i.test(combined) ? 'QLED' : /oled/i.test(combined) ? 'OLED' : 'LED';
    const res = /4k|ultra hd|2160/i.test(combined) ? '4K Ultra HD' : /full hd|1080/i.test(combined) ? 'Full HD' : 'HD Smart';
    if (inchMatch || /4k|qled/i.test(combined)) {
      specs.display = `${inchMatch ? `${inchMatch[1]} inch ` : ''}${res} ${panel}`.trim();
    }
  }
  return specs;
};

/**
 * Query live web editorial & bestseller lists via SerpAPI Google Search (`engine=google`)
 * to extract current-year Indian model consensus (e.g. "best smart tv under 30000 india 2026").
 */
const fetchInternetConsensus = async ({ query, category, budget, apiKey }) => {
  if (!apiKey) return [];

  const catKey = normalizeCategoryKey(category, query);
  const baseCat = catKey === 'tv'
    ? 'smart tv'
    : catKey === 'laptop'
      ? 'laptop'
      : catKey === 'phone'
        ? 'smartphone'
        : (category || query || 'electronics');

  const budgetPart = budget ? `under ${Math.round(budget)}` : '';
  const consensusQuery = `best ${baseCat} ${budgetPart} in india ${CURRENT_YEAR} amazon flipkart bestseller`.replace(/\s+/g, ' ').trim();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(consensusQuery)}&gl=in&hl=en&num=8&api_key=${apiKey}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];

    const data = await res.json();
    const snippets = [];
    if (data?.answer_box?.snippet) snippets.push(data.answer_box.snippet);
    if (Array.isArray(data?.answer_box?.list)) snippets.push(...data.answer_box.list);
    for (const r of (data?.organic_results || []).slice(0, 8)) {
      if (r.title) snippets.push(r.title);
      if (r.snippet) snippets.push(r.snippet);
    }
    return snippets.filter(Boolean);
  } catch (err) {
    console.warn(`⚠️ [BestsellerEngine] Consensus search skipped: ${err.message}`);
    return [];
  } finally {
    clearTimeout(timeout);
  }
};

const extractModelFingerprintTokens = (title = '') => {
  return (title || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_TOKENS.has(w));
};

/**
 * Deduplicate identical products coming from different sources while merging `directStores`.
 */
const makeDedupeKey = (item, catKey) => {
  const brand = inferBrandFromTitle(item.title, item.brand, catKey).toLowerCase();
  const lower = (item.title || '').toLowerCase();
  const sizeMatch = lower.match(/\b(24|32|40|43|50|55|65|75)\s*(?:inch|in|cm)\b/);
  const modelCode = (lower.match(/\b([a-z]{1,4}\d{2,4}[a-z0-9-]{0,6}|\d{2}[a-z]\d{1,3}[a-z]?)\b/g) || [])
    .filter((m) => !/^(43|32|50|55|65|108|139|138|127|126|109|107)cm$/i.test(m))
    .slice(0, 2);

  const tokens = extractModelFingerprintTokens(item.title).slice(0, 5);
  return [brand, sizeMatch ? sizeMatch[1] : '', modelCode.join('-'), tokens.join('-')].join('|');
};

const mergeCandidates = (primary, secondary) => {
  const mergedDirectStores = [...(primary.directStores || [])];
  for (const ds of (secondary.directStores || [])) {
    if (!ds?.link) continue;
    const existingIdx = mergedDirectStores.findIndex((m) => m.store === ds.store);
    if (existingIdx === -1) {
      mergedDirectStores.push(ds);
    } else if (!mergedDirectStores[existingIdx].price && ds.price) {
      mergedDirectStores[existingIdx].price = ds.price;
    }
  }

  const pickBetter = (a, b) => (a && a !== 'Generic' ? a : b);
  return {
    ...primary,
    brand: pickBetter(primary.brand, secondary.brand),
    rating: Math.max(parseFloat(primary.rating) || 0, parseFloat(secondary.rating) || 0) || primary.rating,
    ratingCount: Math.max(parseInt(primary.ratingCount || 0, 10), parseInt(secondary.ratingCount || 0, 10)),
    reviewCount: Math.max(parseInt(primary.reviewCount || 0, 10), parseInt(secondary.reviewCount || 0, 10)),
    image: primary.image || secondary.image,
    flipkartLink: primary.flipkartLink || secondary.flipkartLink,
    amazonLink: primary.amazonLink || secondary.amazonLink,
    directStores: mergedDirectStores,
    isAssured: Boolean(primary.isAssured || secondary.isAssured),
    immersiveToken: primary.immersiveToken || secondary.immersiveToken,
    popularityRank: Math.min(primary.popularityRank || 999, secondary.popularityRank || 999),
    specifications: { ...(secondary.specifications || {}), ...(primary.specifications || {}) },
  };
};

/**
 * Score a candidate product using live popularity, Bayesian rating, brand tier,
 * web editorial consensus, recency/spec quality, and budget alignment.
 */
const scoreProductCandidate = (item, { catKey, queryLower, requestedBrand, maxBudget, consensusBlob }) => {
  let score = 0;
  const titleLower = (item.title || '').toLowerCase();
  const brand = inferBrandFromTitle(item.title, item.brand, catKey);
  const brandLower = brand.toLowerCase();

  // 1. Bayesian Rating + Log Popularity Volume
  const rating = parseFloat(item.rating) || 4.0;
  const ratingCount = parseInt(item.ratingCount || item.reviewCount || 0, 10) || 0;
  const hasRealEvidence = item.hasVerifiedRating !== false && ratingCount > 0;
  const effectiveVotes = hasRealEvidence ? ratingCount : 0;
  const priorVotes = 200;
  const priorMean = 3.95;
  const bayesianRating = (effectiveVotes * rating + priorVotes * priorMean) / (effectiveVotes + priorVotes);
  score += Math.max(0, (bayesianRating - 3.4) * 30);
  score += Math.min(30, Math.log10(effectiveVotes + 1) * 6.0);
  if (effectiveVotes >= 25000) score += 8;
  else if (effectiveVotes >= 5000) score += 5;

  // 2. Category Brand Tiering
  const tiers = CATEGORY_BRAND_TIERS[catKey];
  if (tiers) {
    if (tiers.tier1.includes(brandLower) || tiers.tier1.some((b) => brandLower.includes(b))) {
      score += 32;
    } else if (tiers.tier2.includes(brandLower) || tiers.tier2.some((b) => brandLower.includes(b))) {
      score += 18;
    } else if (tiers.lowTrust.some((b) => brandLower.includes(b) || titleLower.includes(b))) {
      score -= effectiveVotes >= 3000 && rating >= 4.2 ? 6 : 32;
    } else if (effectiveVotes < 1000) {
      score -= 22;
    } else {
      score -= 6;
    }
  }

  // Explicit brand preference filter/boost
  if (requestedBrand) {
    if (brandLower.includes(requestedBrand) || titleLower.includes(requestedBrand)) {
      score += 32;
    } else {
      score -= 30;
    }
  }

  // 3. Live Bestseller Rank & Web Consensus Match
  if (item.source === 'FLIPKART_BESTSELLER' && !item.isAd && effectiveVotes >= 200 && rating >= 4.0) {
    score += Math.max(2, 14 - Math.min(12, (item.popularityRank || 12) * 0.7));
  }
  if (item.isAssured) score += 5;

  if (consensusBlob) {
    if (brandLower !== 'generic' && consensusBlob.includes(brandLower)) score += 7;
    const modelTokens = extractModelFingerprintTokens(item.title)
      .filter((t) => t.length >= 3 && t !== brandLower && !/^\d+$/.test(t));
    const uniqueHits = new Set(modelTokens.filter((t) => consensusBlob.includes(t)));
    score += Math.min(18, uniqueHits.size * 6);
  }

  // 4. Latest Generation & Category Spec Quality
  if (/\b2026\b/.test(titleLower) || (item.specifications?.launchYear || '').includes('2026')) score += 12;
  else if (/\b2025\b/.test(titleLower) || (item.specifications?.launchYear || '').includes('2025')) score += 8;
  else if (/\b2024\b/.test(titleLower)) score += 4;
  else if (/\b(2019|2020|2021)\b/.test(titleLower)) score -= 14;

  if (catKey === 'tv') {
    if (/\b(4k|ultra hd|uhd)\b/.test(titleLower)) score += 16;
    if (/\bqled\b/.test(titleLower)) score += 14;
    else if (/\boled\b/.test(titleLower)) score += 18;
    else if (/\bmini[\s-]?led\b/.test(titleLower)) score += 16;
    if (/\b(google tv|tizen|webos)\b/.test(titleLower)) score += 5;
    if (/\b(dolby vision|dolby atmos|120\s*hz|memc|vrr|allm)\b/.test(titleLower)) score += 5;

    if (maxBudget && maxBudget >= 22000) {
      if (/\b(43|50|55)\s*(inch|in)\b/.test(titleLower)) score += 10;
      else if (/\b32\s*(inch|in)\b/.test(titleLower) && !queryLower.includes('32')) score -= 18;
      if (/\b720p|hd ready\b/.test(titleLower)) score -= 28;
      else if (/\bfull hd\b/.test(titleLower) && !/\b(4k|ultra hd)\b/.test(titleLower)) score -= 6;
    }
  } else if (catKey === 'laptop') {
    if (/\b(16\s*gb|32\s*gb)\b/.test(titleLower)) score += 12;
    if (/\b(13th|14th|core ultra|ryzen [57] 7\d{3}|ryzen [57] 8\d{3}|m2|m3|m4)\b/.test(titleLower)) score += 12;
    if (/\b(512\s*gb|1\s*tb)\b/.test(titleLower)) score += 6;
    if (/\b(celeron|pentium|athlon|4\s*gb)\b/.test(titleLower) && maxBudget && maxBudget >= 25000) score -= 25;
  } else if (catKey === 'phone') {
    if (/\b5g\b/.test(titleLower)) score += 10;
    if (/\b(amoled|oled|poled|120\s*hz)\b/.test(titleLower)) score += 8;
    if (/\b(8\s*gb|12\s*gb|128\s*gb|256\s*gb)\b/.test(titleLower)) score += 6;
    if (/\b4\s*gb\b/.test(titleLower) && maxBudget && maxBudget >= 15000) score -= 16;
  }

  // 5. Budget Sweet-Spot Fit (encourages full use of budget for better specs without going over)
  const price = parsePriceNum(item.price);
  if (maxBudget && price && price <= maxBudget) {
    const ratio = price / maxBudget;
    if (ratio >= 0.72) score += 12;
    else if (ratio >= 0.55) score += 6;
  }

  // Direct query feature matches
  const queryWords = extractModelFingerprintTokens(queryLower);
  for (const qw of queryWords) {
    if (qw.length >= 2 && titleLower.includes(qw)) score += 4;
  }

  return Math.round(score * 10) / 10;
};

/**
 * Filter junk, deduplicate across stores, and rank by composite internet bestseller score.
 */
const rankAndFilterProducts = (
  candidates = [],
  { query = '', category = '', budget = null, explicitBrand = null, consensusSnippets = [], limit = 5 } = {}
) => {
  const catKey = normalizeCategoryKey(category, query);
  const queryLower = (query || '').toLowerCase();
  const maxBudget = parsePriceNum(budget);
  const requestedBrand = extractRequestedBrand(query, explicitBrand, catKey);
  const consensusBlob = (consensusSnippets || []).join(' \n ').toLowerCase();

  const dedupeMap = new Map();

  for (const raw of candidates) {
    if (!raw || !raw.title) continue;
    const price = parsePriceNum(raw.price);
    const brand = inferBrandFromTitle(raw.title, raw.brand, catKey);
    const normalized = {
      ...raw,
      brand,
      price: price || raw.price,
      productUrl: raw.productUrl || getStoreProductUrl(raw, raw.seller || 'Amazon India'),
    };

    const rejectionReason = shouldRejectCandidate(normalized, { catKey, queryLower, maxBudget });
    if (rejectionReason) continue;

    const key = makeDedupeKey(normalized, catKey);
    if (dedupeMap.has(key)) {
      dedupeMap.set(key, mergeCandidates(dedupeMap.get(key), normalized));
    } else {
      dedupeMap.set(key, normalized);
    }
  }

  const scored = Array.from(dedupeMap.values()).map((item) => {
    const bestsellerScore = scoreProductCandidate(item, {
      catKey,
      queryLower,
      requestedBrand,
      maxBudget,
      consensusBlob,
    });
    return {
      ...item,
      bestsellerScore,
    };
  });

  scored.sort((a, b) => b.bestsellerScore - a.bestsellerScore);

  const finalized = scored.slice(0, limit).map((item, idx) => {
    const preferredStore = item.flipkartLink && isLinkValidForStore(item.flipkartLink, 'Flipkart')
      ? 'Flipkart'
      : item.amazonLink && isLinkValidForStore(item.amazonLink, 'Amazon India')
        ? 'Amazon India'
        : (item.seller || 'Amazon India');

    return {
      ...item,
      bestsellerRank: idx + 1,
      seller: item.seller || preferredStore,
      productUrl:
        (item.directStores && item.directStores[0]?.link) ||
        item.flipkartLink ||
        item.amazonLink ||
        item.productUrl,
    };
  });

  return finalized;
};

module.exports = {
  normalizeCategoryKey,
  inferBrandFromTitle,
  shouldRejectCandidate,
  fetchFlipkartBestsellers,
  fetchInternetConsensus,
  scoreProductCandidate,
  rankAndFilterProducts,
};
