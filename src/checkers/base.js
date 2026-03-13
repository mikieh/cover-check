/**
 * Base class for all insurance checkers.
 * Each checker uses a real browser (Playwright) to interact with the site,
 * intercepts the API call made by the form, and returns a structured result.
 */
class BaseChecker {
  /**
   * @param {import('playwright').BrowserContext} context
   */
  constructor(context) {
    this.context = context;
  }

  get name() {
    throw new Error('Not implemented');
  }

  get url() {
    throw new Error('Not implemented');
  }

  /**
   * Check if a vehicle was insured on a given date.
   * @param {string} plateNumber - Vehicle plate number (מספר רישוי)
   * @param {Date} date - Date to check
   * @returns {Promise<CheckResult>}
   */
  async check(plateNumber, date) {
    throw new Error('Not implemented');
  }
}

/**
 * @typedef {Object} CheckResult
 * @property {string} site - Site name
 * @property {string} plateNumber - The plate number checked
 * @property {Date} date - The date checked
 * @property {boolean|null} insured - true if insured, false if not, null if unknown/error
 * @property {string} [message] - Human-readable status message
 * @property {any} [rawResponse] - Raw API response for debugging
 * @property {string} [error] - Error message if check failed
 */

module.exports = { BaseChecker };
