import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {install} from '../central/bootstrap.mjs';
import {list} from '../central/store.mjs';
const h=registerHooks({resolve(name,ctx,next){return next(name.startsWith('../app/catalogo/')||name==='../app/natal/deadline'?name+'.ts':name,ctx)}});
const {websiteOrder,recordWebsite,backupResult}=await import('../central/website.mjs');
h.deregister();
const now=Date.parse('2026-12-14T10:00:00-03:00');
const sample={name:'Teste',phone:'31900000000',eventDate:'2026-12-21',eventTime:'10:00',service:'Entrega',address:'Rua fictícia, 1',items:[{name:'Brigadeiro',type:'Docinhos',quantity:100,totalCents:16490}],paymentMethod:'Pix · restante: Pix',summary:{deliveryCents:3800,productsCents:16490,pixDiscountCents:495,couponDiscountCents:0,totalCents:19795,depositCents:11877,balanceCents:7919},totalCents:19795};
test('entrega, Pix, frete, saldo, repetição, conflito e cópia Google',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const sql=async(q,...p)=>db.prepare(q).all(...p);await install(sql);
 const order=websiteOrder(sample,'BB-123456',now);
 assert.equal(order.details.summary.balanceCents,7918);
 assert.equal(await recordWebsite(sql,order),true);
 assert.equal(await recordWebsite(sql,order),false);
 await assert.rejects(recordWebsite(sql,websiteOrder({...sample,address:'Outro'},'BB-123456',now)),e=>e.status===409);
 await backupResult(sql,order,'salvo');
 const {orders}=await list(sql,{role:'admin'});
 assert.equal(orders.length,1);assert.equal(orders[0].backup,'salvo');
 assert.equal(orders[0].stage,'analise');assert.equal(orders[0].paid,0);
 assert.equal((await sql('SELECT * FROM notices')).length,0);
 assert.equal((await sql('SELECT * FROM history')).length,1);
});
test('retirada sem frete, cupom e cartão',()=>{
 const order=websiteOrder({...sample,service:'Retirada',totalCents:14841,paymentMethod:'Cartão · restante: Dinheiro',summary:{productsCents:16490,totalCents:14841,couponCode:'DOCE10',couponDiscountCents:1649,pixDiscountCents:0,deliveryCents:0,depositCents:8905}},'BB-1234567',now);
 assert.equal(order.address,'');assert.equal(order.details.summary.balanceCents,5936);
});
test('rejeita prazo curto, total incorreto, retirada com frete e entrega sem endereço',()=>{
 for(const changes of [{eventDate:'2026-12-15'},{totalCents:1},{service:'Retirada'},{address:''},{phone:'abc'},{items:[]}])assert.throws(()=>websiteOrder({...sample,...changes},'BB-111111',now));
});
