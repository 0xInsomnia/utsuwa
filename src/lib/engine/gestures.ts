// Prototype: procedural gestures layered over the running animation, without
// authored clips. A gesture says where the hands go relative to the body
// (beside the head, in front of the chest...) and how the head and spine
// lean; a two-bone IK solves shoulder and elbow every frame, so it adapts to
// any VRM's proportions and keeps following the idle sway underneath.
// Per-bone damped springs give overlap (eyes, then head, shoulder, elbow,
// hand), a small overshoot and settle, and a smooth return to the animation.
import { Euler, Quaternion, Vector3, type Object3D } from 'three';

export type Side = 'left' | 'right';

/** Body frame and landmarks measured from the current pose each frame. */
export interface Landmarks {
	up: Vector3; right: Vector3; forward: Vector3;
	head: Vector3; neck: Vector3; chest: Vector3; hips: Vector3;
	leftShoulder: Vector3; rightShoulder: Vector3;
	/** Shoulder-to-wrist length, to scale offsets to the model's size. */
	arm: number;
}

export interface ArmGoal {
	side: Side;
	/** Where the wrist goes, as an offset from a landmark in body axes (multiples of arm length). */
	target: (lm: Landmarks, t: number) => Vector3;
	/** Direction the elbow should point toward. */
	pole: (lm: Landmarks) => Vector3;
	/** Hand local rotation (degrees, VRM 1.0 convention for the right hand). */
	hand?: [number, number, number];
	fingers?: 'relaxed' | 'point' | 'open';
}

export interface LookGoal {
	/** Rotations about the body axes, degrees: yaw > 0 turns toward the character's right,
	 *  pitch > 0 looks/leans down, roll > 0 tilts the top toward the character's right. */
	headYaw?: number; headPitch?: number; headRoll?: number;
	spineYaw?: number; spineLean?: number; spineRoll?: number;
}

export interface GestureDef {
	id: string;
	label: string;
	description: string;
	hold: number;
	arms: ArmGoal[];
	look?: LookGoal;
}

// Offsets in body space, scaled by arm length so small and tall models match.
const at = (base: (lm: Landmarks) => Vector3, r: number, u: number, f: number) => (lm: Landmarks) =>
	base(lm).clone().addScaledVector(lm.right, r * lm.arm).addScaledVector(lm.up, u * lm.arm).addScaledVector(lm.forward, f * lm.arm);
const dir = (r: number, u: number, f: number) => (lm: Landmarks) =>
	new Vector3().addScaledVector(lm.right, r).addScaledVector(lm.up, u).addScaledVector(lm.forward, f).normalize();
const wave = (fn: (lm: Landmarks) => Vector3, amp: number, hz: number) => (lm: Landmarks, t: number) =>
	fn(lm).addScaledVector(lm.right, Math.sin(t * Math.PI * 2 * hz) * amp * lm.arm);

export const GESTURES: GestureDef[] = [
	{
		id: 'saluto', label: 'Saluto', description: 'alza la mano e saluta', hold: 2.2,
		arms: [{ side: 'right', target: wave(at((lm) => lm.rightShoulder, 0.22, 0.55, 0.18), 0.1, 1.7), pole: dir(1, -1.2, -0.2), hand: [0, -10, -10], fingers: 'open' }],
		look: { headRoll: 6, headPitch: -3, spineRoll: -3 }
	},
	{
		id: 'capelli', label: 'Toccarsi i capelli', description: 'si porta una mano ai capelli', hold: 2.0,
		arms: [{ side: 'right', target: at((lm) => lm.head, 0.2, 0.06, 0.02), pole: dir(1, 0.1, 0.1), hand: [0, 0, 30], fingers: 'relaxed' }],
		look: { headRoll: -10, headPitch: 4, headYaw: -6, spineRoll: 3 }
	},
	{
		id: 'braccia_incrociate', label: 'Braccia incrociate', description: 'incrocia le braccia sul petto', hold: 2.4,
		arms: [
			{ side: 'right', target: at((lm) => lm.chest, -0.2, -0.14, 0.28), pole: dir(0.7, -1, -0.1), hand: [0, 0, -10], fingers: 'relaxed' },
			{ side: 'left', target: at((lm) => lm.chest, 0.2, -0.22, 0.25), pole: dir(-0.7, -1, -0.1), hand: [0, 0, -10], fingers: 'relaxed' }
		],
		look: { headPitch: 5, headYaw: 8, spineLean: -3 }
	},
	{
		id: 'indica', label: 'Indicare', description: 'indica qualcosa alla sua destra', hold: 2.0,
		arms: [{ side: 'right', target: at((lm) => lm.rightShoulder, 0.5, 0.18, 0.75), pole: dir(0.4, -1, 0), hand: [0, 0, 0], fingers: 'point' }],
		look: { headYaw: 28, headPitch: -2, spineYaw: 10, spineLean: 3 }
	}
];

// ---------- two-bone IK (pure, testable) ----------

/** Elbow position for a shoulder S, wrist target T, segment lengths a, b and a pole direction. */
export function solveElbow(S: Vector3, T: Vector3, a: number, b: number, pole: Vector3): { elbow: Vector3; wrist: Vector3 } {
	const toT = T.clone().sub(S);
	// Out-of-reach targets are approached along the same line.
	const d = Math.min(Math.max(toT.length(), Math.abs(a - b) + 1e-4), (a + b) * 0.999);
	const u = toT.lengthSq() > 1e-12 ? toT.normalize() : new Vector3(0, -1, 0);
	const cosA = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d)));
	// The elbow bends toward the pole, in the plane of the arm.
	const v = pole.clone().sub(u.clone().multiplyScalar(pole.dot(u)));
	if (v.lengthSq() < 1e-8) v.set(0, -1, 0).sub(u.clone().multiplyScalar(-u.y));
	v.normalize();
	const elbow = S.clone().addScaledVector(u, a * cosA).addScaledVector(v, a * Math.sqrt(1 - cosA * cosA));
	return { elbow, wrist: S.clone().addScaledVector(u, d) };
}

// ---------- runtime ----------

interface Spring { w: number; v: number; f: number; delay: number }
interface Instance { def: GestureDef; t: number; releaseAt: number; springs: Map<string, Spring>; seed: number }

const DELAY: Record<string, number> = { head: 0, neck: 0.02, spine: 0.04, chest: 0.04, upperChest: 0.04, Shoulder: 0.06, UpperArm: 0.07, LowerArm: 0.13, Hand: 0.18, finger: 0.22 };
const FREQ: Record<string, number> = { head: 1.9, neck: 1.7, spine: 1.2, chest: 1.3, upperChest: 1.3, Shoulder: 1.5, UpperArm: 1.45, LowerArm: 1.8, Hand: 2.3, finger: 2.6 };
function kind(bone: string) {
	if (/(Thumb|Index|Middle|Ring|Little)/.test(bone)) return 'finger';
	const m = /(Shoulder|UpperArm|LowerArm|Hand)$/.exec(bone);
	return m ? m[1] : bone;
}
const DAMPING = 0.72;

type BoneGetter = (name: string) => Object3D | null | undefined;

const q1 = new Quaternion(), q2 = new Quaternion(), q3 = new Quaternion(), qa = new Quaternion();
const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3();

function worldPos(o: Object3D, out = new Vector3()) { return o.getWorldPosition(out); }

export function measure(bone: BoneGetter): Landmarks | null {
	const hips = bone('hips'), neck = bone('neck'), head = bone('head'), chest = bone('upperChest') ?? bone('chest') ?? bone('spine');
	const lu = bone('leftUpperArm'), ru = bone('rightUpperArm'), rl = bone('rightLowerArm'), rh = bone('rightHand');
	if (!hips || !neck || !head || !chest || !lu || !ru || !rl || !rh) return null;
	const L = { hips: worldPos(hips), neck: worldPos(neck), head: worldPos(head), chest: worldPos(chest), leftShoulder: worldPos(lu), rightShoulder: worldPos(ru) };
	const up = L.neck.clone().sub(L.hips).normalize();
	const right = L.rightShoulder.clone().sub(L.leftShoulder);
	right.sub(up.clone().multiplyScalar(right.dot(up))).normalize();
	const forward = new Vector3().crossVectors(up, right).normalize();
	const arm = worldPos(rl).distanceTo(L.rightShoulder) + worldPos(rh).distanceTo(worldPos(rl));
	return { ...L, up, right, forward, arm };
}

/** Local rotation that turns `bone` by a world-space rotation `delta`. */
function localAfterWorldDelta(bone: Object3D, delta: Quaternion, out: Quaternion) {
	const world = bone.getWorldQuaternion(q1);
	const parent = bone.parent ? bone.parent.getWorldQuaternion(q2) : q2.identity();
	return out.copy(parent.invert()).multiply(q3.copy(delta).multiply(world));
}

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'] as const;
const SEGMENTS = ['Proximal', 'Intermediate', 'Distal'] as const;
function fingerCurl(shape: ArmGoal['fingers'], finger: string, seg: number): number {
	if (shape === 'open') return finger === 'Thumb' ? 0 : 2;
	if (shape === 'point') return finger === 'Index' ? 2 : finger === 'Thumb' ? 25 + seg * 10 : 70 + seg * 15;
	return finger === 'Thumb' ? 10 : 18 + seg * 10 + (finger === 'Little' ? 8 : 0);
}

export class GesturePlayer {
	private active: Instance[] = [];
	private vrm0 = false;
	// Bones the mixer does not animate keep last frame's gesture rotation, so
	// every touched bone is put back to its own base before the next frame is
	// layered (otherwise the offsets would accumulate frame after frame).
	private touched = new Map<Object3D, { base: Quaternion; written: Quaternion }>();

	setVersion(isVrm0: boolean) { this.vrm0 = isVrm0; }
	get playing() { return this.active.length > 0; }
	get current() { return this.active.at(-1)?.def.id ?? null; }

	play(id: string): boolean {
		const def = GESTURES.find((g) => g.id === id);
		if (!def) return false;
		for (const inst of this.active) inst.releaseAt = Math.min(inst.releaseAt, inst.t);
		this.active.push({ def, t: 0, releaseAt: 0.45 + def.hold, springs: new Map(), seed: Math.random() * 100 });
		return true;
	}
	stop() { for (const inst of this.active) inst.releaseAt = Math.min(inst.releaseAt, inst.t); }
	clear() { this.active = []; this.touched.clear(); }

	private restore() {
		for (const [node, rec] of this.touched) {
			// Untouched by the mixer since our write: go back to the base pose.
			if (node.quaternion.angleTo(rec.written) < 1e-6) node.quaternion.copy(rec.base);
			else rec.base.copy(node.quaternion);
		}
	}

	private weight(inst: Instance, bone: string, dt: number): number {
		const k = kind(bone);
		let s = inst.springs.get(bone);
		if (!s) { s = { w: 0, v: 0, f: FREQ[k] ?? 1.6, delay: DELAY[k] ?? 0.05 }; inst.springs.set(bone, s); }
		const target = inst.t >= s.delay && inst.t < inst.releaseAt + s.delay ? 1 : 0;
		const omega = Math.PI * 2 * s.f;
		// Sub-step so the spring stays stable at low frame rates.
		const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
		const h = dt / steps;
		for (let i = 0; i < steps; i++) {
			const a = omega * omega * (target - s.w) - 2 * DAMPING * omega * s.v;
			s.v += a * h;
			s.w += s.v * h;
		}
		return s.w;
	}

	/** Call after the animation mixer and before vrm.update(). */
	update(bone: BoneGetter, dt: number) {
		if (!this.active.length && !this.touched.size) return;
		dt = Math.min(dt, 0.1);
		this.restore();
		for (const inst of this.active) {
			inst.t += dt;
			this.apply(inst, bone, dt);
		}
		this.active = this.active.filter((inst) => inst.t < inst.releaseAt || [...inst.springs.values()].some((s) => Math.abs(s.w) > 1e-3 || Math.abs(s.v) > 1e-3));
		if (!this.active.length) {
			this.restore();
			this.touched.clear();
			return;
		}
		for (const [node, rec] of this.touched) rec.written.copy(node.quaternion);
	}

	private blend(node: Object3D, target: Quaternion, w: number) {
		if (!this.touched.has(node)) this.touched.set(node, { base: node.quaternion.clone(), written: node.quaternion.clone() });
		// w slightly above 1 is the spring's overshoot: extrapolate a little.
		node.quaternion.slerp(target, Math.max(0, Math.min(1.15, w)));
	}

	private apply(inst: Instance, bone: BoneGetter, dt: number) {
		const look = inst.def.look ?? {};
		let lm = measure(bone);
		if (!lm) return;
		// Spine and head first, as world-space turns about the body axes.
		const turn = (name: string, yaw = 0, pitch = 0, roll = 0) => {
			const node = bone(name);
			if (!node || (!yaw && !pitch && !roll)) return;
			const w = this.weight(inst, name, dt);
			const sway = Math.sin(inst.t * 1.3 + inst.seed) * 1.2;
			const delta = qa.setFromAxisAngle(lm!.up, (-(yaw + sway * 0.5) * Math.PI) / 180)
				.multiply(q1.setFromAxisAngle(lm!.right, (-pitch * Math.PI) / 180))
				.multiply(q2.setFromAxisAngle(lm!.forward, (roll * Math.PI) / 180));
			const target = localAfterWorldDelta(node, delta, new Quaternion());
			this.blend(node, target, w);
		};
		turn(bone('upperChest') ? 'upperChest' : 'spine', look.spineYaw, look.spineLean, look.spineRoll);
		turn('head', look.headYaw, look.headPitch, look.headRoll);
		lm = measure(bone) ?? lm;

		for (const goal of inst.def.arms) {
			const s = goal.side;
			const upper = bone(s + 'UpperArm'), lower = bone(s + 'LowerArm'), hand = bone(s + 'Hand');
			if (!upper || !lower || !hand) continue;
			const S = worldPos(upper, new Vector3()), E = worldPos(lower, new Vector3()), W = worldPos(hand, new Vector3());
			const a = S.distanceTo(E), b = E.distanceTo(W);
			// A little breathing motion so a held pose is never frozen.
			const T = goal.target(lm, inst.t)
				.addScaledVector(lm.up, Math.sin(inst.t * 2.1 + inst.seed) * 0.006 * lm.arm)
				.addScaledVector(lm.right, Math.sin(inst.t * 1.4 + inst.seed * 2) * 0.005 * lm.arm);
			const { elbow, wrist } = solveElbow(S, T, a, b, goal.pole(lm));
			// Upper arm: rotate its current direction onto the solved one.
			const dU = q1.setFromUnitVectors(v1.copy(E).sub(S).normalize(), v2.copy(elbow).sub(S).normalize());
			const upperWorld = upper.getWorldQuaternion(new Quaternion());
			const upperParent = upper.parent ? upper.parent.getWorldQuaternion(new Quaternion()) : new Quaternion();
			const newUpperWorld = dU.clone().multiply(upperWorld);
			const upperLocal = upperParent.clone().invert().multiply(newUpperWorld);
			// Lower arm: after the shoulder turn, aim the forearm at the wrist.
			const forearmNow = v3.copy(W).sub(E).applyQuaternion(dU).normalize();
			const dL = q2.setFromUnitVectors(forearmNow, v2.copy(wrist).sub(elbow).normalize());
			const lowerWorld = lower.getWorldQuaternion(new Quaternion());
			const newLowerWorld = dL.clone().multiply(dU).multiply(lowerWorld);
			const lowerLocal = newUpperWorld.clone().invert().multiply(newLowerWorld);
			this.blend(upper, upperLocal, this.weight(inst, s + 'UpperArm', dt));
			this.blend(lower, lowerLocal, this.weight(inst, s + 'LowerArm', dt));
			// Hand and fingers in local space (mirrored for the left side and VRM 0.x).
			const mirror = (s === 'left' ? -1 : 1) * (this.vrm0 ? -1 : 1);
			const hw = this.weight(inst, s + 'Hand', dt);
			if (goal.hand) {
				const [x, y, z] = goal.hand;
				const target = new Quaternion().setFromEuler(eulerDeg(x * (this.vrm0 ? -1 : 1), y * (s === 'left' ? -1 : 1), z * mirror));
				this.blend(hand, target, hw);
			}
			if (goal.fingers) {
				for (const f of FINGERS) {
					SEGMENTS.forEach((seg, i) => {
						const name = s + f + (f === 'Thumb' ? (['Metacarpal', 'Proximal', 'Distal'] as const)[i] : seg);
						const node = bone(name);
						if (!node) return;
						const curl = fingerCurl(goal.fingers, f, i);
						const target = f === 'Thumb'
							? new Quaternion().setFromEuler(eulerDeg(0, -curl * 0.6 * mirror, 0))
							: new Quaternion().setFromEuler(eulerDeg(0, 0, curl * mirror));
						this.blend(node, target, this.weight(inst, name, dt));
					});
				}
			}
		}
	}
}

function eulerDeg(x: number, y: number, z: number) {
	return new Euler((x * Math.PI) / 180, (y * Math.PI) / 180, (z * Math.PI) / 180);
}
