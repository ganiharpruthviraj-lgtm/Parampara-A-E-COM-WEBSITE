const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const {
  PARAMPARA_REGIONS,
  getRegionUrl,
  getRegionInventory,
  findRegionByNameOrSvg
} = require(path.join(ROOT, 'js/regionsData.js'));

const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const statesHtml = fs.readFileSync(path.join(ROOT, 'states.html'), 'utf8');
const statesCss = fs.readFileSync(path.join(ROOT, 'css/states.css'), 'utf8');
const mapJs = fs.readFileSync(path.join(ROOT, 'js/map-interactive.js'), 'utf8');

describe('Step 08: Region Counts & Keyboard Accessibility (T10 / T20)', () => {
  test('PARAMPARA_REGIONS contains 30 unique regions: 28 States and 2 Union Territories', () => {
    const names = PARAMPARA_REGIONS.map(r => r.name);
    expect(new Set(names).size).toBe(30);

    const inv = getRegionInventory(PARAMPARA_REGIONS);
    expect(inv.total).toBe(30);
    expect(inv.stateCount).toBe(28);
    expect(inv.utCount).toBe(2);
    expect(inv.summaryLabel).toBe('28 States · 2 Union Territories');

    const uts = PARAMPARA_REGIONS.filter(r => r.type === 'Union Territory').map(r => r.name);
    expect(uts).toEqual(expect.arrayContaining(['Jammu and Kashmir', 'Ladakh']));
  });

  test('Regional URLs are consistent for Rajasthan, Karnataka, Jammu and Kashmir, and Ladakh', () => {
    expect(getRegionUrl('Rajasthan')).toBe('state_categories.html?name=Rajasthan');
    expect(getRegionUrl('Karnataka')).toBe('state_categories.html?name=Karnataka');
    expect(getRegionUrl('Jammu and Kashmir')).toBe('state_categories.html?name=Jammu%20and%20Kashmir');
    expect(getRegionUrl('Ladakh')).toBe('state_categories.html?name=Ladakh');
    expect(findRegionByNameOrSvg('IN-RJ').name).toBe('Rajasthan');
  });

  test('states.html removes misleading 28-state count and integrates dynamic counts & Clear Filters', () => {
    expect(statesHtml).toContain('js/regionsData.js');
    expect(statesHtml).toContain('id="regions-count-summary"');
    expect(statesHtml).toContain('id="clear-region-filters"');
    expect(statesHtml).toContain('id="regions-empty-state"');
    expect(statesHtml).not.toContain('bg-[#white]');
    expect(statesHtml).not.toContain('All 28 States');
  });

  test('index.html and map-interactive.js provide keyboard accessibility and reduced-motion support', () => {
    expect(indexHtml).toContain("Explore India's Craft Heritage");
    expect(indexHtml).toContain('id="map-region-directory"');
    expect(indexHtml).toContain("e.key === 'Enter'");
    expect(indexHtml).toContain("e.key === 'Escape'");
    expect(indexHtml).toContain('prefers-reduced-motion: reduce');
    expect(mapJs).toContain("role', 'link'");
    expect(mapJs).toContain("e.key === 'Enter'");
    expect(statesCss).toContain(':focus-visible');
    expect(statesCss).toContain('prefers-reduced-motion: reduce');
  });
});
