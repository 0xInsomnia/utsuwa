// Words used to recognize avatar parts and garment requests. Authored VRM
// names mix English, Italian, Japanese, VRoid conventions (_CLOTH, _SKIN...)
// and camelCase, so everything goes through one tokenizer.

export type GarmentLayer =
	| 'outer'
	| 'upper'
	| 'lower'
	| 'full'
	| 'underwear'
	| 'footwear'
	| 'hosiery'
	| 'headwear'
	| 'handwear'
	| 'accessory';

/** Layers whose removal leaves the body uncovered. Never removed unless the user names them. */
export const BASE_LAYERS: readonly GarmentLayer[] = ['upper', 'lower', 'full', 'underwear'];

export const LAYER_IT: Record<GarmentLayer, string> = {
	outer: 'strato esterno',
	upper: 'parte superiore',
	lower: 'parte inferiore',
	full: 'capo intero',
	underwear: 'intimo',
	footwear: 'calzature',
	hosiery: 'calze',
	headwear: 'copricapo',
	handwear: 'guanti',
	accessory: 'accessorio'
};

// Multi-word names that must stay one token before matching.
const COMPOUNDS: [RegExp, string][] = [
	[/\bbody ?suits?\b/g, 'bodysuit'],
	[/\bt ?shirts?\b/g, 'tshirt'],
	[/\bone ?pieces?\b/g, 'onepiece'],
	[/\bhair ?(?:band|bands)\b/g, 'hairband'],
	[/\bhair ?(?:pin|pins|clip|clips|ornament|ornaments|accessory|accessories|tie|ties|ribbon|ribbons)\b/g, 'hairpin'],
	[/\bhead ?(?:band|bands)\b/g, 'headband'],
	[/\bhead ?(?:phone|phones|set)\b/g, 'headphones'],
	[/\bhead ?(?:wear|dress|piece)\b/g, 'headwear'],
	[/\bknee ?(?:high|highs|socks?)\b/g, 'kneehigh'],
	[/\bthigh ?(?:high|highs)\b/g, 'kneehigh'],
	[/\bunder ?wear\b/g, 'underwear'],
	[/\beye ?patch(?:es)?\b/g, 'eyepatch'],
	[/\bneck ?(?:tie|ties)\b/g, 'necktie'],
	[/\bover ?coats?\b/g, 'overcoat'],
	[/\bsun ?glasses\b/g, 'sunglasses'],
	[/\bleg ?warmers?\b/g, 'legwarmer'],
	[/\barm ?warmers?\b/g, 'armwarmer'],
	[/\bhair ?back\b/g, 'hairback'],
	[/\bbase ?body\b/g, 'basebody'],
	[/\bcrop ?tops?\b/g, 'croptop'],
	[/\btank ?tops?\b/g, 'tanktop']
];

/** Lowercase ASCII-ish tokens, camelCase split, separators and digits removed. Japanese text is kept. */
export function normalizeName(value: string): string {
	let s = value
		.replace(/([a-z])([A-Z])/g, '$1 $2')
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[’']/g, ' ')
		.replace(/[_./\\\-|:;,()[\]{}<>+=#*~"`]+/g, ' ')
		.replace(/(\p{L})(\d)/gu, '$1 $2')
		.replace(/(\d)(\p{L})/gu, '$1 $2')
		.replace(/\b\d+\b/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	for (const [pattern, word] of COMPOUNDS) s = s.replace(pattern, word);
	return s;
}

export function tokens(value: string): string[] {
	return normalizeName(value).split(' ').filter(Boolean);
}

// Singular/plural English and Italian forms are listed explicitly; no stemming
// guesses, so "hand" never matches "handbag".
const ANATOMY_WORDS = [
	'body', 'basebody', 'skin', 'face', 'head', 'eye', 'eyes', 'eyeline', 'eyelash', 'eyelashes', 'lash', 'lashes',
	'eyebrow', 'eyebrows', 'brow', 'brows', 'iris', 'irises', 'pupil', 'sclera', 'eyewhite', 'highlight', 'mouth', 'teeth',
	'tooth', 'tongue', 'nose', 'ear', 'ears', 'hand', 'hands', 'nail', 'nails', 'nude', 'naked', 'cheek', 'lip', 'lips',
	'corpo', 'pelle', 'viso', 'faccia', 'testa', 'occhio', 'occhi', 'ciglia', 'sopracciglia', 'iride', 'bocca', 'denti',
	'lingua', 'naso', 'orecchie', 'orecchio', 'mano', 'mani', 'unghie', 'labbra', 'nudo'
];
const ANATOMY_JP = ['素体', '体', '肌', '顔', '目', '瞳', '白目', '眉', 'まつ毛', 'まつげ', '口', '歯', '舌', '耳', '手', 'ボディ', 'フェイス'];

const HAIR_WORDS = ['hair', 'hairback', 'bangs', 'fringe', 'ponytail', 'twintail', 'twintails', 'ahoge', 'braid', 'braids', 'sidehair', 'capelli', 'frangia', 'treccia', 'codino'];
const HAIR_JP = ['髪', '前髪', '後ろ髪', '横髪', 'ヘアー', 'ヘア', 'アホ毛'];

export const LAYER_WORDS: Record<GarmentLayer, string[]> = {
	outer: ['giubbotti', 'cappotti', 'felpe', 'jacket', 'jackets', 'blazer', 'coat', 'coats', 'overcoat', 'hoodie', 'parka', 'cardigan', 'cape', 'cloak', 'poncho', 'outer', 'outerwear', 'bomber', 'windbreaker', 'trenchcoat', 'shawl',
		'giacca', 'giacche', 'giubbotto', 'giubbino', 'giacchetto', 'giacchetta', 'cappotto', 'felpa', 'mantello', 'mantellina', 'scialle', 'bomber', 'piumino', 'impermeabile'],
	upper: ['maglioni', 'tops', 'top', 'croptop', 'tanktop', 'shirt', 'shirts', 'tshirt', 'tee', 'blouse', 'sweater', 'jumper', 'pullover', 'camisole', 'cami', 'vest', 'corset', 'tunic', 'sleeve', 'sleeves', 'upper', 'upperwear', 'turtleneck', 'polo',
		'maglia', 'maglie', 'maglietta', 'magliette', 'camicia', 'camicie', 'camicetta', 'canotta', 'canottiera', 'maglione', 'maglioncino', 'dolcevita', 'corsetto', 'gilet', 'tunica', 'manica', 'maniche', 'blusa'],
	lower: ['bottoms', 'bottom', 'skirt', 'skirts', 'miniskirt', 'pants', 'trousers', 'jeans', 'shorts', 'leggings', 'slacks', 'culottes', 'lower', 'lowerwear',
		'gonna', 'gonne', 'gonnellina', 'minigonna', 'pantaloni', 'pantalone', 'pantaloncini', 'shorts', 'calzoncini', 'jeans'],
	full: ['onepiece', 'dress', 'dresses', 'gown', 'robe', 'kimono', 'yukata', 'jumpsuit', 'overall', 'overalls', 'bodysuit', 'leotard', 'swimsuit', 'uniform', 'costume', 'outfit', 'suit', 'apron',
		'vestito', 'vestitino', 'abito', 'abitino', 'tuta', 'costume', 'divisa', 'uniforme', 'grembiule', 'accappatoio', 'vestaglia'],
	underwear: ['bloomers', 'bloomer', 'culotte', 'underwear', 'bra', 'bras', 'panties', 'panty', 'lingerie', 'briefs', 'boxers', 'bikini', 'undershirt', 'intimo', 'reggiseno', 'mutande', 'mutandine', 'slip', 'perizoma', 'biancheria'],
	footwear: ['stivaletti', 'shoe', 'shoes', 'boot', 'boots', 'sneaker', 'sneakers', 'heels', 'sandal', 'sandals', 'loafer', 'loafers', 'slipper', 'slippers', 'footwear', 'pumps',
		'scarpa', 'scarpe', 'scarpette', 'stivale', 'stivali', 'stivaletti', 'sandalo', 'sandali', 'ciabatte', 'pantofole', 'tacchi', 'decolte', 'mocassini'],
	hosiery: ['gambali', 'gambale', 'parastinchi', 'gaiters', 'gaiter', 'legging', 'sock', 'socks', 'stocking', 'stockings', 'tights', 'pantyhose', 'kneehigh', 'legwear', 'legwarmer', 'calza', 'calze', 'calzini', 'calzettoni', 'collant', 'parigine', 'autoreggenti', 'scaldamuscoli'],
	headwear: ['diadema', 'diademi', 'circlet', 'headpiece', 'cappelli', 'cerchietti', 'hat', 'hats', 'cap', 'caps', 'beret', 'helmet', 'crown', 'tiara', 'headband', 'hairband', 'headwear', 'hood', 'beanie', 'bonnet', 'veil',
		'cappello', 'cappellino', 'berretto', 'basco', 'casco', 'corona', 'coroncina', 'cerchietto', 'fascia', 'velo', 'cappuccio', 'cuffia'],
	handwear: ['forearm', 'armguard', 'armguards', 'parabraccio', 'glove', 'gloves', 'mitten', 'mittens', 'armwarmer', 'guanto', 'guanti', 'manicotti'],
	accessory: ['ornamento', 'ornamenti', 'pendente', 'pendenti', 'nappa', 'nappe', 'gemma', 'gemme', 'gem', 'gems', 'jewel', 'jewels', 'tassel', 'bangle', 'bangles', 'pouch', 'pouches', 'bracer', 'bracers', 'gauntlet', 'gauntlets', 'armlet', 'armlets', 'anklets', 'legband', 'tassel', 'tassels', 'borsello', 'marsupio', 'fermagli', 'forcine', 'mollette', 'fermacapelli', 'spille', 'collanina', 'ciondolo', 'catenina', 'orecchino', 'bracciali', 'polsino', 'fiocchetto', 'nastri', 'sciarpe', 'foulard', 'cinture', 'occhialini', 'giarrettiere', 'cerchietti', 'accessory', 'accessories', 'acce', 'acc', 'glasses', 'sunglasses', 'eyepatch', 'earring', 'earrings', 'piercing', 'necklace', 'choker', 'collar', 'bracelet', 'bracelets', 'ring', 'rings', 'belt', 'belts', 'ribbon', 'ribbons', 'bow', 'bows', 'scarf', 'tie', 'necktie', 'bowtie', 'bag', 'backpack', 'wing', 'wings', 'hairpin', 'clip', 'pin', 'brooch', 'badge', 'chain', 'strap', 'straps', 'garter', 'harness', 'pendant', 'headphones', 'mask', 'watch', 'ornament', 'ornaments', 'jewelry', 'jewellery', 'cuff', 'cuffs', 'armband', 'anklet', 'decoration', 'charm',
		'accessorio', 'accessori', 'occhiali', 'benda', 'orecchino', 'orecchini', 'collana', 'collane', 'collarino', 'girocollo', 'bracciale', 'braccialetto', 'braccialetti', 'anello', 'anelli', 'cintura', 'cinta', 'fiocco', 'fiocchi', 'nastro', 'nastrino', 'sciarpa', 'cravatta', 'papillon', 'borsa', 'borsetta', 'zaino', 'ali', 'forcina', 'fermaglio', 'mollettina', 'molletta', 'spilla', 'catena', 'catenina', 'giarrettiera', 'ciondolo', 'cuffie', 'maschera', 'orologio', 'polsino', 'polsini', 'cavigliera', 'gioiello', 'gioielli']
};

const LAYER_JP: Record<GarmentLayer, string[]> = {
	outer: ['上着', 'ジャケット', 'コート', 'パーカー', 'カーディガン', 'マント'],
	upper: ['トップス', 'シャツ', 'ブラウス', 'セーター', 'ニット', 'ベスト', '袖'],
	lower: ['ボトムス', 'スカート', 'ズボン', 'ショートパンツ', 'ジーンズ'],
	full: ['ワンピース', 'ドレス', '着物', '浴衣', '水着', '制服', 'スーツ'],
	underwear: ['下着', 'ブラ', 'ショーツ'],
	footwear: ['靴', 'ブーツ', 'シューズ', 'スニーカー', 'サンダル'],
	hosiery: ['靴下', 'ソックス', 'タイツ', 'ストッキング', 'ニーソ'],
	headwear: ['帽子', 'キャップ', 'ヘッドドレス', 'カチューシャ', 'ヘアバンド', '王冠'],
	handwear: ['手袋', 'グローブ'],
	accessory: ['アクセ', 'アクセサリー', '眼鏡', 'メガネ', 'リボン', 'ネックレス', 'イヤリング', 'ピアス', 'チョーカー', 'ベルト', 'ヘアピン', '髪飾り', 'マフラー', 'ネクタイ', 'バッグ', '翼', 'チェーン']
};

const GENERIC_CLOTHING = ['cloth', 'clothes', 'clothing', 'wear', 'garment', 'garments', 'apparel', 'fabric', 'vestiti', 'abiti', 'abbigliamento', 'indumento', 'indumenti'];
const GENERIC_CLOTHING_JP = ['服', '衣装', '衣服'];

function hasWord(words: readonly string[], list: readonly string[]) {
	return words.some((w) => list.includes(w));
}

export interface NameSignals {
	anatomy: boolean;
	hair: boolean;
	clothing: boolean;
	layers: GarmentLayer[];
}

/** What a single authored name says, without deciding anything yet. */
// Japanese has no spaces: match the longest words first and consume them, so
// 靴下 (socks) is not also read as 靴 (shoes) and 髪飾り is not 髪 (hair).
const JP_LEXICON: [string, GarmentLayer | 'hair' | 'anatomy' | 'clothing'][] = [
	...(Object.keys(LAYER_JP) as GarmentLayer[]).flatMap((layer) => LAYER_JP[layer].map((w) => [w, layer] as [string, GarmentLayer])),
	...HAIR_JP.map((w) => [w, 'hair'] as [string, 'hair']),
	...ANATOMY_JP.map((w) => [w, 'anatomy'] as [string, 'anatomy']),
	...GENERIC_CLOTHING_JP.map((w) => [w, 'clothing'] as [string, 'clothing'])
].sort((a, b) => b[0].length - a[0].length);

function japaneseKinds(raw: string): Set<string> {
	let rest = raw;
	const kinds = new Set<string>();
	for (const [word, kind] of JP_LEXICON) {
		if (!rest.includes(word)) continue;
		kinds.add(kind);
		rest = rest.split(word).join(' ');
	}
	return kinds;
}

// Romanized Japanese names are common in models exported from Japanese tools.
const ROMAJI: Record<string, GarmentLayer | 'hair' | 'anatomy' | 'clothing'> = {
	kutsu: 'footwear', kutsushita: 'hosiery', fuku: 'clothing', ifuku: 'clothing', isho: 'clothing', ishou: 'clothing',
	uwagi: 'outer', shitagi: 'underwear', zubon: 'lower', sukato: 'lower', sukaato: 'lower', boushi: 'headwear', bousi: 'headwear',
	megane: 'accessory', ribon: 'accessory', tebukuro: 'handwear', kami: 'hair', maegami: 'hair', ushirogami: 'hair',
	kao: 'anatomy', hada: 'anatomy', karada: 'anatomy', sotai: 'anatomy', sotai_: 'anatomy'
};

export function nameSignals(raw: string): NameSignals {
	const words = tokens(raw);
	const jp = japaneseKinds(raw);
	const romaji = new Set(words.map((w) => ROMAJI[w]).filter(Boolean));
	const layers = (Object.keys(LAYER_WORDS) as GarmentLayer[]).filter(
		(layer) => hasWord(words, LAYER_WORDS[layer]) || jp.has(layer) || romaji.has(layer)
	);
	// "Hair" inside a hair accessory name is not hair geometry.
	const hair = (hasWord(words, HAIR_WORDS) || jp.has('hair') || romaji.has('hair')) && !layers.length;
	const anatomy = hasWord(words, ANATOMY_WORDS) || jp.has('anatomy') || romaji.has('anatomy');
	const clothing = layers.length > 0 || hasWord(words, GENERIC_CLOTHING) || jp.has('clothing') || romaji.has('clothing');
	return { anatomy, hair, clothing, layers };
}

/** Garment words (any language) the user typed, mapped to layers. */
export function garmentWordsIn(text: string): { word: string; layer: GarmentLayer }[] {
	const words = tokens(text);
	const out: { word: string; layer: GarmentLayer }[] = [];
	for (const layer of Object.keys(LAYER_WORDS) as GarmentLayer[]) {
		for (const w of words) if (LAYER_WORDS[layer].includes(w)) out.push({ word: w, layer });
	}
	const jp = japaneseKinds(text);
	for (const layer of Object.keys(LAYER_WORDS) as GarmentLayer[]) if (jp.has(layer)) out.push({ word: LAYER_JP[layer][0], layer });
	return out;
}

// Italian display names for the layers' most common garments, used to turn
// English authored names into something the companion can say naturally.
const IT_NAMES: [string[], string][] = [
	[['jacket', 'jackets', 'blazer', 'bomber', 'windbreaker', 'giacca', 'giacche', 'giubbotto', 'giubbotti', 'giubbino', 'giacchetto', 'giacchetta'], 'giacca'],
	[['coat', 'coats', 'overcoat', 'trenchcoat', 'cappotto', 'cappotti', 'piumino', 'impermeabile'], 'cappotto'],
	[['hoodie', 'parka', 'felpa', 'felpe'], 'felpa'],
	[['cardigan'], 'cardigan'],
	[['cape', 'cloak', 'poncho', 'mantello', 'mantellina'], 'mantello'],
	[['tshirt', 'tee', 'maglietta', 'magliette', 'maglia', 'maglie'], 'maglietta'],
	[['shirt', 'shirts', 'blouse', 'camicia', 'camicie', 'camicetta', 'blusa'], 'camicia'],
	[['sweater', 'jumper', 'pullover', 'turtleneck', 'maglione', 'maglioni', 'maglioncino', 'dolcevita'], 'maglione'],
	[['top', 'croptop', 'tanktop', 'camisole', 'cami', 'canotta', 'canottiera'], 'top'],
	[['tops'], 'parte superiore'],
	[['vest'], 'gilet'],
	[['corset'], 'corsetto'],
	[['skirt', 'skirts', 'miniskirt', 'gonna', 'gonne', 'gonnellina', 'minigonna'], 'gonna'],
	[['pants', 'trousers', 'slacks', 'jeans', 'pantaloni', 'pantalone'], 'pantaloni'],
	[['shorts', 'pantaloncini', 'calzoncini'], 'pantaloncini'],
	[['leggings'], 'leggings'],
	[['bottoms', 'bottom'], 'parte inferiore'],
	[['onepiece', 'dress', 'dresses', 'gown', 'vestito', 'vestitino', 'abito', 'abitino'], 'vestito'],
	[['kimono', 'yukata'], 'kimono'],
	[['swimsuit', 'bikini'], 'costume da bagno'],
	[['bodysuit', 'leotard', 'jumpsuit', 'overall', 'overalls'], 'tuta'],
	[['uniform'], 'divisa'],
	[['heels', 'highheels', 'pumps', 'tacchi', 'decolte'], 'tacchi'],
	[['shoe', 'shoes', 'sneaker', 'sneakers', 'loafer', 'loafers', 'scarpa', 'scarpe', 'scarpette', 'mocassini'], 'scarpe'],
	[['boot', 'boots', 'stivale', 'stivali', 'stivaletti'], 'stivali'],
	[['sandal', 'sandals', 'sandalo', 'sandali', 'ciabatte'], 'sandali'],
	[['sock', 'socks', 'kneehigh', 'calza', 'calze', 'calzini', 'calzettoni', 'parigine'], 'calze'],
	[['stocking', 'stockings', 'tights', 'pantyhose', 'collant', 'autoreggenti'], 'collant'],
	[['hat', 'hats', 'beret', 'beanie', 'cappello', 'cappelli', 'basco', 'berretto'], 'cappello'],
	[['cap', 'caps'], 'cappellino'],
	[['headband', 'hairband', 'cerchietto', 'cerchietti', 'fascia'], 'cerchietto'],
	[['crown', 'tiara'], 'coroncina'],
	[['glove', 'gloves', 'mitten', 'mittens', 'guanto', 'guanti'], 'guanti'],
	[['glasses', 'occhiali', 'occhialini'], 'occhiali'],
	[['sunglasses'], 'occhiali da sole'],
	[['earring', 'earrings', 'piercing', 'orecchino', 'orecchini'], 'orecchini'],
	[['necklace', 'pendant', 'chain', 'collana', 'collane', 'collanina', 'ciondolo', 'catenina', 'catena'], 'collana'],
	[['choker', 'collar', 'collarino', 'girocollo'], 'collarino'],
	[['bracelet', 'bracelets', 'bangle', 'bangles', 'cuff', 'cuffs', 'armband', 'bracciale', 'bracciali', 'braccialetto', 'braccialetti', 'polsino', 'polsini'], 'bracciale'],
	[['pouch', 'pouches', 'borsello', 'marsupio'], 'borsello'],
	[['bracer', 'bracers', 'gauntlet', 'gauntlets', 'forearm', 'armguard', 'armguards', 'parabraccio'], 'parabraccio'],
	[['bloomers', 'bloomer', 'culotte'], 'culotte'],
	[['sleeve', 'sleeves', 'manica', 'maniche'], 'maniche'],
	[['strap', 'straps', 'cinturino'], 'cinturino'],
	[['tassel', 'tassels', 'nappa', 'nappe'], 'nappa'],
	[['gaiters', 'gaiter', 'gambali', 'gambale', 'parastinchi'], 'gambali'],
	[['circlet', 'headpiece', 'diadema', 'diademi'], 'diadema'],
	[['gem', 'gems', 'jewel', 'jewels', 'gemma', 'gemme'], 'gemma'],
	[['ornament', 'ornaments', 'ornamento', 'ornamenti', 'pendente', 'pendenti'], 'ornamento'],
	[['ring', 'rings', 'anello', 'anelli'], 'anello'],
	[['belt', 'belts', 'cintura', 'cinture', 'cinta'], 'cintura'],
	[['ribbon', 'ribbons', 'bow', 'bows', 'fiocco', 'fiocchi', 'fiocchetto', 'nastro', 'nastri', 'nastrino'], 'fiocco'],
	[['scarf', 'sciarpa', 'sciarpe', 'foulard'], 'sciarpa'],
	[['tie', 'necktie', 'bowtie', 'cravatta', 'papillon'], 'cravatta'],
	[['bag', 'backpack', 'borsa', 'borsetta', 'zaino'], 'borsa'],
	[['wing', 'wings'], 'ali'],
	[['hairpin', 'clip', 'pin', 'brooch', 'fermaglio', 'fermagli', 'forcina', 'forcine', 'molletta', 'mollette', 'mollettina', 'fermacapelli', 'spilla', 'spille'], 'fermaglio'],
	[['garter', 'giarrettiera', 'giarrettiere'], 'giarrettiera'],
	[['headphones'], 'cuffie'],
	[['mask'], 'maschera']
];

// Where a small part sits, to tell "Arm_Acc" from "Ankle_Acc".
const PLACES: [string[], string][] = [
	[['ankle', 'ankles', 'caviglia'], 'caviglia'], [['arm', 'arms', 'upperarm', 'braccio'], 'braccio'], [['wrist', 'wrists', 'polso'], 'polso'],
	[['leg', 'legs', 'gamba'], 'gamba'], [['thigh', 'thighs', 'coscia'], 'coscia'], [['neck', 'collo'], 'collo'], [['waist', 'hip', 'hips', 'vita'], 'vita'],
	[['skirt', 'gonna'], 'gonna'], [['head', 'testa'], 'testa'], [['hair', 'capelli'], 'capelli'], [['chest', 'breast', 'petto'], 'petto'],
	[['back', 'schiena'], 'schiena'], [['ear', 'ears', 'orecchio'], 'orecchio'], [['hand', 'hands', 'mano'], 'mano'], [['foot', 'feet', 'piede'], 'piede']
];

/** A short Italian name for an authored garment name, or '' when nothing is recognizable. */
export function italianGarmentName(raw: string): string {
	const words = tokens(raw);
	const marker = hasWord(words, ['acc', 'acce', 'accessory', 'accessories', 'accessorio', 'accessori', 'ornament', 'ornaments', 'decoration', 'charm']);
	const named = IT_NAMES.find(([list]) => hasWord(words, list))?.[1];
	if (named === 'cinturino' || marker) {
		const place = PLACES.find(([list]) => hasWord(words, list))?.[1];
		const base = named === 'cinturino' ? named : 'accessorio';
		return place ? base + ' ' + (place === 'gonna' || place === 'testa' || place === 'vita' || place === 'mano' ? 'della ' : place === 'capelli' ? 'per ' : place === 'braccio' || place === 'collo' || place === 'polso' || place === 'petto' || place === 'piede' ? 'al ' : 'alla ') + place : base;
	}
	if (named) return named;
	for (const layer of Object.keys(LAYER_WORDS) as GarmentLayer[]) {
		const hit = words.find((w) => LAYER_WORDS[layer].includes(w));
		if (hit && /[àèéìòùa-z]/.test(hit) && !/^(?:tops?|bottoms?|upper|lower|outer|acc|acce)$/.test(hit)) return hit;
	}
	return '';
}

/** Map a free-form garment label (from vision or the user) to a layer, if it names one. */
export function layerOfLabel(label: string): GarmentLayer | null {
	const words = tokens(label);
	// Prefer the most protective interpretation when a label names several garments.
	const jp = japaneseKinds(label);
	const found = (Object.keys(LAYER_WORDS) as GarmentLayer[]).filter(
		(layer) => hasWord(words, LAYER_WORDS[layer]) || jp.has(layer)
	);
	for (const layer of BASE_LAYERS) if (found.includes(layer)) return layer;
	return found[0] ?? null;
}
