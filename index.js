const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const config = require('./config/config.json');

const app = express();
const port = process.env.PORT || 8000;
const configFilePath = path.join(__dirname, 'config', 'config.json');
const featuredPageUrl = 'https://www.fcsurplus.ca/shopping/featured.asp';
const computerCategoryUrl = 'https://www.fcsurplus.ca/shopping/products/c376-computer-equipment/';
const giftCategoryUrl = 'https://www.fcsurplus.ca/shopping/products/c529-gift-seasonal/';
const campingCategoryUrl = 'https://www.fcsurplus.ca/shopping/products/c366-camping-gear/';
const tacticalCategories = [
  {
    name: 'Military Surplus',
    url: 'https://www.fcsurplus.ca/shopping/products/c13-military-surplus/',
  },
  {
    name: 'Airsoft, BB, Pellet & Paintball',
    url: 'https://www.fcsurplus.ca/shopping/products/c486-airsoft-bb-pellet-paintball/',
  },
];

const featuredImageRequestConcurrency = 4;
const productPageRequestTimeout = 30000;
const productPageRequestRetryDelay = 1000;
const productNoticeInterval = 5;
const productNoticeCountCookie = 'productDisplaysSinceNotice';

let featuredProducts = [];
let computerProducts = [];
const computerProductDetails = new Map();
let giftProducts = [];
const giftProductDetails = new Map();
let campingProducts = [];
const campingProductDetails = new Map();
let tacticalProducts = [];
const tacticalProductDetails = new Map();
const productListReadiness = {
  featured: false,
  computer: false,
  gifts: false,
  camping: false,
  tactical: false,
};
const webcamUrls = [1, 3, 4].map(
  (cameraNumber) => `https://www.fcsurplus.com/webcam/cams/cam${cameraNumber}.jpg`,
);
const webcamSnapshotDirectory = path.join(__dirname, 'media', 'webcams');
const webcamSnapshotMaxAge = 5 * 60 * 1000;
const webcamSnapshotRequests = new Map();
const imageExtensions = new Set(['.avif', '.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp']);
const videoExtensions = new Set(['.m4v', '.mov', '.mp4', '.ogv', '.webm']);
const mediaFolders = [
  { name: 'images', extensions: imageExtensions, mediaType: 'image' },
  { name: 'videos', extensions: videoExtensions, mediaType: 'video' },
];

function decodeHtmlEntities(value) {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (entity, code) => {
      const codePoint = code[0].toLowerCase() === 'x'
        ? Number.parseInt(code.slice(1), 16)
        : Number.parseInt(code, 10);
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity;
    });
}

function getElementContentByClass(html, className) {
  const expression = new RegExp(
    `<[^>]*class=(["'])[^"']*\\b${className}\\b[^"']*\\1[^>]*>([\\s\\S]*?)<\\/[^>]+>`,
    'i',
  );
  return html.match(expression)?.[2];
}

function parseProductSku(html) {
  const structuredDataScripts = html.matchAll(
    /<script\b[^>]*type=(["'])application\/ld\+json\1[^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const script of structuredDataScripts) {
    const sku = script[2].match(/"sku"\s*:\s*"([^"]+)"/i)?.[1];
    if (sku) {
      return decodeHtmlEntities(sku.trim());
    }
  }

  const skuText = html.match(/\bSKU\s*#?\s*:?\s*([A-Z0-9-]+)/i)?.[1];
  return skuText ? decodeHtmlEntities(skuText.trim()) : null;
}

function isZeroPrice(price) {
  return /^\$\s*0+(?:\.0+)?$/.test(price.trim());
}

function parseFeaturedProducts(html) {
  const cardStartExpression = /<div\b[^>]*class=(["'])[^"']*\bFCSFrontPageProductContainer\b[^"']*\1[^>]*>/gi;
  const cardStarts = [...html.matchAll(cardStartExpression)];
  const products = [];

  for (let index = 0; index < cardStarts.length; index += 1) {
    const cardStart = cardStarts[index].index;
    const nextCardStart = cardStarts[index + 1]?.index ?? html.length;
    const cardHtml = html.slice(cardStart, nextCardStart);
    const title = getElementContentByClass(cardHtml, 'FCSFrontPageProductTitle');
    const price = getElementContentByClass(cardHtml, 'FCSFrontPageProductPrice');
    const imageTag = cardHtml.match(
      /<img\b[^>]*class=(["'])[^"']*\bFCSFrontPageProductContentImg\b[^"']*\1[^>]*>/i,
    )?.[0];
    const imageSource = imageTag?.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2];
    const productLink = cardHtml.match(
      /<a\b[^>]*href=(["'])([^"']*shopexd\.asp\?id=[^"']*)\1/i,
    )?.[2];

    if (!title || !price || !imageSource || !productLink) {
      continue;
    }

    const imageUrl = new URL(decodeHtmlEntities(imageSource.trim()), featuredPageUrl);
    const productUrl = new URL(decodeHtmlEntities(productLink.trim()), featuredPageUrl);
    if (imageUrl.protocol !== 'http:' && imageUrl.protocol !== 'https:') {
      continue;
    }
    if (productUrl.protocol !== 'http:' && productUrl.protocol !== 'https:') {
      continue;
    }

    products.push({
      name: decodeHtmlEntities(title.replace(/<[^>]*>/g, '').trim()),
      price: decodeHtmlEntities(price.replace(/<[^>]*>/g, '').trim()),
      sku: null,
      image: imageUrl.href,
      productUrl: productUrl.href,
    });
  }

  if (products.length === 0) {
    throw new Error('No featured products could be parsed from the featured page');
  }

  return products;
}

async function fetchProductDetails(productUrl) {
  const response = await fetch(productUrl, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error(`Product page request failed with status ${response.status}`);
  }

  const html = await response.text();
  const mainImageTag = [...html.matchAll(/<img\b[^>]*>/gi)]
    .map((match) => match[0])
    .find((tag) => /\bid=(["'])pimage\1/i.test(tag)
      || /\bclass=(["'])[^"']*\bmain_image\b[^"']*\1/i.test(tag));
  const imageSource = mainImageTag?.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2];

  if (!imageSource) {
    throw new Error('Product page does not contain a main image');
  }

  const imageUrl = new URL(decodeHtmlEntities(imageSource.trim()), productUrl);
  if (imageUrl.protocol !== 'http:' && imageUrl.protocol !== 'https:') {
    throw new Error('Product page contains an unsupported main image URL');
  }

  const breadcrumb = html.match(
    /<div\b[^>]*class=(["'])[^"']*\bbreadcrumb\b[^"']*\1[^>]*>([\s\S]*?)<\/div>/i,
  )?.[2];
  const breadcrumbLinks = breadcrumb
    ? [...breadcrumb.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)]
    : [];
  const categoryContent = breadcrumbLinks.at(-1)?.[1];
  const category = categoryContent
    ? decodeHtmlEntities(categoryContent.replace(/<[^>]*>/g, '').trim())
    : null;

  return {
    image: imageUrl.href,
    category: category || null,
    sku: parseProductSku(html),
  };
}

async function resolveFeaturedProductImages(products) {
  const cachedImages = new Map(
    featuredProducts.map((product) => [
      product.productUrl,
      { image: product.image, category: product.category, sku: product.sku },
    ]),
  );
  let nextProductIndex = 0;

  const workers = Array.from(
    { length: Math.min(featuredImageRequestConcurrency, products.length) },
    async () => {
      while (nextProductIndex < products.length) {
        const product = products[nextProductIndex];
        nextProductIndex += 1;
        const cachedDetails = cachedImages.get(product.productUrl);

        if (cachedDetails) {
          product.image = cachedDetails.image;
          product.category = cachedDetails.category;
          continue;
        }

        try {
          Object.assign(product, await fetchProductDetails(product.productUrl));
        } catch (error) {
          product.image = null;
          console.error(`Unable to retrieve full image for "${product.name}":`, error);
        }
      }
    },
  );
  await Promise.all(workers);

  const resolvedProducts = products.filter((product) => product.image);
  if (resolvedProducts.length === 0) {
    throw new Error('No full-size featured product images could be retrieved');
  }

  return resolvedProducts;
}

async function loadFeaturedProducts(imageWarnings) {
  try {
    const response = await fetch(featuredPageUrl, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`Featured page request failed with status ${response.status}`);
    }

    const products = parseFeaturedProducts(await response.text());
    featuredProducts = await filterProductsWithLoadableImages(
      await resolveFeaturedProductImages(products),
      'featured',
      imageWarnings,
    );
    console.log(`Loaded ${featuredProducts.length} featured products`);
  } catch (error) {
    console.error('Unable to load featured products:', error);
  }
}

async function filterProductsWithLoadableImages(products, listName, imageWarnings) {
  const imageIsLoadable = new Array(products.length).fill(false);
  const imageFailureCounts = new Map();
  let nextProductIndex = 0;
  const workers = Array.from(
    { length: Math.min(featuredImageRequestConcurrency, products.length) },
    async () => {
      while (nextProductIndex < products.length) {
        const index = nextProductIndex;
        nextProductIndex += 1;
        const product = products[index];

        try {
          const response = await fetch(product.image, {
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) {
            throw new Error(`Image request failed with status ${response.status}`);
          }

          const contentType = response.headers.get('content-type') || '';
          if (contentType && !contentType.toLowerCase().startsWith('image/')) {
            throw new Error(`Image request returned an unsupported content type: ${contentType}`);
          }

          const reader = response.body?.getReader();
          if (!reader) {
            throw new Error('Image request returned no response body');
          }
          const { value, done } = await reader.read();
          await reader.cancel();
          if (done || !value || value.byteLength === 0) {
            throw new Error('Image request returned an empty body');
          }

          imageIsLoadable[index] = true;
        } catch (error) {
          const reason = error.message || 'Unknown image error';
          imageFailureCounts.set(reason, (imageFailureCounts.get(reason) || 0) + 1);
        }
      }
    },
  );
  await Promise.all(workers);

  const loadableProducts = products.filter((product, index) => imageIsLoadable[index]);
  const removedCount = products.length - loadableProducts.length;
  if (removedCount > 0) {
    const failureSummary = [...imageFailureCounts]
      .map(([reason, count]) => `${count} ${reason}`)
      .join('; ');
    imageWarnings.push(
      `Removed ${removedCount} ${listName} products with unavailable images (${failureSummary})`,
    );
  }
  return loadableProducts;
}

function getPageBaseUrl(html, pageUrl) {
  const baseHref = html.match(/<base\b[^>]*href=(["'])(.*?)\1/i)?.[2];
  return baseHref
    ? new URL(decodeHtmlEntities(baseHref.trim()), pageUrl).href
    : pageUrl;
}

async function fetchPageHtml(pageUrl, description) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(pageUrl, {
        signal: AbortSignal.timeout(productPageRequestTimeout),
      });
      if (!response.ok) {
        throw new Error(`${description} request failed with status ${response.status}`);
      }
      return await response.text();
    } catch (error) {
      if (attempt === 1) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, productPageRequestRetryDelay));
    }
  }

  throw new Error(`${description} request failed after retry`);
}

function parseCategoryProducts(html, pageUrl, categoryName) {
  const pageBaseUrl = getPageBaseUrl(html, pageUrl);
  const cardStartExpression = /<div\b[^>]*class=(["'])[^"']*\bdesktop_view\b[^"']*\bproduct-view\b[^"']*\1[^>]*>/gi;
  const cardStarts = [...html.matchAll(cardStartExpression)];
  const products = new Map();

  for (let index = 0; index < cardStarts.length; index += 1) {
    const cardStart = cardStarts[index].index;
    const nextCardStart = cardStarts[index + 1]?.index ?? html.length;
    const cardHtml = html.slice(cardStart, nextCardStart);
    const titleContent = cardHtml.match(
      /<h6\b[^>]*class=(["'])[^"']*\bwidget-product-title\b[^"']*\1[^>]*>([\s\S]*?)<\/h6>/i,
    )?.[2];
    const priceTag = cardHtml.match(
      /<span\b[^>]*class=(["'])price(?:\s[^"']*)?\1[^>]*>([\s\S]*?)<\/span>/i,
    );
    const imageTag = cardHtml.match(
      /<img\b[^>]*class=(["'])[^"']*\bproduct_thumbnail\b[^"']*\1[^>]*>/i,
    )?.[0];
    const imageSource = imageTag?.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2];
    const productLink = cardHtml.match(
      /<a\b[^>]*href=(["'])([^"']*products\/\d+-[^"']*)\1/i,
    )?.[2];

    if (!priceTag || !imageSource || !productLink) {
      continue;
    }

    const productUrl = new URL(decodeHtmlEntities(productLink.trim()), pageBaseUrl);
    const imageUrl = new URL(decodeHtmlEntities(imageSource.trim()), pageBaseUrl);
    if (
      (productUrl.protocol !== 'http:' && productUrl.protocol !== 'https:')
      || (imageUrl.protocol !== 'http:' && imageUrl.protocol !== 'https:')
    ) {
      continue;
    }

    const name = titleContent
      ? decodeHtmlEntities(titleContent.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim())
      : '';
    const price = decodeHtmlEntities(
      priceTag[2].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
    );
    const sku = cardHtml.match(/\bSKU\s*#?\s*:?\s*([A-Z0-9-]+)/i)?.[1] || null;
    const discontinued = [...cardHtml.matchAll(/var\s+aspvar\s*=\s*['"]?(\d+)['"]?/gi)]
      .some((match) => match[1] === '89' || match[1] === '95');
    const existingProduct = products.get(productUrl.href) || {
      name: '',
      price: '',
      sku: null,
      image: '',
      category: categoryName,
      productUrl: productUrl.href,
      discontinued: false,
    };

    if (name) {
      existingProduct.name = name;
    }
    if (price.length > existingProduct.price.length) {
      existingProduct.price = price;
    }
    if (sku) {
      existingProduct.sku = decodeHtmlEntities(sku.trim());
    }
    existingProduct.image = imageUrl.href;
    existingProduct.discontinued = existingProduct.discontinued || discontinued;
    products.set(productUrl.href, existingProduct);
  }

  const parsedProducts = [...products.values()].filter(
    (product) => (
      product.name
      && product.price
      && !isZeroPrice(product.price)
      && product.image
      && !product.discontinued
    ),
  );
  for (const product of parsedProducts) {
    console.log(
      `Parsed ${categoryName} product: SKU ${product.sku || 'not found'} | ${product.name}`,
    );
  }

  return parsedProducts;
}

function parseCategoryPaginationUrls(html, pageUrl) {
  const currentUrl = new URL(pageUrl);
  const paginationUrls = new Set();
  const pageLinks = html.matchAll(/href=(["'])([^"']*[?&]page=\d+[^"']*)\1/gi);

  for (const match of pageLinks) {
    const pageLink = new URL(decodeHtmlEntities(match[2].trim()), currentUrl);
    if (
      pageLink.origin === currentUrl.origin
      && pageLink.pathname === currentUrl.pathname
      && /^\d+$/.test(pageLink.searchParams.get('page') || '')
    ) {
      paginationUrls.add(pageLink.href);
    }
  }

  return [...paginationUrls];
}

function parseCategorySubcategories(html, pageUrl) {
  const pageBaseUrl = getPageBaseUrl(html, pageUrl);
  const pageOrigin = new URL(pageUrl).origin;
  const cardStartExpression = /<div\b[^>]*class=(["'])[^"']*\bcategorysummary\b[^"']*\1[^>]*>/gi;
  const cardStarts = [...html.matchAll(cardStartExpression)];
  const categories = new Map();

  for (let index = 0; index < cardStarts.length; index += 1) {
    const cardStart = cardStarts[index].index;
    const nextCardStart = cardStarts[index + 1]?.index ?? html.length;
    const cardHtml = html.slice(cardStart, nextCardStart);
    const titleContent = getElementContentByClass(cardHtml, 'cattitle');
    const categoryLink = cardHtml.match(
      /<a\b[^>]*href=(["'])([^"']*\/?products\/c\d+-[^"']*)\1/i,
    )?.[2];
    if (!titleContent || !categoryLink) {
      continue;
    }

    const categoryUrl = new URL(decodeHtmlEntities(categoryLink.trim()), pageBaseUrl);
    if (
      categoryUrl.origin !== pageOrigin
      || (categoryUrl.protocol !== 'http:' && categoryUrl.protocol !== 'https:')
      || categoryUrl.pathname === new URL(pageUrl).pathname
    ) {
      continue;
    }

    const name = decodeHtmlEntities(titleContent.replace(/<[^>]*>/g, '').trim());
    if (name) {
      categories.set(categoryUrl.href, { name, url: categoryUrl.href });
    }
  }

  return [...categories.values()];
}

async function fetchCategoryProducts(category, firstPageHtml) {
  const pageQueue = [{ url: category.url, html: firstPageHtml }];
  const visitedPages = new Set();
  const products = new Map();

  for (let pageIndex = 0; pageIndex < pageQueue.length; pageIndex += 1) {
    const { url: pageUrl, html: cachedHtml } = pageQueue[pageIndex];
    if (visitedPages.has(pageUrl)) {
      continue;
    }
    visitedPages.add(pageUrl);

    const html = cachedHtml
      ?? await fetchPageHtml(pageUrl, `Product category "${category.name}"`);
    for (const product of parseCategoryProducts(html, pageUrl, category.name)) {
      const currentProduct = products.get(product.productUrl) || product;
      if (product.name) {
        currentProduct.name = product.name;
      }
      if (product.price.length > currentProduct.price.length) {
        currentProduct.price = product.price;
      }
      products.set(product.productUrl, currentProduct);
    }

    for (const paginationUrl of parseCategoryPaginationUrls(html, pageUrl)) {
      if (
        !visitedPages.has(paginationUrl)
        && !pageQueue.some((queuedPage) => queuedPage.url === paginationUrl)
      ) {
        pageQueue.push({ url: paginationUrl });
      }
    }
  }

  return [...products.values()];
}

async function fetchProductsFromCategoryTree(categories) {
  const categoryQueue = [];
  const queuedCategoryUrls = new Set();
  const products = new Map();
  let nextCategoryIndex = 0;

  const enqueueCategory = (category) => {
    if (!queuedCategoryUrls.has(category.url)) {
      queuedCategoryUrls.add(category.url);
      categoryQueue.push(category);
    }
  };
  categories.forEach(enqueueCategory);

  const workers = Array.from(
    { length: Math.min(featuredImageRequestConcurrency, categoryQueue.length) },
    async () => {
      while (nextCategoryIndex < categoryQueue.length) {
        const category = categoryQueue[nextCategoryIndex];
        nextCategoryIndex += 1;
        try {
          const html = await fetchPageHtml(category.url, `Product category "${category.name}"`);
          const subcategories = parseCategorySubcategories(html, category.url);

          if (subcategories.length > 0) {
            subcategories.forEach(enqueueCategory);
            continue;
          }

          for (const product of await fetchCategoryProducts(category, html)) {
            if (!products.has(product.productUrl)) {
              products.set(product.productUrl, product);
            }
          }
        } catch (error) {
          console.warn(
            `Unable to load product category "${category.name}" after retry: ${error.message}`,
          );
        }
      }
    },
  );
  await Promise.all(workers);
  return [...products.values()];
}

async function fetchComputerProducts() {
  const products = await fetchProductsFromCategoryTree([{
    name: 'Computer Equipment',
    url: computerCategoryUrl,
  }]);
  if (products.length === 0) {
    throw new Error('No non-discontinued computer products could be parsed from the category page');
  }

  return products;
}

async function fetchGiftProducts() {
  const products = await fetchProductsFromCategoryTree([{
    name: 'Gifts & Seasonal',
    url: giftCategoryUrl,
  }]);
  if (products.length === 0) {
    throw new Error('No non-discontinued gift products could be parsed from the category page');
  }

  return products;
}

async function fetchCampingProducts() {
  const products = await fetchProductsFromCategoryTree([{
    name: 'Camping Gear',
    url: campingCategoryUrl,
  }]);
  if (products.length === 0) {
    throw new Error('No non-discontinued camping products could be parsed from the category page');
  }

  return products;
}

async function fetchTacticalProducts() {
  const products = await fetchProductsFromCategoryTree(tacticalCategories);
  if (products.length === 0) {
    throw new Error('No non-discontinued tactical products could be parsed from the category pages');
  }

  return products;
}

async function loadComputerProducts(imageWarnings) {
  computerProducts = await filterProductsWithLoadableImages(
    await fetchComputerProducts(),
    'computer',
    imageWarnings,
  );
  console.log(`Loaded ${computerProducts.length} computer products`);
}

async function resolveProductsForDisplay(products, productDetailsCache, listName, imageWarnings) {
  const productsWithDetails = new Array(products.length);
  const detailFailureCounts = new Map();
  let nextProductIndex = 0;
  const workers = Array.from(
    { length: Math.min(featuredImageRequestConcurrency, products.length) },
    async () => {
      while (nextProductIndex < products.length) {
        const index = nextProductIndex;
        nextProductIndex += 1;
        const product = products[index];

        try {
          const details = await fetchProductDetails(product.productUrl);
          productsWithDetails[index] = {
            ...product,
            ...details,
            category: details.category || product.category,
            sku: details.sku || product.sku,
          };
          productDetailsCache.set(product.productUrl, details);
        } catch (error) {
          const reason = error.message || 'Unknown product page error';
          detailFailureCounts.set(reason, (detailFailureCounts.get(reason) || 0) + 1);
        }
      }
    },
  );
  await Promise.all(workers);

  const resolvedProducts = productsWithDetails.filter(Boolean);
  const unresolvedCount = products.length - resolvedProducts.length;
  if (unresolvedCount > 0) {
    const failureSummary = [...detailFailureCounts]
      .map(([reason, count]) => `${count} ${reason}`)
      .join('; ');
    imageWarnings.push(
      `Removed ${unresolvedCount} ${listName} products whose display images could not be resolved (${failureSummary})`,
    );
  }
  return resolvedProducts;
}

async function loadGiftProducts(imageWarnings) {
  giftProducts = await filterProductsWithLoadableImages(
    await resolveProductsForDisplay(
      await fetchGiftProducts(),
      giftProductDetails,
      'gift',
      imageWarnings,
    ),
    'gift',
    imageWarnings,
  );
  console.log(`Loaded ${giftProducts.length} gift products`);
}

async function loadCampingProducts(imageWarnings) {
  campingProducts = await filterProductsWithLoadableImages(
    await resolveProductsForDisplay(
      await fetchCampingProducts(),
      campingProductDetails,
      'camping',
      imageWarnings,
    ),
    'camping',
    imageWarnings,
  );
  console.log(`Loaded ${campingProducts.length} camping products`);
}

async function loadTacticalProducts(imageWarnings) {
  tacticalProducts = await filterProductsWithLoadableImages(
    await fetchTacticalProducts(),
    'tactical',
    imageWarnings,
  );
  console.log(`Loaded ${tacticalProducts.length} tactical products`);
}

async function getComputerProducts() {
  return computerProducts;
}

async function getGiftProducts() {
  return giftProducts;
}

async function getCampingProducts() {
  return campingProducts;
}

async function getTacticalProducts() {
  return tacticalProducts;
}

async function getProductForDisplay(product, productDetailsCache) {
  let details = productDetailsCache.get(product.productUrl);
  if (!details) {
    const featuredProduct = featuredProducts.find(
      (item) => item.productUrl === product.productUrl,
    );
    details = featuredProduct?.sku
      ? {
        image: featuredProduct.image,
        category: featuredProduct.category,
        sku: featuredProduct.sku,
      }
      : await fetchProductDetails(product.productUrl);
    productDetailsCache.set(product.productUrl, details);
  }

  return {
    ...product,
    ...details,
    category: details.category || product.category,
    sku: details.sku || product.sku,
  };
}

app.set('view engine', 'pug');
app.set('views', path.join(__dirname, 'views'));

app.use('/media', express.static(path.join(__dirname, 'media')));
app.use('/config', express.static(path.join(__dirname, 'config')));

function secureStringEquals(value, expected) {
  const valueHash = crypto.createHash('sha256').update(value).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(valueHash, expectedHash);
}

function requireAdmin(req, res, next) {
  const adminUsername = process.env.ADMIN_USERNAME;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminUsername || !adminPassword) {
    return res.status(503).send('Admin access is not configured on this server.');
  }

  res.set('Cache-Control', 'no-store');
  const authorization = req.get('authorization') || '';
  const credentialsMatch = authorization.match(/^Basic\s+([^\s]+)$/i);
  if (!credentialsMatch) {
    res.set('WWW-Authenticate', 'Basic realm="VibeSite Admin"');
    return res.status(401).send('Authentication required.');
  }

  const credentials = Buffer.from(credentialsMatch[1], 'base64').toString('utf8');
  const separatorIndex = credentials.indexOf(':');
  if (separatorIndex < 0) {
    res.set('WWW-Authenticate', 'Basic realm="VibeSite Admin"');
    return res.status(401).send('Authentication required.');
  }

  const username = credentials.slice(0, separatorIndex);
  const password = credentials.slice(separatorIndex + 1);
  if (
    !secureStringEquals(username, adminUsername)
    || !secureStringEquals(password, adminPassword)
  ) {
    res.set('WWW-Authenticate', 'Basic realm="VibeSite Admin"');
    return res.status(401).send('Authentication required.');
  }

  return next();
}

function setAdminCsrfToken(req, res) {
  const csrfToken = crypto.randomBytes(32).toString('hex');
  res.cookie('adminCsrfToken', csrfToken, {
    httpOnly: true,
    maxAge: 60 * 60 * 1000,
    sameSite: 'strict',
    secure: req.secure,
    path: '/admin',
  });
  return csrfToken;
}

function requireAdminCsrfToken(req, res, next) {
  const cookieToken = getCookieValue(req, 'adminCsrfToken') || '';
  const submittedToken = req.body?.csrfToken;
  if (typeof submittedToken !== 'string' || !secureStringEquals(submittedToken, cookieToken)) {
    const csrfToken = setAdminCsrfToken(req, res);
    return res.status(403).render('admin', {
      title: 'VibeSite Admin',
      configJson: JSON.stringify(config, null, 2),
      csrfToken,
      error: 'Your form expired. Reload this page and try again.',
    });
  }

  return next();
}

function validateAdminConfig(updatedConfig) {
  if (!updatedConfig || typeof updatedConfig !== 'object' || Array.isArray(updatedConfig)) {
    return 'Configuration must be a JSON object.';
  }
  if (!Number.isFinite(updatedConfig.duration) || updatedConfig.duration <= 0) {
    return 'duration must be a positive number.';
  }
  if (typeof updatedConfig.useSchedule !== 'boolean') {
    return 'useSchedule must be true or false.';
  }
  if (!Array.isArray(updatedConfig.schedule)
    || !updatedConfig.schedule.every((item) => typeof item === 'string')) {
    return 'schedule must be an array of strings.';
  }
  if (
    !Array.isArray(updatedConfig.noticeMsgs)
    || updatedConfig.noticeMsgs.length === 0
    || !updatedConfig.noticeMsgs.every(
      (message) => typeof message === 'string' && message.trim().length > 0,
    )
  ) {
    return 'noticeMsgs must contain at least one non-empty message.';
  }

  return null;
}

async function saveAdminConfig(updatedConfig) {
  const temporaryPath = `${configFilePath}.${process.pid}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(updatedConfig, null, 2)}\n`, {
    flag: 'wx',
  });
  try {
    await fs.rename(temporaryPath, configFilePath);
  } catch (error) {
    try {
      await fs.unlink(temporaryPath);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') {
        console.error('Unable to remove temporary admin config file:', cleanupError);
      }
    }
    throw error;
  }

  Object.keys(config).forEach((key) => delete config[key]);
  Object.assign(config, updatedConfig);
}

app.get('/admin', requireAdmin, (req, res) => {
  const csrfToken = setAdminCsrfToken(req, res);
  return res.render('admin', {
    title: 'VibeSite Admin',
    configJson: JSON.stringify(config, null, 2),
    csrfToken,
    saved: req.query.saved === '1',
  });
});

app.post(
  '/admin',
  requireAdmin,
  express.urlencoded({ extended: false, limit: '64kb' }),
  requireAdminCsrfToken,
  async (req, res) => {
    const configJson = typeof req.body?.config === 'string' ? req.body.config : '';
    let updatedConfig;
    try {
      updatedConfig = JSON.parse(configJson);
    } catch {
      return res.status(400).render('admin', {
        title: 'VibeSite Admin',
        configJson,
        csrfToken: req.body.csrfToken,
        error: 'Configuration is not valid JSON.',
      });
    }

    const validationError = validateAdminConfig(updatedConfig);
    if (validationError) {
      return res.status(400).render('admin', {
        title: 'VibeSite Admin',
        configJson,
        csrfToken: req.body.csrfToken,
        error: validationError,
      });
    }

    try {
      await saveAdminConfig(updatedConfig);
    } catch (error) {
      console.error('Unable to save admin configuration:', error);
      return res.status(500).render('admin', {
        title: 'VibeSite Admin',
        configJson,
        csrfToken: req.body.csrfToken,
        error: 'Unable to save the configuration. Check the server logs.',
      });
    }

    return res.redirect(303, '/admin?saved=1');
  },
);

function renderRouteIndex(res) {
  return res.render('index', {
    title: 'VibeSite',
    loadingItems: Object.values(productListReadiness).some((ready) => !ready),
    routeReadiness: productListReadiness,
  });
}

function logDisplayedItem(req, itemName) {
  if (itemName) {
    console.log(`Displayed "${itemName}" to client ${req.ip}`);
  }
}

function getCookieValue(req, name) {
  const cookie = req.headers.cookie
    ?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name}=`));
  return cookie?.slice(name.length + 1);
}

function getProductNoticeCount(req) {
  const count = Number(getCookieValue(req, productNoticeCountCookie));
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

function setProductNoticeCount(res, count) {
  res.cookie(productNoticeCountCookie, String(count), {
    httpOnly: true,
    maxAge: 365 * 24 * 60 * 60 * 1000,
    sameSite: 'lax',
    path: '/',
  });
}

function renderProductNotice(req, res) {
  if (!Array.isArray(config.noticeMsgs) || config.noticeMsgs.length === 0) {
    throw new Error('No notice messages are configured');
  }

  const noticeMessage = config.noticeMsgs[
    Math.floor(Math.random() * config.noticeMsgs.length)
  ];
  setProductNoticeCount(res, 0);
  logDisplayedItem(req, noticeMessage);
  return res.render('featured', {
    title: 'VibeSite',
    mediaPath: null,
    mediaName: noticeMessage,
    noticeMessage,
    mediaType: 'notice',
    featuredProduct: null,
    isWebcam: false,
    logoAlignment: Math.random() < 0.5 ? 'left' : 'right',
    duration: config.duration,
  });
}

function requireProductList(listName) {
  return (req, res, next) => {
    if (productListReadiness[listName]) {
      return next();
    }

    res.set('Retry-After', '5');
    if (req.originalUrl.startsWith('/api/')) {
      return res.status(503).json({ error: 'Items are still loading' });
    }

    return res.status(503).render('index', {
      title: 'VibeSite',
      loadingItems: true,
      routeReadiness: productListReadiness,
    });
  };
}

app.use(['/featured', '/api/featured-products'], requireProductList('featured'));
app.use(['/tech', '/api/tech-products'], requireProductList('computer'));
app.use(['/gifts', '/api/gift-products'], requireProductList('gifts'));
app.use(['/camping', '/api/camping-products'], requireProductList('camping'));
app.use(['/tactical', '/api/tactical-products'], requireProductList('tactical'));

function serializeProducts(products) {
  return products.map(({ name, category, price, sku, image }) => ({
    name,
    category,
    price,
    sku,
    image,
  }));
}

app.get('/api/featured-products', (req, res) => {
  res.json(serializeProducts(featuredProducts));
});

app.get('/api/tech-products', async (req, res) => {
  res.json(serializeProducts(await getComputerProducts()));
});

app.get('/api/gift-products', async (req, res) => {
  res.json(serializeProducts(await getGiftProducts()));
});

app.get('/api/camping-products', async (req, res) => {
  res.json(serializeProducts(await getCampingProducts()));
});

app.get('/api/tactical-products', async (req, res) => {
  res.json(serializeProducts(await getTacticalProducts()));
});

async function saveWebcamSnapshot(webcamUrl) {
  const filename = path.basename(new URL(webcamUrl).pathname);
  const activeRequest = webcamSnapshotRequests.get(filename);
  if (activeRequest) {
    return activeRequest;
  }

  const snapshotRequest = (async () => {
    const snapshotPath = path.join(webcamSnapshotDirectory, filename);
    try {
      const snapshotStats = await fs.stat(snapshotPath);
      if (Date.now() - snapshotStats.mtimeMs < webcamSnapshotMaxAge) {
        return `/media/webcams/${encodeURIComponent(filename)}?v=${Date.now()}`;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    const snapshotUrl = new URL(webcamUrl);
    snapshotUrl.search = String(Date.now());
    const response = await fetch(snapshotUrl, {
      headers: {
        'cache-control': 'no-cache, no-store',
        pragma: 'no-cache',
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`Webcam request failed with status ${response.status}`);
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      throw new Error(`Webcam request returned an unsupported content type: ${contentType}`);
    }

    const image = Buffer.from(await response.arrayBuffer());
    if (image.length === 0) {
      throw new Error('Webcam request returned an empty image');
    }

    await fs.mkdir(webcamSnapshotDirectory, { recursive: true });
    const temporaryPath = `${snapshotPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temporaryPath, image, { flag: 'wx' });
    try {
      await fs.rename(temporaryPath, snapshotPath);
    } catch (error) {
      try {
        await fs.unlink(temporaryPath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') {
          console.error('Unable to remove temporary webcam snapshot:', cleanupError);
        }
      }
      throw error;
    }

    return `/media/webcams/${encodeURIComponent(filename)}?v=${Date.now()}`;
  })();

  webcamSnapshotRequests.set(filename, snapshotRequest);
  try {
    return await snapshotRequest;
  } finally {
    webcamSnapshotRequests.delete(filename);
  }
}

async function getSelectedMediaPath(folder, selectedIndex) {
  const selectedPath = folder.mediaPaths[selectedIndex];
  return folder.name === 'webcams' ? saveWebcamSnapshot(selectedPath) : selectedPath;
}

function getScheduleIndex(req) {
  const parsedIndex = Number.parseInt(getCookieValue(req, 'scheduleIndex'), 10);

  return Number.isSafeInteger(parsedIndex) && parsedIndex >= 0 ? parsedIndex : 0;
}

async function getRandomMediaPath(scheduleIndex) {
  const availableFolders = [];

  for (const folder of mediaFolders) {
    const directory = path.join(__dirname, 'media', folder.name);
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') {
        continue;
      }
      throw error;
    }

    const mediaPaths = [];

    for (const entry of entries) {
      if (entry.isFile() && folder.extensions.has(path.extname(entry.name).toLowerCase())) {
        mediaPaths.push(`/media/${folder.name}/${encodeURIComponent(entry.name)}`);
      }
    }

    if (mediaPaths.length > 0) {
      availableFolders.push({ ...folder, mediaPaths });
    }
  }

  if (
    config.useSchedule
    && Array.isArray(config.schedule)
    && config.schedule.includes('features')
  ) {
    availableFolders.push({
      name: 'features',
      mediaType: 'features',
      mediaPaths: [featuredPageUrl],
    });
  }

  if (
    config.useSchedule
    && Array.isArray(config.schedule)
    && config.schedule.includes('notice')
    && Array.isArray(config.noticeMsgs)
    && config.noticeMsgs.length > 0
  ) {
    availableFolders.push({
      name: 'notice',
      mediaType: 'notice',
      mediaPaths: config.noticeMsgs,
    });
  }

  if (
    config.useSchedule
    && Array.isArray(config.schedule)
    && config.schedule.includes('featured')
    && featuredProducts.length > 0
  ) {
    availableFolders.push({
      name: 'featured',
      mediaType: 'featured',
      mediaPaths: featuredProducts.map((product) => product.image),
      products: featuredProducts,
    });
  }

  if (
    config.useSchedule
    && Array.isArray(config.schedule)
    && config.schedule.some((item) => item === 'webcams' || item === 'webcam')
  ) {
    availableFolders.push({
      name: 'webcams',
      mediaType: 'image',
      mediaPaths: webcamUrls,
    });
  }

  if (availableFolders.length === 0) {
    return {
      mediaPath: '/config/logotext.png',
      mediaName: 'logotext.png',
      mediaType: 'image',
      isWebcam: false,
      nextScheduleIndex: null,
    };
  }

  if (config.useSchedule && Array.isArray(config.schedule) && config.schedule.length > 0) {
    const startIndex = scheduleIndex % config.schedule.length;

    for (let offset = 0; offset < config.schedule.length; offset += 1) {
      const currentIndex = (startIndex + offset) % config.schedule.length;
      const scheduledFolder = availableFolders.find(
        (folder) => folder.name === config.schedule[currentIndex]
          || (folder.name === 'webcams' && config.schedule[currentIndex] === 'webcam'),
      );

      if (scheduledFolder) {
        const selectedIndex = Math.floor(Math.random() * scheduledFolder.mediaPaths.length);
        const selectedSourcePath = scheduledFolder.mediaPaths[selectedIndex];
        const noticeMessage = scheduledFolder.name === 'notice' ? selectedSourcePath : null;
        const mediaPath = noticeMessage
          ? null
          : await getSelectedMediaPath(scheduledFolder, selectedIndex);
        const featuredProduct = scheduledFolder.name === 'featured'
          ? scheduledFolder.products[selectedIndex]
          : null;
        const mediaName = noticeMessage
          ?? featuredProduct?.name
          ?? (scheduledFolder.name === 'features'
          ? 'Featured products'
          : scheduledFolder.name === 'webcams'
            ? path.posix.basename(new URL(selectedSourcePath).pathname)
            : decodeURIComponent(path.basename(mediaPath)));
        return {
          mediaPath,
          mediaName,
          noticeMessage,
          mediaType: scheduledFolder.mediaType,
          featuredProduct,
          isWebcam: scheduledFolder.name === 'webcams',
          nextScheduleIndex: (currentIndex + 1) % config.schedule.length,
        };
      }
    }
  }

  const selectedFolder = availableFolders[Math.floor(Math.random() * availableFolders.length)];
  const selectedIndex = Math.floor(Math.random() * selectedFolder.mediaPaths.length);
  const selectedSourcePath = selectedFolder.mediaPaths[selectedIndex];
  const noticeMessage = selectedFolder.name === 'notice' ? selectedSourcePath : null;
  const mediaPath = noticeMessage
    ? null
    : await getSelectedMediaPath(selectedFolder, selectedIndex);
  const featuredProduct = selectedFolder.name === 'featured'
    ? selectedFolder.products[selectedIndex]
    : null;
  return {
    mediaPath,
    mediaName: noticeMessage
      ?? featuredProduct?.name
      ?? (selectedFolder.name === 'webcams'
        ? path.posix.basename(new URL(selectedSourcePath).pathname)
        : decodeURIComponent(path.basename(mediaPath))),
    noticeMessage,
    mediaType: selectedFolder.mediaType,
    featuredProduct,
    isWebcam: selectedFolder.name === 'webcams',
    nextScheduleIndex: null,
  };
}

app.get('/tech', async (req, res) => {
  const productNoticeCount = getProductNoticeCount(req);
  if (productNoticeCount >= productNoticeInterval) {
    return renderProductNotice(req, res);
  }

  const products = await getComputerProducts();
  const selectedProduct = products.length > 0
    ? products[Math.floor(Math.random() * products.length)]
    : null;
  const computerProduct = selectedProduct
    ? await getProductForDisplay(selectedProduct, computerProductDetails)
    : null;
  logDisplayedItem(req, computerProduct?.name);
  if (computerProduct) {
    setProductNoticeCount(res, productNoticeCount + 1);
  }
  const logoAlignment = Math.random() < 0.5 ? 'left' : 'right';
  res.render('computer', {
    title: 'VibeSite',
    computerProduct,
    duration: config.duration,
    logoAlignment,
  });
});

app.get('/gifts', async (req, res) => {
  const productNoticeCount = getProductNoticeCount(req);
  if (productNoticeCount >= productNoticeInterval) {
    return renderProductNotice(req, res);
  }

  const products = await getGiftProducts();
  const selectedProduct = products.length > 0
    ? products[Math.floor(Math.random() * products.length)]
    : null;
  const giftProduct = selectedProduct
    ? await getProductForDisplay(selectedProduct, giftProductDetails)
    : null;
  logDisplayedItem(req, giftProduct?.name);
  if (giftProduct) {
    setProductNoticeCount(res, productNoticeCount + 1);
  }
  const logoAlignment = Math.random() < 0.5 ? 'left' : 'right';
  res.render('gifts', {
    title: 'VibeSite',
    giftProduct,
    duration: config.duration,
    logoAlignment,
  });
});

app.get('/camping', async (req, res) => {
  const productNoticeCount = getProductNoticeCount(req);
  if (productNoticeCount >= productNoticeInterval) {
    return renderProductNotice(req, res);
  }

  const products = await getCampingProducts();
  const selectedProduct = products.length > 0
    ? products[Math.floor(Math.random() * products.length)]
    : null;
  const campingProduct = selectedProduct
    ? await getProductForDisplay(selectedProduct, campingProductDetails)
    : null;
  logDisplayedItem(req, campingProduct?.name);
  if (campingProduct) {
    setProductNoticeCount(res, productNoticeCount + 1);
  }
  const logoAlignment = Math.random() < 0.5 ? 'left' : 'right';
  res.render('camping', {
    title: 'VibeSite',
    campingProduct,
    duration: config.duration,
    logoAlignment,
  });
});

app.get('/', (req, res) => {
  renderRouteIndex(res);
});

app.get('/tactical', async (req, res) => {
  const productNoticeCount = getProductNoticeCount(req);
  if (productNoticeCount >= productNoticeInterval) {
    return renderProductNotice(req, res);
  }

  const products = await getTacticalProducts();
  const selectedProduct = products.length > 0
    ? products[Math.floor(Math.random() * products.length)]
    : null;
  const tacticalProduct = selectedProduct
    ? await getProductForDisplay(selectedProduct, tacticalProductDetails)
    : null;
  logDisplayedItem(req, tacticalProduct?.name);
  if (tacticalProduct) {
    setProductNoticeCount(res, productNoticeCount + 1);
  }
  const logoAlignment = Math.random() < 0.5 ? 'left' : 'right';
  res.render('tactical', {
    title: 'VibeSite',
    tacticalProduct,
    duration: config.duration,
    logoAlignment,
  });
});

app.get('/featured', async (req, res) => {
  const {
    mediaPath,
    mediaName,
    noticeMessage,
    mediaType,
    featuredProduct,
    isWebcam,
    nextScheduleIndex,
  } = await getRandomMediaPath(getScheduleIndex(req));
  logDisplayedItem(req, mediaName);

  if (nextScheduleIndex !== null) {
    res.cookie('scheduleIndex', String(nextScheduleIndex), {
      httpOnly: true,
      maxAge: 365 * 24 * 60 * 60 * 1000,
      sameSite: 'lax',
      path: '/',
    });
  }

  const logoAlignment = Math.random() < 0.5 ? 'left' : 'right';
  res.render('featured', {
    title: 'VibeSite',
    mediaPath,
    mediaName,
    noticeMessage,
    mediaType,
    featuredProduct,
    isWebcam,
    logoAlignment,
    duration: config.duration,
  });
});

function loadProductList(listName, loadProducts, reason) {
  return loadProducts()
    .catch((error) => {
      console.error(`Unable to load ${listName} products during ${reason}:`, error);
    })
    .finally(() => {
      productListReadiness[listName] = true;
    });
}

async function loadProductLists(reason = 'startup') {
  const imageWarnings = [];
  await Promise.all([
    loadProductList('featured', () => loadFeaturedProducts(imageWarnings), reason),
    loadProductList('computer', () => loadComputerProducts(imageWarnings), reason),
    loadProductList('gifts', () => loadGiftProducts(imageWarnings), reason),
    loadProductList('camping', () => loadCampingProducts(imageWarnings), reason),
    loadProductList('tactical', () => loadTacticalProducts(imageWarnings), reason),
  ]);
  imageWarnings.forEach((warning) => console.warn(warning));
}

function scheduleDailyProductRefresh() {
  const nextRefresh = new Date();
  nextRefresh.setHours(6, 0, 0, 0);
  if (nextRefresh <= new Date()) {
    nextRefresh.setDate(nextRefresh.getDate() + 1);
  }

  const delay = nextRefresh.getTime() - Date.now();
  setTimeout(() => {
    loadProductLists('daily refresh');
    scheduleDailyProductRefresh();
  }, delay);
}

function startServer() {
  app.listen(port, () => {
    console.log(`VibeSite is running at http://localhost:${port}`);
  });
  void loadProductLists();
  scheduleDailyProductRefresh();
}

void startServer();