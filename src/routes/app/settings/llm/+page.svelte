<script lang="ts">
	import { getLLMProvider } from '$lib/services/providers/registry';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { createLlmSettingsState, type LlmSettingsState } from '$lib/stores/ai-services-settings.svelte';
	import { createFetchSignature } from '$lib/stores/ai-services-settings-logic';
	import LlmSettings from '$lib/components/settings/LlmSettings.svelte';
	import ProviderConnectionSettings from '$lib/components/settings/ProviderConnectionSettings.svelte';
	import { getLastChatTiming } from '$lib/services/chat/latency-report';
	import '../settings-page.css';

	const state = createLlmSettingsState();
	const timing = getLastChatTiming();
	const seconds = (value: number | undefined) => value === undefined ? '—' : (value / 1000).toFixed(2) + ' s';
	const visionState = createLlmSettingsState('vision');

	// Fetch local LLM models automatically when the endpoint changes.
	function autoFetchLocalModels(s: LlmSettingsState) {
		$effect(() => {
			const providerId = s.activeProvider;
			const provider = providerId ? getLLMProvider(providerId) : null;
			if (!provider?.isLocal) {
				s.lastLocalLLMFetchKey = '';
				return;
			}

			const baseUrl = settingsStore.getProviderConfig(provider.id).baseUrl ?? provider.defaultBaseUrl ?? '';
			const fetchKey = createFetchSignature(provider.id, baseUrl);

			if (fetchKey !== s.lastLocalLLMFetchKey) {
				s.lastLocalLLMFetchKey = fetchKey;
				s.debouncedFetchLLMModels();
			}
		});
	}
	autoFetchLocalModels(state);
	autoFetchLocalModels(visionState);
</script>

<div class="page">
	<header class="page-header">
		<h2>LLM Model</h2>
		<p>Configure the chat model and provider settings.</p>
	</header>

	<LlmSettings {state} />
	<LlmSettings state={visionState} />
	<ProviderConnectionSettings />
	{#if timing}
		<details>
			<summary>Tempi dell’ultima risposta</summary>
			<p>Da Invia: richiesta {seconds(timing.requestMs)} · primo dato {seconds(timing.firstOutputMs)} · primo testo {seconds(timing.firstVisibleMs)} · totale {seconds(timing.totalMs)}.</p>
			<p>Misurati in questa sessione. Il primo dato può essere ragionamento o testo. Nessun contenuto viene salvato.</p>
		</details>
	{/if}
</div>
