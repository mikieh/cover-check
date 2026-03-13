/**
 * FNX (The Phoenix Insurance Company) - Third-party claims site
 * URL: https://thirdpartyclaim.fnx.co.il/home
 *
 * The page says "נפגעת מרכב שמבוטח בהפניקס?" (Were you hit by a Phoenix-insured vehicle?)
 * Clicking "דיווח על תאונה" starts a multi-step claims flow. Phoenix verifies
 * the insured vehicle's plate as the FIRST step of this flow, which is what
 * we capture to determine insurance status.
 *
 * ⚠️  Note: The original URL https://www.fnx.co.il/claims-customer-service/claims-car-insurance/vehicle-third-party-all/
 *     redirects to thirdpartyclaim.fnx.co.il which is the claims filing portal,
 *     not a standalone insurance check page.
 *     FNX does not appear to have a dedicated public insurance-check-only page.
 *
 * The API endpoint is protected by AWS WAF — non-headless browser strongly recommended.
 */

const { BaseChecker } = require('./base');

class FnxChecker extends BaseChecker {
  get name() { return 'FNX (Phoenix)'; }
  get url() { return 'https://thirdpartyclaim.fnx.co.il/home'; }

  async check(plateNumber, date) {
    const page = await this.context.newPage();
    let apiResult = null;

    page.on('response', async (response) => {
      const url = response.url();
      if (
        (url.includes('fnx.co.il') || url.includes('thirdpartyclaim')) &&
        !url.match(/\.(js|css|png|jpg|gif|svg|woff2?|ico|ttf)(\?|$)/i)
      ) {
        try {
          const ct = response.headers()['content-type'] || '';
          if (ct.includes('json')) {
            const text = await response.text();
            if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
              const json = JSON.parse(text);
              // Skip analytics/tracking responses
              if (
                Object.keys(json).length > 1 &&
                !json.request_id &&  // datadog
                !json.token          // AWS WAF telemetry
              ) {
                apiResult = json;
              }
            }
          }
        } catch (_) {}
      }
    });

    try {
      await page.goto(this.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);

      // Step 1: Click "דיווח על תאונה" to start the claims/check flow
      const reportBtn = page.locator('button:has-text("דיווח על תאונה"), a:has-text("דיווח על תאונה")').first();
      if (await reportBtn.isVisible({ timeout: 5000 })) {
        await reportBtn.click();
        await page.waitForTimeout(3000);
      }

      // Step 2: Fill plate number in the first form step
      // FNX typically asks for the insured (Phoenix) vehicle plate first
      const plateSelectors = [
        'input[placeholder*="רישוי"]',
        'input[placeholder*="לוחית"]',
        'input[placeholder*="רכב"]',
        'input[id*="plate"]',
        'input[id*="car"]',
        'input[id*="vehicle"]',
        'input[formcontrolname*="plate"]',
        'input[formcontrolname*="car"]',
        'input[formcontrolname*="rish"]',
        'input[type="text"]:visible',
        'input[type="number"]:visible',
      ];

      let plateFilled = false;
      for (const sel of plateSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 2000 })) {
            await el.fill(plateNumber);
            plateFilled = true;
            break;
          }
        } catch (_) {}
      }

      // Step 3: Fill date if present
      const dateStr = formatDateIL(date);
      const dateSelectors = [
        'input[type="date"]',
        'input[id*="date"]',
        'input[id*="Date"]',
        'input[formcontrolname*="date"]',
        'input[placeholder*="תאריך"]',
        'input[placeholder*="DD/MM"]',
      ];

      for (const sel of dateSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 2000 })) {
            const t = await el.getAttribute('type');
            await el.fill(t === 'date' ? date.toISOString().split('T')[0] : dateStr);
            break;
          }
        } catch (_) {}
      }

      // Step 4: Submit / continue
      const submitSelectors = [
        'button[type="submit"]',
        'button:has-text("המשך")',
        'button:has-text("בדוק")',
        'button:has-text("שלח")',
        'button:has-text("חיפוש")',
        'button:has-text("בדיקה")',
      ];

      for (const sel of submitSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 2000 })) {
            await el.click();
            break;
          }
        } catch (_) {}
      }

      await page.waitForTimeout(5000);

      if (apiResult) {
        return parseApiResponse(this.name, plateNumber, date, apiResult);
      }

      const pageText = await page.textContent('body');
      return parsePageText(this.name, plateNumber, date, pageText);
    } catch (err) {
      return { site: this.name, plateNumber, date, insured: null, error: err.message };
    } finally {
      await page.close();
    }
  }
}

module.exports = { FnxChecker };

function formatDateIL(date) {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}/${m}/${y}`;
}

function parseApiResponse(site, plateNumber, date, json) {
  let insured = null;
  let message = '';
  const text = JSON.stringify(json).toLowerCase();

  if (json.IsInsured !== undefined) insured = !!json.IsInsured;
  else if (json.isInsured !== undefined) insured = !!json.isInsured;
  else if (json.insured !== undefined) insured = !!json.insured;
  else if (json.vehicleFound !== undefined) insured = !!json.vehicleFound;
  else if (json.found !== undefined) insured = !!json.found;
  else if (json.status !== undefined) {
    const s = String(json.status).toLowerCase();
    insured = ['active', 'valid', 'true', '1', 'yes', 'insured'].includes(s);
  } else if (text.includes('"active":true') || text.includes('"valid":true')) {
    insured = true;
  } else if (text.includes('"active":false') || text.includes('"valid":false')) {
    insured = false;
  }

  message = json.Message || json.message || json.Error || json.error || '';
  return { site, plateNumber, date, insured, message: String(message), rawResponse: json };
}

function parsePageText(site, plateNumber, date, text) {
  const lower = text.toLowerCase();
  const positiveKeywords = ['מבוטח', 'מבוטח בהפניקס', 'קיים', 'בתוקף', 'נמצא', 'insured', 'valid'];
  const negativeKeywords = ['לא מבוטח', 'לא קיים', 'לא נמצא', 'לא בתוקף', 'not insured', 'not found'];

  let insured = null;
  for (const kw of negativeKeywords) {
    if (lower.includes(kw)) { insured = false; break; }
  }
  if (insured === null) {
    for (const kw of positiveKeywords) {
      if (lower.includes(kw)) { insured = true; break; }
    }
  }
  return { site, plateNumber, date, insured, message: 'Parsed from page text' };
}
