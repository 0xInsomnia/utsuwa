import test from 'node:test';
import assert from 'node:assert/strict';
import { selectAvatarBehavior, chooseBehaviorClip } from './avatar-behavior.ts';
const idle = { speaking: false, thinking: false, listening: false, typing: false, inactiveMs: 0 };
test('actual input selects behavior in priority order', () => {
	assert.equal(selectAvatarBehavior(idle), 'idle');
	assert.equal(selectAvatarBehavior({...idle, inactiveMs:45000}), 'waiting');
	assert.equal(selectAvatarBehavior({...idle, typing:true}), 'listening');
	assert.equal(selectAvatarBehavior({...idle, listening:true, thinking:true}), 'thinking');
	assert.equal(selectAvatarBehavior({...idle, thinking:true, speaking:true}), 'speaking');
});
test('speaking variations avoid immediate repetition and respect a custom thinking clip', () => {
	const first = chooseBehaviorClip('speaking', null, () => 0);
	assert.notEqual(chooseBehaviorClip('speaking', first, () => 0), first);
	assert.equal(chooseBehaviorClip('thinking', null, () => 0, 'blob:custom'), 'blob:custom');
	assert.equal(chooseBehaviorClip('idle', null), null);
});
