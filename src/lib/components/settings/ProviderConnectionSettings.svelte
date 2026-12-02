<script lang="ts">
	// Android only: how requests reach the provider (see provider-fetch.ts).
	import { onMount } from 'svelte';
	import SettingsSection from './SettingsSection.svelte';
	import SegmentedControl from '$lib/components/ui/SegmentedControl.svelte';
	import { isNativeMobile } from '$lib/services/platform/platform';
	import { getProviderConnection, setProviderConnection, type ProviderConnection } from '$lib/services/platform/provider-fetch';

	let native = $state(false);
	let connection = $state<ProviderConnection>('auto');
	onMount(() => {
		native = isNativeMobile();
		connection = getProviderConnection();
	});

	const options: { value: ProviderConnection; label: string }[] = [
		{ value: 'auto', label: 'Automatico' },
		{ value: 'webview', label: 'Diretto' },
		{ value: 'native', label: 'Nativo' }
	];
	const notes: Record<ProviderConnection, string> = {
		auto: 'Diretto per i provider che lo permettono (Venice e OpenRouter), nativo per gli altri. Consigliato.',
		webview: 'Prova il collegamento diretto con tutti i provider; chi lo rifiuta passa al nativo.',
		native: 'Tutto passa dal client nativo Android, come nelle versioni precedenti. Più lento in streaming.'
	};

	function choose(value: ProviderConnection) {
		connection = value;
		setProviderConnection(value);
	}
</script>

{#if native}
	<SettingsSection title="Collegamento ai provider" description="Il collegamento diretto riceve la risposta mentre viene scritta, invece di passare dal client nativo un pezzo alla volta.">
		<div class="setting-row">
			<div class="setting-info"><span class="setting-label">Connessione</span><span class="setting-desc">{notes[connection]}</span></div>
			<SegmentedControl label="Collegamento ai provider" {options} value={connection} onchange={choose} compact />
		</div>
	</SettingsSection>
{/if}
