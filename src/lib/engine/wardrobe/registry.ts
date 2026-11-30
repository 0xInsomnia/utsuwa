// Live inventory of a loaded VRM. glTF splits every material of a mesh into
// its own three.js Mesh (VRoid puts skin, tops, bottoms and shoes inside one
// "Body" mesh), so one wardrobe element is "node + material": that is the
// finest unit the file authored, and toggling it never touches the skin
// primitives that share the same node.
import type { Material, Mesh, Object3D, SkinnedMesh } from 'three';
import type { VRM } from '@pixiv/three-vrm';
import { islands, mergeShares, regionOfHumanBone, regionShares, mainRegions, type BodyRegion, type GeometryFeatures } from './geometry.ts';
import { classifyElement, type Classification } from './classify.ts';

export interface WardrobeElement {
	/** Short id for prompts and logs, stable for one load (E1, E2...). */
	id: string;
	/** Persistent key: node name + material name (+ occurrence). */
	key: string;
	nodeName: string;
	materialName: string;
	meshNames: string[];
	meshes: Mesh[];
	triangles: number;
	features: GeometryFeatures;
	initial: boolean;
	/** From names and geometry, recomputed on every load. */
	auto: Classification;
}

export interface GltfAssociations {
	json?: { meshes?: { name?: string }[]; nodes?: { name?: string; mesh?: number }[] };
	associations?: Map<Object3D, { meshes?: number; primitives?: number; nodes?: number }>;
}

function materialsOf(mesh: Mesh): Material[] {
	return (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(Boolean) as Material[];
}

function baseMaterialName(mesh: Mesh): string {
	const names = materialsOf(mesh).map((m) => m.name || '').filter((n) => !/\(outline\)\s*$/i.test(n));
	return names[0] || materialsOf(mesh)[0]?.name || '';
}

function triangleCount(mesh: Mesh): number {
	const g = mesh.geometry;
	return Math.floor((g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3);
}

/** The authored node that owns a primitive: the multi-material group, or the mesh itself. */
function ownerOf(mesh: Mesh, root: Object3D, gltf?: GltfAssociations): { name: string; object: Object3D } {
	const assoc = gltf?.associations?.get(mesh);
	const parent = mesh.parent;
	if (assoc?.primitives !== undefined && parent && parent !== root) {
		const parentAssoc = gltf?.associations?.get(parent);
		const nodeName = parentAssoc?.nodes !== undefined ? gltf?.json?.nodes?.[parentAssoc.nodes]?.name : undefined;
		if (nodeName) return { name: nodeName, object: parent };
	}
	if (assoc?.nodes !== undefined) {
		const name = gltf?.json?.nodes?.[assoc.nodes]?.name;
		if (name) return { name, object: mesh };
	}
	// Without loader metadata: GLTFLoader puts multi-primitive meshes under a
	// Group made only of meshes.
	if (parent && parent !== root && (parent as { isGroup?: boolean }).isGroup && parent.children.length > 1 && parent.children.every((c) => (c as Mesh).isMesh)) {
		return { name: parent.name || mesh.name, object: parent };
	}
	return { name: mesh.name || parent?.name || 'Mesh', object: mesh };
}

function boneRegions(mesh: Mesh, humanByNode: Map<Object3D, string>): (BodyRegion | null)[] {
	const skinned = mesh as SkinnedMesh;
	if (!skinned.isSkinnedMesh || !skinned.skeleton) return [];
	return skinned.skeleton.bones.map((bone) => {
		let node: Object3D | null = bone;
		while (node) {
			const human = humanByNode.get(node);
			if (human) return regionOfHumanBone(human);
			node = node.parent;
		}
		return null;
	});
}

function meshFeatures(mesh: Mesh, humanByNode: Map<Object3D, string>): { shares: ReturnType<typeof regionShares>; tris: number; pieces: number; largest: number; morph: boolean } {
	const g = mesh.geometry;
	const pos = g.attributes.position;
	const index = g.index?.array ?? null;
	const tris = triangleCount(mesh);
	const shares = regionShares(
		(g.attributes.skinIndex?.array as ArrayLike<number> | undefined) ?? null,
		(g.attributes.skinWeight?.array as ArrayLike<number> | undefined) ?? null,
		boneRegions(mesh, humanByNode),
		index,
		pos?.count ?? 0
	);
	let pieces = 1, largest = 1;
	if (pos && index && index.length <= 600_000 && pos.itemSize === 3 && !(pos as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) {
		const roots = islands(pos.array as ArrayLike<number>, index);
		const counts = new Map<number, number>();
		for (const r of roots) counts.set(r, (counts.get(r) ?? 0) + 1);
		pieces = counts.size;
		largest = roots.length ? Math.max(...counts.values()) / roots.length : 1;
	}
	return { shares, tris, pieces, largest, morph: !!g.morphAttributes?.position?.length };
}

export function humanBoneNodes(vrm: VRM): Map<Object3D, string> {
	const map = new Map<Object3D, string>();
	const humanoid = vrm.humanoid as unknown as { humanBones?: Record<string, { node: Object3D } | undefined>; getRawBoneNode?: (n: string) => Object3D | null };
	const bones = humanoid?.humanBones ?? {};
	for (const name of Object.keys(bones)) {
		const node = humanoid.getRawBoneNode?.(name) ?? bones[name]?.node;
		if (node) map.set(node, name);
	}
	return map;
}

/** Enumerate every drawable part of the avatar, grouped by node and material. */
export function buildElements(vrm: VRM, gltf?: GltfAssociations): WardrobeElement[] {
	const root = vrm.scene;
	const humanByNode = humanBoneNodes(vrm);
	// Group by owner object and material; names only build the persistent key.
	const byOwner = new Map<Object3D, Map<string, { nodeName: string; materialName: string; meshes: Mesh[] }>>();
	root.traverse((object) => {
		const mesh = object as Mesh;
		if (!mesh.isMesh || !mesh.geometry) return;
		const owner = ownerOf(mesh, root, gltf);
		const materialName = baseMaterialName(mesh);
		const materials = byOwner.get(owner.object) ?? new Map();
		const group = materials.get(materialName) ?? { nodeName: owner.name, materialName, meshes: [] };
		group.meshes.push(mesh);
		materials.set(materialName, group);
		byOwner.set(owner.object, materials);
	});
	const groups = new Map<string, { nodeName: string; materialName: string; meshes: Mesh[] }>();
	for (const materials of byOwner.values()) {
		for (const group of materials.values()) {
			const base = group.nodeName + '|' + group.materialName;
			let key = base;
			// Two different owners with the same names stay apart.
			for (let n = 2; groups.has(key); n++) key = base + '#' + n;
			groups.set(key, group);
		}
	}
	const elements: WardrobeElement[] = [];
	let n = 0;
	for (const [key, group] of groups) {
		const parts = group.meshes.map((m) => meshFeatures(m, humanByNode));
		const triangles = parts.reduce((s, p) => s + p.tris, 0);
		const features: GeometryFeatures = {
			triangles,
			regions: mergeShares(parts.map((p) => ({ shares: p.shares, weight: p.tris || 1 }))),
			pieces: parts.reduce((s, p) => s + p.pieces, 0),
			largestPiece: parts.length === 1 ? parts[0].largest : Math.max(...parts.map((p) => (p.tris * p.largest) / (triangles || 1))),
			hasMorphTargets: parts.some((p) => p.morph)
		};
		elements.push({
			id: 'E' + ++n, key, nodeName: group.nodeName, materialName: group.materialName,
			meshNames: [...new Set(group.meshes.map((m) => m.name))], meshes: group.meshes, triangles, features,
			initial: group.meshes.every((m) => effectiveVisible(m, root)),
			auto: undefined as unknown as Classification
		});
	}
	classifyAll(elements);
	return elements;
}

/** Two passes: parts named as the body tell where unnamed extra shells sit. */
export function classifyAll(elements: WardrobeElement[]) {
	const describe = (e: WardrobeElement) => ({ nodeName: e.nodeName, meshNames: e.meshNames, materialNames: [e.materialName], features: e.features });
	for (const e of elements) e.auto = classifyElement(describe(e), { bodyRegions: new Set() });
	const body = new Set<BodyRegion>();
	for (const e of elements) if (e.auto.category === 'anatomy' && e.auto.confidence !== 'low') for (const r of mainRegions(e.features.regions, 0.02)) body.add(r);
	for (const e of elements) if (e.auto.source === 'geometry') e.auto = classifyElement(describe(e), { bodyRegions: body });
}

export function effectiveVisible(object: Object3D, root: Object3D): boolean {
	let node: Object3D | null = object;
	while (node) {
		if (!node.visible) return false;
		if (node === root) return true;
		node = node.parent;
	}
	return true;
}

function materialVisible(mesh: Mesh) {
	return materialsOf(mesh).some((m) => m.visible !== false);
}

export function isElementVisible(e: WardrobeElement, root: Object3D): boolean {
	return e.meshes.every((m) => effectiveVisible(m, root) && materialVisible(m));
}

/** Visible when every mesh draws, hidden when none does, partial otherwise. */
export function elementState(e: WardrobeElement, root: Object3D): 'visible' | 'hidden' | 'partial' {
	const shown = e.meshes.filter((m) => effectiveVisible(m, root) && materialVisible(m)).length;
	return shown === e.meshes.length ? 'visible' : shown === 0 ? 'hidden' : 'partial';
}

export interface VisibilityResult {
	ok: boolean;
	before: 'visible' | 'hidden' | 'partial';
	after: 'visible' | 'hidden' | 'partial';
	/** Other elements whose drawn state changed as a side effect (should be none). */
	sideEffects: string[];
}

/**
 * Show or hide one element and verify the drawn result. Showing may need to
 * reveal hidden ancestors; siblings revealed that way are hidden again so no
 * other element changes.
 */
export function setElementVisible(e: WardrobeElement, visible: boolean, all: readonly WardrobeElement[], root: Object3D): VisibilityResult {
	const before = elementState(e, root);
	const others = all.filter((x) => x !== e);
	const otherMeshes = others.flatMap((x) => x.meshes);
	const snapshot = new Map(otherMeshes.map((m) => [m, effectiveVisible(m, root)]));
	for (const mesh of e.meshes) {
		mesh.visible = visible;
		for (const m of materialsOf(mesh)) if (m.visible === false && visible) m.visible = true;
		if (visible) {
			let node: Object3D | null = mesh.parent;
			while (node && node !== root) { node.visible = true; node = node.parent; }
		}
	}
	for (const [mesh, was] of snapshot) if (!was && effectiveVisible(mesh, root)) mesh.visible = false;
	const after = elementState(e, root);
	const sideEffects = others.filter((x) => x.meshes.some((m) => snapshot.get(m) !== effectiveVisible(m, root))).map((x) => x.id);
	return { ok: after === (visible ? 'visible' : 'hidden') && sideEffects.length === 0, before, after, sideEffects };
}

/** FNV-1a over the authored structure: the same VRM file gets the same signature on every load. */
export function structureSignature(elements: readonly WardrobeElement[]): string {
	const text = elements.map((e) => e.key + ':' + e.triangles).sort().join('\n');
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
	return h.toString(36) + '-' + elements.length;
}
