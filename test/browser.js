import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {PGlite} from '@electric-sql/pglite';
import {makeServer} from '../server.js';
import {buildBank} from '../public/study.js';

const files=Object.fromEntries(['kobun','syntax','kanji'].map(n=>[n,JSON.parse(readFileSync('public/data/'+n+'.json'))]));
const lookup=new Map(buildBank(files).map(q=>[q.key,q]));
const db=new PGlite();
const server=await makeServer({db,clientId:'test',secure:false,verify:async token=>{
  assert.equal(token,'test');return {id:'test-student',name:'受験生'};
}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||
  (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
const errors=[];
async function newPage(width,height){
  const p=await browser.newPage({viewport:{width,height}});
  p.setDefaultTimeout(5000);
  p.on('pageerror',err=>errors.push(err));
  await p.route('https://accounts.google.com/gsi/client',route=>route.fulfill({contentType:'text/javascript',body:
    "window.google={accounts:{id:{initialize({callback}){this.cb=callback}, renderButton(el){el.textContent='Test sign-in';el.onclick=()=>this.cb({credential:'test'})},disableAutoSelect(){}}}}"}));
  await p.goto(url);await p.waitForSelector('.courses');
  return p;
}
const p=await newPage(390,844);
const click=selector=>p.locator(selector).first().click();
const act=type=>click(`[data-action="${type}"]`);
const state=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('km:session:guest')));
async function snap(name) {
  if(process.env.SNAP_DIR) await p.screenshot({path:process.env.SNAP_DIR+'/'+name+'.png',fullPage:true});
}
async function fit(){
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),p.url()+' overflows');
}
async function enter(subject,mode) {
  await click('nav a[href="#home"]');
  await click('.subject.'+subject);
  await act('mode:'+mode);
  await act('study');
  await p.waitForSelector('.question');
  await fit();
}
async function solve(){
  await p.waitForSelector(".question");
  const s=await state(),q=lookup.get(s.keys[s.index]);
  if(q.glyphs){
    const visible=await p.locator('.question .glyph b').allTextContents();
    assert.deepEqual(visible,q.glyphs.map(g=>q.mode==='marks'?'':g.mark));
  }
  if(q.mode==='marks'){
    for(const [i,g] of q.glyphs.entries()){
      if(g.mark){await act('glyph:'+i);await act('mark:'+g.mark)}
    }
    await act('submit');
  }else if(q.mode==='write'){
    await p.fill('#writing',q.answer+'。');await act('submit');
  }else{
    assert.equal(await p.locator('.options button').count(),8);
    await act('answer:'+s.choices.indexOf(q.answer));
  }
  await p.waitForSelector('#feedback .good');
  if(q.glyphs) assert.deepEqual(await p.locator('#feedback .glyph b').allTextContents(),q.glyphs.map(g=>g.mark));
  await fit();
}
async function login(page,copy=false){
  await page.click('.login');
  if(copy) await page.check('#copy');
  await page.click('#googleButton');
  await page.waitForSelector('.login span');
}
try{
  await p.evaluate(()=>navigator.serviceWorker.ready);
  assert.ok(await p.evaluate(async()=>!!(await caches.match('/assets/icon-192.png'))));
  for(const width of [320,390,735,736,768,820,1024,1440]) {
    await p.setViewportSize({width,height:844});
    for(const route of ['home','kobun','kanbun','test','stats','review']){
      await p.goto(url+'/#'+route);
      await p.waitForSelector('h1');
      await p.waitForTimeout(40);
      await fit();
    }
  }
  console.log('8 viewport widths, primary routes and PWA assets OK');
  await p.setViewportSize({width:390,height:844});
  await enter('kobun','word');
  await snap('word');
  await solve();
  await act('next');
  const s=await state();
  await click('.back');
  await click('nav a[href="#home"]');
  await act('resume');
  await p.reload();
  await p.waitForSelector('.options');
  assert.deepEqual(await state(),s);
  await act('skip');await p.waitForSelector('#feedback .bad');
  await click('nav a[href="#review"]');await act('reviewKind:weak');await act('review');
  await solve();await act('next');await p.waitForSelector('.result');
  await click('nav a[href="#review"]');await act('reviewKind:weak');await act('review');
  await solve();
  assert.match(await p.innerText('#feedback'),/習得済み/);
  console.log('Resume, grading, weak question review and mastery OK');
  for(const mode of ['context','marks','write','reading','meaning','translate']){
    await enter(mode==='context'?'kobun':'kanbun',mode);
    await snap(mode);
    await solve();
    await snap(mode+'-feedback');
  }
  console.log('All 7 study modes OK');
  await click('nav a[href="#test"]');
  await act('testSubject:kanbun');
  await p.selectOption('#testMode','meaning');
  await p.selectOption('#testStage','否定');
  await p.selectOption('#count','5');
  await act('test');
  for(let i=0;i<5;i++){
    await act('answer:0');
    assert.equal(await p.locator('#feedback').count(),0);
  }
  await p.waitForSelector('.result');
  assert.equal(await p.locator('details').count(),5);
  await click('nav a[href="#stats"]');
  await p.waitForSelector('.calendar');
  assert.equal(await p.locator('.logItem').count(),15);
  await snap('stats');
  await act('month:-1');await act('today');
  await p.selectOption('#range','30');
  await fit();
  console.log('Exam, calendar and charts OK');
  await p.context().setOffline(true);await p.reload();
  await p.waitForSelector('.calendar');
  await enter('kobun','word');await solve();
  await p.context().setOffline(false);
  await click('nav a[href="#home"]');
  await login(p,true);
  await p.waitForFunction(()=>Object.keys(localStorage).filter(k=>k.startsWith('km:attempt:test-student:')).length===16);
  const second=await newPage(820,1024);
  await login(second);
  await second.waitForFunction(()=>Object.keys(localStorage).filter(k=>k.startsWith('km:attempt:test-student:')).length===16);
  await second.click('.subject.kanbun');
  await second.click('[data-action="study"]');
  const synced=second.waitForResponse(r=>r.url().endsWith('/api/sync')&&r.ok());
  await second.click('[data-action="skip"]');
  await synced;
  await act('settings');await act('sync');
  await p.waitForFunction(()=>Object.keys(localStorage).filter(k=>k.startsWith('km:attempt:test-student:')).length===17);
  await act('close');await act('login');await act('logout');
  await p.waitForSelector('.login span',{state:'hidden'});
  assert.equal(await p.locator('.metric strong').nth(1).textContent(),'16問');
  assert.deepEqual(errors,[]);
  console.log('Offline study, two browsers with simulated Google sign-in and real PostgreSQL history sync OK');
}catch(err){
  console.error(p.url(),(await p.innerText('body')).slice(0,500),errors);
  await snap('failure');throw err;
}finally{
  await browser.close();server.close();await db.close();
}
