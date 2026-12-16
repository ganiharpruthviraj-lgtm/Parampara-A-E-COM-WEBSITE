const fs = require('fs');
const path = require('path');
const giCatalog = require('../data/gi-database.json');

const ALLOWED_CSP_IMG_HOSTS = [
  'assets.ls-assets.com',
  'cdn-icons-png.flaticon.com',
  'picsum.photos',
  'images.unsplash.com'
];

describe('Step 18 — Catalogue Product Image & CSP Compliance Audit', () => {
  test('All 95 catalogue products have existing local assets or CSP-allowed image hosts', () => {
    expect(giCatalog.length).toBe(95);
    const failures = [];

    for (const item of giCatalog) {
      const img = item.imageUrl || item.image || '';
      if (!img) {
        failures.push(`${item.id}: missing imageUrl`);
        continue;
      }
      if (!/^https?:\/\//i.test(img)) {
        const localPath = path.join(__dirname, '..', '..', img.replace(/^\//, ''));
        if (!fs.existsSync(localPath)) {
          failures.push(`${item.id}: missing local file ${img}`);
        }
      } else {
        const host = new URL(img).hostname.toLowerCase();
        const allowed = ALLOWED_CSP_IMG_HOSTS.includes(host) || host.endsWith('.googleusercontent.com');
        if (!allowed) {
          failures.push(`${item.id}: CSP-blocked host ${host}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });
});
