// The double-checks on protocol readings (src/lib/checks.ts) and the readouts they lean on
// (src/lib/protocols.ts). Run: npm run test:checks
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const ts = createRequire(path.join(root, 'package.json'))('typescript');

// Transpile the two modules to CommonJS and link their relative imports (types are erased).
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const localRequire = (id) => (id.startsWith('.') ? load(path.join(path.dirname(file), `${id}.ts`)) : require(id));
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports);
  return module.exports;
}
const { plausibilityChecks, retestAgeCheck, baselineHints } = load(path.join(root, 'src/lib/checks.ts'));
const { ratioHalfUp, feetAndInches, protocolsConfig } = load(path.join(root, 'src/lib/protocols.ts'));

// The women's HRV rows of the backend's scoring config v2.0.0 (resources/scoring/v2.0.0.json).
const HRV = { F: [[29, null, 26, 36, 70, 181], [39, null, 21, 29, 56, 142], [49, 9, 17, 23, 44, 110], [59, 7, 13, 18, 34, 84], [69, 5, 10, 14, 27, 79], [999, 4, 9, 12, 24, 106]] };
// And its women's sit-to-stand rows: [age_max, p10, p25, p75].
const STS = { F: [[29, 11.3, 14, 20], [39, 10.3, 13, 19], [49, 10.3, 13, 19], [59, 9.3, 12, 18], [64, 9.7, 12, 17], [69, 8.7, 11, 16], [74, 7.7, 10, 15], [79, 7.7, 10, 15], [84, 6.7, 9, 14], [89, 5.7, 8, 13], [999, 0.8, 4, 11]] };
const woman = (age) => ({ age, sex: 'F', hrv: HRV });
const man = (age) => ({ age, sex: 'M', hrv: HRV });
const run = (id, inputs, ctx = woman(52)) => plausibilityChecks(protocolsConfig.protocols.find((p) => p.id === id), inputs, ctx);
const fields = (checks) => checks.map((c) => c.field);
const metabolismField = (handle) => protocolsConfig.protocols.find((p) => p.id === 'metabolism').groups.flatMap((g) => g.fields).find((f) => f.handle === handle);

test('each screen asks for the columns the import sheet fills for every guest, except HRV', () => {
  const complete = (id, inputs) => protocolsConfig.protocols.find((p) => p.id === id).complete(inputs);
  const nervous = protocolsConfig.protocols.find((p) => p.id === 'nervous');
  assert.equal(complete('nervous', { sleep_hours: 7, sleep_quality: 'good' }), true); // HRV left blank
  assert.equal(complete('nervous', { hrv_ms: 40, sleep_hours: 7 }), false); // sleep quality still needed
  assert.equal(nervous.unscoredBecause({ sleep_hours: 7, sleep_quality: 'good' }), 'no HRV reading');
  assert.equal(nervous.unscoredBecause({ hrv_ms: 40 }), null);
  assert.equal(nervous.unscoredBecause({ hr_not_scored: 'pacemaker' }), null);
  const movement = { full_stands_in_30_seconds: 14, grip_1: 28, activity_days: 3, activity_minutes: 30, strength_days: 1 };
  assert.equal(complete('movement', movement), true); // squeezes 2 and 3 blank, as on the sheet
  assert.equal(complete('movement', { ...movement, strength_days: undefined }), false);
  assert.equal(complete('metabolism', { waist_at_navel: 31, height: 65, fiber_grains: 2, fiber_fruit_veg: 4, fiber_legumes: 3 }), true); // no glucose sensor
  assert.equal(complete('metabolism', { waist_at_navel: 31, height: 65, fiber_grains: 2, fiber_fruit_veg: 4 }), false);
  assert.equal(complete('evidence', { body_fat_percentage: 31.5 }), true);
  assert.equal(complete('evidence', {}), false);
});

test('HRV is typed in seconds but kept, sent and read back in milliseconds', () => {
  const { shownValue, keptValue, rangeIssues, toProtocolPayload, fromProtocolValues } = load(path.join(root, 'src/lib/fields.ts'));
  const nervous = protocolsConfig.protocols.find((p) => p.id === 'nervous');
  const hrv = nervous.groups.flatMap((g) => g.fields).find((f) => f.handle === 'hrv_ms');
  assert.equal(keptValue(hrv, 0.032), 32);
  assert.equal(keptValue(hrv, 0.057), 57); // not 57.00000000000001
  assert.equal(keptValue(hrv, 0.0325), 32.5);
  assert.equal(shownValue(hrv, 32), 0.032);
  assert.equal(shownValue(hrv, 300), 0.3);
  const inputs = { hrv_ms: keptValue(hrv, 0.032), sleep_hours: 7, sleep_quality: 'good' };
  assert.equal(toProtocolPayload(nervous, inputs).hrv_ms, 32); // the payload is in milliseconds
  assert.equal(fromProtocolValues(nervous, { hrv_ms: '47' }).hrv_ms, 47); // a saved reading comes back in milliseconds
  assert.deepEqual(rangeIssues(nervous, inputs), []);
  assert.deepEqual(rangeIssues(nervous, { hrv_ms: 300 }), []); // 0.3 seconds, the top
  assert.match(rangeIssues(nervous, { hrv_ms: keptValue(hrv, 32) })[0].message, /between 0.001 and 0.3 seconds/); // milliseconds typed as seconds
  assert.equal(hrv.echo({ hrv_ms: 32 }), 'Sent as 32 milliseconds');
  assert.match(hrv.callout, /1 second = 1,000 milliseconds/);
  assert.match(run('nervous', { hrv_ms: 80 }, woman(61))[0].message, /^0\.08 seconds \(80 ms\) is above 0\.079 seconds \(79 ms\)/);
});

test('waist ÷ height rounds halves up on the entered digits, as the backend scores it', () => {
  assert.equal(ratioHalfUp(29.7, 60), '0.50'); // floating point shows 0.49
  assert.equal(ratioHalfUp(49.5, 100), '0.50');
  assert.equal(ratioHalfUp(33, 64), '0.52');
  assert.equal(ratioHalfUp(74, 170.2), '0.43');
  assert.equal(ratioHalfUp(30, 0), null);
  const readout = protocolsConfig.protocols.find((p) => p.id === 'metabolism').derived[0];
  assert.equal(readout.compute({ waist_at_navel: 29.7, height: 60 }), '0.50');
});

test('height is read back in feet and inches', () => {
  assert.equal(feetAndInches(64), '5 ft 4 in');
  assert.equal(feetAndInches(54), '4 ft 6 in');
  assert.equal(feetAndInches(65.5), '5 ft 5.5 in');
  const height = metabolismField('height');
  assert.equal(height.echo({ height: 54 }), 'That is 4 ft 6 in');
  assert.equal(height.echo({ units: 'Centimetres', height: 170.2 }), 'About 5 ft 7 in');
  assert.equal(height.echo({}), null);
});

test('a height typed as feet and inches is caught, with the likely height one tap away', () => {
  const [check] = run('metabolism', { height: 54 });
  assert.equal(check.field, 'height');
  assert.match(check.message, /4 ft 6 in/);
  assert.deepEqual(check.fix.patch, { height: 64 });
  assert.equal(run('metabolism', { height: 49 })[0].fix, undefined); // only queried
  assert.deepEqual(run('metabolism', { height: 64 }), []);
  assert.deepEqual(run('metabolism', { height: 58 }), []);
  assert.deepEqual(fields(run('metabolism', { height: 80 })), ['height']);
  assert.deepEqual(run('metabolism', { units: 'Centimetres', height: 170.2 }), []);
  assert.deepEqual(fields(run('metabolism', { units: 'Centimetres', height: 130 })), ['height']);
});

test('a waist and height in different units give a ratio no adult has', () => {
  assert.deepEqual(fields(run('metabolism', { waist_at_navel: 74, height: 64 })), ['waist_at_navel']); // waist in cm, height in inches
  assert.deepEqual(run('metabolism', { waist_at_navel: 22, height: 60 }), []); // 0.37, a lean guest at the event
  assert.deepEqual(run('metabolism', { waist_at_navel: 41, height: 64 }), []); // 0.64
});

test('HRV outside the re-take lines asks for a second reading', () => {
  assert.deepEqual(fields(run('nervous', { hrv_ms: 80 }, woman(61))), ['hrv_ms']); // over 79: would not be scored
  assert.match(run('nervous', { hrv_ms: 80 }, woman(61))[0].message, /re-take line for women aged 61/);
  assert.deepEqual(run('nervous', { hrv_ms: 79 }, woman(61)), []);
  assert.deepEqual(fields(run('nervous', { hrv_ms: 3 }, woman(75))), ['hrv_ms']); // under the 2nd percentile
  assert.deepEqual(run('nervous', { hrv_ms: 4 }, woman(75)), []);
  assert.deepEqual(run('nervous', { hrv_ms: 80, hr_not_scored: 'pacemaker' }, woman(61)), []);
  assert.deepEqual(run('nervous', { hrv_ms: 80 }, { age: 61, sex: 'F', hrv: null }), []); // no config, no prompt
  assert.deepEqual(run('nervous', { hrv_ms: 80 }, man(61)), []); // no men's rows in this fixture
});

test('sleep hours far from a normal night are queried, and still checked when the heart reading is not scored', () => {
  assert.deepEqual(fields(run('nervous', { sleep_hours: 3 })), ['sleep_hours']);
  assert.deepEqual(fields(run('nervous', { sleep_hours: 12, hr_not_scored: 'pacemaker' })), ['sleep_hours']);
  assert.deepEqual(run('nervous', { sleep_hours: 7.5 }), []);
});

test('grip read in pounds, or one squeeze far above the rest, is caught', () => {
  const [lb] = run('movement', { grip_1: 62, grip_2: 60, grip_3: 63 });
  assert.match(lb.message, /pounds/);
  assert.deepEqual(lb.fix.patch, { grip_3: 28.5, grip_1: 28, grip_2: 27 });
  const [spread] = run('movement', { grip_1: 62, grip_2: 28, grip_3: 27 });
  assert.equal(spread.field, 'grip_1');
  assert.deepEqual(spread.fix.patch, { grip_1: 28 });
  const [typo] = run('movement', { grip_1: 28, grip_2: 41, grip_3: 27 });
  assert.equal(typo.field, 'grip_2');
  assert.equal(typo.fix, undefined);
  assert.deepEqual(run('movement', { grip_1: 28, grip_2: 26 }), []);
  assert.deepEqual(run('movement', { grip_1: 62 }, man(45)), []);
});

test('activity that would count as none, or a weekly total in the per-day box, is caught', () => {
  assert.deepEqual(fields(run('movement', { activity_days: 0, activity_minutes: 60 })), ['activity_days']);
  assert.deepEqual(fields(run('movement', { activity_days: 4, activity_minutes: 0 })), ['activity_minutes']);
  const [weekly] = run('movement', { activity_days: 5, activity_minutes: 150 });
  assert.deepEqual(weekly.fix.patch, { activity_minutes: 30 });
  assert.equal(run('movement', { activity_days: 1, activity_minutes: 150 })[0].fix, undefined);
  assert.deepEqual(run('movement', { activity_days: 6, activity_minutes: 120 }), []);
});

test('sit-to-stand: 0 without arms, or a count far past the top quarter for the age (likely counted twice)', () => {
  assert.deepEqual(fields(run('movement', { full_stands_in_30_seconds: 0 })), ['full_stands_in_30_seconds']);
  assert.deepEqual(run('movement', { full_stands_in_30_seconds: 0, used_arms: true }), []);
  const ctx = { ...woman(61), sts: STS }; // P75 17: 18 scores above average, over 23 is queried
  assert.deepEqual(run('movement', { full_stands_in_30_seconds: 23 }, ctx), []);
  const [high] = run('movement', { full_stands_in_30_seconds: 24 }, ctx);
  assert.match(high.message, /women aged 61 manage \(18 already scores above average\)/);
  assert.match(high.message, /sitting back down is not a second stand/);
  assert.deepEqual(run('movement', { full_stands_in_30_seconds: 27 }, { ...woman(25), sts: STS }), []); // P75 20: over 27 is queried
  assert.deepEqual(fields(run('movement', { full_stands_in_30_seconds: 28 }, { ...woman(25), sts: STS })), ['full_stands_in_30_seconds']);
  // Without the scoring config, only a count over 30 is queried.
  assert.deepEqual(fields(run('movement', { full_stands_in_30_seconds: 31 })), ['full_stands_in_30_seconds']);
  assert.deepEqual(run('movement', { full_stands_in_30_seconds: 30 }), []);
});

test('body fat far outside the scan’s range for the sex is queried', () => {
  assert.deepEqual(fields(run('evidence', { body_fat_percentage: 8 })), ['body_fat_percentage']);
  assert.deepEqual(run('evidence', { body_fat_percentage: 12 }), []); // very low but real, and scored as such
  assert.deepEqual(fields(run('evidence', { body_fat_percentage: 50 }, man(50))), ['body_fat_percentage']);
});

test('at a retest, a height more than an inch from Baseline is queried, with the Baseline height in this unit', () => {
  const baseline = { units: 'Inches', height: 64 };
  const at = (inputs) => run('metabolism', inputs, { ...woman(52), baseline });
  const [moved] = at({ height: 66 });
  assert.equal(moved.field, 'height');
  assert.match(moved.message, /At Baseline the height was 64 in \(5 ft 4 in\)/);
  assert.deepEqual(moved.fix.patch, { height: 64 });
  assert.equal(at({ height: 65 }).length, 1); // 2.54 cm apart
  assert.deepEqual(at({ height: 64.5 }), []);
  assert.deepEqual(at({ height: 64 }), []);
  const [cm] = at({ units: 'Centimetres', height: 170 }); // 162.6 cm at Baseline
  assert.deepEqual(cm.fix.patch, { height: 163 });
  assert.deepEqual(at({ units: 'Centimetres', height: 163 }), []);
  assert.deepEqual(run('metabolism', { height: 64 }, { ...woman(52), baseline: { units: 'Centimetres', height: 162 } }), []);
  // 5 ft 4 in typed as 54: one note, pointing back to the Baseline height, not two.
  const typo = at({ height: 54 });
  assert.equal(typo.length, 1);
  assert.deepEqual(typo[0].fix.patch, { height: 64 });
  assert.deepEqual(run('metabolism', { height: 66 }, { ...woman(52), baseline: { units: 'Inches' } }), []); // no Baseline height
});

test('the Baseline height is shown under the field at a retest', () => {
  const metabolism = { id: 'metabolism' };
  assert.deepEqual(baselineHints(metabolism, { units: 'Inches', height: 64 }), { height: 'At Baseline: 64 in (5 ft 4 in)' });
  assert.deepEqual(baselineHints(metabolism, { units: 'Centimetres', height: 162 }), { height: 'At Baseline: 162 cm (about 5 ft 4 in)' });
  assert.deepEqual(baselineHints(metabolism, null), {});
  assert.deepEqual(baselineHints({ id: 'movement' }, { height: 64 }), {});
});

test('a Week-8 age is the Baseline age or a year more', () => {
  assert.equal(retestAgeCheck(61, 61), null);
  assert.equal(retestAgeCheck(62, 61), null);
  const lower = retestAgeCheck(60, 61);
  assert.equal(lower.field, 'age');
  assert.match(lower.message, /You were 61 at your Baseline, so you’re 61 or 62 now/);
  assert.deepEqual(lower.fix.patch, { age: 61 });
  assert.ok(retestAgeCheck(63, 61));
  assert.ok(retestAgeCheck(16, 61)); // a slip of a digit
  assert.equal(retestAgeCheck(null, 61), null);
  assert.equal(retestAgeCheck(60, null), null); // no Baseline age (not opened from the retest link)
  assert.notEqual(retestAgeCheck(60, 61).key, retestAgeCheck(59, 61).key);
});

test('a protocol marked not scored raises nothing; a changed reading asks again', () => {
  assert.deepEqual(run('movement', { movement_not_scored: 'declined', grip_1: 62 }), []);
  const a = run('metabolism', { height: 54 })[0].key;
  const b = run('metabolism', { height: 55 })[0].key;
  assert.notEqual(a, b);
  assert.deepEqual(run('mindset', { ucla_1: '3' }), []);
});
