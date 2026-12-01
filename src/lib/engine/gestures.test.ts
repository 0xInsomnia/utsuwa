import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { solveElbow, GESTURES } from './gestures.ts';

test('two-bone IK keeps segment lengths and bends toward the pole', () => {
	const S = new Vector3(0, 1.4, 0);
	const a = 0.28, b = 0.25;
	const T = new Vector3(-0.2, 1.75, 0.15);
	const { elbow, wrist } = solveElbow(S, T, a, b, new Vector3(-1, -1, 0));
	assert.ok(Math.abs(elbow.distanceTo(S) - a) < 1e-6);
	assert.ok(Math.abs(elbow.distanceTo(wrist) - b) < 1e-6);
	assert.ok(wrist.distanceTo(T) < 1e-6, 'reachable target is reached');
	const mid = S.clone().add(T).multiplyScalar(0.5);
	assert.ok(elbow.clone().sub(mid).dot(new Vector3(-1, -1, 0)) > 0, 'elbow on the pole side');
	// Out of reach: the arm straightens toward the target.
	const far = solveElbow(S, new Vector3(2, 1.4, 0), a, b, new Vector3(0, -1, 0));
	assert.ok(far.wrist.distanceTo(S) < a + b && far.wrist.distanceTo(S) > (a + b) * 0.99);
});

test('prototype gestures are defined with arm goals', () => {
	assert.deepEqual(GESTURES.map((g) => g.id), ['saluto', 'capelli', 'braccia_incrociate', 'indica']);
	for (const g of GESTURES) assert.ok(g.arms.length > 0 && g.hold > 0);
});
