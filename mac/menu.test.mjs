// Run: node --test mac/
import assert from 'node:assert/strict';
import test from 'node:test';
import { frameText, iconSvg, menuLines, readState } from './menu.mjs';

const now = 1_000_000;
const probe = (over = {}) => ({ serverUp: true, tunnelUp: true, indexing: false, installerRunning: false,
  transfer: null, status: null, progress: '', now, ...over });

test('a quiet Mac shows only the logo', () => {
  assert.deepEqual(readState(probe()).badges, []);
});

test('a transfer shows while it runs and for 3 seconds after', () => {
  assert.deepEqual(readState(probe({ transfer: { active: 1, at: now - 60_000 } })).badges, ['serving']);
  assert.deepEqual(readState(probe({ transfer: { active: 0, at: now - 2000 } })).badges, ['serving']);
  assert.deepEqual(readState(probe({ transfer: { active: 0, at: now - 4000 } })).badges, []);
});

test('a stopped server or tunnel is down, and an old transfer count does not hide that', () => {
  assert.deepEqual(readState(probe({ serverUp: false, transfer: { active: 2, at: now } })).badges, ['down']);
  assert.deepEqual(readState(probe({ tunnelUp: false })).badges, ['down']);
});

test('the three areas add up', () => {
  const state = readState(probe({ indexing: true, installerRunning: true, transfer: { active: 1, at: now },
    status: ['installing', 'Fri 07:00', '', ''] }));
  assert.deepEqual(state.badges, ['serving', 'index', 'install']);
});

test('a waiting or failed install has its own badge', () => {
  const waiting = probe({ installerRunning: true, status: ['waiting', 'Fri 07:00', 'PixdeX records GPS.', ''] });
  assert.deepEqual(readState(waiting).badges, ['wait']);
  assert.deepEqual(readState(probe({ status: ['failed', 'Fri 07:00', 'No iPhone', ''] })).badges, ['failed']);
});

test('an install that ended without a result is a failure', () => {
  assert.deepEqual(readState(probe({ status: ['installing', 'Fri 07:00', '', ''] })).badges, ['failed']);
});

test('the menu hides Install now while an install runs', () => {
  const busy = readState(probe({ installerRunning: true, status: ['installing', 'x', '', ''] }));
  assert.ok(!menuLines(busy).some((l) => l.startsWith('Install now')));
  assert.ok(menuLines(readState(probe())).some((l) => l.startsWith('Install now')));
});

test('a failure reason cannot add menu parameters', () => {
  const lines = menuLines(readState(probe({ status: ['failed', 'x', 'bad | bash=/bin/rm', ''] })));
  const line = lines.find((l) => l.includes('bash=/bin/rm'));
  assert.equal(line.split('|').length, 2);
  assert.equal(line.split('|')[1], ' size=11');
});

test('the icon has a solid plate that follows the theme', () => {
  const logo = '<svg><rect fill="#FFFFFF"/><circle fill="#00E5F5"/></svg>';
  const plate = (color) => `<rect width="512" height="512" rx="128" fill="${color}"/>`;
  const dark = iconSvg(logo, ['serving'], 'Dark', 0);
  assert.ok(dark.includes(plate('#1b2233')));
  assert.ok(dark.indexOf('fill="#1b2233"') < dark.indexOf('<g mask'), 'the plate is behind the logo');
  const light = iconSvg(logo, [], 'Light', 0);
  assert.ok(light.includes(plate('#f4f4f5')));
  assert.ok(light.includes('fill="#27272a"'), 'dark logo strokes on the light plate');
});

// SwiftBar keeps the old menu when it restarts the plugin. Only a separator clears it.
test('each frame starts with the separator, also the first one of a new process', () => {
  assert.equal(frameText('QUJD', ['a', '---', 'b'], 7), '~~~\n| image=QUJD width=20 height=20 run=7\n---\na\n---\nb\n');
});

// A manual refresh dims the item until its content changes, so a new process must not repeat the old content.
test('the same state prints different text in a new process', () => {
  assert.notEqual(frameText('QUJD', [], 7), frameText('QUJD', [], 8));
});
