import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir=await mkdtemp(join(tmpdir(),'hg-menu-days-'));
try {
 const file=join(dir,'groups.mjs');
 await build({entryPoints:['src/lib/menuDeliveryDays.ts'],bundle:true,format:'esm',platform:'node',outfile:file,plugins:[{name:'copy-only',setup(b){b.onResolve({filter:/^@\/lib\/messages$/},()=>({path:'messages',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const msg=(key,fallback,values={})=>fallback.replace(/\\{(\\w+)\\}/g,(_,k)=>values[k]??k);'}));}}]});
 const {cartDeliveryPlan,deliveryDayLabel,dateMatchesDays}=await import(pathToFileURL(file));
 const regular={id:'regular',menu_items:{name:'Wings'}};
 const weekend={id:'weekend',menu_items:{name:'Spag',campus_availability:{available_weekdays:[6]}}};
 const monday={id:'monday',menu_items:{campus_availability:{available_weekdays:[1]}}};
 const all=cartDeliveryPlan([regular,weekend]);assert.deepEqual(all.days,[6]);assert.equal(all.restricted,true);assert.equal(all.split,false);
 const today=cartDeliveryPlan([regular,weekend],'1,2,3,4,5,6,7');assert.deepEqual(today.items,[regular]);assert.equal(today.restricted,false);assert.equal(today.split,true);
 const later=cartDeliveryPlan([regular,weekend],'6');assert.deepEqual(later.items,[weekend]);assert.deepEqual(later.days,[6]);
 assert.equal(cartDeliveryPlan([monday,weekend]).incompatible,true);
 assert.equal(cartDeliveryPlan([monday,weekend],'1').incompatible,false);
 assert.deepEqual(cartDeliveryPlan([regular],'no-longer-present').items,[regular]);
 assert.equal(deliveryDayLabel([6]),'Weekend only');assert.equal(dateMatchesDays('2026-12-12',[6]),true);assert.equal(dateMatchesDays('2026-12-14',[6]),false);
 assert.deepEqual(weekend.menu_items.campus_availability.available_weekdays,[6]);
 console.log('PASS mixed-date cart intersections, explicit separate checkout, unchanged row identity, weekend tags and date filters');
}finally{await rm(dir,{recursive:true,force:true});}
