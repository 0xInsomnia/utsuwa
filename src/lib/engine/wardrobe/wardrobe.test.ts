import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Bone, Skeleton, SkinnedMesh } from 'three';
import { classifyName, classifyElement, isWearable, coversBody } from './classify.ts';
import { nameSignals, garmentWordsIn, layerOfLabel } from './vocabulary.ts';
import { islands, regionShares } from './geometry.ts';
import { parseExplicit, matchPhrase, enforcePolicy, explicitPlan, parsePlannerReply, isWardrobeRelevant, localComfortPlan, technicalMeshCommand, claimsChange, type PlanElement } from './plan.ts';
import { parseVisionReply } from './vision.ts';
import { effectiveClassification, parseRecord } from './persist.ts';
import { buildElements, setElementVisible, isElementVisible, structureSignature } from './registry.ts';

test('VRoid material names identify garments inside the shared Body mesh', () => {
	assert.equal(classifyName('F00_008_01_Tops_01_CLOTH', true)?.layer, 'upper');
	assert.equal(classifyName('F00_001_01_Bottoms_01_CLOTH', true)?.layer, 'lower');
	assert.equal(classifyName('F00_006_01_Shoes_01_CLOTH', true)?.layer, 'footwear');
	assert.equal(classifyName('F00_002_02_Body_00_SKIN', true)?.category, 'anatomy');
	assert.equal(classifyName('F00_000_HairBack_00_HAIR', true)?.category, 'hair');
	assert.equal(classifyName('F00_000_00_EyeHighlight_00_EYE', true)?.category, 'anatomy');
	assert.equal(classifyName('Mesh_01', true), null);
});

test('multilingual names, hair accessories and Japanese longest match', () => {
	assert.equal(classifyName('Hair_Ribbon', true)?.category, 'accessory');
	assert.equal(classifyName('靴下', true)?.layer, 'hosiery');
	assert.equal(classifyName('髪飾り', true)?.category, 'accessory');
	assert.equal(classifyName('Kutsu', true)?.layer, 'footwear');
	assert.equal(classifyName('Onepiece_Skin', true)?.category, 'mixed');
	assert.equal(nameSignals('Handbag').anatomy, false);
	assert.deepEqual(garmentWordsIn('togliti la giacca nera').map((g) => g.layer), ['outer']);
	assert.equal(layerOfLabel('giacca e top'), 'upper');
});

test('geometry: welded islands and skin-weight regions', () => {
	// Two separate quads; the first has a UV seam (duplicated vertex positions).
	const positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 5, 5, 5, 6, 5, 5, 6, 6, 5];
	const index = [0, 1, 2, 3, 4, 5, 6, 7, 8];
	assert.equal(new Set(islands(positions, index)).size, 2);
	const shares = regionShares([0, 0, 0, 0, 1, 0, 0, 0], [1, 0, 0, 0, 1, 0, 0, 0], ['feet', 'shins'], null, 2);
	assert.deepEqual(shares, { shins: 0.5, feet: 0.5 });
});

test('unnamed shells on top of an identified body are inferred from position', () => {
	const features = { triangles: 300, regions: { feet: 0.9, shins: 0.1 }, pieces: 2, largestPiece: 0.5, hasMorphTargets: false };
	const c = classifyElement({ nodeName: 'Mesh_7', meshNames: ['Mesh_7'], materialNames: ['Material.003'], features }, { bodyRegions: new Set(['feet', 'shins', 'thighs']) });
	assert.equal(c.layer, 'footwear');
	assert.equal(c.confidence, 'medium');
	const unknown = classifyElement({ nodeName: 'Mesh_7', meshNames: ['Mesh_7'], materialNames: ['Material.003'], features }, { bodyRegions: new Set() });
	assert.equal(unknown.category, 'unknown');
	assert.equal(isWearable(unknown), false);
	const body = classifyElement({ nodeName: 'Mesh_1', meshNames: [], materialNames: ['m'], features: { ...features, triangles: 9000, regions: { head: 0.1, chest: 0.2, hips: 0.1, arms: 0.1, hands: 0.1, thighs: 0.2, shins: 0.1, feet: 0.1 } } }, { bodyRegions: new Set() });
	assert.equal(body.category, 'anatomy');
});

function el(id: string, label: string, over: Partial<PlanElement> = {}): PlanElement {
	const layer = over.layer === undefined ? layerOfLabel(label) : over.layer;
	return { id, label, category: 'clothing', layer, protective: over.protective ?? layer, contains: [], visible: 'visible', initial: true, wearable: true, confidence: 'high', source: 'name', names: [], ...over };
}

test('explicit requests: polite forms, several garments, negation', () => {
	assert.deepEqual(parseExplicit('Potresti toglierti la giacca e le scarpe?').map((c) => c.phrase), ['giacca', 'scarpe']);
	assert.deepEqual(parseExplicit('togliti la giacca, poi rimettiti il cappello').map((c) => c.kind + ':' + c.phrase), ['remove:giacca', 'wear:cappello']);
	assert.deepEqual(parseExplicit('non toglierti la giacca'), []);
	assert.equal(parseExplicit('spogliati')[0].all, true);
	assert.equal(parseExplicit('take off your shoes')[0].phrase, 'shoes');
});

test('matching uses synonyms, learned labels and layers but never all accessories', () => {
	const tops = el('E5', 'parte superiore', { layer: 'upper', names: ['Body', 'F00_008_01_Tops_01_CLOTH'] });
	const shoes = el('E7', 'scarpe', { names: ['F00_006_01_Shoes_01_CLOTH'] });
	const necklace = el('E8', 'collana', { layer: 'accessory' });
	const ribbon = el('E9', 'fiocco', { layer: 'accessory' });
	const all = [tops, shoes, necklace, ribbon];
	assert.deepEqual(matchPhrase('maglia', all).map((m) => m.element.id), ['E5']);
	assert.deepEqual(matchPhrase('shoes', all).map((m) => m.element.id), ['E7']);
	assert.deepEqual(matchPhrase('orecchini', all), []);
	assert.deepEqual(matchPhrase('Tops', all).map((m) => m.element.id), ['E5']);
});

test('policy: base layers need an explicit name, merged jacket+top is not removed for "giacca"', () => {
	const merged = el('E5', 'giacca e top', { layer: 'upper', contains: ['giacca', 'top'], source: 'vision' });
	const jacket = el('E2', 'giacca', { layer: 'outer' });
	const skirt = el('E6', 'gonna');
	const elements = [merged, jacket, skirt];
	assert.equal(enforcePolicy([{ id: 'E5', visible: false }], elements, 'togliti la giacca')[0].allowed, false);
	assert.equal(enforcePolicy([{ id: 'E5', visible: false }], elements, 'togliti la giacca e il top')[0].allowed, true);
	assert.equal(enforcePolicy([{ id: 'E6', visible: false }], elements, 'hai caldo?')[0].allowed, false);
	assert.equal(enforcePolicy([{ id: 'E6', visible: false }], elements, 'togliti la gonna')[0].allowed, true);
	assert.equal(enforcePolicy([{ id: 'E2', visible: false }], elements, 'hai caldo?')[0].allowed, true);
	assert.equal(enforcePolicy([{ id: 'E2', visible: false }], elements, 'hai freddo?')[0].allowed, false);
	const hair = el('E1', 'capelli', { category: 'hair', wearable: false, layer: null });
	assert.match(enforcePolicy([{ id: 'E1', visible: false }], [hair], 'togliti i capelli')[0].reason, /corpo/);
	const alt = el('E9', 'cappello', { visible: 'hidden', initial: false });
	assert.equal(enforcePolicy([{ id: 'E9', visible: true }], [alt], 'hai freddo')[0].allowed, false);
	assert.equal(enforcePolicy([{ id: 'E9', visible: true }], [alt], 'mettiti il cappello')[0].allowed, true);
});

test('explicit plan and comfort fallback work without any LLM', () => {
	const jacket = el('E2', 'giacca', { layer: 'outer' });
	const shoes = el('E7', 'scarpe');
	const plan = explicitPlan('togliti le scarpe', [jacket, shoes]);
	assert.deepEqual(plan?.actions, [{ id: 'E7', visible: false }]);
	assert.deepEqual(explicitPlan('togliti la sciarpa', [jacket])?.unmatched, ['sciarpa']);
	assert.deepEqual(localComfortPlan('lighter', [jacket, shoes]), [{ id: 'E2', visible: false }]);
	assert.deepEqual(localComfortPlan('restore', [{ ...jacket, visible: 'hidden' }]), [{ id: 'E2', visible: true }]);
	assert.equal(isWardrobeRelevant('Parliamo di trading', [jacket]), false);
	assert.equal(isWardrobeRelevant('che caldo oggi', [jacket]), false);
	assert.equal(isWardrobeRelevant('che caldo oggi, togliti la giacca', [jacket]), true);
	assert.deepEqual(technicalMeshCommand('nascondi mesh Bodybaked_4'), { name: 'Bodybaked_4', visible: false });
	assert.equal(claimsChange('Ecco fatto, mi sono tolta la giacca!'), true);
	assert.equal(claimsChange('Ciao, come stai?'), false);
	assert.equal(claimsChange('Mi dispiace, non l ho fatto: la giacca va tolta solo se lo chiedi.'), false);
	assert.equal(claimsChange('Non mi sono tolta nulla. Ho tolto però le scarpe!'), true);
});

test('planner replies are parsed leniently from any model', () => {
	const elements = [el('E2', 'giacca', { layer: 'outer' }), el('E7', 'scarpe')];
	const think = '<think>vediamo</think>Ecco: ```json\n{"azioni":[{"id":"e2","visibile":false},{"elemento":"scarpe","azione":"nascondi"},],"motivo":"caldo"}\n``` fine';
	assert.deepEqual(parsePlannerReply(think, elements).actions, [{ id: 'E2', visible: false }, { id: 'E7', visible: false }]);
	assert.equal(parsePlannerReply('Non so', elements).ok, false);
	assert.deepEqual(parsePlannerReply('{"actions":[{"id":"E99","visible":true}]}', elements).actions, []);
});

test('vision replies: offered cells only, merged garments, mixed parts', () => {
	const cells = [{ cell: 1, id: 'E5', nodeName: 'Body', materialName: 'Tops', regions: {}, triangles: 10 }, { cell: 2, id: 'E6', nodeName: 'Body', materialName: 'Bottoms', regions: {}, triangles: 10 }, { cell: 3, id: 'E9', nodeName: 'X', materialName: 'Y', regions: {}, triangles: 10 }];
	const reply = 'Sure! {"cells":[{"cell":1,"type":"clothing","items":["giacca","top"],"label":"giacca e top","colors":"nero"},{"cell":2,"type":"abbigliamento","items":["gonna"]},{"cell":3,"type":"mixed","items":["vestito"]},{"cell":7,"type":"clothing"}]}';
	const parsed = parseVisionReply(reply, cells, 1);
	assert.equal(parsed.ok, true);
	assert.deepEqual(parsed.results.map((r) => [r.id, r.stored?.category, r.stored?.layer]), [['E5', 'clothing', 'upper'], ['E6', 'clothing', 'lower'], ['E9', 'mixed', 'full']]);
	assert.deepEqual(parsed.results[0].stored?.contains, ['giacca', 'top']);
	assert.equal(parseVisionReply('garbage', cells).ok, false);
});

test('stored identifications: user wins, vision refines but cannot contradict explicit names', () => {
	const auto = classifyName('F00_008_01_Tops_01_CLOTH', true)!;
	const vision = { category: 'clothing' as const, layer: 'outer' as const, label: 'giacca e top', contains: ['giacca', 'top'], confidence: 'high' as const, source: 'vision' as const, reason: '', at: 0 };
	const merged = effectiveClassification(auto, vision);
	assert.equal(merged.label, 'giacca e top');
	assert.equal(coversBody(merged), true, 'the merged top keeps the part protective');
	// VRoid "Tops" that the image shows to be only a jacket is an outer layer.
	const jacketOnly = effectiveClassification(auto, { ...vision, label: 'giacca', contains: [] });
	assert.equal(jacketOnly.layer, 'outer');
	assert.equal(coversBody(jacketOnly), false);
	const wrong = effectiveClassification(auto, { ...vision, category: 'anatomy' });
	assert.equal(wrong.category, 'clothing');
	assert.equal(effectiveClassification(auto, { ...vision, source: 'user', category: 'accessory', label: 'mantello' }).label, 'mantello');
	const record = parseRecord(JSON.stringify({ v: 3, signature: 's', elements: { 'Body|Tops': vision, bad: { category: 'x' } }, examined: ['Body|Tops'] }), 's');
	assert.deepEqual(Object.keys(record.elements), ['Body|Tops']);
	assert.equal(parseRecord('{', 's').examined.length, 0);
	assert.equal(parseRecord(JSON.stringify({ v: 3, signature: 'other' }), 's').elements['Body|Tops'], undefined);
});

// A VRoid-like scene: one "Body" node with skin and cloth primitives sharing a skeleton.
function vroidLike() {
	const root = new Group(); root.name = 'VRM';
	const hips = new Bone(); hips.name = 'J_Bip_C_Hips';
	const foot = new Bone(); foot.name = 'J_Bip_L_Foot'; hips.add(foot);
	const skirtBone = new Bone(); skirtBone.name = 'J_Sec_Skirt'; hips.add(skirtBone);
	root.add(hips);
	const skeleton = new Skeleton([hips, foot, skirtBone]);
	const quad = (boneIndex: number) => {
		const g = new BufferGeometry();
		g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
		g.setIndex([0, 1, 2, 0, 2, 3]);
		g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(16).fill(boneIndex), 4));
		g.setAttribute('skinWeight', new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4));
		return g;
	};
	const body = new Group(); body.name = 'Body'; root.add(body);
	const make = (name: string, material: string, bone: number, outline = false) => {
		const mats = outline ? [new MeshBasicMaterial({ name: material }), new MeshBasicMaterial({ name: material + ' (Outline)' })] : new MeshBasicMaterial({ name: material });
		const m = new SkinnedMesh(quad(bone), mats); m.name = name; m.bind(skeleton); body.add(m); return m;
	};
	make('Bodybaked', 'F00_000_00_Body_00_SKIN', 0);
	make('Bodybaked_1', 'F00_000_00_Body_00_SKIN', 1);
	make('Bodybaked_2', 'F00_001_01_Bottoms_01_CLOTH', 2, true);
	make('Bodybaked_3', 'F00_006_01_Shoes_01_CLOTH', 1, true);
	const hidden = new Group(); hidden.name = 'AltOutfit'; hidden.visible = false; root.add(hidden);
	const cape = new Mesh(quad(0), new MeshBasicMaterial({ name: 'Cape' })); cape.name = 'Cape'; hidden.add(cape);
	const scarf = new Mesh(quad(0), new MeshBasicMaterial({ name: 'Scarf' })); scarf.name = 'Scarf'; hidden.add(scarf);
	const human: Record<string, { node: Object3D }> = { hips: { node: hips }, leftFoot: { node: foot } };
	const vrm = { scene: root, humanoid: { humanBones: human, getRawBoneNode: (n: string) => human[n]?.node ?? null } };
	return { vrm: vrm as unknown as import('@pixiv/three-vrm').VRM, root };
}

test('registry groups primitives by node+material and toggles only the requested element', () => {
	const { vrm, root } = vroidLike();
	const elements = buildElements(vrm);
	const byMat = (m: string) => elements.find((e) => e.materialName === m)!;
	assert.equal(elements.filter((e) => e.nodeName === 'Body').length, 3, 'two skin primitives are one element');
	assert.equal(byMat('F00_000_00_Body_00_SKIN').meshes.length, 2);
	assert.equal(byMat('F00_006_01_Shoes_01_CLOTH').auto.layer, 'footwear');
	assert.equal(byMat('F00_001_01_Bottoms_01_CLOTH').features.regions.hips, 1, 'secondary skirt bone resolves to hips');
	const shoes = byMat('F00_006_01_Shoes_01_CLOTH');
	const result = setElementVisible(shoes, false, elements, root);
	assert.deepEqual(result, { ok: true, before: 'visible', after: 'hidden', sideEffects: [] });
	assert.equal(isElementVisible(byMat('F00_000_00_Body_00_SKIN'), root), true);
	// Showing one garment of a hidden alternative outfit does not reveal its siblings.
	const cape = byMat('Cape');
	assert.equal(cape.initial, false);
	const shown = setElementVisible(cape, true, elements, root);
	assert.equal(shown.ok, true);
	assert.equal(isElementVisible(byMat('Scarf'), root), false);
	assert.equal(structureSignature(elements), structureSignature(buildElements(vroidLike().vrm)));
});

test('skin-weight shares separate jackets, skirts and full garments', async () => {
	const { layerFromRegions } = await import('./classify.ts');
	assert.equal(layerFromRegions({ hips: 0.7, chest: 0.2, thighs: 0.1 }), 'lower');
	assert.equal(layerFromRegions({ chest: 0.45, arms: 0.4, hips: 0.1, thighs: 0.05 }), 'upper');
	assert.equal(layerFromRegions({ chest: 0.4, hips: 0.3, thighs: 0.3 }), 'full');
	assert.equal(layerFromRegions({ shins: 0.6, feet: 0.3, thighs: 0.1 }), 'hosiery');
	assert.equal(layerFromRegions({ feet: 0.9, shins: 0.1 }), 'footwear');
	assert.equal(layerFromRegions({}), null);
});

test('vision may turn a VRoid hair material into an accessory, never skin into clothing', () => {
	const hair = classifyName('F00_000_Hair_00_HAIR_03', true)!;
	const clip = { category: 'accessory' as const, layer: 'accessory' as const, label: 'fermagli e stelline', contains: [], confidence: 'high' as const, source: 'vision' as const, reason: '', at: 0 };
	assert.equal(effectiveClassification(hair, clip).category, 'accessory');
	const skin = classifyName('F00_000_00_Body_00_SKIN', true)!;
	assert.equal(effectiveClassification(skin, { ...clip, category: 'clothing', layer: 'upper' }).category, 'anatomy');
});

test('Italian plurals and synonyms reach learned labels; plain questions need no planner', async () => {
	const { isQuestionOnly, comfortIntent } = await import('./plan.ts');
	const clips = el('E16', 'fermagli e stelline per capelli', { layer: 'accessory', category: 'accessory' });
	const jacket = el('E11', 'giacca da baseball', { layer: 'outer' });
	assert.deepEqual(matchPhrase('forcine', [clips, jacket]).map((m) => m.element.id), ['E16']);
	assert.deepEqual(matchPhrase('giubbotto', [clips, jacket]).map((m) => m.element.id), ['E11']);
	assert.deepEqual(matchPhrase('jacket', [clips, jacket]).map((m) => m.element.id), ['E11']);
	assert.equal(isQuestionOnly('Che cosa indossi oggi?'), true);
	assert.equal(isQuestionOnly('Hai caldo?'), false);
	assert.equal(isQuestionOnly('Ti togli la giacca?'), false);
	assert.equal(comfortIntent('Vestiti!'), 'restore');
});

test('generic shared materials defer to specific mesh names (Candace-style models)', () => {
	const f = { triangles: 300, regions: {}, pieces: 1, largestPiece: 1, hasMorphTargets: false };
	const c = (node: string, mat: string) => classifyElement({ nodeName: node, meshNames: [node], materialNames: [mat], features: f }, { bodyRegions: new Set() });
	assert.deepEqual([c('Heels', 'Candace_clothes_1').layer, c('Heels', 'Candace_clothes_1').label, c('Heels', 'Candace_clothes_1').confidence], ['footwear', 'tacchi', 'high']);
	assert.equal(c('Skirt', 'Candace_clothes_3').layer, 'lower');
	assert.equal(c('Skirt_Acc', 'Candace_clothes_2').category, 'accessory');
	assert.equal(c('Skirt_Acc', 'Candace_clothes_2').label, 'accessorio della gonna');
	assert.equal(c('Ankle_Acc', 'Candace_clothes_1').label, 'accessorio alla caviglia');
	assert.equal(c('Bloomers', 'Candace_clothes_1').layer, 'underwear');
	assert.equal(c('Bangle', 'Candace_clothes_2').label, 'bracciale');
	assert.equal(c('Body', 'Candace_Body').category, 'anatomy');
});

test('a learned label beats the shared node name ("Skirt" node holding a top)', () => {
	const skirt = el('E21', 'gonna lunga a pannelli', { layer: 'lower', source: 'vision', names: ['Skirt', 'Candace_clothes_3'] });
	const top = el('E20', 'top bianco e viola con fascia in vita', { layer: 'upper', contains: ['top', 'fascia'], source: 'vision', names: ['Skirt', 'Candace_clothes_1'] });
	const charms = el('E19', 'pendenti dorati', { layer: 'accessory', category: 'accessory', source: 'vision', names: ['Skirt', 'Candace_clothes_2'] });
	assert.deepEqual(matchPhrase('gonna', [skirt, top, charms]).map((m) => m.element.id), ['E21']);
	assert.deepEqual(matchPhrase('pendenti', [skirt, top, charms]).map((m) => m.element.id), ['E19']);
	// Without any learned label the node name still finds the part.
	const named = el('E22', 'gonna', { layer: 'lower', names: ['Skirt'] });
	assert.deepEqual(matchPhrase('skirt', [named]).map((m) => m.element.id), ['E22']);
});

test('accessories of the same node follow their garment, other garments do not', async () => {
	const { withAttachedAccessories } = await import('./plan.ts');
	const skirt = el('E21', 'gonna lunga', { layer: 'lower', node: 'Skirt' });
	const charms = el('E19', 'pendenti dorati', { layer: 'accessory', category: 'accessory', node: 'Skirt' });
	const top = el('E20', 'top', { layer: 'upper', node: 'Skirt' });
	const bangle = el('E7', 'bracciale', { layer: 'accessory', category: 'accessory', node: 'Bangle' });
	const all = [skirt, charms, top, bangle];
	const out = withAttachedAccessories(enforcePolicy([{ id: 'E21', visible: false }], all, 'togliti la gonna'), all);
	assert.deepEqual(out.filter((d) => d.allowed).map((d) => d.action.id), ['E21', 'E19']);
	const refused = withAttachedAccessories(enforcePolicy([{ id: 'E21', visible: false }], all, 'hai caldo?'), all);
	assert.deepEqual(refused.filter((d) => d.allowed), []);
});

test('everyday sentences do not start a wardrobe turn; clear clothing requests do', () => {
	const jacket = el('E2', 'giacca', { layer: 'outer' });
	const dress = el('E3', 'abito', { layer: 'full' });
	const all = [jacket, dress];
	const everyday = [
		'Ciao, come stai oggi?', 'Oggi fa caldo, sono stanco', 'Abito a Milano da due anni', 'Devo mettere in ordine la casa',
		'Che freddo stamattina', 'Mettiti comoda e raccontami qualcosa', 'Rilassati un attimo', 'Sono al top oggi',
		'Leva quella musica', 'Toglimi un dubbio', 'Levati dai piedi', 'Togliti il pensiero', 'Ho cambiato lavoro',
		'I tempi sono cambiati', 'Ho vinto la borsa di studio', 'Guardo l orologio e sono già le dieci', 'Hai un bel look',
		'Metto le mani avanti', 'Ti va di cambiare argomento?', 'È una fascia oraria comoda'
	];
	for (const s of everyday) assert.equal(isWardrobeRelevant(s, all), false, s);
	const requests = [
		'Togliti la giacca', 'Potresti toglierti le scarpe?', 'Spogliati', 'Rivestiti', 'Cambiati, per favore', 'Fa caldo, togliti qualcosa',
		'Mettiti qualcosa di elegante', 'Toglitela', 'Rimettiti il cappello', 'Che bel vestito', 'Come sei vestita oggi?', 'Copriti, fa freddo',
		'Togli l abito', 'Mi piace il tuo abito', 'Cambia outfit', 'Indossa la gonna', 'Take off your jacket', 'Mettiti il top', 'nascondi mesh Body'
	];
	for (const s of requests) assert.equal(isWardrobeRelevant(s, all), true, s);
	// A short follow-up counts only after a clothing exchange.
	assert.equal(isWardrobeRelevant('sì, toglila', all, 'Vuoi che mi tolga la giacca?'), true);
	assert.equal(isWardrobeRelevant('sì, toglila', all, 'Metto un po di musica?'), false);
});
