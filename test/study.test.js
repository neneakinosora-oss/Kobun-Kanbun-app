import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildBank,options,check,aggregate,select,merge,DAY,consecutive,dayKey,byDate} from '../public/study.js';

const files=Object.fromEntries(['kobun','syntax','kanji'].map(name=>[name,JSON.parse(readFileSync('public/data/'+name+'.json'))]));
const bank=buildBank(files);
const ev=(id,key,ok,at)=>({id,key,ok,at,exam:false});
test('ステージの上限、問題データ、解答と解説',()=>{
  assert.ok(bank.length>=420);
  for(const q of bank){
    assert.ok(q.item.note && q.stage);
    assert.ok(check(q,q.answer));
    assert.ok(!check(q,'???'));
    if(q.item.pos){
      assert.match(q.item.example,/【.+】/);
      assert.ok(q.item.translation);
      assert.ok(bank.filter(p=>p.mode===q.mode && p.stage===q.stage).length<=50);
    }
    if(q.glyphs) {
      for(const g of q.glyphs) assert.match(g.char,/^\p{Script=Han}$/u);
      assert.equal(q.glyphs.filter(g=>g.mark==='一').length,q.glyphs.filter(g=>g.mark==='二').length);
      if(q.mode==='write') for(const a of q.item.answers) assert.ok(check(q,' '+a+'。'));
    }
  }
});
test('8択は重複なし、別義を誤答に含めず、順序を変更する',()=>{
  for(const q of bank.filter(x=>!['marks','write'].includes(x.mode))) {
    const orders=new Set();
    for(let i=0;i<10;i++){
      const choices=options(q,bank);
      assert.equal(choices.length,8);
      assert.equal(new Set(choices).size,8);
      assert.equal(choices.filter(x=>check(q,x)).length,1);
      if(q.item.pos) for(const c of choices.filter(c=>c!==q.answer)){
        for(const meaning of q.item.meanings) assert.ok(!c.split('・').includes(meaning));
      }
      orders.add(choices.join('|'));
    }
    assert.ok(orders.size>1);
  }
});
test('2連続で習得、誤答後に再学習、復習間隔の上限は60日',()=>{
  const arr=[];
  for(const [i,days] of [1,3,7,14,30,60,60].entries()){
    arr.push(ev('a'+i,'a',true,i));
    const s=aggregate(arr).get('a');
    assert.equal(s.mastered,i>=1);
    assert.equal(s.due,i+days*DAY);
  }
  arr.push(ev('b','a',false,12));
  const s=aggregate(arr).get('a');
  assert.equal(s.weak,true);
  assert.equal(s.due,600012);
  assert.equal(s.mastered,false);
  arr.push(ev('c','a',true,13),ev('d','a',true,14));
  assert.equal(aggregate(arr).get('a').weak,false);
});
test('優先順位と絞り込み・重複排除',()=>{
  const a=[ev('a','learn',true,1),ev('b','learn',true,2),ev('c','due',false,1)];
  const b=[ev('d','weak',false,700000),ev('e','study',true,2000),a[2]];
  const events=merge(b,a);
  assert.equal(events.length,5);
  const stats=aggregate(events);
  const pool=['study','new','weak','due','learn'].map(key=>({key}));
  const order=kind=>select(pool,stats,kind,20,800000).map(q=>q.key);
  assert.deepEqual(order('auto'),['due','weak','new','study','learn']);
  assert.deepEqual(order('weak'),['due','weak']);
  assert.deepEqual(order('learning'),['due','weak','new','study']);
  assert.deepEqual(order('due'),['due']);
  assert.deepEqual(order('fresh'),['new']);
});
test('端末の現地日付で連続日数を集計',()=>{
  const dates=byDate(['2024-12-31','2025-01-01'].map(d=>({at:new Date(d+'T23:59').getTime()})));
  assert.equal(consecutive(dates,dayKey(new Date('2025-01-02T10:00'))),2);
  assert.equal(consecutive(dates,'2025-01-03'),0);
});
