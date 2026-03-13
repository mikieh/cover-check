/**
 * AIG Israel - בדיקת פוליסת רכוש פעילה (מקיף / צד שלישי)
 * URL: https://www.aig.co.il/car-insurance/policy-check/
 *
 * Form fields (confirmed from browser debug):
 *   #date                      — text, accident date (dd-mm-yyyy)
 *   #policy-number             — text, AIG-insured vehicle plate (מס׳ רישוי - חבוטח AIG)
 *   #thirdPartycarLicenseNumber — text, third-party plate (מס׳ רישוי - צד ג')
 *   button[type="policy-check-submit"] — submit ("בדוק")
 *
 * Note: This page uses Google reCAPTCHA v2. In headless mode it may be blocked.
 * Run without --headless if the check returns ERROR due to CAPTCHA.
 *
 * Usage for "is vehicle X insured by AIG?":
 *   Fill #policy-number with the target plate.
 *   Optionally fill #thirdPartycarLicenseNumber with your own plate.
 */

const { BaseChecker } = require('./base');

class AigChecker extends BaseChecker {
  get name() { return 'AIG Israel'; }
  get url() { return 'https://www.aig.co.il/car-insurance/policy-check/'; }

  async check(plateNumber, date, options = {}) {
    const { thirdPartyPlate = '' } = options;
    const page = await this.context.newPage();
    let apiResult = null;

    page.on('response', async (response) => {
      const url = response.url();
      if (
        url.includes('aig.co.il') &&
        !url.match(/\.(js|css|png|jpg|gif|svg|woff2?|ico|webp|ttf)(\?|$)/i) &&
        !url.includes('_Incapsula')
      ) {
        try {
          const ct = response.headers()['content-type'] || '';
          if (ct.includes('json') || ct.includes('text/plain')) {
            const text = await response.text();
            if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
              const json = JSON.parse(text);
              // Capture any substantive JSON (not tracking pixels)
              if (Object.keys(json).length > 1) {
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

      const dateStr = formatDateAIG(date); // dd-mm-yyyy

      // Fill accident date
      await page.locator('#date').fill(dateStr);

      // Fill AIG-insured vehicle plate (labeled "מס׳ רישוי - חבוטח AIG" in the UI)
      await page.locator('#policy-number').fill(plateNumber);

      // Optionally fill the third-party plate (your vehicle)
      if (thirdPartyPlate) {
        await page.locator('#thirdPartycarLicenseNumber').fill(thirdPartyPlate);
      }

      // Submit — button has type="policy-check-submit" (not "submit")
      await page.locator('button[type="policy-check-submit"]').click();

      await page.waitForTimeout(5000); // extra time for reCAPTCHA + response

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

module.exports = { AigChecker };

function formatDateAIG(date) {
  // AIG uses dd-mm-yyyy (placeholder: "dd-mm-yyyy")
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}-${m}-${y}`;
}

function parseApiResponse(site, plateNumber, date, json) {
  let insured = null;
  let message = '';
  const text = JSON.stringify(json).toLowerCase();

  if (json.IsInsured !== undefined) insured = !!json.IsInsured;
  else if (json.isInsured !== undefined) insured = !!json.isInsured;
  else if (json.insured !== undefined) insured = !!json.insured;
  else if (json.policyFound !== undefined) insured = !!json.policyFound;
  else if (json.exists !== undefined) insured = !!json.exists;
  else if (json.found !== undefined) insured = !!json.found;
  else if (json.status !== undefined) {
    const s = String(json.status).toLowerCase();
    insured = ['active', 'valid', 'true', '1', 'yes', 'found'].includes(s);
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
  const positiveKeywords = ['מבוטח', 'קיימת פוליסה', 'קיים', 'בתוקף', 'נמצאה', 'נמצא', 'active', 'insured', 'valid', 'found'];
  const negativeKeywords = ['לא מבוטח', 'לא קיימת', 'לא נמצאה', 'לא נמצא', 'לא בתוקף', 'לא קיים', 'not insured', 'not found', 'no policy'];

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
