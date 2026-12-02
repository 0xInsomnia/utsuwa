export type AppearanceObservation = { revision: number; provider: string; text: string };
export function readAppearanceObservation(entry: AppearanceObservation | null, revision: number, provider: string): string {
	return entry && entry.revision === revision && entry.provider === provider ? entry.text : '';
}
export function classifyAppearanceQuery(text: string) {
	const q = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’']/g, ' ')
		.replace(/\b(?:al top|top di gamma)\b/g, ' ');
	const outfit = /\b(indoss\w*|vestit\w*|vestir\w*|abiti|abbigliamento|look|outfit|clothes|clothing|wear\w*|wardrobe|giacca|gonna|pantaloni|maglietta|camicia|scarpe|stivali|cappello|accessori|toglit\w*|rimett\w*|cambiati|costume|collana|orecchini|top)\b/.test(q);
	const visual = /\b(capelli|acconciatura|frangia|occhi|iridi|viso|volto|labbra|carnagione|pelle|aspetto|fisico|corporatura|tatuagg\w*|avatar|pettinatura|hair|eyes|appearance|face|skin|hairstyle|body)\b/.test(q);
	const self = /\b(tu|te|ti|sei|hai|tuo|tua|tuoi|tue|descriviti|guardati|vederti|vedi|your|you|yourself)\b/.test(q);
	const explicit = /\b(guardati|descriviti|come sei fatta|come sei fatto|che aspetto hai|come ti vedi|come sei vestita|come ti presenti|describe yourself|look at yourself|what do you look like)\b/.test(q);
	const refresh = /\b(guardati|ricontrolla|riguardati|analizza di nuovo|aggiorna la descrizione|look at yourself again)\b/.test(q);
	return { outfit, appearance: outfit || explicit || refresh || (visual && self) || /^\s*(?:e\s+)?(?:i\s+|gli\s+|il\s+|la\s+)?(?:capelli|occhi|viso|pelle|labbra|tatuaggi)\s*[?!.]*\s*$/.test(q), refresh };
}
