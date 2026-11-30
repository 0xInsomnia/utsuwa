<script lang="ts">
	import { Icon } from '$lib/components/ui';
	import { wardrobeStore, type WardrobeItem } from '$lib/stores/wardrobe.svelte';
	import { CATEGORY_IT, type WardrobeCategory } from '$lib/engine/wardrobe/classify';
	import { LAYER_IT } from '$lib/engine/wardrobe/vocabulary';
	import { REGION_IT, mainRegions } from '$lib/engine/wardrobe/geometry';
	import { identifyWardrobe, resolveWardrobeVision } from '$lib/services/wardrobe/identify';

	interface Props { onClose: () => void }
	let { onClose }: Props = $props();

	let search = $state('');
	let showLog = $state(false);
	let showTechnical = $state(false);
	let analyzing = $state(false);
	let analyzeError = $state('');

	const ORDER: WardrobeCategory[] = ['clothing', 'accessory', 'mixed', 'unknown', 'hair', 'anatomy'];
	const SOURCE_IT = { name: 'nome', geometry: 'geometria', vision: 'visione', user: 'tu' } as const;

	let items = $derived(wardrobeStore.items);
	let filtered = $derived(items.filter((i) => {
		const q = search.trim().toLowerCase();
		return !q || [i.classification.label, i.nodeName, i.materialName, ...i.meshNames].some((x) => x.toLowerCase().includes(q));
	}));
	let groups = $derived(ORDER.map((category) => ({ category, items: filtered.filter((i) => i.classification.category === category) })).filter((g) => g.items.length));
	let summary = $derived.by(() => { void items; return wardrobeStore.summary(); });
	let visionCheck = $derived.by(() => { void items; return resolveWardrobeVision(); });

	function describe(i: WardrobeItem) {
		const c = i.classification;
		const parts: string[] = [CATEGORY_IT[c.category]];
		if (c.layer) parts.push(LAYER_IT[c.layer]);
		parts.push('fonte: ' + SOURCE_IT[c.source] + (c.confidence !== 'high' ? ` (${c.confidence === 'medium' ? 'probabile' : 'incerta'})` : ''));
		return parts.join(' · ');
	}
	function regions(i: WardrobeItem) {
		return mainRegions(i.regions).map((r) => REGION_IT[r]).join(', ') || 'n/d';
	}

	async function analyze(force: boolean) {
		analyzing = true;
		analyzeError = '';
		try {
			if (force) wardrobeStore.resetVision();
			const result = await identifyWardrobe({ force, maxSheets: 6 });
			if (result.error) analyzeError = result.error;
		} catch (error) {
			analyzeError = error instanceof Error ? error.message : String(error);
		} finally {
			analyzing = false;
		}
	}

	function correct(i: WardrobeItem, value: string) {
		wardrobeStore.setUserLabel(i.id, value);
	}
</script>

<section class="parts-panel" aria-label="Vestiti e accessori">
	<div class="parts-header">
		<strong>Vestiti e accessori</strong>
		<button class="btn btn-secondary btn-icon" aria-label="Chiudi pannello" onclick={onClose}><Icon name="x" size={16} /></button>
	</div>

	{#if items.length}
		<div class="wardrobe-item">
			<strong>Cosa sa l'AI adesso</strong>
			<p class="parts-note">Indossati: {summary.worn.join(', ') || 'nessun capo identificato'}</p>
			{#if summary.removed.length}<p class="parts-note">Tolti: {summary.removed.join(', ')}</p>{/if}
			{#if summary.unknown}<p class="parts-note">Parti non identificate o miste: {summary.unknown}</p>{/if}
			<p class="parts-note"><strong>Ultimo cambio:</strong> {wardrobeStore.actionStatus}</p>
		</div>

		<div class="wardrobe-settings">
			<label class="part-row"><input type="checkbox" checked={wardrobeStore.visionEnabled} onchange={(e) => wardrobeStore.setVisionEnabled(e.currentTarget.checked)} /> Riconoscimento visivo del proprio avatar</label>
			<p class="parts-note">Una sola volta per ogni VRM le parti vengono mostrate una per una al modello che vede le immagini e il risultato viene salvato. Stato: {wardrobeStore.visionStatus}</p>
			{#if 'error' in visionCheck}<p class="parts-note warn">Non disponibile: {visionCheck.error}. I capi con nomi riconoscibili funzionano comunque.</p>{/if}
			<div class="row-buttons">
				<button class="btn btn-secondary" disabled={analyzing || wardrobeStore.identifying || 'error' in visionCheck} onclick={() => analyze(false)}>{analyzing || wardrobeStore.identifying ? 'Analisi in corso…' : 'Analizza parti nuove'}</button>
				<button class="btn btn-secondary" disabled={analyzing || wardrobeStore.identifying || 'error' in visionCheck} onclick={() => analyze(true)}>Analizza di nuovo tutto</button>
			</div>
			{#if analyzeError}<p class="parts-note warn">{analyzeError}</p>{/if}
			<label class="part-row"><input type="checkbox" checked={wardrobeStore.reactions} onchange={(e) => wardrobeStore.setReactions(e.currentTarget.checked)} /> Reazioni ai cambi manuali</label>
			{#if wardrobeStore.appearanceDescription}<p class="parts-note"><strong>Ultima descrizione visiva:</strong> {wardrobeStore.appearanceDescription}</p>{/if}
		</div>

		<input class="parts-search" aria-label="Cerca elemento" placeholder="Cerca capo, mesh o materiale…" bind:value={search} />
		<button class="btn btn-secondary parts-reset" onclick={() => wardrobeStore.restoreOriginal()}>Ripristina outfit originale</button>
		<label class="part-row small"><input type="checkbox" bind:checked={showTechnical} /> Mostra dettagli tecnici (nodi, materiali, ossa)</label>

		<div class="parts-list">
			{#each groups as group (group.category)}
				<p class="group-title">{CATEGORY_IT[group.category]} ({group.items.length})</p>
				{#each group.items as item (item.id)}
					<div class="wardrobe-item" data-element={item.id}>
						<label class="part-row">
							<input type="checkbox" checked={item.visible !== 'hidden'} indeterminate={item.visible === 'partial'} onchange={(e) => wardrobeStore.setVisibleByUser(item.id, e.currentTarget.checked)} />
							<span><strong>{item.classification.label}</strong>{#if item.classification.contains.length} <small>({item.classification.contains.join(' + ')})</small>{/if}</span>
						</label>
						<p class="parts-note">{describe(item)}{item.wearable ? ' · gestibile dall AI' : ''}</p>
						{#if showTechnical}
							<p class="parts-note mono">{item.id} · {item.nodeName} › {item.materialName || '—'} · {item.meshNames.length} mesh · {item.triangles} triangoli · {item.pieces} {item.pieces === 1 ? 'pezzo' : 'pezzi'} · ossa: {regions(item)}</p>
							<p class="parts-note">Motivo: {item.classification.reason}</p>
							<input class="parts-search" aria-label="Correggi nome" placeholder="Correggi il nome (facoltativo, es. giacca)" value={item.classification.source === 'user' ? item.classification.label : ''} onchange={(e) => correct(item, e.currentTarget.value)} />
						{/if}
					</div>
				{/each}
			{:else}
				<p class="parts-note">Nessun elemento trovato.</p>
			{/each}
		</div>

		<label class="part-row small"><input type="checkbox" bind:checked={showLog} /> Registro diagnostico ({wardrobeStore.log.length})</label>
		{#if showLog}
			<div class="log">
				{#each [...wardrobeStore.log].reverse() as entry (entry.t + entry.text)}
					<p class="parts-note mono"><span class="kind {entry.kind}">{entry.kind}</span> {new Date(entry.t).toLocaleTimeString()} — {entry.text}</p>
				{/each}
			</div>
		{/if}
	{:else}
		<p class="parts-note">Carica un modello VRM.</p>
	{/if}
</section>

<style>
	.parts-panel {
		position: absolute;
		top: 3.25rem;
		right: 3.25rem;
		width: min(340px, calc(100vw - 5.5rem));
		max-height: min(75dvh, 620px);
		overflow-y: auto;
		padding: 0.75rem;
		background: var(--bg-primary, #1f1f1f);
		color: var(--text-primary, inherit);
		border: 1px solid var(--border-light, #555);
		border-radius: 10px;
		box-shadow: 0 8px 28px rgba(0, 0, 0, 0.25);
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		z-index: 60;
	}
	.parts-header { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
	.parts-note { margin: 0; font-size: 0.8rem; color: var(--text-secondary, #aaa); overflow-wrap: anywhere; }
	.parts-note.warn { color: #d98a00; }
	.mono { font-family: ui-monospace, monospace; font-size: 0.72rem; }
	.parts-search { width: 100%; min-width: 0; padding: 0.55rem; background: var(--bg-secondary, #303030); color: inherit; border: 1px solid var(--border-light, #777); border-radius: 6px; font-size: 0.85rem; }
	.parts-reset { width: 100%; font-size: 0.8rem; }
	.row-buttons { display: flex; gap: 0.4rem; flex-wrap: wrap; }
	.row-buttons .btn { flex: 1 1 140px; font-size: 0.78rem; min-height: 36px; white-space: normal; }
	.wardrobe-item { padding: 0.4rem; border: 1px solid var(--border-light); border-radius: 6px; display: flex; flex-direction: column; gap: 0.2rem; }
	.wardrobe-settings { display: flex; flex-direction: column; gap: 0.35rem; border-bottom: 1px solid var(--border-light); padding-bottom: 0.5rem; }
	.group-title { margin: 0.4rem 0 0; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-secondary); }
	.parts-list { display: flex; flex-direction: column; gap: 0.25rem; }
	.part-row { display: flex; align-items: center; gap: 0.5rem; min-height: 36px; padding: 0.3rem; cursor: pointer; font-size: 0.82rem; overflow-wrap: anywhere; }
	.part-row.small { min-height: 28px; font-size: 0.78rem; }
	.part-row input { flex-shrink: 0; width: 18px; height: 18px; accent-color: #00b2ff; }
	.log { max-height: 220px; overflow-y: auto; display: flex; flex-direction: column; gap: 0.2rem; border: 1px solid var(--border-light); border-radius: 6px; padding: 0.35rem; }
	.kind { font-weight: 700; }
	.kind.error { color: #d33; }
	.kind.action { color: #0a8; }
	.kind.policy { color: #a60; }
</style>
