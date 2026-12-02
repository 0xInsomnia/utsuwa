import test from 'node:test';
import assert from 'node:assert/strict';
import { withinChatBudget } from './latency-budget.ts';
import { getLastChatTiming, startChatTiming } from './latency-report.ts';

test('a stuck optional operation returns its fallback and aborts its signal', async () => {
	let child: AbortSignal | undefined;
	const value = await withinChatBudget(signal => {
		child = signal;
		return new Promise<string>(() => {});
	}, 15, new AbortController().signal, 'fallback');
	assert.equal(value, 'fallback');
	assert.equal(child?.aborted, true);
});

test('Stop cancels the optional operation rather than continuing the turn', async () => {
	const parent = new AbortController();
	const result = withinChatBudget(signal => new Promise<string>((_, reject) => {
		signal.addEventListener('abort', () => reject(signal.reason));
	}), 1000, parent.signal, 'fallback');
	await Promise.resolve();
	parent.abort(new Error('Stopped'));
	await assert.rejects(result, /Stopped/);
});

test('fast optional work keeps its result and is not later aborted by the timer', async () => {
	let child: AbortSignal | undefined;
	assert.equal(await withinChatBudget(async signal => { child = signal; return 42; }, 5, new AbortController().signal, 0), 42);
	await new Promise(resolve => setTimeout(resolve, 12));
	assert.equal(child?.aborted, false);
});

test('diagnostics only retain elapsed times and do not replace the first milestones', () => {
	let now = 100;
	const t = startChatTiming(() => now);
	now = 110; t.request();
	now = 820; t.output();
	now = 900; t.visible();
	now = 1120; t.output(); t.visible(); t.finish();
	assert.deepEqual(getLastChatTiming(), { requestMs: 10, firstOutputMs: 720, firstVisibleMs: 800, totalMs: 1020 });
});
