// Usage: node connect-warmup.js path/to/billingSection.jsx
const fs = require('fs');
const file = process.argv[2];
if (!file) { console.error('Usage: node connect-warmup.js path/to/billingSection.jsx'); process.exit(1); }

const original = fs.readFileSync(file, 'utf8');
if (original.includes('warmUpApi')) { console.log('Already connected, nothing changed.'); process.exit(0); }
let code = original.replace(/\r\n/g, '\n');

function replace(pattern, build) {
  if (!pattern.test(code)) { console.error('Could not find: ' + pattern + '\nNothing changed.'); process.exit(1); }
  code = code.replace(pattern, build);
}

// 1. the warm-up function
replace(/const MYSTERY_API_BASE_URL = API_BASE_URL;\n/, (m) => m + `
// Wakes the API before a coupon is applied, at most once a minute.
let lastWarmUp = 0;
const warmUpApi = () => {
  if (Date.now() - lastWarmUp < 60_000) return;
  lastWarmUp = Date.now();
  fetch(\`\${API_BASE_URL}/api/CouponRedemption/WarmUp\`).catch(() => {});
};
`);

// 2. when the billing screen opens
replace(/useEffect\(\(\) => \{\n(\s*)focusSearchInput\(\);\n(\s*)\}, \[\]\);/,
  (m, inner, outer) => `useEffect(() => {\n${inner}warmUpApi();\n${inner}focusSearchInput();\n${outer}}, []);`);

// 3. when an item is added or its quantity goes up
replace(/if \(changed\.length\) (setLatest\(.*\));\n/,
  (m, call) => `if (changed.length) {\n      warmUpApi();\n      ${call};\n    }\n`);

fs.writeFileSync(file + '.bak', original);
fs.writeFileSync(file, original.includes('\r\n') ? code.replace(/\n/g, '\r\n') : code);
console.log('Warm-up connected. Backup saved as ' + file + '.bak');
