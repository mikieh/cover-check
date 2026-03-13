/**
 * Debug tool — visits each site, takes a screenshot, and dumps form fields.
 * Run this to diagnose why a checker is failing.
 *
 * Usage:
 *   node src/debug.js [site]       # site: 555 | aig | fnx | wesure (omit = all)
 *
 * Screenshots saved to: ./debug-screenshots/
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const SITES = {
  '555': 'https://www.555.co.il/webapp/~v62/agentstatus/agentstatus.html',
  aig:   'https://www.aig.co.il/car-insurance/policy-check/',
  fnx:   'https://www.fnx.co.il/claims-customer-service/claims-car-insurance/vehicle-third-party-all/',
  wesure:'https://we-sure.co.il/%d7%91%d7%93%d7%99%d7%a7%d7%aa-%d7%aa%d7%95%d7%a7%d7%a3-%d7%94%d7%91%d7%99%d7%98%d7%95%d7%97',
};

const OUT_DIR = path.join(process.cwd(), 'debug-screenshots');

async function debugSite(browser, key, url) {
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`[${key}] ${url}`);
  console.log('─'.repeat(60));

  const context = await browser.newContext({
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    extraHTTPHeaders: { 'Accept-Language': 'he-IL,he;q=0.9,en-US;q=0.8,en;q=0.7' },
  });

  // Log all responses
  context.on('response', async (res) => {
    const u = res.url();
    const status = res.status();
    const ct = res.headers()['content-type'] || '';
    if (!u.match(/\.(js|css|png|jpg|gif|svg|woff2?|ico|ttf|eot)(\?|$)/i)) {
      console.log(`  [${status}] ${u.split('?')[0]}`);
      if (ct.includes('json') && status < 400) {
        try {
          const body = await res.text();
          if (body.length < 2000) console.log(`    └─ ${body}`);
          else console.log(`    └─ (${body.length} chars) ${body.slice(0, 300)}...`);
        } catch (_) {}
      }
    }
  });

  const page = await context.newPage();

  try {
    console.log('Navigating...');
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    console.log(`Title: ${await page.title()}`);
    console.log(`Final URL: ${page.url()}`);

    // Wait a bit for JS to render
    await page.waitForTimeout(3000);

    // Take screenshot
    const screenshotPath = path.join(OUT_DIR, `${key}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    console.log(`Screenshot saved: ${screenshotPath}`);

    // Dump all inputs
    const fields = await page.evaluate(() => {
      return Array.from(
        document.querySelectorAll('input, select, textarea, button')
      ).map((el) => ({
        tag: el.tagName,
        type: el.getAttribute('type') || '',
        id: el.id || '',
        name: el.name || '',
        placeholder: el.placeholder || '',
        class: el.className.slice(0, 60) || '',
        text: el.tagName === 'BUTTON' ? el.textContent.trim().slice(0, 40) : '',
        visible: el.offsetWidth > 0 && el.offsetHeight > 0,
      }));
    });

    console.log(`\nForm elements (${fields.length} total):`);
    fields
      .filter((f) => f.visible)
      .forEach((f, i) => {
        const parts = [f.tag, f.type, f.id, f.name, f.placeholder, f.text]
          .filter(Boolean)
          .join(' | ');
        console.log(`  [${i}] ${parts}`);
      });

    // Also print visible text blocks (useful for error messages / Cloudflare)
    const bodyText = await page.evaluate(() => document.body.innerText.trim().slice(0, 1000));
    console.log(`\nPage text (first 1000 chars):\n${bodyText}`);

  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    // Still try to screenshot
    try {
      const screenshotPath = path.join(OUT_DIR, `${key}-error.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.log(`Error screenshot saved: ${screenshotPath}`);
    } catch (_) {}
  } finally {
    await context.close();
  }
}

async function main() {
  const target = process.argv[2];
  const keys = target ? [target] : Object.keys(SITES);

  if (target && !SITES[target]) {
    console.error(`Unknown site: ${target}. Choose from: ${Object.keys(SITES).join(', ')}`);
    process.exit(1);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: false, slowMo: 100 });

  for (const key of keys) {
    await debugSite(browser, key, SITES[key]);
  }

  console.log(`\nDone. Screenshots in: ${OUT_DIR}/`);
  await browser.close();
}

main().catch(console.error);
