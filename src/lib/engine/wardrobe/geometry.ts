// Geometry facts about an avatar part, computed from plain arrays so they can
// be tested without WebGL: which body regions its vertices follow (skin
// weights) and how many disconnected pieces it is made of.

export type BodyRegion = 'head' | 'neck' | 'chest' | 'hips' | 'arms' | 'hands' | 'thighs' | 'shins' | 'feet';
export const BODY_REGIONS: readonly BodyRegion[] = ['head', 'neck', 'chest', 'hips', 'arms', 'hands', 'thighs', 'shins', 'feet'];

export const REGION_IT: Record<BodyRegion, string> = {
	head: 'testa', neck: 'collo', chest: 'busto', hips: 'bacino', arms: 'braccia',
	hands: 'mani', thighs: 'cosce', shins: 'gambe', feet: 'piedi'
};

/** VRM humanoid bone name → body region. */
export function regionOfHumanBone(bone: string): BodyRegion | null {
	if (/^(head|leftEye|rightEye|jaw)$/.test(bone)) return 'head';
	if (bone === 'neck') return 'neck';
	if (/^(spine|chest|upperChest|leftShoulder|rightShoulder)$/.test(bone)) return 'chest';
	if (bone === 'hips') return 'hips';
	if (/^(left|right)(UpperArm|LowerArm)$/.test(bone)) return 'arms';
	if (/^(left|right)(Hand|Thumb|Index|Middle|Ring|Little)/.test(bone)) return 'hands';
	if (/^(left|right)UpperLeg$/.test(bone)) return 'thighs';
	if (/^(left|right)LowerLeg$/.test(bone)) return 'shins';
	if (/^(left|right)(Foot|Toes)$/.test(bone)) return 'feet';
	return null;
}

export type RegionShares = Partial<Record<BodyRegion, number>>;

/**
 * Share of skin weight per region for the vertices actually drawn by `index`.
 * `boneRegion[i]` is the region of skeleton bone i (secondary bones resolved
 * to their nearest humanoid ancestor by the caller), or null.
 */
export function regionShares(
	skinIndex: ArrayLike<number> | null,
	skinWeight: ArrayLike<number> | null,
	boneRegion: readonly (BodyRegion | null)[],
	index: ArrayLike<number> | null,
	vertexCount: number
): RegionShares {
	if (!skinIndex || !skinWeight || !boneRegion.length) return {};
	const used = new Uint8Array(vertexCount);
	if (index) for (let i = 0; i < index.length; i++) used[index[i]] = 1;
	else used.fill(1);
	const totals: Record<string, number> = {};
	let sum = 0;
	for (let v = 0; v < vertexCount; v++) {
		if (!used[v]) continue;
		for (let k = 0; k < 4; k++) {
			const w = skinWeight[v * 4 + k];
			if (!(w > 0)) continue;
			const region = boneRegion[skinIndex[v * 4 + k]];
			if (!region) continue;
			totals[region] = (totals[region] ?? 0) + w;
			sum += w;
		}
	}
	const out: RegionShares = {};
	if (!sum) return out;
	for (const region of BODY_REGIONS) if (totals[region]) out[region] = totals[region] / sum;
	return out;
}

export function mergeShares(parts: { shares: RegionShares; weight: number }[]): RegionShares {
	const out: Record<string, number> = {};
	let total = 0;
	for (const { shares, weight } of parts) {
		for (const region of BODY_REGIONS) if (shares[region]) out[region] = (out[region] ?? 0) + shares[region]! * weight;
		total += weight;
	}
	if (total) for (const key of Object.keys(out)) out[key] /= total;
	return out as RegionShares;
}

/** Regions holding at least `min` of the weight, strongest first. */
export function mainRegions(shares: RegionShares, min = 0.08): BodyRegion[] {
	return BODY_REGIONS.filter((r) => (shares[r] ?? 0) >= min).sort((a, b) => (shares[b] ?? 0) - (shares[a] ?? 0));
}

/**
 * Connected pieces of a triangle list. Vertices at the same position count as
 * connected (UV seams split vertices), so one garment is one piece unless it
 * really is made of separate shells.
 */
export function islands(positions: ArrayLike<number>, index: ArrayLike<number>, precision = 1e-5): Int32Array {
	const vertexCount = Math.floor(positions.length / 3);
	const weld = new Int32Array(vertexCount);
	const seen = new Map<string, number>();
	for (let v = 0; v < vertexCount; v++) {
		const key = Math.round(positions[v * 3] / precision) + ',' + Math.round(positions[v * 3 + 1] / precision) + ',' + Math.round(positions[v * 3 + 2] / precision);
		const found = seen.get(key);
		if (found === undefined) { seen.set(key, v); weld[v] = v; } else weld[v] = found;
	}
	const parent = new Int32Array(vertexCount);
	for (let i = 0; i < vertexCount; i++) parent[i] = i;
	const find = (x: number) => {
		while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
		return x;
	};
	const triCount = Math.floor(index.length / 3);
	for (let t = 0; t < triCount; t++) {
		const a = find(weld[index[t * 3]]), b = find(weld[index[t * 3 + 1]]), c = find(weld[index[t * 3 + 2]]);
		parent[b] = a;
		parent[find(c)] = a;
	}
	const out = new Int32Array(triCount);
	for (let t = 0; t < triCount; t++) out[t] = find(weld[index[t * 3]]);
	return out;
}

export interface GeometryFeatures {
	triangles: number;
	regions: RegionShares;
	/** Fraction of triangles in the largest connected piece. */
	largestPiece: number;
	pieces: number;
	hasMorphTargets: boolean;
}

/** A skinned part that follows head, hands and feet at once is a body, not clothing. */
export function looksLikeWholeBody(f: GeometryFeatures): boolean {
	const r = f.regions;
	const present = BODY_REGIONS.filter((x) => (r[x] ?? 0) >= 0.02);
	return present.includes('hands') && present.includes('feet') && present.includes('chest') && present.length >= 6;
}
