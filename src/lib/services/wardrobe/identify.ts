// Visual identification of the avatar's parts with the configured vision (or
// image-capable chat) model. Runs once per VRM structure in the background
// after loading, and again only for parts never examined; results are saved
// per VRM so the user never has to classify meshes by hand.
import { wardrobeStore } from '$lib/stores/wardrobe.svelte';
import { settingsStore } from '$lib/stores/settings.svelte';
import { resolveActiveLLM, resolveVisionLLM, visionModelEnabled, type ActiveLLM } from '$lib/services/llm/active-llm';
import { streamChat } from '$lib/services/llm/transport';
import { prepareImage } from '$lib/services/storage/keepsakes';
import { VISION_SYSTEM, parseVisionReply, visionUserText, type VisionCell } from '$lib/engine/wardrobe/vision';

const CELLS_PER_SHEET = 8;
const MAX_FAILURES = 3;

export function resolveWardrobeVision(): { llm: ActiveLLM } | { error: string } {
	if (!wardrobeStore.visionEnabled) return { error: 'visione del proprio avatar disattivata' };
	const llm = visionModelEnabled() ? resolveVisionLLM() : resolveActiveLLM();
	if (!llm) return { error: 'nessun modello configurato' };
	if (!settingsStore.resolveModelVision(llm.provider, llm.model).capable) return { error: `il modello ${llm.model} non risulta in grado di vedere immagini (impostazione "Can see images")` };
	return { llm };
}

let inFlight: Promise<IdentifyResult> | null = null;

export interface IdentifyResult { sheets: number; examined: number; learned: number; error?: string }

export function identifyWardrobe(options: { signal?: AbortSignal; maxSheets?: number; force?: boolean } = {}): Promise<IdentifyResult> {
	if (inFlight) return inFlight;
	inFlight = run(options).finally(() => { inFlight = null; wardrobeStore.setIdentifying(false); });
	return inFlight;
}

export function identificationRunning() { return inFlight; }

async function run({ signal, maxSheets = 4, force = false }: { signal?: AbortSignal; maxSheets?: number; force?: boolean }): Promise<IdentifyResult> {
	const result: IdentifyResult = { sheets: 0, examined: 0, learned: 0 };
	const resolved = resolveWardrobeVision();
	if ('error' in resolved) {
		wardrobeStore.setVisionStatus('Riconoscimento visivo non disponibile: ' + resolved.error);
		return { ...result, error: resolved.error };
	}
	if (!force && wardrobeStore.visionFailures >= MAX_FAILURES) {
		const error = 'troppi tentativi falliti: usa "Analizza di nuovo" nel pannello';
		wardrobeStore.setVisionStatus('Riconoscimento visivo sospeso: ' + error);
		return { ...result, error };
	}
	const { llm } = resolved;
	wardrobeStore.setIdentifying(true);
	const signature = wardrobeStore.signature;
	for (let sheet = 0; sheet < maxSheets; sheet++) {
		if (signal?.aborted || wardrobeStore.signature !== signature) break;
		const pending = wardrobeStore.pendingVision().slice(0, CELLS_PER_SHEET);
		if (!pending.length) break;
		wardrobeStore.setVisionStatus(`Riconoscimento visivo: analizzo ${pending.length} parti...`);
		const blob = await wardrobeStore.captureSheetFor(pending.map((p) => p.id));
		if (!blob) { result.error = 'cattura 3D non disponibile'; break; }
		const image = await prepareImage(blob);
		const cells: VisionCell[] = pending.map((p, i) => ({ cell: i + 1, id: p.id, nodeName: p.nodeName, materialName: p.materialName, regions: p.regions, triangles: p.triangles }));
		const text = visionUserText(cells);
		wardrobeStore.addLog('vision', `Richiesta visiva a ${llm.provider}/${llm.model}: ${cells.length} celle`, { cells: cells.map((c) => `${c.cell}=${c.id} ${c.nodeName}/${c.materialName}`), imageBytes: blob.size });
		let reply = '';
		try {
			reply = await streamChat({
				...llm,
				systemPrompt: VISION_SYSTEM,
				messages: [{ role: 'user', content: [{ type: 'text', text }, { type: 'image', mimeType: image.mimeType, data: image.base64 }] }],
				maxTokens: 4000,
				disableThinking: true,
				...(llm.isLocal && { temperature: 0 }),
				signal
			}, () => {});
		} catch (error) {
			if (signal?.aborted) throw error;
			result.error = error instanceof Error ? error.message : 'richiesta non riuscita';
			wardrobeStore.visionFailed();
			wardrobeStore.addLog('error', 'Riconoscimento visivo non riuscito: ' + result.error);
			break;
		}
		if (wardrobeStore.signature !== signature) break;
		const parsed = parseVisionReply(reply, cells);
		wardrobeStore.addLog('vision', `Risposta visiva (${parsed.ok ? parsed.results.length + ' parti lette' : 'non interpretabile'})`, { reply: reply.slice(0, 1500) });
		if (!parsed.ok) {
			result.error = 'risposta del modello visivo non interpretabile';
			wardrobeStore.visionFailed();
			break;
		}
		wardrobeStore.saveVision(parsed.results, cells.map((c) => c.id));
		result.sheets++;
		result.examined += cells.length;
		result.learned += parsed.results.filter((r) => r.stored).length;
	}
	const left = wardrobeStore.pendingVision().length;
	wardrobeStore.setVisionStatus(result.error
		? 'Riconoscimento visivo: ' + result.error
		: `Riconoscimento visivo completato (${result.learned} parti identificate${left ? `, ${left} ancora da analizzare` : ''}); salvato per questo modello`);
	return result;
}

// Learn a newly loaded model in the background, once per VRM structure.
let autoTimer: ReturnType<typeof setTimeout> | null = null;
wardrobeStore.onAttach(() => {
	if (autoTimer) clearTimeout(autoTimer);
	autoTimer = setTimeout(() => {
		autoTimer = null;
		if (!wardrobeStore.ready || !wardrobeStore.pendingVision().length || wardrobeStore.visionFailures >= MAX_FAILURES) return;
		if ('error' in resolveWardrobeVision()) return;
		void identifyWardrobe({ maxSheets: 4 }).catch((error) => wardrobeStore.addLog('error', 'Riconoscimento automatico interrotto', String(error)));
	}, 4000);
});
