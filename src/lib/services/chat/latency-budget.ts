// An optional side operation must not hold the user-facing turn indefinitely.
export async function withinChatBudget<T>(
	work: (signal: AbortSignal) => Promise<T>,
	ms: number,
	parent: AbortSignal,
	fallback: T
): Promise<T> {
	parent.throwIfAborted();
	const controller = new AbortController();
	let resolveFallback!: (value: T) => void;
	const expiration = new Promise<T>(resolve => { resolveFallback = resolve; });
	const finish = (reason: unknown) => {
		resolveFallback(fallback);
		controller.abort(reason);
	};
	const onAbort = () => finish(parent.reason);
	parent.addEventListener('abort', onAbort, { once: true });
	const timer = setTimeout(() => finish(new Error('Chat side operation timed out')), ms);
	try {
		const value = await Promise.race([Promise.resolve().then(() => work(controller.signal)), expiration]);
		parent.throwIfAborted();
		return value;
	} finally {
		clearTimeout(timer);
		parent.removeEventListener('abort', onAbort);
	}
}
