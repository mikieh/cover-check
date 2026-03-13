/**
 * cover-check — Check vehicle insurance coverage across Israeli insurers
 *
 * Usage:
 *   node src/index.js <plateNumber> <date> [site]
 *
 * Arguments:
 *   plateNumber  Vehicle license plate (מספר רישוי), e.g. 1234567
 *   date         Date to check in YYYY-MM-DD format, e.g. 2024-01-15
 *   site         (optional) one of: 555, aig, fnx, wesure  — omit to check all
 *
 * Options:
 *   --headless          Run browsers in headless mode (default: visible)
 *   --json              Output results as JSON
 *   --concurrency=<n>   Max parallel browser pages (default: 2)
 *   --phone=<number>    Phone number for 555 OTP (e.g. --phone=0501234567)
 *   --third-party=<plate>  Your own plate (used by 555 and AIG as the third-party plate)
 *
 * Examples:
 *   node src/index.js 1234567 2024-06-01
 *   node src/index.js 1234567 2024-06-01 aig
 *   node src/index.js 1234567 2024-06-01 --headless --json
 *   node src/index.js 1234567 2024-06-01 555 --phone=0501234567 --third-party=7654321
 */

const { chromium } = require('playwright');
const { Site555Checker } = require('./checkers/site555');
const { AigChecker } = require('./checkers/aig');
const { FnxChecker } = require('./checkers/fnx');
const { WeSureChecker } = require('./checkers/wesure');

const ALL_CHECKERS = { '555': Site555Checker, aig: AigChecker, fnx: FnxChecker, wesure: WeSureChecker };

async function main() {
  const args = process.argv.slice(2);

  // Parse flags
  const headless = args.includes('--headless');
  const jsonOutput = args.includes('--json');
  const concurrencyFlag = args.find((a) => a.startsWith('--concurrency='));
  const concurrency = concurrencyFlag ? parseInt(concurrencyFlag.split('=')[1], 10) : 2;
  const phoneFlag = args.find((a) => a.startsWith('--phone='));
  const phone = phoneFlag ? phoneFlag.split('=')[1] : '';
  const thirdPartyFlag = args.find((a) => a.startsWith('--third-party='));
  const thirdPartyPlate = thirdPartyFlag ? thirdPartyFlag.split('=')[1] : '';

  // Filter out flags
  const positional = args.filter((a) => !a.startsWith('--'));

  if (positional.length < 2) {
    console.error('Usage: node src/index.js <plateNumber> <YYYY-MM-DD> [site]');
    console.error('Sites: 555, aig, fnx, wesure  (omit for all)');
    process.exit(1);
  }

  const plateNumber = positional[0];
  const dateStr = positional[1];
  const siteKey = positional[2];

  const date = new Date(dateStr);
  if (isNaN(date.getTime())) {
    console.error(`Invalid date: "${dateStr}". Use YYYY-MM-DD format.`);
    process.exit(1);
  }

  // Determine which checkers to run
  let checkerKeys;
  if (siteKey) {
    if (!ALL_CHECKERS[siteKey]) {
      console.error(`Unknown site: "${siteKey}". Choose from: ${Object.keys(ALL_CHECKERS).join(', ')}`);
      process.exit(1);
    }
    checkerKeys = [siteKey];
  } else {
    checkerKeys = Object.keys(ALL_CHECKERS);
  }

  if (!jsonOutput) {
    console.log(`\nChecking insurance for plate: ${plateNumber}`);
    console.log(`Date: ${date.toLocaleDateString('he-IL')}`);
    console.log(`Sites: ${checkerKeys.join(', ')}\n`);
  }

  const browser = await chromium.launch({
    headless,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  // Run checkers with concurrency limit
  const results = [];
  const chunks = chunkArray(checkerKeys, concurrency);

  for (const chunk of chunks) {
    const chunkResults = await Promise.all(
      chunk.map(async (key) => {
        const context = await browser.newContext({
          locale: 'he-IL',
          timezoneId: 'Asia/Jerusalem',
          userAgent:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          extraHTTPHeaders: {
            'Accept-Language': 'he-IL,he;q=0.9,en-US;q=0.8,en;q=0.7',
          },
        });

        const CheckerClass = ALL_CHECKERS[key];
        const checker = new CheckerClass(context);

        if (!jsonOutput) process.stdout.write(`  Checking ${checker.name}... `);

        const checkOptions = { phone, thirdPartyPlate };
        const result = await checker.check(plateNumber, date, checkOptions);

        if (!jsonOutput) {
          if (result.error) {
            console.log(`ERROR: ${result.error}`);
          } else if (result.insured === true) {
            console.log('✓ INSURED');
          } else if (result.insured === false) {
            console.log('✗ NOT INSURED');
          } else {
            console.log('? UNKNOWN');
          }
          if (result.message) console.log(`    ${result.message}`);
          if (result.otpPending) console.log(`    Run with: --phone=<your-mobile-number>`);
        }

        await context.close();
        return result;
      })
    );
    results.push(...chunkResults);
  }

  await browser.close();

  if (jsonOutput) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    console.log('\n--- Summary ---');
    for (const r of results) {
      const status = r.error ? 'ERROR' : r.insured === true ? 'INSURED' : r.insured === false ? 'NOT INSURED' : 'UNKNOWN';
      console.log(`${r.site.padEnd(20)} ${status}`);
    }
  }
}

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
