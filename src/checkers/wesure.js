/**
 * We-Sure - Insurance validity check (בדיקת תוקף הביטוח)
 * URL: https://we-sure.co.il/בדיקת-תוקף-הביטוח
 */

const { BaseChecker } = require('./base');

class WeSureChecker extends BaseChecker {
  get name() {
    return 'We-Sure';
  }

  get url() {
    return 'https://we-sure.co.il/%d7%91%d7%93%d7%99%d7%a7%d7%aa-%d7%aa%d7%95%d7%a7%d7%a3-%d7%94%d7%91%d7%99%d7%98%d7%95%d7%97';
  }

  async check(plateNumber, date) {
    const page = await this.context.newPage();
    let apiResult = null;

    page.on('response', async (response) => {
      const url = response.url();
      if (
        (url.includes('we-sure.co.il') || url.includes('wesure') || url.includes('azure')) &&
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

      const dateStr = formatDateIL(date);

      // We-Sure uses a React/Next.js frontend — look for common form patterns
      const plateSelectors = [
        'input[id*="plate"]',
        'input[id*="car"]',
        'input[id*="vehicle"]',
        'input[name*="plate"]',
        'input[name*="car"]',
        'input[placeholder*="רישוי"]',
        'input[placeholder*="לוחית"]',
        'input[placeholder*="מספר"]',
        'input[type="text"]:visible',
      ];

      for (const sel of plateSelectors) {
        try {
          const el = page.locator(sel).first();
          if (await el.isVisible({ timeout: 2000 })) {
            await el.fill(plateNumber);
            break;
          }
        } catch (_) {}
      }

      // Fill date
      const dateSelectors = [
        'input[type="date"]',
        'input[id*="date"]',
        'input[id*="Date"]',
        'input[name*="date"]',
        'input[placeholder*="תאריך"]',
        'input[placeholder*="DD/MM"]',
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

module.exports = { WeSureChecker };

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
