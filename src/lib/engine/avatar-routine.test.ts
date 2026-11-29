import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceRoutine, routineUrl, ROUTINES } from './avatar-routine.ts';
test('chat or any interruption blocks routine immediately, even when due', () => {
	assert.equal(advanceRoutine(null, 0, false), null);
	const rest = advanceRoutine(null, 0, true);
	assert.equal(routineUrl(rest), null);
	const active = advanceRoutine(rest, 20000, true, () => 0);
	assert.ok(routineUrl(active));
	assert.equal(advanceRoutine(active, 20001, false), null);
	assert.equal(routineUrl(null), null);
});
test('free time begins with rest, alternates activities, and avoids consecutive repeats', () => {
	const start = advanceRoutine(null, 100, true)!;
	assert.equal(advanceRoutine(start, 20099, true), start);
	const a = advanceRoutine(start, 20100, true, () => 0)!;
	assert.equal(a.phase, 'activity');
	assert.equal(a.until, 20100 + ROUTINES[a.index].durationMs);
	const rest = advanceRoutine(a, a.until, true, () => 0)!;
	assert.equal(rest.phase, 'rest');
	const b = advanceRoutine(rest, rest.until, true, () => 0)!;
	assert.notEqual(b.index, a.index);
	assert.equal(advanceRoutine(null, 500000, true)?.until, 520000);
});
