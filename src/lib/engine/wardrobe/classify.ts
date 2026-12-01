// Decide what each avatar element is from independent evidence: authored
// material and mesh names, skinning geometry, then (persisted) visual
// identification or a user correction. Every decision records its source and
// confidence so the companion and the panel can say how it was learned.
import { BASE_LAYERS, LAYER_IT, italianGarmentName, layerOfLabel, nameSignals, tokens, type GarmentLayer } from './vocabulary.ts';
import { BODY_REGIONS, looksLikeWholeBody, mainRegions, type BodyRegion, type GeometryFeatures, type RegionShares } from './geometry.ts';

export type WardrobeCategory = 'anatomy' | 'hair' | 'clothing' | 'accessory' | 'mixed' | 'unknown';
export type Confidence = 'high' | 'medium' | 'low';
export type ClassSource = 'name' | 'geometry' | 'vision' | 'user';

export interface Classification {
	category: WardrobeCategory;
	layer: GarmentLayer | null;
	/** Short Italian name the companion can say. */
	label: string;
	/** Distinct garments merged into this element (from vision or names). */
	contains: string[];
	confidence: Confidence;
	source: ClassSource;
	reason: string;
}

export const CATEGORY_IT: Record<WardrobeCategory, string> = {
	anatomy: 'corpo', hair: 'capelli', clothing: 'abbigliamento', accessory: 'accessorio', mixed: 'misto (corpo + vestiti)', unknown: 'non identificato'
};

export interface ElementDescriptor {
	nodeName: string;
	meshNames: string[];
	materialNames: string[];
	features: GeometryFeatures;
}

// Words that name where a part is attached rather than what it is.
const ACCESSORY_MARKERS = new Set(['acc', 'acce', 'accessory', 'accessories', 'accessorio', 'accessori', 'ornament', 'ornaments', 'decoration', 'charm']);
const CONTAINER_WORDS = new Set(['body', 'basebody', 'head', 'hand', 'hands', 'ear', 'ears', 'corpo', 'testa', 'mano', 'mani', 'orecchio', 'orecchie']);

function categoryOfLayer(layer: GarmentLayer): WardrobeCategory {
	return layer === 'accessory' || layer === 'headwear' ? 'accessory' : 'clothing';
}

/** Most protective layer first: removing a base layer uncovers the body. */
function pickLayer(layers: GarmentLayer[]): GarmentLayer {
	for (const base of BASE_LAYERS) if (layers.includes(base)) return base;
	const order: GarmentLayer[] = ['outer', 'footwear', 'hosiery', 'handwear', 'headwear', 'accessory'];
	return order.find((l) => layers.includes(l)) ?? layers[0];
}

function cleanMaterial(name: string) {
	return name.replace(/\s*\((?:outline|instance)\)\s*$/i, '').trim();
}

/** What one authored name says, or null when it says nothing decisive. */
export function classifyName(raw: string, strong: boolean): Classification | null {
	if (!raw.trim()) return null;
	const sig = nameSignals(raw);
	const confidence: Confidence = strong ? 'high' : 'medium';
	const words = tokens(raw);
	// "Skirt_Acc", "Hair_Ornament": an accessory placed on something else.
	if (sig.layers.length > 1 && sig.layers.includes('accessory') && words.some((w) => ACCESSORY_MARKERS.has(w))) sig.layers = ['accessory'];
	if (sig.layers.length) {
		const specificAnatomy = sig.anatomy && words.some((w) => !CONTAINER_WORDS.has(w) && nameSignals(w).anatomy);
		const layer = pickLayer(sig.layers);
		if (specificAnatomy) {
			return { category: 'mixed', layer, label: italianGarmentName(raw) || LAYER_IT[layer], contains: [], confidence: 'low', source: 'name', reason: `il nome "${raw}" indica sia corpo sia vestiti` };
		}
		const names = sig.layers.length > 1 ? [...new Set(words.map((w) => italianGarmentName(w)).filter(Boolean))] : [];
		return {
			category: categoryOfLayer(layer), layer,
			label: names.length > 1 ? names.join(' e ') : italianGarmentName(raw) || LAYER_IT[layer],
			contains: names.length > 1 ? names : [], confidence, source: 'name', reason: `nome "${raw}"`
		};
	}
	if (sig.hair) return { category: 'hair', layer: null, label: 'capelli', contains: [], confidence, source: 'name', reason: `nome "${raw}"` };
	if (sig.anatomy) return { category: 'anatomy', layer: null, label: anatomyLabel(raw), contains: [], confidence, source: 'name', reason: `nome "${raw}"` };
	if (sig.clothing) return { category: 'clothing', layer: null, label: 'capo di abbigliamento', contains: [], confidence: 'medium', source: 'name', reason: `nome "${raw}" (tipo di capo non specificato)` };
	return null;
}

function anatomyLabel(raw: string): string {
	const w = tokens(raw);
	if (w.some((x) => /^(eye|eyes|iris|irises|pupil|sclera|eyewhite|highlight|occhio|occhi|iride)$/.test(x))) return 'occhi';
	if (w.some((x) => /^(eyebrow|eyebrows|brow|brows|sopracciglia)$/.test(x))) return 'sopracciglia';
	if (w.some((x) => /^(eyelash|eyelashes|lash|lashes|eyeline|ciglia)$/.test(x))) return 'ciglia';
	if (w.some((x) => /^(mouth|teeth|tooth|tongue|lip|lips|bocca|denti|lingua|labbra)$/.test(x))) return 'bocca';
	if (w.some((x) => /^(face|head|viso|faccia|testa)$/.test(x))) return 'viso';
	return 'corpo';
}

/** Layer suggested by how the part's skin weight is spread over the body. */
export function layerFromRegions(shares: RegionShares): GarmentLayer | null {
	const w = (r: BodyRegion) => shares[r] ?? 0;
	const total = BODY_REGIONS.reduce((s, r) => s + w(r), 0);
	if (!total) return null;
	const upper = w('chest') + w('arms') + w('neck');
	const lower = w('hips') + w('thighs') + w('shins');
	if (w('feet') >= 0.5) return 'footwear';
	if (w('hands') >= 0.5) return 'handwear';
	if (w('head') + w('neck') >= 0.7) return w('head') >= w('neck') ? 'headwear' : 'accessory';
	if (upper >= 0.25 && lower >= 0.25 && w('thighs') + w('shins') >= 0.15) return 'full';
	if (upper >= lower) return 'upper';
	return w('hips') >= 0.2 ? 'lower' : 'hosiery';
}

export interface ClassifyContext {
	/** Regions already covered by parts known to be the body. */
	bodyRegions: ReadonlySet<BodyRegion>;
}

/** Name evidence first (materials, then meshes, then node); geometry fills the gaps. */
export function classifyElement(d: ElementDescriptor, ctx: ClassifyContext): Classification {
	const materials = [...new Set(d.materialNames.map(cleanMaterial).filter(Boolean))];
	let byName: Classification | null = null;
	for (const name of materials) {
		const c = classifyName(name, true);
		if (c) { byName = c; break; }
	}
	// A generic material ("Candace_clothes_1", shared by many garments) says
	// only "clothing"; a specific mesh or node name ("Heels", "Skirt") says
	// which garment, and together they are reliable.
	if (!byName || (byName.category === 'clothing' && !byName.layer)) {
		for (const name of [...d.meshNames, d.nodeName]) {
			const c = classifyName(name, false);
			if (!c) continue;
			if (!byName) { byName = c; break; }
			if (c.layer && (c.category === 'clothing' || c.category === 'accessory')) {
				byName = { ...c, confidence: 'high', reason: byName.reason + '; ' + c.reason };
				break;
			}
		}
	}
	const regions = mainRegions(d.features.regions);
	const wholeBody = looksLikeWholeBody(d.features);
	if (byName) {
		// A part named as a garment that follows head, hands and feet together
		// is most likely the body with clothes merged in.
		if ((byName.category === 'clothing' || byName.category === 'accessory') && wholeBody && d.features.triangles > 3000) {
			return { ...byName, category: 'mixed', confidence: 'low', reason: byName.reason + '; ma la geometria segue tutto il corpo' };
		}
		if (byName.category === 'clothing' && !byName.layer) {
			const layer = layerFromRegions(d.features.regions);
			if (layer) return { ...byName, layer, label: LAYER_IT[layer], reason: byName.reason + '; posizione: ' + regions.join(', ') };
		}
		return byName;
	}
	if (wholeBody) {
		return { category: 'anatomy', layer: null, label: 'corpo', contains: [], confidence: 'medium', source: 'geometry', reason: 'segue testa, mani e piedi insieme' };
	}
	if (d.features.hasMorphTargets && regions[0] === 'head') {
		return { category: 'anatomy', layer: null, label: 'viso', contains: [], confidence: 'medium', source: 'geometry', reason: 'testa con espressioni (morph target)' };
	}
	const layer = layerFromRegions(d.features.regions);
	if (layer && layer !== 'headwear' && layer !== 'accessory' && regions.every((r) => ctx.bodyRegions.has(r))) {
		// The body already exists there, so this extra shell is worn on it.
		return {
			category: categoryOfLayer(layer), layer, label: LAYER_IT[layer], contains: [], confidence: 'medium', source: 'geometry',
			reason: 'parte separata sopra il corpo, posizione: ' + regions.join(', ')
		};
	}
	return {
		category: 'unknown', layer, label: layer ? LAYER_IT[layer] + '?' : 'parte sconosciuta', contains: [], confidence: 'low', source: 'geometry',
		reason: regions.length ? 'nome non descrittivo, posizione: ' + regions.join(', ') : 'nome non descrittivo e nessuna informazione di posizione'
	};
}

export function isWearable(c: Classification): boolean {
	return (c.category === 'clothing' || c.category === 'accessory') && c.confidence !== 'low';
}

/** The most protective layer of an element, including garments merged into it. */
export function protectiveLayer(c: Classification): GarmentLayer | null {
	const layers = [c.layer, ...c.contains.map(layerOfLabel)].filter((l): l is GarmentLayer => !!l);
	return layers.length ? pickLayer(layers) : null;
}

export function coversBody(c: Classification): boolean {
	const layer = protectiveLayer(c);
	return !!layer && BASE_LAYERS.includes(layer);
}
