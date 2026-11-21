'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/util.js');
const U = globalThis.DD.util;

test('parseTimestamp honours explicit offset and converts to Brussels', () => {
  const t = U.parseTimestamp('2026-10-19 11:50:25 +0200');
  assert.equal(t.hasOffset, true);
  assert.equal(new Date(t.ms).toISOString(), '2026-10-19T09:50:25.000Z');
  assert.equal(U.localParts(t.ms).time, '11:50:25');
});

test('DST change: 25 Oct 2026 (CEST→CET)', () => {
  const before = U.parseTimestamp('2026-10-24 23:30:00 +0200');
  const after = U.parseTimestamp('2026-10-26 00:30:00 +0100');
  assert.equal(U.localDate(before.ms), '2026-10-24');
  assert.equal(U.localDate(after.ms), '2026-10-26');
  assert.equal(U.localToEpoch('2026-10-26', '11:15'), Date.parse('2026-10-26T10:15:00Z'));
  assert.equal(U.localToEpoch('2026-10-19', '11:15'), Date.parse('2026-10-19T09:15:00Z'));
  assert.equal(U.localToEpoch('2026-03-29', '02:30'), Date.parse('2026-03-29T01:30:00Z'));
  // Day lengths around DST
  assert.equal(U.startOfDay('2026-10-26') - U.startOfDay('2026-10-25'), 25 * 3600e3);
});

test('dates, weeks, weekdays', () => {
  assert.equal(U.isoWeekday('2026-10-26'), 1);
  assert.equal(U.isoWeekday('2026-11-05'), 4);
  assert.equal(U.isoWeek('2026-10-26'), '2026-W44');
  assert.equal(U.isoWeek('2027-01-01'), '2026-W53');
  assert.equal(U.addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(U.daysBetween('2026-10-26', '2026-11-12'), 17);
  assert.equal(U.dateRange('2026-10-30', '2026-11-02').length, 4);
});

test('formatting', () => {
  assert.equal(U.fmtMinutes(7338), '122 min');
  assert.equal(U.fmtSeconds(7338), '122 min 18 s');
  assert.equal(U.fmtFraction(43, 53), '43 van 53 (81 %)');
  assert.equal(U.fmtDate('2026-10-26'), 'ma 26 okt 2026');
  assert.equal(U.sanitizeFilenamePart('Élise Van den Broeck'), 'elise-van-den-broeck');
  assert.equal(U.median([3, 1, 2, 10]), 2.5);
});
