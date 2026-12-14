import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowedOrderTime,localDateBH} from '../app/catalogo/prazo.ts';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const now=Date.parse('2026-12-13T10:45:00-03:00');
test('72 horas exatas em Belo Horizonte e intervalo de 30 minutos',()=>{
 assert.equal(allowedOrderTime('2026-12-14','15:00',now),false);
 assert.equal(allowedOrderTime('2026-12-16','10:30',now),false);
 assert.equal(allowedOrderTime('2026-12-16','11:00',now),true);
 assert.equal(allowedOrderTime('2026-12-16','11:00',Date.parse('2026-12-13T11:00:00-03:00')),true);
 assert.equal(allowedOrderTime('2026-12-16','11:00',Date.parse('2026-12-13T11:00:00.001-03:00')),false);
 assert.equal(allowedOrderTime('2026-12-20','10:00',now),false);
 assert.equal(allowedOrderTime('2026-12-20','12:30',now),true);
 assert.equal(allowedOrderTime('2026-12-16','11:15',now),false);
 assert.equal(allowedOrderTime('2026-02-30','11:00',now),false);
 assert.equal(localDateBH(Date.parse('2026-12-14T01:00:00Z')),'2026-12-13');
});
test('Apps Script possui a mesma regra; API bloqueia antes de gravar e de criar tarefa',()=>{
 const gs=readFileSync(new URL('../integrations/google-apps-script/Code.gs',import.meta.url),'utf8');
 const fn=gs.slice(gs.indexOf('function validWebsiteOrderTime_('));
 const valid=runInNewContext(fn+'\nvalidWebsiteOrderTime_');
 for(const date of ['2026-12-14','2026-12-16','2026-12-20','2026-02-30'])for(const time of ['10:30','11:00','12:30','17:00','11:15'])assert.equal(valid(date,time,now),allowedOrderTime(date,time,now));
 const api=readFileSync(new URL('../app/api/customers/route.ts',import.meta.url),'utf8').split('export async function POST')[1];
 assert.ok(gs.includes('if (!validWebsiteOrderTime_(payload.eventDate,payload.eventTime,Date.now()))'));
 assert.ok(api.includes('!allowedOrderTime(eventDate,eventTime)'));
 assert.ok(api.indexOf('!allowedOrderTime(eventDate,eventTime)')<api.indexOf('await fetch(scriptUrl'));
 assert.ok(api.indexOf('!allowedOrderTime(eventDate,eventTime)')<api.indexOf('await createClickUpOrderTask'));
});
