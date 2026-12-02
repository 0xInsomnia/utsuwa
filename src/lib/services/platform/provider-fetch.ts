// fetch for calls straight to a provider. In the Tauri apps it goes through the
// HTTP plugin, which runs in Rust, so a provider's CORS policy can't block it.
// The web build keeps the browser's own fetch.
//
// On Android the plugin hands a streamed body to JavaScript one network chunk
// per IPC round trip (fetch_read_body), and every round trip waits for the
// WebView's busy main thread, so a streamed reply crawls in token by token.
// Providers that accept cross-origin requests are called with the WebView's
// own fetch instead, which streams natively; anything it can't reach falls
// back to the plugin.
import { isTauri } from '@tauri-apps/api/core';
import { STORAGE_INVENTORY } from '../../db/storage-inventory.ts';

/** auto: WebView for known CORS-friendly providers on Android; webview: try it for every host; native: always the plugin. */
export type ProviderConnection = 'auto' | 'webview' | 'native';
const PROVIDER_CONNECTION_KEY = STORAGE_INVENTORY.localStorage.providerConnection;

// These HTTPS hosts support browser requests. Keep the existing native
// fallback for network/CORS failures, or when Nativo is explicitly selected.
const CORS_FRIENDLY_HOSTS = new Set(['api.venice.ai', 'openrouter.ai']);
// Hosts the WebView could not reach this session: straight to the plugin.
const webviewFailed = new Set<string>();

let connection: ProviderConnection | undefined;

export function getProviderConnection(): ProviderConnection {
	if (connection) return connection;
	let value: string | null | undefined;
	try { value = globalThis.localStorage?.getItem(PROVIDER_CONNECTION_KEY); } catch { /* storage unavailable */ }
	connection = value === 'webview' || value === 'native' ? value : 'auto';
	return connection;
}

export function setProviderConnection(value: ProviderConnection) {
	connection = value;
	webviewFailed.clear();
	try { globalThis.localStorage?.setItem(PROVIDER_CONNECTION_KEY, value); } catch { /* private mode */ }
}

function isAndroid(): boolean {
	return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

/** Whether a native-app request should use the WebView's fetch. */
export function useWebViewFetch(url: string, connection: ProviderConnection, android: boolean): boolean {
	let host: string;
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== 'https:') return false;
		host = parsed.hostname;
	} catch {
		return false;
	}
	if (connection === 'native' || webviewFailed.has(host)) return false;
	return connection === 'webview' || (android && CORS_FRIENDLY_HOSTS.has(host));
}

export const providerFetch: typeof fetch = async (input, init) => {
	if (!isTauri()) return fetch(input, init);
	const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
	if (useWebViewFetch(url, getProviderConnection(), isAndroid())) {
		try {
			return await fetch(input, init);
		} catch (err) {
			if (init?.signal?.aborted) throw err;
			// Blocked by CORS or unreachable from the WebView: the native client
			// can still get through, now and for the rest of the session.
			webviewFailed.add(new URL(url).hostname);
			console.debug('[provider-fetch] WebView request failed, using the native client:', err);
		}
	}
	const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
	return withAbortErrors(tauriFetch)(input, withoutOrigin(init));
};

// The plugin stamps the webview origin on every request (http://tauri.localhost
// on Windows), and Ollama's default allowlist rejects it. An empty Origin makes
// the plugin drop the header (needs its unsafe-headers feature), so the app
// talks to providers like any other native client.
export function withoutOrigin(init: RequestInit | undefined): RequestInit {
	const headers = new Headers(init?.headers);
	headers.set('Origin', '');
	return { ...init, headers };
}

/** The origin a provider sees, for CORS hints. Desktop requests carry none. */
export function browserOrigin(): string | undefined {
	return typeof window !== 'undefined' && !isTauri() ? window.location.origin : undefined;
}

// The plugin rejects aborts with a plain "Request cancelled" (a bare string once
// the body is streaming). Callers check for AbortError the way the browser's
// fetch reports it, so hand back the signal's reason instead.
export function withAbortErrors(fetchImpl: typeof fetch): typeof fetch {
	return async (input, init) => {
		const signal = init?.signal;
		const reason = (err: unknown) => (signal?.aborted ? signal.reason : err);

		let res: Response;
		try {
			res = await fetchImpl(input, init);
		} catch (err) {
			throw reason(err);
		}
		if (!signal || !res.body) return res;

		const reader = res.body.getReader();
		const body = new ReadableStream<Uint8Array>({
			async pull(controller) {
				try {
					const { done, value } = await reader.read();
					if (done) controller.close();
					else controller.enqueue(value);
				} catch (err) {
					controller.error(reason(err));
				}
			},
			cancel: (why) => reader.cancel(why)
		});
		return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
	};
}
