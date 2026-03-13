/**
 * 555 (IDI - Israel Direct Insurance) - מערכת לניהול תביעות צד ג׳
 * URL: https://www.555.co.il/webapp/~v62/agentstatus/agentstatus.html
 *       (redirects to: https://www.555.co.il/pearl/apps/agent-statuses/login)
 *
 * Form fields (confirmed from browser debug):
 *   [name="regMark"]      — insured vehicle plate (מס׳ רכב מבוטח בחברתינו)
 *   [name="claimDate"]    — accident date (format: YYYY/MM/DD per placeholder "שנה/חודש/יום")
 *   [name="sideCRegmark"] — third-party vehicle plate (מס׳ רכב צד ג׳) — your plate
 *   radio [name="mui-*"]  — OTP channel: phone (index 0) or email (index 1)
 *   [name="phone"]        — phone number (required for OTP)
 *   button[type="submit"] text "המשך" — continue
 *
 * ⚠️  OTP REQUIRED: This system sends a one-time code to a phone/email for identity
 *     verification before showing claim status. Full automation requires the user to
 *     provide their phone number AND manually enter the OTP received.
 *
 *     This checker fills all fields and clicks "המשך", then returns
 *     { insured: null, message: 'OTP_REQUIRED', otpPending: true }
 *     so the caller knows to prompt the user for the OTP.
 *
 * Usage:
 *   The `phone` option must be provided (Israeli mobile number, e.g. "0501234567").
 *   The `thirdPartyPlate` option is your own vehicle's plate.
 */

const { BaseChecker } = require('./base');

class Site555Checker extends BaseChecker {
  get name() { return '555 (IDI)'; }
  get url() { return 'https://www.555.co.il/webapp/~v62/agentstatus/agentstatus.html'; }

  /**
   * @param {string} plateNumber   - Plate of the 555-insured vehicle (the one you're checking)
   * @param {Date}   date          - Accident date
   * @param {Object} [options]
   * @param {string} [options.phone]           - Your phone number for OTP (required)
   * @param {string} [options.thirdPartyPlate] - Your vehicle's plate (צד ג׳)
   */
  async check(plateNumber, date, options = {}) {
    const { phone = '', thirdPartyPlate = '' } = options;
    const page = await this.context.newPage();
    let apiResult = null;

    page.on('response', async (response) => {
      const url = response.url();
      if (
        url.includes('555.co.il') &&
        !url.match(/\.(js|css|png|jpg|gif|svg|woff2?|ico|ttf)(\?|$)/i)
      ) {
        try {
          const ct = response.headers()['content-type'] || '';
          if (ct.includes('json')) {
            const text = await response.text();
            if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
              const json = JSON.parse(text);
              if (Object.keys(json).length > 1 && !json.envType) {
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

      const dateStr = formatDate555(date); // YYYY/MM/DD

      // Fill insured vehicle plate
      await page.locator('[name="regMark"]').fill(plateNumber);

      // Fill accident date (שנה/חודש/יום = YYYY/MM/DD)
      await page.locator('[name="claimDate"]').fill(dateStr);

      // Fill third-party plate (your vehicle)
      if (thirdPartyPlate) {
        await page.locator('[name="sideCRegmark"]').fill(thirdPartyPlate);
      }

      // Select phone OTP channel (first radio = phone, already selected by default)
      // and fill phone number
      if (phone) {
        await page.locator('[name="phone"]').fill(phone);
      } else {
        // No phone provided — we can't proceed past this point
        return {
          site: this.name,
          plateNumber,
          date,
          insured: null,
          message: 'PHONE_REQUIRED: 555 requires a phone number for OTP verification. Pass phone via --phone option.',
          otpPending: false,
        };
      }

      // Click continue
      await page.locator('button[type="submit"]').click();
      await page.waitForTimeout(4000);

      // After submit, either:
      // a) The form shows an OTP input field (most likely)
      // b) An error message (wrong plate, etc.)
      // c) A result page (unlikely without OTP)

      // Check for OTP field
      const otpField = page.locator('input[name*="otp"], input[name*="code"], input[placeholder*="קוד"], input[maxlength="6"], input[maxlength="4"]');
      if (await otpField.count() > 0) {
        return {
          site: this.name,
          plateNumber,
          date,
          insured: null,
          message: 'OTP_REQUIRED: A one-time code was sent to your phone. This step cannot be automated.',
          otpPending: true,
        };
      }

      // Check for error in page
      const pageText = await page.textContent('body');
      if (apiResult) {
        return parseApiResponse(this.name, plateNumber, date, apiResult);
      }
      return parsePageText(this.name, plateNumber, date, pageText);
    } catch (err) {
      return { site: this.name, plateNumber, date, insured: null, error: err.message };
    } finally {
      await page.close();
    }
  }
}

module.exports = { Site555Checker };

function formatDate555(date) {
  // Placeholder says "שנה/חודש/יום" = YYYY/MM/DD
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${y}/${m}/${d}`;
}

function parseApiResponse(site, plateNumber, date, json) {
  let insured = null;
  let message = '';
  const text = JSON.stringify(json).toLowerCase();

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
  const positiveKeywords = ['מבוטח', 'קיים', 'בתוקף', 'נמצא', 'insured', 'valid'];
  const negativeKeywords = ['לא מבוטח', 'לא קיים', 'לא בתוקף', 'לא נמצא', 'not insured', 'not found'];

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
