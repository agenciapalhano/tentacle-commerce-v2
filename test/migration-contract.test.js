import test from 'node:test';
import assert from 'node:assert/strict';
import {internalPath,migrationShape,migrationIssues} from '../src/migration-contract.js';
const base={format:'tentacle-migration/1'};
test('R11: estrutura malformada é recusada com BAD_REQUEST',()=>{for(const x of [{...base,products:{}},{...base,products:[null]},{...base,products:[{variants:[null]}]},{...base,menus:[{items:'x'}]}])assert.throws(()=>migrationShape(x),{code:'BAD_REQUEST'});});
test('R11: caminhos internos sem fuga nem travessia',()=>{for(const x of ['//host/a','/\\host/a','/%2fhost/a','/%252fhost/a','/a/../b','/a/%2e%2e/b','https://host/a','/a%0a'])assert.equal(internalPath(x),false,x);for(const x of ['/','/produtos/abc','/categoria/a-b'])assert.equal(internalPath(x),true,x);});
test('R11: rejeita ciclos e destinos conflitantes',()=>{const redirects=[{from:'/a',to:'/b'},{from:'/b',to:'/a'},{from:'/a',to:'/c'},{from:'/c',to:'/c'}];assert.ok(migrationIssues({...base,redirects}).length>=2);assert.equal(migrationIssues({...base,redirects:[{from:'/a',to:'/b'},{from:'/b',to:'/a'}]}).length,2);});
test('R11: valida preço, saldo, SKU e duplicidade de variantes',()=>{const products=[{sku:'A',title:'A',priceCents:100,variants:[{sku:'V',priceCents:-1,stock:-1}]},{sku:'B',title:'B',priceCents:200,variants:[{sku:'V',priceCents:200,stock:0}]}];assert.ok(migrationIssues({...base,products}).length>=2);});
test('R11: pacote comercial válido e alias interno',()=>{assert.deepEqual(migrationIssues({...base,products:[{sku:'A',title:'A',priceCents:100,variants:[{sku:'A-1',priceCents:100,stock:3}],originalPath:'/antigo'}],redirects:[{from:'/antigo',to:'/produto/a'}]}),[]);});
