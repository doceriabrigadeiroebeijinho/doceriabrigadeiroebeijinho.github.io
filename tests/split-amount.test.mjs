import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitAmount} from '../central/split-amount.mjs';

test('Após desconto, entrada + saldo fecham em centavos sem alterar o sinal',()=>{
 for(const amount of [566.194,388.144,402.114,164.90*.90*.97,35.90*.97,0,0.01]){
  const {totalCents,depositCents,balanceCents}=splitAmount(amount);
  assert.equal(totalCents,Math.round(amount*100));
  assert.equal(depositCents,Math.round(amount*0.6*100));
  assert.equal(depositCents+balanceCents,totalCents);
 }
 for(let mills=1;mills<100000; mills++){
  const {totalCents,depositCents,balanceCents}=splitAmount(mills/1000);
  assert.equal(depositCents+balanceCents,totalCents);
  assert.ok(balanceCents>=0);
 }
});
