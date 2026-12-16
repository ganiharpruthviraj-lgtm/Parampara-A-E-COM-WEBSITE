const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Step 10: Public Claims Verifiability, Metrics & Navigation', () => {
  test('1, 2, 3 & 4. index.html and artisans.html remove unverified 500+/1,200+/1,250+ artisan counts and reflect verified counts', () => {
    const indexHtml = read('index.html');
    const artisansHtml = read('artisans.html');
    const giData = require(path.join(ROOT, 'backend/data/gi-database.json'));
    const artisansData = require(path.join(ROOT, 'data/artisans.json'));

    expect(giData.length).toBe(95);
    expect(artisansData.length).toBe(58);

    expect(indexHtml).not.toContain('500+');
    expect(indexHtml).not.toContain('1,200+');
    expect(indexHtml).not.toContain('Authenticity Guaranteed');
    expect(indexHtml).not.toContain('100% Authentic');

    expect(artisansHtml).not.toContain('1,250+');
    expect(artisansHtml).toContain('id="stat-states-count">30<');
    expect(artisansHtml).toContain('id="stat-artisans-count">58<');
    expect(artisansHtml).toContain('Curated Artisan Profiles');
  });

  test('5. roadmap.html removes stale 73/88 test counts and presents dated scoped verification', () => {
    const roadmapHtml = read('roadmap.html');
    expect(roadmapHtml).not.toContain('73 / 73 Passed');
    expect(roadmapHtml).not.toContain('8 / 8 Suites Green (88 Tests)');
    expect(roadmapHtml).not.toContain('100% Graceful Fallback Guaranteed');
    expect(roadmapHtml).toContain('168 / 168 Passed');
    expect(roadmapHtml).toContain('17 / 17 Local Suites');
    expect(roadmapHtml).toContain('id="step10-architecture-summary"');
  });

  test('6, 7 & 8. saathi.html and support.html remove misleading AI/certificate/delivery guarantees', () => {
    const saathiHtml = read('saathi.html');
    const supportHtml = read('support.html');

    expect(saathiHtml).not.toContain('Zero Hallucination:');
    expect(saathiHtml).not.toContain('Republic of India • Ministry of Textiles');
    expect(saathiHtml).toContain('Illustrative Demo Card');
    expect(saathiHtml).toContain('Source-Backed Scope:');

    expect(supportHtml).not.toContain('Guaranteed delivery to all 19,000+ PIN codes');
    expect(supportHtml).toContain('Estimated pincode-based delivery across India');
  });

  test('9, 10 & 12. Shared navigation uses consistent labels and all linked HTML routes exist', () => {
    const componentsJs = read('js/components.js');
    expect(componentsJs).toContain("label: 'All Regions'");
    expect(componentsJs).toContain('Project Info &amp; Roadmap');
    expect(componentsJs).not.toContain("label: 'All States'");

    const coreRoutes = ['index.html', 'search.html', 'states.html', 'artisans.html', 'saathi.html', 'support.html', 'roadmap.html', 'cart.html'];
    coreRoutes.forEach((route) => {
      expect(fs.existsSync(path.join(ROOT, route))).toBe(true);
    });
  });
});
