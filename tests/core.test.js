import {test} from 'node:test';import assert from 'node:assert/strict';import {splitText} from '../lib/chunks.js';import {matchQuery,choosePassages,wordCount,promptFor} from '../lib/core.js';
test('fragmentos conservan página y texto',()=>{const s='educación y escuela '.repeat(300);const parts=splitText(s,7);assert.ok(parts.length>1);assert.ok(parts.every(p=>p.page===7&&p.body.length<=1800));assert.equal(splitText('   ').length,0);});
test('FTS seguro y español',()=>{assert.equal(matchQuery('La educación y la política: ¿cómo?'),'"educacion" OR "politica"');});
test('selección de obras distintas y sin duplicados',()=>{const a={id:'1',book_id:'a',body:'a'},b={id:'2',book_id:'b',body:'b'};assert.deepEqual(choosePassages([a,a],[b]),[a,b]);});
test('conteo y contexto',()=>{assert.equal(wordCount('Una escuela, dos aulas.'),4);assert.equal(JSON.parse(promptFor('Tema',[{body:'Texto',title:'Obra',page:2}])).biblioteca[0].pagina,2);});
