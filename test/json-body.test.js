import test from 'node:test';
import assert from 'node:assert/strict';
import {parseJsonObject} from '../src/json-body.js';
test('empty body preserves existing behavior',()=>assert.deepEqual(parseJsonObject(Buffer.alloc(0)),{}));
test('accepts valid object and nested arrays',()=>assert.deepEqual(parseJsonObject(Buffer.from('{"name":"José","items":[1]}')),{name:'José',items:[1]}));
test('rejects null, arrays, booleans, scalars and malformed JSON',()=>{for(const s of ['null','[]','true','4','"text"','{'])assert.throws(()=>parseJsonObject(Buffer.from(s)));});
test('rejects invalid UTF-8',()=>assert.throws(()=>parseJsonObject(Buffer.from([0x7b,0xff,0x7d]))));
