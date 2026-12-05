import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
const context={window:{}};runInNewContext(await readFile('dist/heroes.js','utf8'),context);const heroes=context.window.AtlasHeroes;
test('the Marvel/DC catalog has distinct IDs and a valid SVG for every emblem',()=>{
  assert.equal(heroes.all.length,110);assert.equal(new Set(heroes.all.map(hero=>hero.id)).size,110);
  for(const hero of heroes.all){const icon=heroes.appearance({id:hero.id});assert.ok(['Marvel','DC'].includes(hero.universe));assert.ok(icon.html.includes('viewBox="0 0 64 64"'));assert.ok(!icon.html.includes('undefined'));assert.equal(icon.name,hero.name);}
  assert.equal(heroes.validate(null).id,'spider-man');
});
test('stored preferences cannot inject markup or remote image URLs into marker HTML',()=>{
  const invalid=heroes.validate({id:'<script>',color:'red; background:url(secret)',custom:'https://example.com/private-logo.svg'});
  assert.equal(invalid.id,'spider-man');assert.equal(invalid.color,null);assert.equal(invalid.custom,null);
  assert.equal(heroes.validImage('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='),true);assert.equal(heroes.validImage('data:text/html;base64,PHN2Zz4='),false);
  assert.equal(heroes.validImage('data:image/png;base64," onerror="bad'),false);assert.equal(heroes.validImage('data:image/png;base64,'+'a'.repeat(220000)),false);
});
test('custom glow colors retain contrasting logo ink and unknown characters fall back to Spider-Man',()=>{
  assert.equal(heroes.appearance({id:'batman',color:'#ffffff'}).ink,'#111827');assert.equal(heroes.appearance({id:'batman',color:'#111111'}).ink,'#fff');assert.equal(heroes.appearance({id:'missing'}).name,'Spider-Man');
});
