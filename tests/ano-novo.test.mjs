import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {anoNovoDesserts,anoNovoPrice} from '../central/ano-novo.mjs';
import {natalPrice} from '../central/natal-prices.mjs';
const h=registerHooks({resolve(name,ctx,next){return next(name.startsWith('../app/catalogo/')||name==='../app/natal/deadline'?name+'.ts':name,ctx)}});
const {catalogAmount}=await import('../central/orders.mjs');
const {websiteOrder}=await import('../central/website.mjs');
h.deregister();

test('cinco sobremesas, mesmos tamanhos e valores do Natal, com validação de catálogo',()=>{
  assert.equal(anoNovoDesserts.length,5);
  for (const d of anoNovoDesserts) {
    assert.equal(d.options.length,2);
    for (const option of d.options) {
      assert.ok(option.price>0);
      assert.equal(option.price,natalPrice(d.name,option.label));
      assert.equal(catalogAmount({id:d.id,name:d.orderName,type:'dessert',variant:option.label,quantity:2}),2*option.price);
    }
  }
  assert.equal(anoNovoPrice('ano-novo-banoffee','Ano Novo · Banoffee','G'),null);
  assert.throws(()=>catalogAmount({id:'ano-novo-banoffee',name:'Banoffee',type:'dessert',variant:'P · 850 g',quantity:1}));
});
test('encomenda de Ano Novo via site mantém a validação, prazo e o cálculo de 60% de entrada',()=>{
  const d=anoNovoDesserts[0], option=d.options[0];
  const item={id:d.id,name:d.orderName,type:'dessert',variant:option.label,quantity:1,totalCents:9290};
  const order={name:'Teste',phone:'31900000000',eventDate:'2026-12-31',eventTime:'10:00',service:'Retirada',items:[item],paymentMethod:'Cartão',summary:{productsCents:9290,couponDiscountCents:0,pixDiscountCents:0,deliveryCents:0,totalCents:9290,depositCents:5574},totalCents:9290};
  const now=Date.parse('2026-12-24T10:00:00-03:00');
  const result=websiteOrder(order,'BB-1234567',now);
  assert.equal(result.total,9290);
  assert.equal(result.deposit,5574);
  assert.ok(!result.review.includes('Conferir preços e opções com o catálogo'));
  assert.throws(()=>websiteOrder({...order,eventDate:'2026-12-25'},'BB-1234567',now));
});
