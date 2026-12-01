# Neliel wardrobe (AI clothing control)

How the companion knows and changes what her VRM avatar wears. Code lives in
`src/lib/engine/wardrobe/` (pure, unit-tested), `src/lib/stores/wardrobe.svelte.ts`
(live state) and `src/lib/services/wardrobe/` (vision identification and the chat turn).

## Elements: node + material

glTF splits every material of a mesh into its own three.js `Mesh`. VRoid exports
put skin, tops, bottoms and shoes in the same `Body` mesh, so the old per-mesh
list (94 entries for the default model, 77 of them hair strips) hid the clothes
among anatomy. The registry groups primitives by **authored node + material**:
19 elements for `AvatarSample_B`. Toggling one element sets `visible` on its
primitives only; the skin primitives of the same node are untouched. Showing a
part of a hidden group re-hides any sibling that would otherwise appear, and
every change is verified on the drawn scene graph before it is reported.

A single material that holds several garments (a texture atlas) cannot be split
by visibility. Such parts are recognized and reported, never toggled.

## Identification

Evidence, strongest last:

1. **Names** of materials, then meshes, then the node: English, Italian,
   Japanese (longest match first, so 靴下 is socks, not shoes), romaji and VRoid
   conventions (`_CLOTH`, `_SKIN`, `_HAIR`, `Tops`, `Bottoms`, `Shoes`).
2. **Geometry**: skin weights mapped to body regions through the VRM humanoid
   (secondary bones such as skirt bones resolve to their humanoid ancestor),
   morph targets (face), whole-body coverage (body). Unnamed shells worn over an
   identified body get a probable layer (medium confidence).
3. **Vision**, once per VRM: a numbered sheet shows each part alone (left) and on
   the bare body (right). The reply is parsed leniently. Vision refines names
   (VRoid `Tops` is often just a jacket), may turn a VRoid hair material into an
   accessory (clips, ribbons, ears) and marks parts whose texture paints clothes
   on skin as **mixed** (not separable). It never turns skin into clothing.
4. **User corrections** from the panel always win.

Results are saved in `localStorage` under `utsuwa-wardrobe-v3:<structure signature>`
(a hash of node, material and triangle counts), so they survive restarts,
re-imports and model switches, and are removed with the imported model.

## A chat turn

`prepareWardrobeTurn` runs before the companion answers:

1. Not about clothing → only a one-line summary of what is worn goes into the prompt.
   A wardrobe turn costs an extra LLM call before the reply, so only clear
   clothing requests count: clothing words, reflexive requests ("togliti",
   "cambiati", "toglitela"), garment names. Everyday words do not ("fa caldo",
   "abito a Milano", "devo mettere in ordine", "rilassati", "levati dai piedi");
   words that are also everyday words ("abito", "top", "borsa", "orologio")
   need a clothing verb or a possessive. "Sì, toglila" counts only right after
   a clothing exchange.
2. Unidentified parts → visual identification (saved, so it happens once).
3. Plan: explicit requests (`togliti la giacca e le scarpe`, polite forms,
   negation aware) are resolved locally; anything else ("fa caldo, togliti
   qualcosa", "cambiati") goes to a **plain JSON planner**, an ordinary completion that any
   model can answer. No provider function calling is used anywhere.
4. Policy, enforced in code whatever the model says: hair, anatomy, mixed and
   unknown parts are never changed; a garment covering the body (top, bottom,
   dress, underwear, or a part merged with one) is removed only if the user names
   it; autonomous comfort changes only touch outer layers and accessories with a
   high-confidence identity; showing a garment that was not part of the original
   outfit needs an explicit request. No confirmation dialogs.
5. Apply, verify, log; the companion then replies with a `<guardaroba>` block
   holding the full inventory and the verified outcome (done / refused with
   reason / not found). A reply that still claims a change nothing executed gets
   a visible correction.

Without a configured chat model, explicit and comfort commands still work and
the verified result is the reply. `mostra mesh <nome>` / `nascondi mesh <nome>`
address any element by its technical name.

## Panel

"Vestiti e accessori" lists elements by category with their source (name,
geometry, vision, you) and confidence, technical details on demand (node,
material, mesh count, triangles, pieces, bone regions, reason), visual
identification controls and a diagnostic log of plans, policy decisions and
before/after states.
