const prisma = require('../config/db');
const { getAmazonProductUrl, getFlipkartProductUrl, getStoreProductUrl, isLinkValidForStore } = require('../utils/productUrls');
const { canonicalizeStoreUrl } = require('./directLinkResolver');
const {
  fetchFlipkartBestsellers,
  fetchInternetConsensus,
  rankAndFilterProducts,
  inferBrandFromTitle,
  normalizeCategoryKey,
} = require('./bestsellerEngine');

/**
 * Helper to parse price string or number into a clean float
 */
const parseNumericPrice = (val) => {
  if (typeof val === 'number') return val;
  if (!val) return null;
  const cleaned = String(val).replace(/[^0-9.]/g, '');
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? null : parsed;
};

/**
 * In-Memory Mock Product Catalog (Fail-safe fallback across ALL budget tiers and categories)
 */
const getInMemoryCatalog = ({ query, category, budget, limit = 5 }) => {
  console.log('📦 [SerpAPI Fallback] Using In-Memory Catalog across budget tiers...');
  const catalog = [
    // --- Budget Laptops (Under ₹35,000) ---
    {
      id: 'mock-laptop-budget-1',
      title: 'HP 15s, AMD Ryzen 3 5300U, 8GB RAM, 512GB SSD',
      brand: 'HP',
      category: 'laptop',
      price: 31990,
      originalPrice: 42990,
      discount: 25,
      rating: 4.2,
      reviewCount: 850,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B09U55H2LN',
      description: '15.6 inch FHD Display, Micro-edge, Anti-glare, Windows 11, Great battery backup for college students and light coding.',
      specifications: {
        processor: 'AMD Ryzen 3 5300U (4 Cores, Up to 3.8GHz)',
        ram: '8GB DDR4 RAM (Upgradable)',
        storage: '512GB PCIe NVMe SSD',
        gpu: 'AMD Radeon Graphics',
        display: '15.6 inch FHD IPS (1920x1080)',
        battery: '3-Cell 41Whr Li-ion, Up to 6 hours backup',
        warranty: '1 Year HP Onsite Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-laptop-budget-2',
      title: 'Lenovo IdeaPad Slim 1, AMD Ryzen 3 7320U, 8GB RAM, 512GB SSD',
      brand: 'Lenovo',
      category: 'laptop',
      price: 33490,
      originalPrice: 48990,
      discount: 31,
      rating: 4.1,
      reviewCount: 620,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/lenovo-ideapad-slim-3-intel-core-i3-13th-gen-1305u-8-gb-512-gb-ssd-windows-11-home-15iru8-thin-light-laptop/p/itm0da6a82c011e2',
      description: 'Ultra-thin lightweight laptop, Cloud Grey, Dolby Audio, Rapid Charge, ideal for students on a budget.',
      specifications: {
        processor: 'AMD Ryzen 3 7320U (4 Cores, Up to 4.1GHz)',
        ram: '8GB LPDDR5 RAM',
        storage: '512GB NVMe SSD',
        gpu: 'AMD Radeon 610M Graphics',
        display: '15.6 inch FHD Anti-Glare',
        battery: '42Whr Battery, Up to 7 hours backup',
        warranty: '1 Year Lenovo Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    // --- 40k Budget Laptops (Strictly ₹36,000 - ₹39,990) ---
    {
      id: 'mock-laptop-40k-1',
      title: 'ASUS Vivobook Go 15, AMD Ryzen 5 7520U, 16GB RAM, 512GB SSD',
      brand: 'ASUS',
      category: 'laptop',
      price: 38990,
      originalPrice: 54990,
      discount: 29,
      rating: 4.4,
      reviewCount: 1850,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0C1GGPRQ6',
      description: '15.6 inch FHD Anti-Glare Display, 16GB RAM for smooth coding & Android Studio, Windows 11, Fast Charging battery.',
      specifications: {
        processor: 'AMD Ryzen 5 7520U (Quad-Core, Up to 4.3GHz)',
        ram: '16GB LPDDR5 RAM',
        storage: '512GB PCIe NVMe SSD',
        gpu: 'AMD Radeon Graphics',
        display: '15.6 inch FHD (1920x1080) Eye Care Display',
        battery: '42Whr Battery, Up to 7 hours backup + Fast Charge',
        warranty: '1 Year ASUS Domestic Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-laptop-40k-2',
      title: 'Lenovo IdeaPad Slim 3, Intel Core i3 13th Gen, 16GB RAM, 512GB SSD',
      brand: 'Lenovo',
      category: 'laptop',
      price: 39490,
      originalPrice: 52990,
      discount: 25,
      rating: 4.3,
      reviewCount: 1420,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/lenovo-ideapad-slim-3-intel-core-i3-13th-gen-1305u-8-gb-512-gb-ssd-windows-11-home-15iru8-thin-light-laptop/p/itm0da6a82c011e2',
      description: '13th Gen Intel processor with 16GB RAM under ₹40,000! Lightweight design, backlit keyboard, rapid charge.',
      specifications: {
        processor: 'Intel Core i3-1305U (13th Gen, Up to 4.5GHz)',
        ram: '16GB LPDDR5 4800MHz',
        storage: '512GB NVMe M.2 SSD',
        gpu: 'Intel UHD Graphics',
        display: '15.6 inch FHD IPS Anti-Glare',
        battery: '47Whr Battery, Up to 8 hours backup',
        warranty: '1 Year Lenovo Premier Support',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-laptop-40k-3',
      title: 'Acer Aspire Lite, AMD Ryzen 5 5500U, 16GB RAM, 512GB SSD',
      brand: 'Acer',
      category: 'laptop',
      price: 37990,
      originalPrice: 49990,
      discount: 24,
      rating: 4.2,
      reviewCount: 930,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0C8PYZ6PZ',
      description: 'Hexa-core Ryzen 5 processor with 16GB RAM at an unbeatable price under ₹38,000. Premium metal body.',
      specifications: {
        processor: 'AMD Ryzen 5 5500U (6 Cores, 12 Threads, Up to 4.0GHz)',
        ram: '16GB DDR4 RAM (Dual Channel)',
        storage: '512GB PCIe NVMe SSD',
        gpu: 'AMD Radeon Graphics',
        display: '15.6 inch Full HD Ultra-Slim',
        battery: '45Whr Li-Polymer Battery, Up to 6.5 hours',
        warranty: '1 Year Acer Onsite Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    // --- Mid-Range Coding Laptops (₹45,000 - ₹55,000) ---
    {
      id: 'mock-laptop-mid-1',
      title: 'ASUS Vivobook 15 (2024), Intel Core i5 13th Gen, 16GB RAM, 512GB SSD',
      brand: 'ASUS',
      category: 'laptop',
      price: 45990,
      originalPrice: 62990,
      discount: 27,
      rating: 4.4,
      reviewCount: 1420,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0C1GHKX58',
      description: 'Thin and Light Laptop, 15.6 inch FHD Anti-Glare, Windows 11, Backlit KB, 42Whr Battery, Good for Coding & Android Studio.',
      specifications: {
        processor: 'Intel Core i5 1335U (13th Gen, Up to 4.6GHz)',
        ram: '16GB DDR4 (Dual Channel, Upgradable up to 24GB)',
        storage: '512GB PCIe NVMe M.2 SSD',
        gpu: 'Integrated Intel Iris Xe Graphics',
        display: '15.6 inch FHD IPS, 250 nits',
        battery: '3-Cell 42Whr Li-ion, Up to 6-7 hours real-world backup',
        warranty: '1 Year ASUS Onsite Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-laptop-mid-2',
      title: 'Lenovo IdeaPad Slim 3, Intel Core i5 12th Gen, 16GB RAM, 512GB SSD',
      brand: 'Lenovo',
      category: 'laptop',
      price: 43990,
      originalPrice: 60990,
      discount: 28,
      rating: 4.2,
      reviewCount: 2100,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0BY8MCQDF',
      description: '15.6 inch FHD Lightweight Laptop, Rapid Charge, Backlit Keyboard, Privacy Shutter, Perfect for College Students and Programming.',
      specifications: {
        processor: 'Intel Core i5 1235U (10 Cores, Up to 4.4GHz)',
        ram: '16GB DDR4',
        storage: '512GB NVMe SSD',
        gpu: 'Intel Iris Xe Graphics',
        display: '15.6 inch FHD TN (1920x1080)',
        battery: '38Whr Battery, Up to 5 hours backup',
        warranty: '1 Year Lenovo Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    // --- 60k Budget Tier (₹54,000 - ₹62,000) — Perfect for coding, OLED & light gaming ---
    {
      id: 'mock-laptop-60k-1',
      title: 'Lenovo IdeaPad Slim 5 (OLED), AMD Ryzen 7 7730U, 16GB RAM, 512GB SSD',
      brand: 'Lenovo',
      category: 'laptop',
      price: 59990,
      originalPrice: 79990,
      discount: 25,
      rating: 4.5,
      reviewCount: 1650,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/lenovo-ideapad-slim-5-wuxga-oled-copilot-pc-full-metal-body-amd-ryzen-ai-7-octa-core-350-24-gb-1-tb-ssd-windows-11-home-14akp10-thin-light-laptop/p/itm078f4ceaf6192',
      description: '14/15.6 inch FHD OLED Display, 16GB RAM, Aluminum body, Backlit KB, 1080p FHD camera, up to 9 hours battery backup. Ultimate coding & media machine.',
      specifications: {
        processor: 'AMD Ryzen 7 7730U (8 Cores, 16 Threads, Up to 4.5GHz)',
        ram: '16GB LPDDR4x 4266MHz',
        storage: '512GB PCIe NVMe M.2 SSD',
        gpu: 'AMD Radeon Graphics',
        display: '15.6 inch WUXGA OLED (1920x1200) 100% DCI-P3 400 nits',
        battery: '56Whr Battery, Up to 9 hours real-world backup + Rapid Charge',
        warranty: '1 Year Lenovo Premium Care Onsite Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-laptop-60k-2',
      title: 'ASUS Vivobook 16X OLED, AMD Ryzen 7 5800H, 16GB RAM, 512GB SSD',
      brand: 'ASUS',
      category: 'laptop',
      price: 57990,
      originalPrice: 76990,
      discount: 25,
      rating: 4.5,
      reviewCount: 2200,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0C1GJX9S6',
      description: '16-inch 4K/FHD+ OLED Display, Hexa-core H-series processor for heavy coding, Docker, Android Studio, Privacy shutter.',
      specifications: {
        processor: 'AMD Ryzen 7 5800H (8 Cores, 16 Threads, High Performance H-Series)',
        ram: '16GB DDR4 (Upgradable to 24GB)',
        storage: '512GB PCIe 3.0 NVMe SSD',
        gpu: 'AMD Radeon Vega 8 Graphics',
        display: '16.0 inch WUXGA (1920x1200) OLED 16:10 aspect ratio',
        battery: '50Whr 3-Cell Li-ion, Up to 7 hours backup',
        warranty: '1 Year ASUS Domestic Onsite Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-laptop-60k-3',
      title: 'HP Pavilion 15 (2024), Intel Core i5 13th Gen, 16GB RAM, 512GB SSD',
      brand: 'HP',
      category: 'laptop',
      price: 56990,
      originalPrice: 74990,
      discount: 24,
      rating: 4.4,
      reviewCount: 1890,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0C3RGT964',
      description: '13th Gen Intel Core i5 processor, B&O Audio, Eye-safe FHD IPS Display, Backlit KB, Fast Charge, great for developers.',
      specifications: {
        processor: 'Intel Core i5-1335U (10 Cores, 12 Threads, Up to 4.6GHz)',
        ram: '16GB DDR4 3200MHz',
        storage: '512GB PCIe NVMe M.2 SSD',
        gpu: 'Intel Iris Xe Graphics',
        display: '15.6 inch FHD IPS Anti-Glare Micro-Edge',
        battery: '41Whr Li-ion, Up to 6.5 hours + HP Fast Charge (50% in 45 mins)',
        warranty: '1 Year HP Onsite Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-laptop-60k-4',
      title: 'Acer Nitro V Gaming, Intel Core i5 13th Gen, RTX 2050 4GB, 16GB RAM, 512GB SSD',
      brand: 'Acer',
      category: 'laptop',
      price: 58990,
      originalPrice: 77990,
      discount: 24,
      rating: 4.3,
      reviewCount: 1120,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Vijay Sales',
      productUrl: 'https://www.vijaysales.com/acer-aspire-lite-12th-gen-intel-core-i5/p/554524',
      description: 'Dedicated NVIDIA RTX 2050 4GB GPU under ₹60,000! Ideal for AI/ML development, 3D rendering, CAD, and gaming.',
      specifications: {
        processor: 'Intel Core i5-13420H (8 Cores, Up to 4.6GHz)',
        ram: '16GB DDR5 5200MHz (Fastest in class)',
        storage: '512GB PCIe Gen 4 NVMe SSD',
        gpu: 'NVIDIA GeForce RTX 2050 4GB GDDR6 Dedicated GPU',
        display: '15.6 inch FHD IPS 144Hz Refresh Rate',
        battery: '57Whr Battery, Up to 5 hours backup under load',
        warranty: '1 Year Acer International Travelers Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    // --- 70k Budget Tier (₹65,000 - ₹78,000) ---
    {
      id: 'mock-laptop-70k-1',
      title: 'ASUS TUF Gaming A15, AMD Ryzen 7 7735HS, RTX 3050 4GB, 16GB RAM, 512GB SSD',
      brand: 'ASUS',
      category: 'laptop',
      price: 68990,
      originalPrice: 92990,
      discount: 26,
      rating: 4.5,
      reviewCount: 1400,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0C4TW7328',
      description: 'AMD Ryzen 7 HS-Series CPU with RTX 3050 dedicated graphics. 90Whr monster battery for all-day coding & gaming.',
      specifications: {
        processor: 'AMD Ryzen 7 7735HS (8 Cores, 16 Threads, Up to 4.75GHz)',
        ram: '16GB DDR5 4800MHz',
        storage: '512GB PCIe 4.0 NVMe SSD',
        gpu: 'NVIDIA GeForce RTX 3050 4GB GDDR6',
        display: '15.6 inch FHD 144Hz Adaptive-Sync',
        battery: '90Whr 4-Cell Li-ion, Up to 10 hours video playback',
        warranty: '1 Year ASUS Onsite Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    // --- High-End Gaming / Pro Laptops (₹80,000 - ₹1,10,000) ---
    {
      id: 'mock-laptop-high-1',
      title: 'ASUS TUF Gaming F15, Intel Core i7 13th Gen, RTX 4050 6GB, 16GB RAM, 1TB SSD',
      brand: 'ASUS',
      category: 'laptop',
      price: 84990,
      originalPrice: 114990,
      discount: 26,
      rating: 4.6,
      reviewCount: 940,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0BY8MCQDF',
      description: '15.6 inch FHD 144Hz Gaming Laptop, NVIDIA RTX 4050, 90Whr Battery, RGB Backlit KB, Military-Grade Toughness.',
      specifications: {
        processor: 'Intel Core i7 13620H (10 Cores, Up to 4.9GHz)',
        ram: '16GB DDR5 4800MHz (Upgradable to 32GB)',
        storage: '1TB PCIe 4.0 NVMe M.2 SSD',
        gpu: 'NVIDIA GeForce RTX 4050 6GB GDDR6',
        display: '15.6 inch FHD 144Hz sRGB 100%',
        battery: '90Whr 4-Cell Li-ion, Excellent Gaming Battery',
        warranty: '1 Year ASUS Onsite Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-laptop-high-2',
      title: 'MacBook Air M2, 8-Core CPU, 10-Core GPU, 16GB Unified Memory, 512GB SSD',
      brand: 'Apple',
      category: 'laptop',
      price: 99990,
      originalPrice: 129900,
      discount: 23,
      rating: 4.8,
      reviewCount: 3400,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Croma',
      productUrl: 'https://www.croma.com/apple-macbook-air-m2-chip-8gb-ram-256gb-ssd-mac-os-13-6-inch-/p/256605',
      description: '13.6-inch Liquid Retina Display, MagSafe 3, 18 hours battery life, ultimate performance for developers and creators.',
      specifications: {
        processor: 'Apple M2 Chip (8-Core CPU)',
        ram: '16GB Unified Memory',
        storage: '512GB Superfast SSD',
        gpu: '10-Core Apple GPU',
        display: '13.6-inch Liquid Retina with True Tone',
        battery: 'Up to 18 hours battery life',
        warranty: '1 Year Apple India Warranty',
      },
      source: 'IN_MEMORY_CATALOG',
    },
    // --- Smartphones (All Tiers) ---
    {
      id: 'mock-phone-budget',
      title: 'Redmi Note 13 5G, 8GB RAM, 256GB Storage',
      brand: 'Xiaomi',
      category: 'smartphone',
      price: 16999,
      originalPrice: 20999,
      discount: 19,
      rating: 4.3,
      reviewCount: 4500,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0CQG5C384',
      description: '6.67 inch FHD+ pOLED 120Hz, MediaTek Dimensity 6080, 108MP Camera, 5000mAh Battery.',
      specifications: { processor: 'Dimensity 6080 5G', ram: '8GB', storage: '256GB', battery: '5000mAh + 33W Fast Charge' },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-phone-mid',
      title: 'OnePlus Nord CE 4 5G, 8GB RAM, 256GB Storage',
      brand: 'OnePlus',
      category: 'smartphone',
      price: 26999,
      originalPrice: 29999,
      discount: 10,
      rating: 4.5,
      reviewCount: 3100,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/dp/B0CYT2PKZ7',
      description: 'Snapdragon 7 Gen 3, 100W SuperVOOC Fast Charging, 5500mAh Battery, 120Hz AMOLED.',
      specifications: { processor: 'Snapdragon 7 Gen 3', ram: '8GB', storage: '256GB', battery: '5500mAh + 100W Charging' },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-phone-high',
      title: 'iPhone 15 (128 GB) - Black',
      brand: 'Apple',
      category: 'smartphone',
      price: 66990,
      originalPrice: 79900,
      discount: 16,
      rating: 4.7,
      reviewCount: 8900,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/apple-iphone-15-black-128-gb/p/itmc758509c31406',
      description: 'Dynamic Island, 48MP Main Camera, A16 Bionic chip, USB-C connector.',
      specifications: { processor: 'A16 Bionic Chip', ram: '6GB', storage: '128GB', battery: 'All-day battery life' },
      source: 'IN_MEMORY_CATALOG',
    },
    // --- Smart TVs ---
    {
      id: 'mock-tv-xiaomi-f',
      title: 'Xiaomi F Series 108 cm (43 inch) Ultra HD (4K) LED Smart Fire TV',
      brand: 'Xiaomi',
      category: 'smart tv',
      price: 26499,
      originalPrice: 37999,
      discount: 30,
      rating: 4.3,
      reviewCount: 90783,
      ratingCount: 90783,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/xiaomi-f-series-108-cm-43-inch-ultra-hd-4k-led-smart-fire-tv-dolby-audio-box-speakers-alexa-32gb-storage-filmmaker-mode-mi/p/itm9b2211eefe03b',
      description: '4K Ultra HD, Dolby Audio Box Speakers, Alexa Built-in, 32GB Storage, Filmmaker Mode.',
      specifications: { display: '43 inch 4K UHD (3840x2160)', sound: '24W Dolby Audio', launchYear: '2025', warranty: '1 Year Comprehensive + 1 Year Panel' },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-tv-hisense-qled',
      title: 'Hisense E75Q 108 cm (43 inch) QLED Ultra HD (4K) Smart TV',
      brand: 'Hisense',
      category: 'smart tv',
      price: 28490,
      originalPrice: 44999,
      discount: 37,
      rating: 4.2,
      reviewCount: 1220,
      ratingCount: 1220,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/search?q=Hisense+43E75Q+43+inch+QLED+4K+Smart+TV',
      description: '4K QLED Quantum Dot, Dolby Vision & Atmos, AI Picture Engine, 120Hz High Refresh Mode.',
      specifications: { display: '43 inch 4K QLED Quantum Dot', sound: 'Dolby Atmos', refreshRate: '60Hz Native / High Refresh Mode', warranty: '2 Years Comprehensive Warranty' },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-tv-tcl-v6c',
      title: 'TCL 108 cm (43 inch) 4K Ultra HD LED Smart Google TV (43V6C)',
      brand: 'TCL',
      category: 'smart tv',
      price: 29990,
      originalPrice: 52990,
      discount: 43,
      rating: 4.2,
      reviewCount: 7133,
      ratingCount: 7133,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/tcl-108-cm-43-inch-ultra-hd-4k-led-smart-google-tv-memc-dolby-vision-atmos-hva-panel-metallic-bezel-less/p/itm5d378f9c2e8a7',
      description: '4K UHD HVA Panel, MEMC, Dolby Vision-Atmos, Google TV OS, Metallic Bezel-Less.',
      specifications: { display: '43 inch 4K UHD HVA Panel', sound: '24W Dolby Atmos', refreshRate: '60Hz MEMC', launchYear: '2025' },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-tv-xiaomi-fx-pro',
      title: 'Xiaomi FX Pro 108 cm (43 inch) QLED Ultra HD (4K) Smart Fire TV',
      brand: 'Xiaomi',
      category: 'smart tv',
      price: 29999,
      originalPrice: 44999,
      discount: 33,
      rating: 4.1,
      reviewCount: 24802,
      ratingCount: 24802,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/xiaomi-fx-pro-108-cm-43-inch-qled-ultra-hd-4k-smart-fire-tv-alexa-built-in-hdr-10-32-gb-storage-30w-dolby-audio-premium-metal-bezel-less-design-film-maker-mode-mi/p/itmcb56fdf94c19a',
      description: '4K QLED Display, 30W Dolby Audio, HDR10+, 32GB Storage, Metal Bezel-less Design.',
      specifications: { display: '43 inch 4K QLED UHD', sound: '30W Dolby Audio', launchYear: '2025', warranty: '1 Year Comprehensive + 1 Year Panel' },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-tv-mid',
      title: 'Samsung 108 cm (43 inch) Crystal 4K Vivid Pro Ultra HD Smart TV',
      brand: 'Samsung',
      category: 'smart tv',
      price: 33990,
      originalPrice: 49900,
      discount: 32,
      rating: 4.4,
      reviewCount: 4100,
      ratingCount: 4100,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Amazon India',
      productUrl: 'https://www.amazon.in/s?k=Samsung+43+inch+Crystal+4K+Vivid+Pro+Smart+TV',
      description: 'Crystal Processor 4K, 4K Upscaling, HDR10+, Tizen OS, Q-Symphony Sound.',
      specifications: { display: '43 inch 4K Crystal UHD', sound: '20W Q-Symphony + OTS Lite', refreshRate: '50/60Hz Motion Xcelerator', warranty: '1 Year Standard + 1 Year Panel' },
      source: 'IN_MEMORY_CATALOG',
    },
    {
      id: 'mock-tv-lg',
      title: 'LG 108 cm (43 inch) 4K Ultra HD Smart LED TV (webOS)',
      brand: 'LG',
      category: 'smart tv',
      price: 34990,
      originalPrice: 49990,
      discount: 30,
      rating: 4.4,
      reviewCount: 3800,
      ratingCount: 3800,
      image: 'https://m.media-amazon.com/images/I/71c0GSxnEwL._SX679_.jpg',
      seller: 'Flipkart',
      productUrl: 'https://www.flipkart.com/search?q=LG+43+inch+4K+Ultra+HD+Smart+LED+TV+webOS',
      description: 'a5 AI Processor 4K Gen6, HDR10 Pro, AI Sound, webOS Smart TV with Magic Remote.',
      specifications: { display: '43 inch 4K UHD Active HDR', sound: '20W AI Sound (Virtual 5.1 Up-mix)', refreshRate: '60Hz TruMotion', warranty: '1 Year LG India Warranty' },
      source: 'IN_MEMORY_CATALOG',
    }
  ];

  const normalizeCat = (c) => {
    const lc = (c || '').toLowerCase();
    if (lc.includes('tv') || lc.includes('television')) return 'smart tv';
    if (lc.includes('phone') || lc.includes('mobile')) return 'smartphone';
    if (lc.includes('laptop') || lc.includes('notebook')) return 'laptop';
    return lc;
  };
  const targetCat = normalizeCat(category);

  if (budget && !isNaN(budget)) {
    const maxB = parseFloat(budget); // STRICT budget! No 1.15x inflation!
    let filtered = catalog.filter((p) => p.price <= maxB);
    if (targetCat && targetCat !== 'general') {
      const catFiltered = filtered.filter((p) => normalizeCat(p.category) === targetCat);
      if (catFiltered.length > 0) filtered = catFiltered;
    }
    if (filtered.length > 0) {
      // Sort by how close the price is to the user's budget (highest specs within budget first)
      filtered.sort((a, b) => Math.abs(maxB - a.price) - Math.abs(maxB - b.price));
      return filtered.slice(0, limit);
    } else {
      console.warn(`⚠️ [InMemoryCatalog] No items strictly <= ₹${maxB}. Returning cheapest available items sorted by price.`);
      const sortedByPrice = [...catalog].sort((a, b) => a.price - b.price);
      if (targetCat && targetCat !== 'general') {
        const catSorted = sortedByPrice.filter((p) => normalizeCat(p.category) === targetCat);
        if (catSorted.length > 0) return catSorted.slice(0, limit);
      }
      return sortedByPrice.slice(0, limit);
    }
  }
  if (targetCat && targetCat !== 'general') {
    const catOnly = catalog.filter((p) => normalizeCat(p.category) === targetCat);
    if (catOnly.length > 0) return catOnly.slice(0, limit);
  }
  return catalog.slice(0, limit);
};

const RANKER_CACHE_VERSION = 2;

/**
 * Fallback: Search products from local PostgreSQL database (with In-Memory Catalog backup)
 */
const searchFromDatabase = async ({ query, category, budget, brand, limit = 5 }) => {
  const targetCat = normalizeCategoryKey(category, query);
  try {
    const where = { inStock: true };
    if (category && category.toLowerCase() !== 'general') {
      where.category = { contains: targetCat === 'tv' ? 'tv' : targetCat, mode: 'insensitive' };
    }
    if (budget && !isNaN(budget)) {
      where.price = { lte: parseFloat(budget) };
    }

    let products = await prisma.product.findMany({
      where: {
        ...where,
        OR: query ? [
          { title: { contains: query, mode: 'insensitive' } },
          { brand: { contains: query, mode: 'insensitive' } },
          { description: { contains: query, mode: 'insensitive' } },
        ] : undefined,
      },
      orderBy: [{ rating: 'desc' }, { reviewCount: 'desc' }],
      take: limit * 3,
    });

    if (!products || products.length === 0) {
      products = await prisma.product.findMany({
        where,
        orderBy: [{ rating: 'desc' }, { reviewCount: 'desc' }],
        take: limit * 3,
      });
    }

    const mappedDb = (products || []).map((p) => ({
      id: p.id,
      title: p.title,
      brand: p.brand || 'Generic',
      category: p.category || 'electronics',
      price: p.price,
      originalPrice: p.originalPrice || null,
      discount: p.discount || null,
      rating: p.rating || 4.2,
      ratingCount: p.reviewCount || 0,
      reviewCount: p.reviewCount || 150,
      image: p.image || '',
      seller: 'Amazon India',
      productUrl: getAmazonProductUrl(p),
      description: p.description || '',
      specifications: p.specifications || {},
      source: 'DATABASE_FALLBACK',
    }));

    const catalogBackup = getInMemoryCatalog({ query, category, budget, limit: limit * 2 });
    const ranked = rankAndFilterProducts([...mappedDb, ...catalogBackup], {
      query,
      category,
      budget,
      explicitBrand: brand,
      limit,
    });
    if (ranked.length > 0) return ranked;
    return catalogBackup;
  } catch (err) {
    console.warn(`⚠️ [SerpAPI Fallback] Database search error (${err.message.split('\n')[0]}). Switching to In-Memory Catalog...`);
    return getInMemoryCatalog({ query, category, budget, limit });
  }
};

/**
 * Check products_cache in PostgreSQL (1 hour TTL, only ranked v2 entries)
 */
const getCachedProducts = async ({ query, category, budget, brand, limit = 5 }) => {
  try {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const where = {
      lastUpdated: { gte: oneHourAgo },
    };
    if (category && category.toLowerCase() !== 'general') {
      where.category = category.toLowerCase();
    }
    if (budget && !isNaN(budget)) {
      where.price = { lte: parseFloat(budget) };
    }
    if (query) {
      where.productName = { contains: query, mode: 'insensitive' };
    }

    const cached = await prisma.productCache.findMany({
      where,
      orderBy: [{ rating: 'desc' }, { price: 'asc' }],
      take: limit * 3,
    });

    const v2Cached = (cached || []).filter((p) => p?.specs?._rankedVersion === RANKER_CACHE_VERSION);
    if (v2Cached.length > 0) {
      console.log(`📦 [ProductCache] Hit! Found ${v2Cached.length} ranked v2 cached products in PostgreSQL.`);
      const mapped = v2Cached.map((p) => {
        const rawSpecs = (p.specs && typeof p.specs === 'object') ? { ...p.specs } : {};
        const directStores = Array.isArray(rawSpecs._directStores) ? rawSpecs._directStores : undefined;
        const ratingCount = parseInt(rawSpecs._ratingCount || 0, 10) || 150;
        delete rawSpecs._directStores;
        delete rawSpecs._rankedVersion;
        delete rawSpecs._ratingCount;
        return {
          id: p.id,
          title: p.productName,
          brand: inferBrandFromTitle(p.productName, '', normalizeCategoryKey(p.category, p.productName)),
          category: p.category || 'electronics',
          price: p.price,
          originalPrice: null,
          discount: null,
          rating: p.rating || 4.3,
          ratingCount,
          reviewCount: ratingCount,
          image: p.image || '',
          seller: p.store || 'Amazon India',
          productUrl: getStoreProductUrl({ title: p.productName, productUrl: p.url, category: p.category, directStores }, p.store || 'Amazon India'),
          description: p.productName,
          specifications: rawSpecs,
          directStores,
          source: 'POSTGRES_CACHE',
        };
      });
      const ranked = rankAndFilterProducts(mapped, { query, category, budget, explicitBrand: brand, limit });
      if (ranked.length >= Math.min(2, limit)) return ranked;
    }
  } catch (err) {
    console.warn(`⚠️ [ProductCache] Error checking cache: ${err.message.split('\n')[0]}`);
  }
  return null;
};

/**
 * Save products to products_cache in PostgreSQL
 */
const saveToProductCache = async (products, category) => {
  try {
    if (!products || products.length === 0) return;
    for (const p of products) {
      if (!p.title) continue;
      const specsToCache = {
        ...(p.specifications || {}),
        _rankedVersion: RANKER_CACHE_VERSION,
        _ratingCount: p.ratingCount || p.reviewCount || 0,
      };
      if (Array.isArray(p.directStores) && p.directStores.length > 0) {
        specsToCache._directStores = p.directStores;
      }
      await prisma.productCache.upsert({
        where: { productName: p.title.slice(0, 190) },
        update: {
          price: p.price || 45990,
          rating: p.rating || 4.3,
          store: p.seller || p.source || 'Amazon India',
          image: p.image || '',
          url: p.productUrl || '',
          category: (category || p.category || 'electronics').toLowerCase(),
          specs: specsToCache,
          lastUpdated: new Date(),
        },
        create: {
          productName: p.title.slice(0, 190),
          price: p.price || 45990,
          rating: p.rating || 4.3,
          store: p.seller || p.source || 'Amazon India',
          image: p.image || '',
          url: p.productUrl || '',
          category: (category || p.category || 'electronics').toLowerCase(),
          specs: specsToCache,
        },
      });
    }
    console.log(`💾 [ProductCache] Cached ${products.length} ranked v2 products to PostgreSQL.`);
  } catch (err) {
    console.warn(`⚠️ [ProductCache] Error saving to cache: ${err.message.split('\n')[0]}`);
  }
};

const TARGET_STORES = [
  { key: 'amazon', label: 'Amazon India' },
  { key: 'flipkart', label: 'Flipkart' },
  { key: 'croma', label: 'Croma' },
  { key: 'reliance', label: 'Reliance Digital' },
  { key: 'vijay', label: 'Vijay Sales' },
  { key: 'cliq', label: 'Tata CliQ' },
];

/**
 * Fetch exact multi-store direct links & prices via SerpAPI Google Immersive Product API
 */
const fetchImmersiveStoreOffers = async (product, apiKey) => {
  const token = product?.immersiveToken;
  if (!token || !apiKey) return product;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://serpapi.com/search.json?engine=google_immersive_product&page_token=${encodeURIComponent(token)}&more_stores=true&api_key=${apiKey}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return product;

    const data = await res.json();
    const rawStores = data?.product_results?.stores || [];
    const directStores = [];
    const linkFields = {};

    for (const s of rawStores) {
      const sName = (s.name || '').toLowerCase();
      const matched = TARGET_STORES.find((ts) => sName.includes(ts.key));
      if (!matched) continue;

      const candidateLink = s.direct_link || s.link;
      if (!isLinkValidForStore(candidateLink, matched.label)) continue;

      const cleanUrl = canonicalizeStoreUrl(candidateLink, matched.key);
      const numericPrice = parseNumericPrice(s.extracted_price || s.price);

      if (!directStores.some((d) => d.store === matched.label)) {
        directStores.push({
          store: matched.label,
          price: numericPrice || product.price,
          link: cleanUrl,
        });
        if (matched.key === 'amazon') linkFields.amazonLink = cleanUrl;
        if (matched.key === 'flipkart') linkFields.flipkartLink = cleanUrl;
        if (matched.key === 'croma') linkFields.cromaLink = cleanUrl;
        if (matched.key === 'reliance') linkFields.relianceLink = cleanUrl;
        if (matched.key === 'vijay') linkFields.vijayLink = cleanUrl;
      }
    }

    if (directStores.length === 0) return product;
    return {
      ...product,
      ...linkFields,
      directStores,
      productUrl: directStores[0].link || product.productUrl,
    };
  } catch {
    return product;
  } finally {
    clearTimeout(timeout);
  }
};

const normalizeSearchQuery = (query, category, budget) => {
  let q = (query || `${category || 'laptop'} under ${budget || '50000'}`).trim();
  q = q.replace(/\b(\d+(?:\.\d+)?)\s*k\b/gi, (_, num) => String(Math.round(parseFloat(num) * 1000)));
  if (/\btv\b/i.test(q) && !/\bsmart\s+tv\b/i.test(q)) {
    q = q.replace(/\btv\b/i, 'smart tv');
  }
  if (budget && !isNaN(budget) && !q.toLowerCase().includes('under') && !q.includes(String(budget))) {
    q += ` under ${Math.round(budget)}`;
  }
  return q;
};

const fetchSerpShoppingCandidates = async ({ searchQuery, category, budget, apiKey, limit = 20 }) => {
  if (!apiKey) return [];
  const catKey = normalizeCategoryKey(category, searchQuery);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    let url = `https://serpapi.com/search.json?engine=google_shopping&q=${encodeURIComponent(searchQuery)}&api_key=${apiKey}&gl=in&hl=en&num=${limit}`;
    if (budget && !isNaN(budget) && Number(budget) > 0) {
      url += `&max_price=${Math.floor(Number(budget))}`;
    }

    console.log(`🔍 [SerpAPI] Fetching Google Shopping results for: "${searchQuery}"...`);
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`SerpAPI HTTP error! Status: ${response.status}`);
    }

    const data = await response.json();
    const results = data.shopping_results || [];

    return results.slice(0, limit).map((item, idx) => {
      const price = parseNumericPrice(item.extracted_price || item.price);
      const sellerName = item.source || item.merchant || 'Amazon India';
      const rawRating = parseNumericPrice(item.rating);
      const rawReviews = parseInt(item.reviews, 10) || 0;
      const directUrl = getStoreProductUrl(item, sellerName);
      const isAmazon = /amazon/i.test(sellerName) && isLinkValidForStore(directUrl, 'Amazon India');
      const isFlipkart = /flipkart/i.test(sellerName) && isLinkValidForStore(directUrl, 'Flipkart');

      return {
        id: item.product_id || item.docid || `serp-${idx}-${Date.now()}`,
        title: item.title || 'Unknown Product',
        brand: inferBrandFromTitle(item.title, item.source, catKey),
        category: category || 'electronics',
        price: price || 45990,
        originalPrice: null,
        discount: null,
        rating: rawRating || 0,
        hasVerifiedRating: Boolean(rawRating && rawReviews > 0),
        ratingCount: rawReviews,
        reviewCount: rawReviews,
        image: item.thumbnail || '',
        seller: sellerName,
        productUrl: directUrl,
        amazonLink: isAmazon ? directUrl : undefined,
        flipkartLink: isFlipkart ? directUrl : undefined,
        directStores: isAmazon || isFlipkart ? [{ store: isAmazon ? 'Amazon India' : 'Flipkart', price: price || 45990, link: directUrl }] : undefined,
        immersiveToken: item.immersive_product_page_token || null,
        description: item.snippet || item.title || '',
        specifications: {},
        source: 'SERPAPI_LIVE',
      };
    });
  } catch (err) {
    console.warn(`⚠️ [SerpAPI] Google Shopping fetch error: ${err.message}`);
    return [];
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Primary Service: Live Internet Bestseller + Multi-Source Product Search
 * Combines Flipkart `sort=popularity`, SerpAPI Google Shopping (`max_price`),
 * and 2026 Web Bestseller/Editorial consensus, then ranks by verified quality & popularity.
 */
const searchProducts = async ({ query, category, budget, brand, limit = 5 }) => {
  // 1. Check PostgreSQL products_cache (only ranked v2 entries!)
  const cachedResults = await getCachedProducts({ query, category, budget, brand, limit });
  if (cachedResults && cachedResults.length > 0) {
    return cachedResults;
  }

  const apiKey = process.env.SERPAPI_KEY?.trim();
  const searchQuery = normalizeSearchQuery(query, category, budget);

  // 2. Fetch live sources in parallel:
  //    - Flipkart live `sort=popularity` bestsellers (free, real ratings/reviewCounts, direct links)
  //    - SerpAPI Google Shopping (strict max_price filter, immersive store tokens)
  //    - SerpAPI Google Web consensus ("best <category> under <budget> india <year>")
  const [fkRes, serpRes, consensusRes] = await Promise.allSettled([
    fetchFlipkartBestsellers({ query: searchQuery, category, budget, limit: 18 }),
    apiKey
      ? fetchSerpShoppingCandidates({ searchQuery, category, budget, apiKey, limit: 20 })
      : Promise.resolve([]),
    apiKey
      ? fetchInternetConsensus({ query: searchQuery, category, budget, apiKey })
      : Promise.resolve([]),
  ]);

  const fkCandidates = fkRes.status === 'fulfilled' ? fkRes.value : [];
  const serpCandidates = serpRes.status === 'fulfilled' ? serpRes.value : [];
  const consensusSnippets = consensusRes.status === 'fulfilled' ? consensusRes.value : [];

  console.log(
    `🌐 [Live Search] Flipkart bestsellers: ${fkCandidates.length}, Google Shopping: ${serpCandidates.length}, Consensus signals: ${consensusSnippets.length}`
  );

  // Prefer Flipkart live popularity + SerpAPI live results together
  let combined = [...fkCandidates, ...serpCandidates];
  let ranked = rankAndFilterProducts(combined, {
    query: searchQuery,
    category,
    budget,
    explicitBrand: brand,
    consensusSnippets,
    limit,
  });

  // Only fallback to PostgreSQL / In-Memory catalog if live sources returned too few valid items
  if (ranked.length < Math.min(2, limit)) {
    console.warn(`⚠️ [BestsellerEngine] Live candidates (${ranked.length}) below threshold; blending Hybrid DB/Catalog fallback.`);
    const dbFallback = await searchFromDatabase({ query: searchQuery, category, budget, brand, limit: limit * 2 });
    combined = [...combined, ...dbFallback];
    ranked = rankAndFilterProducts(combined, {
      query: searchQuery,
      category,
      budget,
      explicitBrand: brand,
      consensusSnippets,
      limit,
    });
  }

  if (ranked.length === 0) {
    return getInMemoryCatalog({ query: searchQuery, category, budget, limit });
  }

  // Enrich top winners with SerpAPI Google Immersive multi-store direct offers when tokens exist
  const enrichedWithStores = apiKey
    ? await Promise.all(ranked.map((p) => fetchImmersiveStoreOffers(p, apiKey)))
    : ranked;

  const finalResults = enrichedWithStores.map(({ immersiveToken, hasVerifiedRating, isAd, popularityRank, ...rest }) => ({
    ...rest,
    rating: rest.rating || 4.2,
    reviewCount: rest.reviewCount || rest.ratingCount || 120,
  }));

  console.log(
    `🏆 [BestsellerEngine] Top ${finalResults.length} winners for "${searchQuery}": ${finalResults
      .map((p, i) => `#${i + 1} ${p.title.slice(0, 38)} (₹${p.price}, ${p.rating}★/${p.reviewCount}, score=${p.bestsellerScore})`)
      .join(' | ')}`
  );

  saveToProductCache(finalResults, category).catch(() => {});
  return finalResults;
};

module.exports = {
  searchProducts,
  searchFromDatabase,
  getCachedProducts,
  saveToProductCache,
};
