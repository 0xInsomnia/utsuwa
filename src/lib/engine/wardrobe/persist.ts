// What the app learned about one VRM, saved under its structure signature so
// it survives restarts, re-imports and model switches without asking the
// user to classify anything again.
import type { Classification, ClassSource, Confidence, WardrobeCategory } from './classify.ts';
import { layerOfLabel, type GarmentLayer } from './vocabulary.ts';

export interface StoredClassification {
	category: WardrobeCategory;
	layer: GarmentLayer | null;
	label: string;
	contains: string[];
	colors?: string;
	confidence: Confidence;
	source: Extract<ClassSource, 'vision' | 'user'>;
	reason: string;
	at: number;
}

export interface WardrobeRecord {
	v: 3;
	signature: string;
	modelIds: string[];
	elements: Record<string, StoredClassification>;
	/** Element keys the vision model already looked at (even if it found nothing). */
	examined: string[];
	/** Failed identification attempts, to stop retrying a broken setup on every turn. */
	failures: number;
	updatedAt: number;
}

const CATEGORIES: WardrobeCategory[] = ['anatomy', 'hair', 'clothing', 'accessory', 'mixed', 'unknown'];
const LAYERS: GarmentLayer[] = ['outer', 'upper', 'lower', 'full', 'underwear', 'footwear', 'hosiery', 'headwear', 'handwear', 'accessory'];

export function emptyRecord(signature: string): WardrobeRecord {
	return { v: 3, signature, modelIds: [], elements: {}, examined: [], failures: 0, updatedAt: 0 };
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');

/** Parse defensively: a corrupt or older record must never break model loading. */
export function parseRecord(raw: string | null, signature: string): WardrobeRecord {
	const record = emptyRecord(signature);
	if (!raw) return record;
	try {
		const value = JSON.parse(raw);
		if (!value || value.v !== 3 || value.signature !== signature) return record;
		record.modelIds = Array.isArray(value.modelIds) ? value.modelIds.filter((x: unknown) => typeof x === 'string').slice(0, 50) : [];
		record.examined = Array.isArray(value.examined) ? value.examined.filter((x: unknown) => typeof x === 'string').slice(0, 2000) : [];
		record.failures = Number.isFinite(value.failures) ? Math.max(0, Math.min(99, value.failures)) : 0;
		record.updatedAt = Number.isFinite(value.updatedAt) ? value.updatedAt : 0;
		for (const [key, entry] of Object.entries(value.elements ?? {})) {
			const e = entry as Record<string, unknown>;
			if (!CATEGORIES.includes(e.category as WardrobeCategory) || (e.source !== 'vision' && e.source !== 'user')) continue;
			record.elements[key.slice(0, 300)] = {
				category: e.category as WardrobeCategory,
				layer: LAYERS.includes(e.layer as GarmentLayer) ? (e.layer as GarmentLayer) : null,
				label: text(e.label, 80) || 'elemento',
				contains: Array.isArray(e.contains) ? e.contains.map((x) => text(x, 40)).filter(Boolean).slice(0, 8) : [],
				colors: text(e.colors, 80) || undefined,
				confidence: e.confidence === 'high' || e.confidence === 'medium' ? e.confidence : 'low',
				source: e.source,
				reason: text(e.reason, 200),
				at: Number.isFinite(e.at) ? (e.at as number) : 0
			};
		}
	} catch {
		return record;
	}
	return record;
}

/**
 * The classification used at runtime. A user correction always wins. Vision
 * refines what names say (e.g. VRoid "Tops" = jacket and top) but cannot turn
 * a part clearly named as skin into clothing, or the other way around.
 */
export function effectiveClassification(auto: Classification, stored?: StoredClassification): Classification {
	if (!stored) return auto;
	const fromStore: Classification = {
		category: stored.category, layer: stored.layer, label: stored.label, contains: stored.contains,
		confidence: stored.confidence, source: stored.source,
		reason: stored.reason || (stored.source === 'user' ? 'indicato dall utente' : 'riconoscimento visivo')
	};
	if (stored.source === 'user') return fromStore;
	const namedStrongly = auto.source === 'name' && auto.confidence === 'high';
	const wearable = (c: WardrobeCategory) => c === 'clothing' || c === 'accessory';
	// VRoid hair materials often hold clips, ribbons and ears: vision may turn
	// "hair" into an accessory. Body parts and clothes are not swapped.
	if (auto.category === 'hair' && stored.category === 'accessory') return fromStore;
	if (namedStrongly && wearable(auto.category) !== wearable(stored.category) && stored.category !== 'mixed') {
		return { ...auto, reason: auto.reason + `; la visione indicava "${stored.label}" (${stored.category}), ignorato perché il nome è esplicito` };
	}
	if (namedStrongly && wearable(auto.category) && wearable(stored.category)) {
		// The image of the isolated part is more specific than an authoring
		// slot name (VRoid "Tops" is often just a jacket), so the visual layer
		// wins; garments merged into the part keep the most protective layer.
		return { ...fromStore, layer: stored.layer ?? auto.layer, confidence: stored.confidence === 'low' ? auto.confidence : stored.confidence, reason: auto.reason + '; ' + fromStore.reason };
	}
	return fromStore;
}
