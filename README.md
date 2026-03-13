# cover-check

Automates vehicle insurance coverage checks across Israeli insurance company websites.

## Supported Sites

| Key | Site | URL |
|-----|------|-----|
| `555` | IDI (555 Direct Insurance) | `555.co.il/webapp/~v62/agentstatus/agentstatus.html` |
| `aig` | AIG Israel | `aig.co.il/car-insurance/policy-check/` |
| `fnx` | FNX (Phoenix Insurance) | `fnx.co.il/claims-customer-service/...` |
| `wesure` | We-Sure | `we-sure.co.il/בדיקת-תוקף-הביטוח` |

## How It Works

All four sites block direct HTTP requests (WAF/bot protection). This tool uses **Playwright** (real Chromium browser) to:

1. Navigate to each insurance site like a real user
2. Intercept all API calls made by the browser
3. Fill in the form (plate number + date)
4. Capture the API response and parse the insurance status

## Setup

```bash
npm install
npm run install-browsers   # downloads Chromium
```

## Usage

```bash
# Check all sites
node src/index.js <plateNumber> <YYYY-MM-DD>

# Check a specific site
node src/index.js <plateNumber> <YYYY-MM-DD> <site>

# Headless mode (no browser window)
node src/index.js <plateNumber> <YYYY-MM-DD> --headless

# JSON output
node src/index.js <plateNumber> <YYYY-MM-DD> --json

# Examples
node src/index.js 1234567 2024-06-01
node src/index.js 1234567 2024-06-01 aig
node src/index.js 1234567 2024-06-01 --headless --json
```

## Investigation Tool

If the automation fails for a site (form selectors changed, new API endpoint), run the
investigation tool to manually explore the site and capture the exact API calls:

```bash
node src/investigate.js [site]   # opens browser, shows all network requests
```

Interact with the form manually — all API calls are printed to the console.
Use those details to update the corresponding checker in `src/checkers/`.

## Output

```
Checking insurance for plate: 1234567
Date: 01/06/2024
Sites: 555, aig, fnx, wesure

  Checking 555 (IDI)...     ✓ INSURED
  Checking AIG Israel...    ✗ NOT INSURED
  Checking FNX (Phoenix)... ? UNKNOWN
  Checking We-Sure...       ✓ INSURED

--- Summary ---
555 (IDI)            INSURED
AIG Israel           NOT INSURED
FNX (Phoenix)        UNKNOWN
We-Sure              INSURED
```

## Notes

- These sites are for legitimate insurance verification (ביטוח חובה / third-party liability)
- Respect each site's Terms of Service
- The tool uses a real browser, so it behaves like a human user
- Some sites may require solving a CAPTCHA — the non-headless mode lets you handle that manually
