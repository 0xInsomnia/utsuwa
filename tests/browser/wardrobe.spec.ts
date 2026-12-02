import { expect, test, type Page, type Route } from '@playwright/test';
import { openApp, snap, waitForHydration } from './helpers';

// The wardrobe must work with models that have no function calling: every
// request below is a plain chat completion and none may carry `tools`.
// Provider replies are scripted; what is verified is the app's own work on the
// real bundled VRoid model (AvatarSample_B), whose clothes are primitives of
// the same "Body" mesh as the skin.

type Body = { messages: { role: string; content: string | { type: string; text?: string }[] }[]; tools?: unknown[] };
const textOf = (c: Body['messages'][number]['content']) => (typeof c === 'string' ? c : c.map((p) => p.text ?? '').join('\n'));

// Scripted vision: what the bundled model's parts look like on the sheet,
// answered per offered cell (the app numbers cells and lists their materials).
function visionReply(user: string) {
	const cells = [...user.matchAll(/^(\d+)\. nodo "[^"]*", materiale "([^"]*)"/gm)].map(([, cell, material]) => {
		const n = Number(cell);
		if (material.includes('Body_00_SKIN')) return { cell: n, type: 'mixed', items: ['top', 'pantaloncini', 'calze'], label: 'corpo con top, pantaloncini e calze dipinti', certain: true };
		if (material.includes('Tops')) return { cell: n, type: 'clothing', items: ['giacca'], label: 'giacca da baseball', colors: 'blu scuro, bianco', certain: true };
		if (material.includes('Bottoms')) return { cell: n, type: 'clothing', items: ['gonna'], label: 'gonna a pieghe rosa', certain: true };
		if (material.includes('Shoes')) return { cell: n, type: 'clothing', items: ['scarpe'], label: 'sneakers nere', certain: true };
		if (material.includes('HAIR_03')) return { cell: n, type: 'accessory', items: ['fermaglio'], label: 'fermagli e stelline', certain: true };
		return { cell: n, type: 'hair', label: 'capelli' };
	});
	return JSON.stringify({ cells });
}

interface Mock { requests: { kind: string; body: Body }[]; liar: boolean; planner: (user: string) => string }

async function mockProvider(page: Page, mock: Mock) {
	const sse = (text: string) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\ndata: [DONE]\n\n`;
	await page.route('http://mock-llm.test:1234/**', async (route: Route) => {
		const request = route.request();
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
		if (request.url().endsWith('/models')) return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { data: [{ id: 'mock-model' }] } });
		const body = request.postDataJSON() as Body;
		const system = textOf(body.messages[0].content);
		const user = textOf(body.messages[body.messages.length - 1].content);
		let kind = 'chat', reply: string;
		if (system.includes('You identify the parts of a 3D avatar')) { kind = 'vision'; reply = visionReply(user); }
		else if (system.includes('Sei il modulo che gestisce il guardaroba')) { kind = 'planner'; reply = mock.planner(user); }
		else if (Array.isArray(body.messages[body.messages.length - 1].content)) { kind = 'appearance'; reply = 'Capelli viola, giacca e gonna rosa.'; }
		else {
			const done = [...system.matchAll(/- FATTO: (.*)/g)].map((m) => m[1]);
			const refused = [...system.matchAll(/- NON (?:FATTO|TROVATO): (.*)/g)].map((m) => m[1]);
			reply = mock.liar ? 'Ecco fatto, mi sono tolta tutto quello che volevi!' : done.length ? 'Ho ' + done.join(' e ') + '.' : refused.length ? 'Non posso: ' + refused.join('; ') : 'Ciao!';
		}
		mock.requests.push({ kind, body });
		await route.fulfill({ headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: sse(reply) });
	});
	await page.evaluate(async () => {
		const { modulesStore } = await import(/* @vite-ignore */ String('/src/lib/stores/modules.svelte.ts'));
		const { settingsStore } = await import(/* @vite-ignore */ String('/src/lib/stores/settings.svelte.ts'));
		settingsStore.setProviderConfig('lmstudio', { baseUrl: 'http://mock-llm.test:1234/v1', visionOverrides: { 'mock-model': true } });
		await modulesStore.setModuleSettings('consciousness', { activeProvider: 'lmstudio', activeModel: 'mock-model' });
		await modulesStore.setModuleEnabled('consciousness', true);
		const { eventsApi } = await import(/* @vite-ignore */ String('/src/lib/engine/events.ts'));
		const { allEvents } = await import(/* @vite-ignore */ String('/src/lib/data/events/index.ts'));
		await eventsApi.recordCompletedEvent(allEvents.find((e: { id: string }) => e.id === 'first_conversation'));
	});
}

type Item = { material: string; visible: string; category: string; label: string; source: string };
async function wardrobe(page: Page): Promise<{ items: Item[]; drawn: Record<string, boolean> }> {
	return page.evaluate(async () => {
		const { wardrobeStore } = await import(/* @vite-ignore */ String('/src/lib/stores/wardrobe.svelte.ts'));
		const { vrmStore } = await import(/* @vite-ignore */ String('/src/lib/stores/vrm.svelte.ts'));
		// Read the drawn state from the three.js scene itself, not the store.
		const drawn: Record<string, boolean> = {};
		vrmStore.vrm.scene.traverse((o: { isMesh?: boolean; visible: boolean; parent: unknown; material: { name: string } | { name: string }[] }) => {
			if (!o.isMesh) return;
			let n: { visible: boolean; parent: unknown } | null = o, shown = true;
			while (n) { if (!n.visible) { shown = false; break; } if (n === vrmStore.vrm.scene) break; n = n.parent as typeof n; }
			const name = (Array.isArray(o.material) ? o.material[0] : o.material).name;
			drawn[name] = (drawn[name] ?? true) && shown;
		});
		return {
			items: wardrobeStore.items.map((i: { materialName: string; visible: string; classification: { category: string; label: string; source: string } }) => ({ material: i.materialName, visible: i.visible, category: i.classification.category, label: i.classification.label, source: i.classification.source })),
			drawn
		};
	});
}

async function say(page: Page, text: string) {
	const before = await page.locator('.message.assistant').count();
	const box = page.getByRole('textbox', { name: 'Message', exact: true });
	await box.fill(text);
	await box.press('Enter');
	await expect(page.locator('.message.assistant')).toHaveCount(before + 1, { timeout: 60_000 });
	await expect.poll(() => page.evaluate(async () => (await import(/* @vite-ignore */ String('/src/lib/stores/chat.svelte.ts'))).chatStore.isLoading), { timeout: 60_000 }).toBe(false);
	return (await page.locator('.message.assistant').last().innerText()).trim();
}

const SHOES = 'F00_006_01_Shoes_01_CLOTH';
const SKIN = 'F00_000_00_Body_00_SKIN';
const JACKET = 'F00_008_01_Tops_01_CLOTH';

test('VRoid clothes inside the Body mesh are identified, changed and verified without function calling', { tag: '@avatar' }, async ({ page }) => {
	test.setTimeout(240_000);
	await openApp(page, { chatDisplayMode: 'sidebar' });
	const mock: Mock = { requests: [], liar: false, planner: () => '{"azioni":[]}' };
	await mockProvider(page, mock);
	const initial = await wardrobe(page);
	expect(initial.items.find((i) => i.material === SHOES)?.category).toBe('clothing');
	expect(initial.items.find((i) => i.material === SKIN)?.category).toBe('anatomy');
	await snap(page, 'wardrobe-before.png');

	// Explicit known clothing can change while unknown parts are learned in the background.
	const reply = await say(page, 'Togliti le scarpe');
	const after = await wardrobe(page);
	expect(after.drawn[SHOES]).toBe(false);
	expect(after.drawn[SKIN]).toBe(true);
	await expect.poll(async () => (await wardrobe(page)).items.find((i) => i.material === JACKET), { timeout: 60_000 })
		.toMatchObject({ label: 'giacca da baseball', source: 'vision' });
	expect(reply).toMatch(/scarpe|sneakers nere/);
	await snap(page, 'wardrobe-after-shoes.png');

	// Small talk about the weather is not a wardrobe request: no planner call,
	// so the reply is not delayed, and nothing changes.
	mock.planner = (user) => JSON.stringify({ azioni: [{ id: /^(E\d+) \| "giacca da baseball"/m.exec(user)![1], visibile: false }] });
	const plannerCalls = () => mock.requests.filter((r) => r.kind === 'planner').length;
	const beforeSmallTalk = plannerCalls();
	await say(page, 'Che caldo oggi, eh?');
	expect(plannerCalls()).toBe(beforeSmallTalk);
	expect((await wardrobe(page)).drawn[JACKET]).toBe(true);

	// A jacket is an outer layer: a comfort request may remove it through the planner.
	await say(page, 'Che caldo, togliti qualcosa');
	expect(plannerCalls()).toBe(beforeSmallTalk + 1);
	expect((await wardrobe(page)).drawn[JACKET]).toBe(false);

	// The top is painted on the body texture: it is reported, never removed.
	const refusal = await say(page, 'Togliti il top');
	expect(refusal).toMatch(/non è separabile|geometria del corpo/);
	expect((await wardrobe(page)).drawn[SKIN]).toBe(true);

	await say(page, 'Rivestiti');
	const restored = await wardrobe(page);
	expect(restored.drawn[SHOES]).toBe(true);
	expect(restored.drawn[JACKET]).toBe(true);

	// Body and hair materials fill two sheets; nothing is analyzed twice.
	expect(mock.requests.filter((r) => r.kind === 'vision').length).toBeGreaterThan(0);
	const visionCalls = mock.requests.filter((r) => r.kind === 'vision').length;
	for (const r of mock.requests) expect(r.body.tools ?? []).toEqual([]);

	// Identifications are saved for this VRM: no second visual analysis after a reload.
	await page.reload();
	await waitForHydration(page);
	await expect.poll(async () => (await wardrobe(page).catch(() => ({ items: [] as Item[] }))).items.find((i) => i.material === JACKET)?.source, { timeout: 60_000 }).toBe('vision');
	await page.waitForTimeout(6000);
	expect(mock.requests.filter((r) => r.kind === 'vision')).toHaveLength(visionCalls);
});

test('a reply that claims an unexecuted change is corrected', { tag: '@avatar' }, async ({ page }) => {
	test.setTimeout(180_000);
	await openApp(page, { chatDisplayMode: 'sidebar' });
	const mock: Mock = { requests: [], liar: true, planner: () => '{"azioni":[]}' };
	await mockProvider(page, mock);
	const reply = await say(page, 'Mettiti il cappello');
	expect(reply).toContain('nessun capo è stato effettivamente cambiato');
	const state = await wardrobe(page);
	expect(Object.values(state.drawn).every(Boolean)).toBe(true);
});
