/**
 * 555 (IDI - Israel Direct Insurance) - Agent status check
 * URL: https://www.555.co.il/webapp/~v62/agentstatus/agentstatus.html
 *
 * This page is designed for insurance agents to verify policy status.
 * It requires a license plate number and optionally a date.
 */

const { BaseChecker } = require('./base');

class Site555Checker extends BaseChecker {
  get name() {
    return '555 (IDI)';
  }

  get url() {
    return 'https://www.555.co.il/webapp/~v62/agentstatus/agentstatus.html';
  }

  async check(plateNumber, date) {
    const page = await this.context.newPage();
    let apiResult = null;

    page.on('response', async (response) => {
      const url = response.url();
      if (
        url.includes('555.co.il') &&
        !url.match(/\.(js|css|png|jpg|gif|svg|woff|ico)(\?|$)/i)
      ) {
        try {
          const ct = response.headers()['content-type'] || '';
          if (ct.includes('json') || ct.includes('xml') || ct.includes('text')) {
            const text = await response.text();
            if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
              apiResult = JSON.parse(text);
            } else if (text.trim().startsWith('<')) {
              apiResult = { xml: text };
            }
          }
        } catch (_) {}
      }
    });

    try {
      await page.goto(this.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000); // let JS render

      const dateStr = formatDateIL(date);

      // Fill plate number
      const plateSelectors = [
        'input[id*="plate"]',
        'input[id*="car"]',
        'input[id*="Plate"]',
        'input[id*="Car"]',
        'input[name*="car"]',
        'input[name*="plate"]',
        'input[placeholder*="רישוי"]',
        'input[placeholder*="לוחית"]',
        '#carNumber',
        '#plateNumber',
        '#vehicleNumber',
        'input[type="text"]:visible',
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

      // Fill date if there's a date field
      const dateSelectors = [
        'input[type="date"]',
        'input[id*="date"]',
        'input[id*="Date"]',
        'input[placeholder*="תאריך"]',
        'input[placeholder*="DD/MM"]',
        'input[placeholder*="date"]',
      ];

      for (const sel of dateSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 2000 })) {
            const inputType = await el.getAttribute('type');
            if (inputType === 'date') {
              await el.fill(date.toISOString().split('T')[0]);
            } else {
              await el.fill(dateStr);
            }
            break;
          }
        } catch (_) {}
      }

      // Submit
      const submitSelectors = [
        'button[type="submit"]',
        'input[type="submit"]',
        'button:has-text("בדוק")',
        'button:has-text("שלח")',
        'button:has-text("חפש")',
        'button:has-text("בדיקה")',
        '[class*="submit"]:visible',
        'button:visible',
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

      await page.waitForTimeout(4000);

      if (!apiResult) {
        const pageText = await page.textContent('body');
        return parsePageText(this.name, plateNumber, date, pageText);
      }

      return parseApiResponse(this.name, plateNumber, date, apiResult);
    } catch (err) {
      return { site: this.name, plateNumber, date, insured: null, error: err.message };
    } finally {
      await page.close();
    }
  }
}

module.exports = { Site555Checker };

function formatDateIL(date) {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}/${m}/${y}`;
}

function parseApiResponse(site, plateNumber, date, json) {
  const text = JSON.stringify(json).toLowerCase();
  let insured = null;
  let message = '';

  if (json.IsInsured !== undefined) insured = !!json.IsInsured;
  else if (json.isInsured !== undefined) insured = !!json.isInsured;
  else if (json.insured !== undefined) insured = !!json.insured;
  else if (json.status !== undefined) {
    const s = String(json.status).toLowerCase();
    insured = ['active', 'valid', 'true', '1', 'yes'].includes(s);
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
  const positiveKeywords = ['מבוטח', 'קיים', 'בתוקף', 'active', 'insured', 'valid'];
  const negativeKeywords = ['לא מבוטח', 'לא קיים', 'לא בתוקף', 'not insured', 'not found'];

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
