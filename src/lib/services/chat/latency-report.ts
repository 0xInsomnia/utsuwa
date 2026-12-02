export type ChatTiming = {
	requestMs?: number;
	firstOutputMs?: number;
	firstVisibleMs?: number;
	totalMs: number;
};

let lastTiming: ChatTiming | null = null;

/** In-memory and timings only: never store text, endpoints, or identifiers. */
export function getLastChatTiming(): ChatTiming | null {
	return lastTiming;
}

export function startChatTiming(now = () => performance.now()) {
	const start = now();
	let requestMs: number | undefined;
	let firstOutputMs: number | undefined;
	let firstVisibleMs: number | undefined;
	const elapsed = () => Math.max(0, Math.round(now() - start));
	return {
		request() { requestMs ??= elapsed(); },
		output() { firstOutputMs ??= elapsed(); },
		visible() { firstVisibleMs ??= elapsed(); },
		finish() { lastTiming = { requestMs, firstOutputMs, firstVisibleMs, totalMs: elapsed() }; }
	};
}
