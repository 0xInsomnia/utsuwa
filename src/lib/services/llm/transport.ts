// One place that decides how a request reaches the model: straight to the
// provider (desktop, and local servers the hosted site can't proxy to) or through
// the /api/chat server route (cloud providers on web, which mostly lack CORS).
import type { LLMProvider } from '$lib/types';
import { isTauri } from '$lib/services/platform';
import { browserOrigin, providerFetch } from '../platform/provider-fetch.ts';
import {
	ensureCustomOpenAIPath,
	getChatBaseUrl,
	getLocalProviderConnectionHint,
	isLocalLLMProvider
} from '$lib/services/providers/local-endpoints';
import { DEFAULT_CHAT_BASE_URLS } from '$lib/services/providers/provider-defaults';
import {
	htmlEndpointError,
	looksLikeHtml,
	providerBodyMessage,
	sanitizeProviderError
} from '$lib/services/providers/provider-errors';
import { type MessageContent, toOpenAIContent, toAnthropicContent } from '$lib/services/chat/content';
import { emitToolCalls, type ToolCallBuffer } from '$lib/services/chat/tool-call-buffers';
import { ProviderError, isTransientStatus, parseRetryAfter, streamPayloadError, withRetry } from './retry';

/** The model a request goes to. */
export interface LLMTarget {
	provider: LLMProvider;
	model: string;
	apiKey?: string;
	baseURL?: string;
	isLocal?: boolean;
	/** A user-configured OpenAI-compatible endpoint. */
	custom?: boolean;
}

interface ChatToolCall {
	id: string;
	type: 'function';
	function: { name: string; arguments: string };
}

export interface ChatMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: MessageContent;
	/** Assistant messages in the MCP tool loop carry their tool calls. */
	tool_calls?: ChatToolCall[];
	/** Tool-role result messages reference the call they answer. */
	tool_call_id?: string;
	/** Thinking from a tool round, sent back so the next round can continue it. */
	reasoning_content?: string;
}

export interface ChatRequest extends LLMTarget {
	messages: ChatMessage[];
	systemPrompt: string;
	temperature?: number;
	maxTokens?: number;
	topP?: number;
	presencePenalty?: number;
	frequencyPenalty?: number;
	/** Native tool definitions for providers that support function calling. */
	tools?: Record<string, unknown>[];
	/** Short technical calls (wardrobe planner, part identification): ask providers
	 *  that support it to skip reasoning, so the answer is not lost to thinking. */
	disableThinking?: boolean;
	signal?: AbortSignal;
	/** Called before each automatic retry of a temporary failure. */
	onRetry?: (attempt: number, delayMs: number) => void;
	/** Gets the reasoning so far whenever a thinking model streams more of it.
	 *  Never called for providers that send no reasoning field. */
	onReasoning?: (fullReasoning: string) => void;
	/** Read-only preview; never executes a tool. Returns true if shown. */
	onSpeechPreview?: (index: number, args: Record<string, unknown>) => boolean;
}

export interface JsonRequest extends LLMTarget {
	system: string;
	user: string;
	maxTokens: number;
	signal?: AbortSignal;
	/** Give up after this long (default 20 s): a JSON side call must never hang a turn. */
	timeoutMs?: number;
}

const JSON_TIMEOUT_MS = 20_000;

type OnToolCall = (name: string, args: Record<string, unknown>, id?: string) => void;

// OpenAI-shaped message for the wire, shared by both transports.
function toWireMessage(m: ChatMessage) {
	return {
		role: m.role,
		content: toOpenAIContent(m.content),
		...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}),
		...(m.tool_call_id && { tool_call_id: m.tool_call_id }),
		...(m.reasoning_content !== undefined && { reasoning_content: m.reasoning_content })
	};
}

// Accumulates streamed reasoning. It stays undefined until the field shows up,
// because DeepSeek wants an empty string back while others want no field at all.
function reasoningCollector(onReasoning?: (fullReasoning: string) => void) {
	let reasoning: string | undefined;
	return (chunk: string) => {
		reasoning = (reasoning ?? '') + chunk;
		onReasoning?.(reasoning);
	};
}

export type Transport = 'direct' | 'server';

export function chooseTransport(meta: { isLocal?: boolean } | undefined, tauri: boolean): Transport {
	return tauri || meta?.isLocal ? 'direct' : 'server';
}

/** URL and headers for a direct provider call. Throws when the call can't be made. */
export function providerEndpoint(provider: LLMProvider, apiKey?: string, baseURL?: string) {
	const isLocal = isLocalLLMProvider(provider);
	apiKey = apiKey?.trim().replace(/^Bearer\s+/i, '').trim();
	baseURL = baseURL?.trim();
	// Custom OpenAI-compatible endpoints may or may not need a key, so don't force one.
	if (!apiKey && !isLocal && provider !== 'openai-compatible') {
		throw new Error('API key required');
	}

	// Custom endpoints get the same /v1 normalization as model discovery, so a
	// base URL that populates the dropdown can't then 404 on chat.
	const base = isLocal
		? getChatBaseUrl(provider, baseURL)
		: provider === 'openai-compatible' && baseURL
			? ensureCustomOpenAIPath(baseURL)
			: baseURL || DEFAULT_CHAT_BASE_URLS[provider];
	if (!base) {
		throw new Error(`Unknown provider: ${provider}`);
	}

	if (isVeniceApi(base) && !apiKey) {
		throw new Error('Venice: chiave API mancante. Inseriscila nelle impostazioni del provider OpenAI-Compatible.');
	}
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (provider === 'anthropic') {
		headers['x-api-key'] = apiKey || '';
		headers['anthropic-version'] = '2023-06-01';
		headers['anthropic-dangerous-direct-browser-access'] = 'true';
	} else if (apiKey) {
		headers['Authorization'] = `Bearer ${apiKey}`;
	}

	const path = provider === 'anthropic' ? 'messages' : 'chat/completions';
	return { base, url: `${base.replace(/\/+$/, '')}/${path}`, headers, isLocal };
}

/**
 * Stream a chat reply. onText gets the whole reply so far on every chunk; the
 * promise resolves with the full text and rejects with a user-facing message.
 * Temporary failures are retried, but only before any output has arrived.
 */
export async function streamChat(
	request: ChatRequest,
	onText: (fullText: string) => void,
	onToolCall?: OnToolCall
): Promise<string> {
	let started = false;
	const text = (fullText: string) => {
		started = true;
		onText(fullText);
	};
	const toolCall: OnToolCall | undefined = onToolCall && ((...args) => {
		started = true;
		onToolCall(...args);
	});
	const onSpeechPreview = request.onSpeechPreview;
	const wire = onSpeechPreview ? { ...request, onSpeechPreview: (index: number, args: Record<string, unknown>) => {
		const shown = onSpeechPreview(index, args);
		if (shown) started = true;
		return shown;
	} } : request;
	return await withRetry(() => streamOnce(wire, text, toolCall), {
		signal: request.signal,
		canRetry: () => !started,
		onRetry: request.onRetry
	});
}

async function streamOnce(
	request: ChatRequest,
	onText: (fullText: string) => void,
	onToolCall?: OnToolCall
): Promise<string> {
	if (chooseTransport(request, isTauri()) === 'direct') {
		return await streamDirect(request, onText, onToolCall);
	}
	const { messages, provider, model, apiKey, baseURL, custom, systemPrompt, tools, signal } = request;
	return await streamServer(
		{
			messages: messages.map(toWireMessage),
			provider,
			model,
			apiKey: apiKey || (custom ? undefined : 'not-needed'),
			baseURL,
			systemPrompt,
			tools,
			temperature: request.temperature,
			topP: request.topP,
			maxTokens: request.maxTokens,
			presencePenalty: request.presencePenalty,
			frequencyPenalty: request.frequencyPenalty
		},
		onText,
		onToolCall,
		reasoningCollector(request.onReasoning),
		signal
	);
}

/**
 * One-shot JSON call. Returns the raw text the model produced, or null on any
 * failure. Direct calls use response_format json_object for OpenAI-compatible
 * providers (incl. Ollama and LM Studio); the server route streams, so its reply
 * is read to the end.
 */
export async function completeJson(request: JsonRequest): Promise<string | null> {
	const { system, user, maxTokens, signal: callerSignal, timeoutMs = JSON_TIMEOUT_MS, ...llm } = request;
	// Bounded: the caller's signal or the timeout, whichever comes first.
	const controller = new AbortController();
	const abort = () => controller.abort(callerSignal?.reason);
	if (callerSignal?.aborted) return null;
	callerSignal?.addEventListener('abort', abort, { once: true });
	const timer = setTimeout(() => controller.abort(new Error('JSON request timed out')), timeoutMs);
	const signal = controller.signal;
	try {
		if (chooseTransport(request, isTauri()) === 'direct') return await requestJsonDirect({ ...request, signal });
		// These side calls are short structured answers: skip reasoning where the
		// provider allows it, so they neither time out nor lose the JSON to thinking.
		return await streamChat(
			{ ...llm, messages: [{ role: 'user', content: user }], systemPrompt: system, maxTokens, signal, disableThinking: true },
			() => {}
		);
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		callerSignal?.removeEventListener('abort', abort);
	}
}

// Never send the saved key to a diagnostic endpoint on another host.
function isVeniceApi(base: string): boolean {
	try {
		const url = new URL(base);
		return url.origin === 'https://api.venice.ai' && url.pathname.replace(/\/+$/, '') === '/api/v1';
	} catch { return false; }
}

async function diagnoseVeniceAuth(base: string, headers: Record<string, string>, signal?: AbortSignal): Promise<string> {
	if (!headers.Authorization) return 'Venice: chiave API mancante.';
	const controller = new AbortController();
	const abort = () => controller.abort(signal?.reason);
	if (signal?.aborted) return 'Venice: richiesta annullata.';
	signal?.addEventListener('abort', abort, { once: true });
	const timer = setTimeout(() => controller.abort(), 8000);
	try {
		const response = await providerFetch(base.replace(/\/+$/, '') + '/api_keys/rate_limits', {
			method: 'GET', headers: { Authorization: headers.Authorization }, signal: controller.signal
		});
		if (response.status === 401) return 'Venice: autenticazione rifiutata anche dal test della chiave (HTTP 401). Controlla chiave e permessi.';
		if (!response.ok) return 'Venice: chat rifiutata (HTTP 401/403); test chiave HTTP ' + response.status + '.';
		const json = await response.json().catch(() => null);
		if (json?.data?.accessPermitted === false) return 'Venice: chiave riconosciuta, ma accesso API non consentito. Controlla account e crediti.';
		if (json?.data?.accessPermitted === true) return 'Venice: chiave riconosciuta e accesso API consentito; chat rifiutata. Verifica modello e autorizzazioni.';
		return 'Venice: test chiave HTTP 200, ma risposta chat non autorizzata. Verifica modello e configurazione.';
	} catch {
		return 'Venice: chat non autorizzata; test della chiave non riuscito.';
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', abort);
	}
}

async function streamDirect(
	options: ChatRequest,
	onText: (fullText: string) => void,
	onToolCall?: OnToolCall
): Promise<string> {
	const { messages, provider, model, apiKey, baseURL, systemPrompt } = options;
	const { base: providerBaseURL, url, headers, isLocal } = providerEndpoint(provider, apiKey, baseURL);

	const messagesWithSystem: ChatMessage[] = [
		{ role: 'system', content: systemPrompt },
		...messages
	];

	// Anthropic uses a different request format, and each provider wants images
	// wrapped its own way (image_url data URLs vs base64 source blocks).
	const body =
		provider === 'anthropic'
			? JSON.stringify({
					model,
					max_tokens: 4096,
					system: systemPrompt,
					messages: messages
						.filter((m) => m.role !== 'system')
						.map((m) => ({ role: m.role, content: toAnthropicContent(m.content) })),
					stream: true
				})
			: JSON.stringify({
					model,
					messages: messagesWithSystem.map(toWireMessage),
					...(isVeniceApi(providerBaseURL) && { venice_parameters: { include_venice_system_prompt: false, ...(options.disableThinking && { disable_thinking: true }) } }),
					stream: true,
					...(options.temperature !== undefined && { temperature: options.temperature }),
					...(options.maxTokens !== undefined && { max_tokens: options.maxTokens }),
					...(options.topP !== undefined && { top_p: options.topP }),
					...(options.presencePenalty !== undefined && { presence_penalty: options.presencePenalty }),
					...(options.frequencyPenalty !== undefined && { frequency_penalty: options.frequencyPenalty }),
					...(options.tools !== undefined && options.tools.length > 0 && { tools: options.tools })
				});

	let response: Response;
	try {
		response = await providerFetch(url, { method: 'POST', headers, body, signal: options.signal });
	} catch (err) {
		if (options.signal?.aborted) throw err;
		const rawMessage = err instanceof Error ? err.message : 'Failed to connect to provider';
		// A local server that isn't running won't be up in 2s; say how to fix it
		if (isLocal) throw new Error(getLocalProviderConnectionHint(provider, providerBaseURL, browserOrigin()));
		throw new ProviderError(rawMessage, true);
	}

	if (!response.ok) {
		const bodyText = await response.text().catch(() => '');
		const msg = sanitizeProviderError(
			looksLikeHtml(bodyText) ? bodyText : providerBodyMessage(response.status, bodyText),
			providerBaseURL
		);
		if (isVeniceApi(providerBaseURL) && (response.status === 401 || response.status === 403)) {
			const diagnosis = await diagnoseVeniceAuth(providerBaseURL, headers, options.signal);
			throw new ProviderError(diagnosis, false);
		}
		throw new ProviderError(
			isLocal && response.status === 404 ? `${msg}. Pull or select an installed model.` : `HTTP ${response.status} — ${msg}`,
			isTransientStatus(response.status),
			parseRetryAfter(response.headers.get('retry-after'))
		);
	}

	// A 200 with an HTML content-type means the URL points at a website, not an API
	const contentType = response.headers.get('content-type') || '';
	if (contentType.includes('text/html')) {
		throw new Error(htmlEndpointError(providerBaseURL));
	}

	const reader = response.body?.getReader();
	if (!reader) {
		throw new Error('No response body');
	}

	const decoder = new TextDecoder();
	let buffer = '';
	let fullText = '';
	const onChunk = (text: string) => {
		fullText += text;
		onText(fullText);
	};

	// Collect tool-call deltas across chunks (OpenAI-compatible only).
	// Each delta contains one index/fragment; we aggregate by index and
	// fire the callback when the function name + arguments are complete.
	const toolCallBuffers: Map<number, ToolCallBuffer> = new Map();
	const onReasoning = reasoningCollector(options.onReasoning);

	let terminal = false;
	try {
		while (!terminal) {
			const { done, value } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			const lines = buffer.split('\n');
			buffer = lines.pop() || '';

			for (const line of lines) {
				if (/^data:\s*\[DONE\]$/.test(line.trim())) {
					terminal = true;
					break;
				}
				processStreamLine(line, onChunk, onReasoning, onToolCall, toolCallBuffers, options.onSpeechPreview);
			}
		}

		if (!terminal) {
			// A provider may end its last SSE line without a trailing newline.
			buffer += decoder.decode();
			processStreamLine(buffer, onChunk, onReasoning, onToolCall, toolCallBuffers, options.onSpeechPreview);
		}
	} finally {
		// Once [DONE] arrives, do not wait for a proxy to close the connection.
		if (terminal) void reader.cancel().catch(() => {});
		reader.releaseLock();
	}

	// Fire onToolCall for each collected tool call after the stream ends
	emitToolCalls(toolCallBuffers, onToolCall);
	return fullText;
}

function processStreamLine(
	line: string,
	onChunk: (text: string) => void,
	onReasoning: (text: string) => void,
	onToolCall?: OnToolCall,
	toolCallBuffers?: Map<number, ToolCallBuffer>,
	onSpeechPreview?: ChatRequest['onSpeechPreview']
): void {
	const trimmed = line.trim();
	if (!trimmed.startsWith('data:')) return;
	const payload = trimmed.slice(5).trimStart();
	if (!payload || payload === '[DONE]') return;

	try {
		const json = JSON.parse(payload);
		const failure = streamPayloadError(json);
		if (failure) throw failure;

		// OpenAI-compatible format
		if (json.choices?.[0]?.delta?.content) {
			onChunk(json.choices[0].delta.content);
		}
		// DeepSeek streams reasoning_content, Ollama and OpenRouter reasoning.
		// The empty opening delta still counts.
		const reasoning = json.choices?.[0]?.delta?.reasoning_content ?? json.choices?.[0]?.delta?.reasoning;
		if (typeof reasoning === 'string') {
			onReasoning(reasoning);
		}
		// OpenAI-compatible tool calls
		if (json.choices?.[0]?.delta?.tool_calls && onToolCall && toolCallBuffers) {
			for (const tc of json.choices[0].delta.tool_calls) {
				const index = tc.index ?? 0;
				if (!toolCallBuffers.has(index)) {
					toolCallBuffers.set(index, { id: '', name: '', args: '' });
				}
				const buf = toolCallBuffers.get(index)!;
				// The id arrives with the first delta of a call.
				if (tc.id && !buf.id) buf.id = tc.id;
				if (tc.function?.name) buf.name += tc.function.name;
				if (tc.function?.arguments) buf.args += tc.function.arguments;
				if (onSpeechPreview && buf.name === 'speak_segment' && buf.args.trimEnd().endsWith('}')) {
					try {
						const args: unknown = JSON.parse(buf.args);
						if (args && typeof args === 'object' && !Array.isArray(args)) {
							onSpeechPreview(index, args as Record<string, unknown>);
						}
					} catch { /* Partial arguments are not ready. */ }
				}
				// Fire when the stop reason signals completion (stream end)
			}
		}
		// Anthropic format
		else if (json.type === 'content_block_delta' && json.delta?.text) {
			onChunk(json.delta.text);
		}
	} catch (err) {
		if (err instanceof ProviderError) throw err;
		// Skip malformed JSON lines
	}
}

// Non-streaming, forced-JSON call straight to the provider.
async function requestJsonDirect(request: JsonRequest): Promise<string | null> {
	const { provider, model, apiKey, baseURL, system, user, maxTokens, signal } = request;
	const { base, url, headers } = providerEndpoint(provider, apiKey, baseURL);
	const body =
		provider === 'anthropic'
			? JSON.stringify({
					model,
					max_tokens: maxTokens,
					system,
					messages: [{ role: 'user', content: user }]
				})
			: JSON.stringify({
					model,
					messages: [
						{ role: 'system', content: system },
						{ role: 'user', content: user }
					],
					response_format: { type: 'json_object' },
					...(isVeniceApi(base) && { venice_parameters: { include_venice_system_prompt: false, disable_thinking: true } }),
					stream: false,
					max_tokens: maxTokens
				});

	const response = await providerFetch(url, { method: 'POST', headers, body, signal });
	if (!response.ok) return null;
	const json = await response.json();
	if (provider === 'anthropic') {
		return json?.content?.[0]?.text ?? null;
	}
	return json?.choices?.[0]?.message?.content ?? null;
}

// Buffer partial lines from the server's text, tool-call and error events.
// Always release the reader lock, including when an error event arrives.
async function streamServer(
	body: unknown,
	onText: (fullText: string) => void,
	onToolCall?: OnToolCall,
	onReasoning?: (text: string) => void,
	signal?: AbortSignal
): Promise<string> {
	let response: Response;
	try {
		response = await fetch('/api/chat', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal
		});
	} catch (err) {
		if (signal?.aborted) throw err;
		throw new ProviderError(err instanceof Error ? err.message : 'Failed to reach the server', true);
	}

	// The route flags temporary provider failures itself, so its other JSON
	// errors are final. Only a bare gateway page falls back to the status.
	if (!response.ok) {
		const errBody = await response.json().catch(() => null);
		throw new ProviderError(
			errBody?.error || 'Failed to get response',
			errBody ? errBody.transient === true : isTransientStatus(response.status),
			errBody ? errBody.retryAfterMs : parseRetryAfter(response.headers.get('retry-after'))
		);
	}

	const reader = response.body?.getReader();
	if (!reader) throw new Error('No response body');

	const decoder = new TextDecoder();
	let fullContent = '';
	const processLine = (line: string) => {
		if (line.startsWith('0:')) {
			fullContent += JSON.parse(line.slice(2));
			onText(fullContent);
		} else if (line.startsWith('t:')) {
			const { id, name, args } = JSON.parse(line.slice(2)) as {
				id?: string;
				name: string;
				args: Record<string, unknown>;
			};
			onToolCall?.(name, args, id);
		} else if (line.startsWith('r:')) {
			onReasoning?.(JSON.parse(line.slice(2)));
		} else if (line.startsWith('e:')) {
			const { error, transient, retryAfterMs } = JSON.parse(line.slice(2));
			throw new ProviderError(error, transient === true, retryAfterMs);
		}
	};

	try {
		let buffer = '';
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			const lines = buffer.split('\n');
			buffer = lines.pop() || '';
			for (const line of lines) processLine(line);
		}
		buffer += decoder.decode();
		if (buffer) processLine(buffer);
	} finally {
		reader.releaseLock();
	}

	return fullContent;
}
