// Conservative local wardrobe classification; material colors are hints, not visual observations.
export const wardrobeWords = (s: string) => s.replace(/([a-z])([A-Z])/g,'$1 $2').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[_./-]+/g,' ');
export function protectedMesh(label: string) {
	return /\b(body|skin|face|head|hair|eye|eyes|eyebrow|eyelash|teeth|tongue|hands|hand|nude|base|corpo|viso|capelli|occhi|ear|ears|eyebrows|eyelashes|scalp|mouth|nose)\d*\b/.test(wardrobeWords(label));
}
const types = [
	['outer', /\b(jacket|blazer|giacca|coat|cappotto|hoodie|felpa|cardigan|sweater|maglione|cape|mantello|cloak|poncho|outerwear|overcoat|cardigan)\d*\b/],
	['upper', /\b(t shirt|tshirt|tee|maglietta|shirt|blouse|camicia|top|canotta|tanktop|tunic|tunica|corset|corsetto|blouse|sleeve|sleeves|manica|maniche|vest|gilet|upperwear)\d*\b/],
	['lower', /\b(skirt|gonna|pants|trousers|jeans|pantaloni|shorts|pantaloncini|leggings|gambali|skirtcloth|lowerwear)\d*\b/],
	['full', /\b(dress|vestito|abito|bodysuit|leotard|jumpsuit|swimsuit|costume|uniform|uniforme|robe|kimono)\d*\b/],
	['footwear', /\b(shoe|shoes|sneakers|scarpe|boot|boots|stivali)\d*\b/],
	['hosiery', /\b(sock|socks|calzini|tights|stockings|pantyhose|collant|calze)\d*\b/],
	['accessory', /\b(hat|cap|cappello|glasses|occhiali|glove|gloves|guanti|scarf|sciarpa|belt|cintura|necklace|collana|earring|earrings|orecchini|choker|collarino|bracelet|bracciale|ribbon|fiocco|bow|bracelets|armband|polsino|cuff|tie|cravatta|accessory|accessories|accessorio|accessori|jewelry|jewellery|ornament|ornaments|armlet|anklet|headwear|hairpin|headdress|headpiece)\d*\b/]
] as const;
export type GarmentLayer = typeof types[number][0] | 'unknown';
export function garmentLayer(label: string): GarmentLayer {
	const q = wardrobeWords(label);
	const matches = types.filter(([,pattern]) => pattern.test(q));
	return matches.length === 1 ? matches[0][0] : 'unknown';
}
export function defaultWardrobePermission(label: string): boolean {
	return !protectedMesh(label) && garmentLayer(label) !== 'unknown';
}
export function wardrobeColor(label: string): string | null {
	const q = wardrobeWords(label);
	const colors = [['nero',/black|nero|nera/],['bianco',/white|bianco|bianca/],['rosso',/red|rosso|rossa/],['blu',/blue|blu/],['viola',/purple|violet|viola/],['rosa',/pink|rosa/],['verde',/green|verde/],['grigio',/gray|grey|grigio|grigia/],['marrone',/brown|marrone/]] as const;
	const hits=colors.filter(([,p])=>q.split(/\s+/).some(word=>new RegExp('^(?:'+p.source+')$').test(word)));
	return hits.length===1 ? hits[0][0] : null;
}
export function wardrobeIntent(text: string): boolean {
	const q=wardrobeWords(text);
	return /\b(guardaroba|mesh|rivestiti|vestirsi|cambiati|cambiarti|vestiti|vestirti|vestiamoci|outfit|look|abbigliamento|guardaroba|abbin\w*|indoss\w*|rimett\w*|toglit\w*|mettiti)\b/.test(q) || /\b(hai|sei|ti senti|avrai|fa)\s+(?:troppo\s+|molto\s+)?(?:caldo|freddo)\b/.test(q) || /\b(?:qualcosa|vestiti|abiti)\s+(?:di\s+)?(?:comodo|comodi|elegante|leggero|pesante)\b/.test(q);
}
export type SavedWardrobePart = { alias: string; allowed: boolean };
export function restoreWardrobePart(label: string, saved?: SavedWardrobePart): SavedWardrobePart {
	return {alias: typeof saved?.alias==='string' ? saved.alias.slice(0,100) : '',allowed: !protectedMesh(label) && (defaultWardrobePermission(label) || (!!saved?.alias && garmentLayer(saved.alias) !== 'unknown'))};
}

export function explicitlyNamesGarment(text: string, label: string): boolean {
	const q = ' ' + wardrobeWords(text).replace(/[^\p{L}\p{N}]+/gu,' ').trim() + ' ';
	const name = wardrobeWords(label).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
	return !!name && q.includes(' ' + name + ' ') && /\b(togli\w*|leva\w*|nascondi|rimett\w*|mett\w*|indoss\w*|mostra|cambia\w*)\b/.test(q);
}
export function checkWardrobeChange(part: {label:string;layer:GarmentLayer;identified:boolean}, visible:boolean, text:string): boolean {
	if (explicitlyNamesGarment(text,part.label)) return true;
	if (!part.identified || part.layer==='unknown') return false;
	// Without an explicit request, only adjust accessories and outer layers.
	// No geometry-based coverage information is available for base garments.
	return ['outer','accessory','footwear','hosiery'].includes(part.layer) || visible;
}


// Simple wardrobe choices are local and do not require provider tool calling.
// Only explicit outfit-change requests enter this path; ordinary conversation
// and questions about clothes continue through the LLM.
export type LocalWardrobeIntent = 'restore' | 'lighter' | 'warmer' | 'choose';
export function localWardrobeIntent(text: string): LocalWardrobeIntent | null {
	const q = wardrobeWords(text).replace(/[?!.,;:]+/g,' ').replace(/\s+/g,' ').trim()
		.replace(/^(?:neliel\s+)?(?:(?:per favore|per piacere)\s+)?(?:puoi\s+)?/,'')
		.replace(/\s+(?:per favore|per piacere)$/,'');
	if (/^(?:rivestiti|vestiti|rimetti (?:il )?(?:vestito|outfit|look|abbigliamento) originale|torna (?:al|all) (?:outfit|vestito|look) originale)$/.test(q)) return 'restore';
	if (/^(?:mettiti|indossa|metti|scegli) qualcosa (?:di )?(?:piu )?(?:leggero|comodo|fresco)$/.test(q) || /^(?:alleggerisci|rendi piu leggero) (?:il tuo |il )?(?:outfit|abbigliamento|look)$/.test(q)) return 'lighter';
	if (/^(?:mettiti|indossa|metti|scegli) qualcosa (?:di )?(?:piu )?(?:pesante|caldo)$/.test(q)) return 'warmer';
	if (/^(?:cambiati|cambia (?:il tuo |il |un po )?(?:look|outfit|abbigliamento)|vestiti come (?:vuoi|preferisci)|scegli (?:tu )?(?:cosa indossare|un outfit|il tuo outfit))$/.test(q)) return 'choose';
	return null;
}
export interface LocalWardrobeTarget {
	id: string; label: string; layer: GarmentLayer; identified: boolean;
	visible: boolean; initial: boolean;
}
export type LocalWardrobeChange = { id: string; label: string; visible: boolean };
export function planLocalWardrobe(intent: LocalWardrobeIntent, targets: readonly LocalWardrobeTarget[]): LocalWardrobeChange[] {
	const known = targets.filter(t => t.identified && t.layer !== 'unknown');
	const change = (t: LocalWardrobeTarget, visible: boolean) => ({id:t.id,label:t.label,visible});
	// Restore only authored, originally visible clothing. Do not remove base
	// garments or guess compatibility of alternative hidden outfits.
	if (intent === 'restore') return known.filter(t => t.initial && !t.visible).map(t => change(t,true));
	const outer = known.filter(t => t.layer === 'outer');
	// A top or full garment must be visibly present before removing an outer
	// layer. Names alone cannot prove geometric coverage.
	const hasBase = known.some(t => t.visible && (t.layer === 'upper' || t.layer === 'full'));
	const removable = hasBase ? outer.find(t => t.visible) : undefined;
	const addable = outer.some(t => t.visible) ? undefined : outer.find(t => !t.visible && t.initial);
	if (intent === 'lighter') return removable ? [change(removable,false)] : [];
	if (intent === 'warmer') return addable ? [change(addable,true)] : [];
	const accessory = known.find(t => t.layer === 'accessory' && t.visible);
	const hiddenAccessory = known.find(t => t.layer === 'accessory' && !t.visible && t.initial);
	return removable ? [change(removable,false)] : addable ? [change(addable,true)] : accessory ? [change(accessory,false)] : hiddenAccessory ? [change(hiddenAccessory,true)] : [];
}

export const visualGarmentLabels = ['giacca','cappotto','felpa','maglione','mantello','maglietta','camicia','top','tunica','corsetto','gonna','pantaloni','pantaloncini','vestito','costume','scarpe','stivali','calze','calzini','cappello','occhiali','guanti','sciarpa','cintura','collana','orecchini','collarino','bracciale','fiocco','cravatta'] as const;
export function parseVisualWardrobe(raw: string, candidates: readonly string[]): {description:string; labels:{id:string;label:string}[]} {
	const cleaned = raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\x60\x60\x60\s*$/,'');
	try {
		const value = JSON.parse(cleaned);
		const labels: {id:string;label:string}[] = [];
		const seen = new Set<string>();
		if (Array.isArray(value.parts)) for (const row of value.parts) {
			if (!row || typeof row.id !== 'string' || seen.has(row.id) || !candidates.includes(row.id) || row.confidence !== 'high' || row.separateClothing !== true || !visualGarmentLabels.some(x => x === row.label)) continue;
			seen.add(row.id); labels.push({id:row.id,label:row.label});
		}
		return {description:typeof value.description==='string' ? value.description.slice(0,1800) : '',labels};
	} catch { return {description:'',labels:[]}; }
}

export function nextWardrobeBatch<T extends {id:string}>(items: readonly T[], examined: ReadonlySet<string>, count=12): T[] {
	return items.filter(item=>!examined.has(item.id)).slice(0,count);
}
// Use exact aliases, authored names and material names without guessing between
// distinct garments. No dependence on an exact Italian display label.
export function matchWardrobeName<T extends {id:string;label:string;rawLabel?:string}>(items: readonly T[], requested: string): T[] {
	const norm=(value:string)=>wardrobeWords(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
	const q=norm(requested);
	if (!q) return [];
	const exact=items.filter(item=>norm(item.label)===q || norm(item.rawLabel||'')===q);
	if(exact.length) return exact;
	const byToken=items.filter(item=>(' '+norm(item.rawLabel||item.label)+' ').includes(' '+q+' '));
	return byToken.length===1 ? byToken : [];
}
export function explicitMeshCommand(text:string): {label:string;visible:boolean}|null {
	const q=text.trim().replace(/[?!]+$/,'').trim();
	const match=/^(?:neliel[,\s]+)?(mostra|nascondi|show|hide)\s+(?:la\s+)?mesh\s+(.+)$/i.exec(q);
	return match ? {label:match[2].trim(),visible:/^(mostra|show)$/i.test(match[1])} : null;
}
