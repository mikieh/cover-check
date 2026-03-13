/**
 * AIG Israel - Vehicle insurance policy check
 * URL: https://www.aig.co.il/car-insurance/policy-check/
 *
 * The page contains a form asking for:
 *   - License plate number (מספר רישוי)
 *   - Date (תאריך)
 *
 * This checker navigates to the page, fills the form, intercepts the API call,
 * and returns the result. Network interception automatically discovers the endpoint.
 */

const { BaseChecker } = require('./base');

class AigChecker extends BaseChecker {
  get name() {
    return 'AIG Israel';
  }

  get url() {
    return 'https://www.aig.co.il/car-insurance/policy-check/';
  }

  async check(plateNumber, date) {
    const page = await this.context.newPage();
    let apiResult = null;
    let apiError = null;

    // Intercept the API response before navigating
    page.on('response', async (response) => {
      const url = response.url();
      // AIG typically calls an internal API — capture any JSON response
      if (
        url.includes('aig.co.il') &&
        !url.match(/\.(js|css|png|jpg|gif|svg|woff|ico)(\?|$)/i)
      ) {
        try {
          const ct = response.headers()['content-type'] || '';
          if (ct.includes('json') || ct.includes('text')) {
            const text = await response.text();
            if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
              apiResult = JSON.parse(text);
            }
          }
        } catch (_) {}
      }
    });

    try {
      await page.goto(this.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000); // let JS render

      // Format date as DD/MM/YYYY (Israeli format)
      const dateStr = formatDateIL(date);

      // Try to find and fill the plate number field
      // Common selectors for Israeli insurance sites
      const plateSelectors = [
        'input[id*="plate"]',
        'input[id*="car"]',
        'input[id*="vehicle"]',
        'input[name*="plate"]',
        'input[name*="car"]',
        'input[name*="rish"]',        // רישוי
        'input[placeholder*="רישוי"]',
        'input[placeholder*="לוחית"]',
        'input[id*="license"]',
        'input[type="text"]:first-of-type',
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

      if (!plateFilled) {
        // Fallback: fill the first visible text input
        const inputs = page.locator('input[type="text"]:visible, input:not([type]):visible');
        const count = await inputs.count();
        if (count > 0) await inputs.first().fill(plateNumber);
      }

      // Try to find and fill date field
      const dateSelectors = [
        'input[id*="date"]',
        'input[id*="Date"]',
        'input[name*="date"]',
        'input[type="date"]',
        'input[placeholder*="תאריך"]',
        'input[placeholder*="DD/MM"]',
      ];

      for (const sel of dateSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 2000 })) {
            // Try both date formats
            const inputType = await el.getAttribute('type');
            if (inputType === 'date') {
              await el.fill(date.toISOString().split('T')[0]); // YYYY-MM-DD
            } else {
              await el.fill(dateStr);
            }
            break;
          }
        } catch (_) {}
      }

      // Submit the form
      const submitSelectors = [
        'button[type="submit"]',
        'input[type="submit"]',
        'button:has-text("בדוק")',
        'button:has-text("שלח")',
        'button:has-text("חיפוש")',
        '[class*="submit"]',
        '[class*="btn"]:visible',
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

      // Wait for response
      await page.waitForTimeout(3000);

      // Try to read result from page text if no API response was captured
      if (!apiResult) {
        const pageText = await page.textContent('body');
        return parsePageText(this.name, plateNumber, date, pageText);
      }

      return parseApiResponse(this.name, plateNumber, date, apiResult);
    } catch (err) {
      apiError = err.message;
      return {
        site: this.name,
        plateNumber,
        date,
        insured: null,
        error: apiError,
      };
    } finally {
      await page.close();
    }
  }
}

module.exports = { AigChecker };

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatDateIL(date) {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}/${m}/${y}`;
}

/**
 * Try to interpret a raw API JSON response.
 * Insurance sites typically return a boolean flag or a status field.
 */
function parseApiResponse(site, plateNumber, date, json) {
  // Common patterns seen in Israeli insurance APIs:
  const text = JSON.stringify(json).toLowerCase();

  let insured = null;
  let message = '';

  if (json.IsInsured !== undefined) insured = !!json.IsInsured;
  else if (json.isInsured !== undefined) insured = !!json.isInsured;
  else if (json.insured !== undefined) insured = !!json.insured;
  else if (json.status !== undefined) {
    const s = String(json.status).toLowerCase();
    insured = s === 'active' || s === 'valid' || s === 'true' || s === '1';
  } else if (json.result !== undefined) {
    const r = String(json.result).toLowerCase();
    insured = r === 'true' || r === '1' || r === 'yes' || r === 'active';
  } else if (text.includes('"active":true') || text.includes('"valid":true')) {
    insured = true;
  } else if (text.includes('"active":false') || text.includes('"valid":false')) {
    insured = false;
  }

  // Extract a message if present
  message = json.Message || json.message || json.Error || json.error || '';

  return { site, plateNumber, date, insured, message: String(message), rawResponse: json };
}

/**
 * Parse result from page text when no structured API response was captured.
 */
function parsePageText(site, plateNumber, date, text) {
  const lower = text.toLowerCase();
  // Hebrew positive/negative keywords
  const positiveKeywords = ['מבוטח', 'קיים', 'בתוקף', 'active', 'insured', 'valid'];
  const negativeKeywords = ['לא מבוטח', 'לא קיים', 'לא בתוקף', 'not insured', 'not found', 'invalid'];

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
