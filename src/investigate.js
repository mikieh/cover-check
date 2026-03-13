/**
 * Investigation tool — opens each insurance site in a real browser,
 * intercepts all API calls, and prints the discovered endpoints.
 *
 * Usage:
 *   node src/investigate.js [site]
 *
 * Where [site] is one of: 555, aig, fnx, wesure  (omit for all)
 *
 * The browser opens visibly so you can interact with the form manually.
 * All network requests/responses are logged to help build the automation.
 */

const { chromium } = require('playwright');

const SITES = {
  '555': {
    name: '555 (IDI)',
    url: 'https://www.555.co.il/webapp/~v62/agentstatus/agentstatus.html',
  },
  aig: {
    name: 'AIG Israel',
    url: 'https://www.aig.co.il/car-insurance/policy-check/',
  },
  fnx: {
    name: 'FNX (Phoenix)',
    url: 'https://www.fnx.co.il/claims-customer-service/claims-car-insurance/vehicle-third-party-all/',
  },
  wesure: {
    name: 'We-Sure',
    url: 'https://we-sure.co.il/%d7%91%d7%93%d7%99%d7%a7%d7%aa-%d7%aa%d7%95%d7%a7%d7%a3-%d7%94%d7%91%d7%99%d7%98%d7%95%d7%97',
  },
};

const API_PATTERNS = /api|ajax|ws|graphql|query|check|status|insur|polic|valid|vehicle|car|plate|rego/i;

async function investigateSite(browser, key, site) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`Investigating: ${site.name}`);
  console.log(`URL: ${site.url}`);
  console.log('='.repeat(60));

  const context = await browser.newContext({
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  });

  const apiCalls = [];

  context.on('request', (request) => {
    const url = request.url();
    const method = request.method();
    if (
      API_PATTERNS.test(url) ||
      ['fetch', 'xhr'].includes(request.resourceType())
    ) {
      const entry = { method, url, headers: request.headers() };
      try {
        entry.postData = request.postData();
      } catch (_) {}
      apiCalls.push(entry);
      console.log(`\n[REQUEST] ${method} ${url}`);
      if (entry.postData) console.log(`  Body: ${entry.postData}`);
    }
  });

  context.on('response', async (response) => {
    const url = response.url();
    if (
      API_PATTERNS.test(url) ||
      ['fetch', 'xhr'].includes(response.request().resourceType())
    ) {
      console.log(`[RESPONSE] ${response.status()} ${url}`);
      try {
        const ct = response.headers()['content-type'] || '';
        if (ct.includes('json')) {
          const body = await response.json();
          console.log(`  Body: ${JSON.stringify(body, null, 2).slice(0, 500)}`);
        }
      } catch (_) {}
    }
  });

  const page = await context.newPage();
  await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 30000 });

  // Dump form fields found on page
  const fields = await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('input, select, textarea, button[type="submit"]'));
    return inputs.map((el) => ({
      tag: el.tagName,
      type: el.type || '',
      id: el.id || '',
      name: el.name || '',
      placeholder: el.placeholder || '',
      value: el.value || '',
      className: el.className || '',
      'aria-label': el.getAttribute('aria-label') || '',
      'data-*': Object.fromEntries(
        [...el.attributes]
          .filter((a) => a.name.startsWith('data-'))
          .map((a) => [a.name, a.value])
      ),
    }));
  });

  console.log(`\n[FORM FIELDS] Found ${fields.length} input elements:`);
  fields.forEach((f, i) => console.log(`  [${i}] ${JSON.stringify(f)}`));

  console.log(`\n[BROWSER OPEN] Please interact with the form manually.`);
  console.log(`Fill in a test plate number and date, then submit.`);
  console.log(`All API calls will be logged above. Press Ctrl+C when done.\n`);

  // Keep browser open for manual interaction
  await new Promise(() => {}); // wait forever until user kills process
}

async function main() {
  const target = process.argv[2];
  const keys = target ? [target] : Object.keys(SITES);

  for (const key of keys) {
    if (!SITES[key]) {
      console.error(`Unknown site: ${key}. Choose from: ${Object.keys(SITES).join(', ')}`);
      process.exit(1);
    }
  }

  const browser = await chromium.launch({ headless: false, slowMo: 50 });

  for (const key of keys) {
    await investigateSite(browser, key, SITES[key]);
  }
}

main().catch(console.error);
