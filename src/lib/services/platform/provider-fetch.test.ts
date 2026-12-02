import test from 'node:test';
import assert from 'node:assert/strict';
import { providerFetch, withAbortErrors, withoutOrigin } from './provider-fetch.ts';

// Mimics @tauri-apps/plugin-http: aborts reject with a plain Error and error
// the body stream with a bare string instead of an AbortError.
function pluginLikeFetch(chunks: string[]): typeof fetch {
	return (async (_input: RequestInfo | URL, init?: RequestInit) => {
		const signal = init?.signal;
		if (signal?.aborted) throw new Error('Request cancelled');
		const encoder = new TextEncoder();
		let i = 0;
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				signal?.addEventListener('abort', () => controller.error('Request cancelled'));
			},
			async pull(controller) {
				await new Promise((r) => setTimeout(r, 5));
				if (i < chunks.length) controller.enqueue(encoder.encode(chunks[i++]));
				else controller.close();
			}
		});
		return new Response(body, { status: 201, headers: { 'content-type': 'text/event-stream' } });
	}) as typeof fetch;
}

test('off desktop it uses whatever globalThis.fetch is at call time', async () => {
	const original = globalThis.fetch;
	let seen: string | undefined;
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		seen = String(input);
		return new Response('ok');
	}) as typeof fetch;
	try {
		const res = await providerFetch('https://api.example.com/v1/models');
		assert.equal(await res.text(), 'ok');
		assert.equal(seen, 'https://api.example.com/v1/models');
	} finally {
		globalThis.fetch = original;
	}
});

test('streams the body through untouched when nothing aborts', async () => {
	const f = withAbortErrors(pluginLikeFetch(['a', 'b', 'c']));
	const res = await f('https://x', { signal: new AbortController().signal });
	assert.equal(res.status, 201);
	assert.equal(res.headers.get('content-type'), 'text/event-stream');
	assert.equal(await res.text(), 'abc');
});

test('an abort before the response rejects with the signal reason', async () => {
	const controller = new AbortController();
	controller.abort();
	const f = withAbortErrors(pluginLikeFetch([]));
	await assert.rejects(f('https://x', { signal: controller.signal }), { name: 'AbortError' });
});

test('an abort mid-body rejects reads with the signal reason', async () => {
	const controller = new AbortController();
	const f = withAbortErrors(pluginLikeFetch(['a', 'b', 'c', 'd']));
	const res = await f('https://x', { signal: controller.signal });
	const reader = res.body!.getReader();
	await reader.read();
	controller.abort(new Error('Stopped'));
	await assert.rejects(reader.read(), { message: 'Stopped' });
});

test('other failures pass through unchanged', async () => {
	const f = withAbortErrors((async () => {
		throw new Error('error sending request');
	}) as typeof fetch);
	await assert.rejects(f('https://x', { signal: new AbortController().signal }), {
		message: 'error sending request'
	});
});

test('withoutOrigin asks the plugin to drop Origin and keeps every other header', () => {
	for (const headers of [{ Authorization: 'Bearer k', 'Content-Type': 'application/json' }, new Headers({ Authorization: 'Bearer k', 'Content-Type': 'application/json' })]) {
		const init = withoutOrigin({ method: 'POST', body: '{}', headers });
		const out = new Headers(init.headers);
		assert.equal(out.get('origin'), '');
		assert.equal(out.get('authorization'), 'Bearer k');
		assert.equal(out.get('content-type'), 'application/json');
		assert.equal(init.method, 'POST');
		assert.equal(init.body, '{}');
	}
	assert.equal(new Headers(withoutOrigin(undefined).headers).get('origin'), '');
});

test('Android calls CORS-friendly providers with the WebView fetch, other hosts with the plugin', async () => {
	const { useWebViewFetch } = await import('./provider-fetch.ts');
	const venice = 'https://api.venice.ai/api/v1/chat/completions';
	assert.equal(useWebViewFetch(venice, 'auto', true), true);
	assert.equal(useWebViewFetch(venice, 'auto', false), false, 'desktop keeps the plugin');
	assert.equal(useWebViewFetch('https://openrouter.ai/api/v1/chat/completions', 'auto', true), true);
	assert.equal(useWebViewFetch('https://other.example/v1/chat/completions', 'auto', true), false);
	assert.equal(useWebViewFetch('http://192.168.1.5:11434/api/chat', 'webview', true), false, 'never for plain http');
	assert.equal(useWebViewFetch('https://openrouter.ai/api/v1/chat/completions', 'webview', false), true);
	assert.equal(useWebViewFetch(venice, 'native', true), false);
	assert.equal(useWebViewFetch('not a url', 'webview', true), false);
});

test('a WebView failure falls back to the native client and is remembered', async () => {
	const { providerFetch: pf, useWebViewFetch, setProviderConnection } = await import('./provider-fetch.ts');
	const g = globalThis as unknown as { isTauri?: boolean; fetch: typeof fetch };
	const original = g.fetch;
	const calls: string[] = [];
	g.isTauri = true;
	setProviderConnection('webview');
	g.fetch = (async (input: RequestInfo | URL) => {
		calls.push(String(input));
		throw new TypeError('Failed to fetch');
	}) as typeof fetch;
	try {
		// The plugin is unavailable outside Tauri, so the fallback itself rejects;
		// what matters is that it was attempted and the host is now skipped.
		await assert.rejects(pf('https://blocked.example/v1/models'));
		assert.deepEqual(calls, ['https://blocked.example/v1/models']);
		assert.equal(useWebViewFetch('https://blocked.example/v1/models', 'webview', true), false);
		assert.equal(useWebViewFetch('https://other.example/v1/models', 'webview', true), true);
	} finally {
		g.fetch = original;
		delete g.isTauri;
		setProviderConnection('auto');
	}
});

test('a successful WebView request is returned as is, Origin untouched', async () => {
	const { providerFetch: pf, setProviderConnection } = await import('./provider-fetch.ts');
	const g = globalThis as unknown as { isTauri?: boolean; fetch: typeof fetch };
	const original = g.fetch;
	let seen: RequestInit | undefined;
	g.isTauri = true;
	setProviderConnection('webview');
	g.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => { seen = init; return new Response('streamed'); }) as typeof fetch;
	try {
		const res = await pf('https://api.venice.ai/api/v1/models', { headers: { Authorization: 'Bearer k' } });
		assert.equal(await res.text(), 'streamed');
		assert.equal(new Headers(seen?.headers).get('origin'), null);
		assert.equal(new Headers(seen?.headers).get('authorization'), 'Bearer k');
	} finally {
		g.fetch = original;
		delete g.isTauri;
		setProviderConnection('auto');
	}
});
