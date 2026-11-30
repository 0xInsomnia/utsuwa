<script lang="ts">
	import { resetMemoryAndChat } from '$lib/services/chat/reset-memory-chat';
	import { chatStore } from '$lib/stores/chat.svelte';
	import type { FactCategory } from '$lib/types/memory';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Button, Icon } from '$lib/components/ui';
	import Tabs from '$lib/components/ui/Tabs.svelte';
	import SettingsSection from '$lib/components/settings/SettingsSection.svelte';
	import MemoryInspector from '$lib/components/memory/MemoryInspector.svelte';
	import MemoryGraph from '$lib/components/memory/MemoryGraph.svelte';
	import MemoryGraphModal from '$lib/components/memory/MemoryGraphModal.svelte';
	import { localPath } from '$lib/config/links';
	import '../settings-page.css';

	const tabs = [
		{ value: 'graph', label: 'Graph' },
		{ value: 'facts', label: 'Facts' },
		{ value: 'sessions', label: 'Sessions' },
		{ value: 'settings', label: 'Settings' }
	];
	const tab = $derived(
		tabs.find((item) => item.value === page.url.searchParams.get('view'))?.value ?? 'graph'
	);
	const factId = $derived.by(() => {
		const value = page.url.searchParams.get('fact');
		return value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0
			? Number(value)
			: undefined;
	});
	let memoryDraft = $state('');
	let memoryBusy = $state(false);
	let confirmReset = $state(false);
	let resetting = $state(false);
	let resetNotice = $state('');
	let resetError = $state('');
	let resetVersion = $state(0);
	async function clearConversation() {
		if (resetting || memoryBusy || chatStore.isLoading) return;
		resetting = true; resetNotice = ''; resetError = '';
		try {
			await resetMemoryAndChat();
			memoryDraft = ''; selectedId = null; expanded = false;
			confirmReset = false; resetVersion++;
			resetNotice = 'Memoria e cronologia chat cancellate.';
			navigate('facts');
		} catch (error) { resetError = String(error); }
		finally { resetting = false; }
	}
	let memoryCategory = $state<FactCategory>('user');
	let memoryImportance = $state(50);
	let sessionView = $state('session');
	let advancedView = $state('state');
	let expanded = $state(false);
	let selectedId = $state<number | null>(null);
	let categories = $state<FactCategory[]>(['user', 'relationship', 'shared_experience']);

	function navigate(view: string, id?: number) {
		const url = new URL(page.url);
		url.searchParams.set('view', view);
		if (id !== undefined) url.searchParams.set('fact', String(id));
		else url.searchParams.delete('fact');
		void goto(url, { noScroll: true, keepFocus: true });
	}
	function inspectFact(id: number) {
		expanded = false;
		navigate('facts', id);
	}
</script>

<div class="page memory-page">
	<header class="page-header">
		<h2>Memory</h2>
		<p>Explore what your companion remembers and keep it accurate.</p>
	</header>
	<SettingsSection title="Memoria e chat" description="Cancella tutti i ricordi, le sessioni e la cronologia della conversazione, senza eliminare avatar o impostazioni.">
		{#if confirmReset}
			<p>Eliminare definitivamente tutti i ricordi e tutte le chat salvate su questo dispositivo?</p>
			<div class="reset-actions">
				<Button variant="danger" disabled={resetting || memoryBusy || chatStore.isLoading} onclick={clearConversation}>{resetting ? 'Cancellazione…' : 'Conferma cancellazione'}</Button>
				<Button variant="secondary" disabled={resetting} onclick={() => (confirmReset = false)}>Annulla</Button>
			</div>
		{:else}
			<Button variant="danger" disabled={memoryBusy || chatStore.isLoading} onclick={() => (confirmReset = true)}><Icon name="trash" size={16}/> Cancella memoria e chat</Button>
		{/if}
		{#if chatStore.isLoading}<p>Termina la risposta in corso prima di cancellare.</p>{/if}
		{#if resetNotice}<p role="status">{resetNotice}</p>{/if}
		{#if resetError}<p role="alert">{resetError}</p>{/if}
	</SettingsSection>
	{#key resetVersion}
	<Tabs bind:value={() => tab, navigate} items={tabs} label="Memory views">
		{#snippet children(view)}
			{#if view === 'graph'}
				<div class="graph-heading">
					<p>Connections show similarities between memories. Select a memory to see its details.</p>
					<Button
						variant="secondary"
						size="sm"
						onclick={(event: MouseEvent) => {
							if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
							expanded = true;
						}}><Icon name="external-link" size={16} />Expand graph</Button
					>
				</div>
				{#if !expanded}<MemoryGraph
						bind:selectedId
						bind:categories
						onInspect={inspectFact}
						onOpenFacts={() => navigate('facts')}
					/>{/if}
				<MemoryGraphModal
					bind:open={expanded}
					bind:categories
					bind:selectedId
					onInspect={inspectFact}
					onOpenFacts={() => {
						expanded = false;
						navigate('facts');
					}}
				/>
			{:else if view === 'facts'}
				<MemoryInspector
					view="facts"
					bind:content={memoryDraft}
					bind:busy={memoryBusy}
					bind:newCategory={memoryCategory}
					bind:importance={memoryImportance}
					{factId}
					onShowAll={() => navigate('facts')}
				/>
			{:else if view === 'sessions'}
				<Tabs
					bind:value={sessionView}
					items={[
						{ value: 'session', label: 'Current' },
						{ value: 'sessions', label: 'Saved' }
					]}
					label="Session views"
				>
					{#snippet children(session)}<MemoryInspector
							view={session === 'session' ? 'session' : 'sessions'}
						/>{/snippet}
				</Tabs>
			{:else}
				<SettingsSection
					title="Memory storage"
					description="Memories are saved on this device and used in future conversations."
				>
					<p class="storage-copy">
						Use Facts to add or remove a memory. Back up or restore your saved data from Data
						settings.
					</p>
					<Button variant="secondary" href={localPath('app', '/settings/data')}
						>Data settings<Icon name="arrow-right" size={16} /></Button
					>
				</SettingsSection>
				<details class="advanced">
					<summary>Advanced</summary>
					<p>
						Inspect character state or test how a response is parsed. These tools do not change your
						saved state.
					</p>
					<Tabs
						bind:value={advancedView}
						items={[
							{ value: 'state', label: 'State' },
							{ value: 'test', label: 'Parser test' }
						]}
						label="Advanced memory tools"
					>
						{#snippet children(tool)}<MemoryInspector
								view={tool === 'state' ? 'state' : 'test'}
							/>{/snippet}
					</Tabs>
				</details>
			{/if}
		{/snippet}
	</Tabs>
	{/key}
</div>

<style>
	:global(.settings-layout) .memory-page {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		max-width: 1200px;
		width: 100%;
		padding-bottom: 1rem;
	}
	.memory-page > :global(*) {
		flex-shrink: 0;
	}
	.reset-actions { display:flex; flex-wrap:wrap; gap:.5rem; }
	.page-header {
		margin-bottom: 0;
	}
	.graph-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}
	.graph-heading p {
		flex: 1 1 260px;
		margin: 0;
		font-size: 0.875rem;
		color: var(--text-secondary);
	}
	.storage-copy,
	.advanced > p {
		font-size: 0.875rem;
		color: var(--text-secondary);
		margin: 0 0 1rem;
	}
	.advanced {
		margin-top: 1rem;
	}
	summary {
		cursor: pointer;
		min-height: 44px;
		padding: 0.75rem 0;
		color: var(--text-primary);
		font-size: 0.875rem;
		font-weight: 600;
	}
	summary:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
