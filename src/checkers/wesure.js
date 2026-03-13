/**
 * We-Sure - בדיקת קיום פוליסת רכב רכוש בתוקף
 * URL: https://we-sure.co.il/בדיקת-תוקף-הביטוח/
 *
 * Form fields (confirmed from browser debug):
 *   #accDate   — text input, date (DD/MM/YYYY)
 *   #carId     — number input, vehicle plate number
 *   #termsAgree — checkbox (must be checked before submit)
 *   #submitInsExp — submit button
 */

const { BaseChecker } = require('./base');

class WeSureChecker extends BaseChecker {
  get name() { return 'We-Sure'; }
  get url() {
    return 'https://we-sure.co.il/%d7%91%d7%93%d7%99%d7%a7%d7%aa-%d7%aa%d7%95%d7%a7%d7%a3-%d7%94%d7%91%d7%99%d7%98%d7%95%d7%97';
  }

  async check(plateNumber, date) {
    const page = await this.context.newPage();
    let apiResult = null;

    // Intercept all non-static responses from we-sure.co.il
    page.on('response', async (response) => {
      const url = response.url();
      if (
        url.includes('we-sure.co.il') &&
        !url.match(/\.(js|css|png|jpg|gif|svg|woff2?|ico|ttf)(\?|$)/i) &&
        !url.includes('cdn-cgi') &&
        !url.includes('challenge-platform')
      ) {
        try {
          const text = await response.text();
          if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
            const json = JSON.parse(text);
            // Only capture responses that look like insurance check results
            // (ignore analytics/tracking JSON)
            if (json && (
              json.isInsured !== undefined ||
              json.IsInsured !== undefined ||
              json.insured !== undefined ||
              json.status !== undefined ||
              json.result !== undefined ||
              json.exists !== undefined ||
              json.found !== undefined ||
              json.valid !== undefined ||
              json.policyExists !== undefined ||
              json.hasPolicy !== undefined
            )) {
              apiResult = json;
            }
          }
        } catch (_) {}
      }
    });

    try {
      await page.goto(this.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);

      const dateStr = formatDateIL(date); // DD/MM/YYYY

      // Fill date — #accDate text input
      await page.locator('#accDate').fill(dateStr);

      // Fill plate number — #carId number input
      await page.locator('#carId').fill(plateNumber);

      // Check the terms checkbox
      const checkbox = page.locator('#termsAgree');
      if (!(await checkbox.isChecked())) {
        await checkbox.check();
      }

      // Wait for API response after clicking submit
      const responsePromise = page.waitForResponse(
        (r) =>
          r.url().includes('we-sure.co.il') &&
          !r.url().match(/\.(js|css|png|jpg|gif|svg|woff|ico)(\?|$)/i) &&
          !r.url().includes('cdn-cgi'),
        { timeout: 15000 }
      ).catch(() => null);

      // Click submit
      await page.locator('#submitInsExp').click();

      await responsePromise;
      await page.waitForTimeout(3000);

      if (apiResult) {
        return parseApiResponse(this.name, plateNumber, date, apiResult);
      }

      // Fallback: read result from visible page text
      const pageText = await page.textContent('body');
      return parsePageText(this.name, plateNumber, date, pageText);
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
  let insured = null;
  let message = '';
  const text = JSON.stringify(json).toLowerCase();

  if (json.IsInsured !== undefined) insured = !!json.IsInsured;
  else if (json.isInsured !== undefined) insured = !!json.isInsured;
  else if (json.insured !== undefined) insured = !!json.insured;
  else if (json.policyExists !== undefined) insured = !!json.policyExists;
  else if (json.hasPolicy !== undefined) insured = !!json.hasPolicy;
  else if (json.exists !== undefined) insured = !!json.exists;
  else if (json.found !== undefined) insured = !!json.found;
  else if (json.valid !== undefined) insured = !!json.valid;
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
  const positiveKeywords = ['מבוטח', 'קיימת פוליסה', 'קיים', 'בתוקף', 'נמצאה', 'insured', 'valid', 'found'];
  const negativeKeywords = ['לא מבוטח', 'לא קיימת', 'לא נמצאה', 'לא בתוקף', 'not insured', 'not found', 'no policy'];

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
