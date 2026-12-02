import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyAppearanceQuery, readAppearanceObservation } from './avatar-appearance.ts';
test('appearance questions are scoped to avatar requests', () => {
	for (const text of ['Descriviti', 'Che colore hanno i tuoi occhi?', 'Come sono i tuoi capelli?', 'E gli occhi?', 'Cosa indossi?', 'Guardati']) assert.equal(classifyAppearanceQuery(text).appearance,true,text);
	for (const text of ['Come va?', 'Che colore preferisci?', 'Parliamo di trading', 'Come si tagliano i capelli?', 'Sei al top oggi', 'Un telefono top di gamma']) assert.equal(classifyAppearanceQuery(text).appearance,false,text);
	assert.equal(classifyAppearanceQuery('Guardati').refresh,true);
});
test('cache never crosses revision or vision provider', () => {
	const entry = {revision: 2, provider: 'a:model', text: 'capelli viola'};
	assert.equal(readAppearanceObservation(entry,2,'a:model'),'capelli viola');
	assert.equal(readAppearanceObservation(entry,3,'a:model'),'');
	assert.equal(readAppearanceObservation(entry,2,'b:model'),'');
	assert.equal(readAppearanceObservation(null,2,'a:model'),'');
});
