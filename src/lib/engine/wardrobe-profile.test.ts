import test from 'node:test';
import assert from 'node:assert/strict';
import { garmentLayer, protectedMesh, defaultWardrobePermission, restoreWardrobePart, wardrobeIntent, wardrobeColor, checkWardrobeChange, localWardrobeIntent, planLocalWardrobe, parseVisualWardrobe, nextWardrobeBatch, matchWardrobeName, explicitMeshCommand } from './wardrobe-profile.ts';
test('only recognizable independent clothing is enabled by default',()=>{
 assert.equal(defaultWardrobePermission('Jacket_01'),true);
 assert.equal(garmentLayer('BlackJacket'),'outer');
 assert.equal(defaultWardrobePermission('Body_Jacket'),false);
 assert.equal(defaultWardrobePermission('Mesh_01'),false);
 assert.equal(protectedMesh('Hair_01'),true);
 assert.equal(restoreWardrobePart('Body', {alias:'giacca',allowed:true}).allowed,false);
 assert.equal(restoreWardrobePart('Jacket',{alias:'giacca',allowed:false}).allowed,true);
 assert.equal(restoreWardrobePart('Mesh_01',{alias:'gonna',allowed:true}).allowed,true);
});
test('relevant outfit requests and color hints',()=>{
 for(const q of ['Cambiati','Hai caldo?','Mettiti qualcosa di comodo','Scegli un outfit']) assert.equal(wardrobeIntent(q),true,q);
 assert.equal(wardrobeIntent('Parliamo di trading'),false);
 assert.equal(wardrobeColor('BlackJacket'),'nero');
 assert.equal(wardrobeColor('Jacket'),null);
});

test('unrequested changes keep essential garments and uncertain meshes intact',()=>{
 const top = {label:'maglietta',layer:'upper' as const,identified:true};
 assert.equal(checkWardrobeChange(top,false,'Hai caldo?'),false);
 assert.equal(checkWardrobeChange(top,false,'Togliti la maglietta'),true);
 assert.equal(checkWardrobeChange({label:'giacca',layer:'outer',identified:true},false,'Hai caldo?'),true);
 assert.equal(checkWardrobeChange({label:'Mesh 12',layer:'unknown',identified:false},true,'Cambiati'),false);
});

test('local wardrobe path handles clear requests without provider tools',()=>{
 assert.equal(localWardrobeIntent('Mettiti qualcosa di comodo'),'lighter');
 assert.equal(localWardrobeIntent('Vestiti come preferisci'),'choose');
 assert.equal(localWardrobeIntent('Rivestiti'),'restore');
 assert.equal(localWardrobeIntent('Hai caldo?'),null);
 assert.equal(localWardrobeIntent('Non cambiarti'),null);
 const jacket={id:'j',label:'giacca',layer:'outer' as const,visible:true,initial:true,identified:true};
 const shirt={id:'s',label:'maglietta',layer:'upper' as const,visible:true,initial:true,identified:true};
 assert.deepEqual(planLocalWardrobe('lighter',[jacket,shirt]),[{id:'j',label:'giacca',visible:false}]);
 assert.deepEqual(planLocalWardrobe('lighter',[jacket]),[]);
 assert.deepEqual(planLocalWardrobe('restore',[{...jacket,visible:false}]),[{id:'j',label:'giacca',visible:true}]);
 assert.deepEqual(planLocalWardrobe('warmer',[{...jacket,visible:false,initial:false}]),[]);
 assert.deepEqual(planLocalWardrobe('choose',[{...shirt,visible:false}]),[]);
});

test('visual classification accepts only offered ids and high-confidence separate clothing',()=>{
 const rows=[{id:'a',label:'giacca',confidence:'high',separateClothing:true},{id:'b',label:'top',confidence:'low',separateClothing:true},{id:'c',label:'gonna',confidence:'high',separateClothing:false},{id:'d',label:'scarpe',confidence:'high',separateClothing:true}];
 assert.deepEqual(parseVisualWardrobe(JSON.stringify({description:'capelli viola',parts:rows}),['a','b','c']).labels,[{id:'a',label:'giacca'}]);
 assert.deepEqual(parseVisualWardrobe('not json',['a']).labels,[]);
});

test('scan advances beyond the first twelve unknown meshes',()=>{
 const parts=Array.from({length:29},(_,i)=>({id:String(i)}));
 const done=new Set(nextWardrobeBatch(parts,new Set()).map(p=>p.id));
 assert.equal(nextWardrobeBatch(parts,done)[0].id,'12');
 assert.equal(nextWardrobeBatch(parts,new Set(parts.map(p=>p.id))).length,0);
});
test('authored names match without requiring manual Italian aliases',()=>{
 const parts=[{id:'a',label:'giacca',rawLabel:'BlackJacket / Mat_1'},{id:'b',label:'gonna',rawLabel:'Skirt_02'}];
 assert.equal(matchWardrobeName(parts,'Black Jacket')[0].id,'a');
 assert.equal(matchWardrobeName(parts,'gonna')[0].id,'b');
 assert.deepEqual(explicitMeshCommand('Mostra mesh Mesh_12'),{label:'Mesh_12',visible:true});
 assert.equal(explicitMeshCommand('Togliti la giacca'),null);
});
