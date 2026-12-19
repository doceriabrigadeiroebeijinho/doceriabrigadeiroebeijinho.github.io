import test from 'node:test';
import assert from 'node:assert/strict';
import {requestFreight, freightMessage, normalizeCep} from '../app/components/freight-quote.ts';

const cepData = {street:'Rua Exemplo',neighborhood:'Bairro',city:'Belo Horizonte',state:'MG',latitude:-19.9,longitude:-43.9};
const quote = {fee: 16, oneWayKm: 7.4, roundTripKm: 14.8, locatedAddress:'Rua Exemplo, 10, Belo Horizonte',approximate:false};
const json=(data,status=200)=>Response.json(data,{status});

test('CEP and number use the current shared checkout endpoints', async()=>{
 const calls=[];
 const result=await requestFreight({cep:'99999-999',number:'10'},async (url,options)=>{
  calls.push([url,options]);return url.startsWith('/api/cep')?json(cepData):json(quote);
 });
 assert.equal(calls[0][0],'/api/cep?cep=99999999');
 assert.equal(calls[1][0],'/api/shipping');
 assert.deepEqual(JSON.parse(calls[1][1].body),{cep:'99999999',number:'10',...cepData});
 assert.deepEqual(result,{fee:16,locatedAddress:quote.locatedAddress,approximate:false});
 assert.equal(normalizeCep('99999-999'),'99999999');
 assert.match(freightMessage(result.fee),/R\$\s*16,00\./);
});
test('pasted full address uses the same shipping endpoint',async()=>{
 const result=await requestFreight({address:' Rua Exemplo, 10, BH '},async(url,options)=>{
  assert.equal(url,'/api/shipping');assert.deepEqual(JSON.parse(options.body),{address:'Rua Exemplo, 10, BH'});return json(quote);
 });assert.equal(result.fee,16);
});
test('incomplete postcodes never call route calculation',async()=>{
 await assert.rejects(requestFreight({cep:'123',number:'10'},async()=>{throw new Error('unexpected request')}),/CEP válido/);
 await assert.rejects(requestFreight({cep:'99999999',number:' '},async()=>{throw new Error('unexpected request')}),/CEP válido/);
 await assert.rejects(requestFreight({cep:'99999999',number:'10'},async()=>json({...cepData,street:''})),/localizar a rua/);
});
test('provider failure and invalid quotes do not create a zero or invented price',async()=>{
 await assert.rejects(requestFreight({address:'Rua Exemplo'},async()=>json({error:'Não foi possível calcular a rota.'},503)),/calcular a rota/);
 await assert.rejects(requestFreight({address:'Rua Exemplo'},async()=>json({fee:-1,locatedAddress:'Rua'})),/confirmar o valor/);
 await assert.rejects(requestFreight({address:'Rua Exemplo'},async()=>json({fee:12})),/confirmar o valor/);
});
test('approximate and unspecified accuracy remain estimates',async()=>{
 assert.equal((await requestFreight({address:'Rua Exemplo'},async()=>json({...quote,approximate:true}))).approximate,true);
 assert.equal((await requestFreight({address:'Rua Exemplo'},async()=>json({...quote,approximate:undefined}))).approximate,true);
});
