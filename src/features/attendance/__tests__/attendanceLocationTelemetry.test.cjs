const fs = require('fs');
const path = require('path');
const vm = require('vm');
const test = require('node:test');
const assert = require('node:assert/strict');

function loadTelemetry() {
  const file = path.join(__dirname, '..', 'attendanceLocationTelemetry.js');
  const source = fs.readFileSync(file, 'utf8')
    .replace('export function recordAttendanceLocationStage', 'function recordAttendanceLocationStage')
    .replace('export function attachAttendanceLocationTiming', 'function attachAttendanceLocationTiming')
    .concat('\nmodule.exports = { recordAttendanceLocationStage, attachAttendanceLocationTiming };');
  const sandbox = { module: { exports: {} }, exports: {}, Object, Set };
  vm.runInNewContext(source, sandbox, { filename: file });
  return sandbox.module.exports;
}

test('buffered location stages are emitted once when timing is attached repeatedly', () => {
  const { recordAttendanceLocationStage, attachAttendanceLocationTiming } = loadTelemetry();
  const events = [];
  const attempt = { cancelled: false, locationStages: {} };
  const timing = { mark: (stage, details) => events.push({ stage, at: details.at }) };

  recordAttendanceLocationStage(attempt, { stage: 'gps-start', at: 10 });
  recordAttendanceLocationStage(attempt, { stage: 'gps-end', at: 20 });
  attachAttendanceLocationTiming(attempt, timing);
  attachAttendanceLocationTiming(attempt, timing);

  assert.deepEqual(events, [
    { stage: 'gps-start', at: 10 },
    { stage: 'gps-end', at: 20 },
  ]);
});

test('live and repeated callbacks emit each stage only once per attempt', () => {
  const { recordAttendanceLocationStage, attachAttendanceLocationTiming } = loadTelemetry();
  const events = [];
  const attempt = { cancelled: false, locationStages: {} };
  attachAttendanceLocationTiming(attempt, { mark: (stage) => events.push(stage) });

  recordAttendanceLocationStage(attempt, { stage: 'reverse-geocode-start', at: 10 });
  recordAttendanceLocationStage(attempt, { stage: 'reverse-geocode-start', at: 11 });
  recordAttendanceLocationStage(attempt, { stage: 'reverse-geocode-end', at: 12 });

  assert.deepEqual(events, ['reverse-geocode-start', 'reverse-geocode-end']);
});

test('cancelled attempts ignore late location telemetry', () => {
  const { recordAttendanceLocationStage, attachAttendanceLocationTiming } = loadTelemetry();
  const events = [];
  const attempt = { cancelled: true, locationStages: {} };
  attachAttendanceLocationTiming(attempt, { mark: (stage) => events.push(stage) });
  recordAttendanceLocationStage(attempt, { stage: 'gps-end', at: 20 });
  assert.deepEqual(events, []);
});
