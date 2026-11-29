import test from 'node:test';
import assert from 'node:assert/strict';
import { garmentLayer, protectedMesh, defaultWardrobePermission, restoreWardrobePart, wardrobeIntent, wardrobeColor, checkWardrobeChange } from './wardrobe-profile.ts';
test('only recognizable independent clothing is enabled by default',()=>{
 assert.equal(defaultWardrobePermission('Jacket_01'),true);
 assert.equal(garmentLayer('BlackJacket'),'outer');
 assert.equal(defaultWardrobePermission('Body_Jacket'),false);
 assert.equal(defaultWardrobePermission('Mesh_01'),false);
 assert.equal(protectedMesh('Hair_01'),true);
 assert.equal(restoreWardrobePart('Body', {alias:'giacca',allowed:true}).allowed,false);
 assert.equal(restoreWardrobePart('Jacket',{alias:'giacca',allowed:false}).allowed,false);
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
