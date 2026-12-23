import {modes,subjects,signs,buildBank,select,options,check,summary,byDate,consecutive,dayKey,offsetDate} from './study.js';
import {History,request} from './history.js';
import {icon} from './icons.js';

const $ = selector=>document.querySelector(selector);
const root=$('main'), modal=$('dialog');
const esc = s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const unique = arr=>[...new Set(arr)];
const fmt = (date,opt)=>new Date(date).toLocaleDateString('ja-JP',opt);
const dateLabel = d=>fmt(d,{year:'numeric',month:'long',day:'numeric',weekday:'short'});
const nav={home:'学習ホーム',review:'復習',test:'確認テスト',stats:'学習記録'};
const defaultMode={kobun:'word',kanbun:'marks'};
const bar=(value,total)=>`<div class="bar" aria-hidden="true"><i style="width:${total?100*value/total:0}%"></i></div>`;
const modesOf=s=>Object.keys(modes).filter(m=>(modes[m][1]==='kobun')===(s==='kobun'));
const empty=(message,extra='')=>`<div class="empty">${icon('book',30)}<p>${message}</p>${extra}</div>`;
const link=(page,label)=>`<a class="textlink" href="#${page}">${label} ${icon('next',16)}</a>`;
const btn=(action,label,cls='',disabled=false)=>`<button type="button" data-action="${action}" class="${cls}" ${disabled?'disabled':''}>${label}</button>`;
const close=()=>modal.close();
function popup(title,html){
  modal.innerHTML=`<div class="row"><h2 id="dialog-title">${title}</h2><button class="plain" data-action="close" aria-label="閉じる">${icon('cross')}</button></div>${html}`;
  if(!modal.open) modal.showModal();
  modal.scrollTop=0;
}
function toast(message) {
  clearTimeout(toast.timer);
  $('#toast').textContent=message;
  toast.timer=setTimeout(()=>$('#toast').textContent='',3600);
}
let bank,lookup,page='',session=null,subject='kobun',mode='word',stage='',pos='',kind='auto',count=10;
let filter='all',reviewKind='due',testSubject='kobun',testMode='all',testStage='all';
let selectedDay=dayKey(),month=selectedDay.slice(0,7),range=7,installEvent;
const db = new History(changed=>{
  if(!bank) return;
  if(session && session.owner!==db.owner) {session=null;go('home');return}
  if(changed && page!=='quiz') render();
  else header();
  if($('#syncState')) $('#syncState').textContent=db.syncState;
});
function header(){
  const route = page==='quiz'?session?.origin:page;
  const active = subjects[route]?'home':route;
  $('header').innerHTML=`<div class="head wrap">
    <a class="logo" href="#home"><img width="39" height="39" src="/assets/icon.svg" alt="">古典<span>Master</span></a>
    <nav>${Object.entries(nav).map(([route,title])=>`<a href="#${route}" ${active===route?'aria-current="page"':''}>${icon(route)}${title}</a>`).join('')}</nav>
    <div class="tools">
      ${btn('login',db.user?icon('user',17)+'<span>'+esc(db.user.name)+'</span>':icon('google',18)+'ログイン','login')}
      <button data-action="settings" class="plain" aria-label="設定" title="設定">${icon('settings',22)}</button>
    </div></div>`;
}
function go(next) {
  if(location.hash==='#'+next) route(); else location.hash=next;
}
function route(){
  close();
  page=location.hash.slice(1);
  if(page==='quiz' && !session) session=resumeData();
  if(!Object.hasOwn(nav,page) && !Object.hasOwn(subjects,page) && !(page==='quiz' && session)) page='home';
  if(subjects[page] && page!==subject){
    subject=page; mode=defaultMode[subject]; stage=''; pos='';
  }
  if(page==='review') reviewKind='due';
  filter='all';
  window.scrollTo(0,0);
  render();
}
function render(){
  header();
  document.title=(subjects[page]||nav[page]||'演習')+'｜古典Master';
  root.className=page==='quiz'?'quizWrap':'wrap';
  root.innerHTML=({home,review,test,stats,quiz,kobun:course,kanbun:course})[page]();
  if(db.error) root.insertAdjacentHTML('afterbegin','<p class="warning" role="alert">端末の空き容量または保存設定を確認してください。履歴を保存できませんでした。</p>');
}
const mastered=pool=>pool.filter(q=>db.stats.get(q.key)?.mastered).length;
const due=pool=>pool.filter(q=>db.stats.get(q.key)?.due<=Date.now());
const metric=(symbol,label,n,unit)=>`<div class="metric"><div class="disc ${symbol}">${icon(symbol,24)}</div><div><span>${label}</span><strong>${n}<small>${unit}</small></strong></div></div>`;
function resumeData(){
  const s=db.resume();
  return s && s.owner===db.owner && s.keys?.length && s.keys.every(k=>lookup.has(k)) && s.index<s.keys.length?s:null;
}
function home(){
  const days=byDate(db.events),today=summary(days.get(dayKey())||[]),pending=due(bank).length;
  const save=resumeData();
  return `<div class="row titleRow"><h1>科目を選択</h1><span class="date">${icon('date',17)}${dateLabel(Date.now())}</span></div>
  <div class="courses">${Object.entries(subjects).map(([id,title])=>{
    const pool=bank.filter(q=>q.subject===id),n=mastered(pool);
    return `<a href="#${id}" class="panel subject ${id}">
      <div class="illustration"><div><h2>${title}</h2><span>${id.toUpperCase()}</span></div></div>
      <div class="courseFoot"><div class="progress"><div class="row"><b>習得度</b><span><strong>${n}</strong> / ${pool.length} 問</span></div>${bar(n,pool.length)}</div>
        <span class="primary">学習する ${icon('arrow',18)}</span>
      </div>
    </a>`;
  }).join('')}</div>
  ${save?`<div class="panel row resume"><span>${save.exam?'確認テスト':subjects[lookup.get(save.keys[0]).subject]+'の演習'}　${save.index+1} / ${save.keys.length} 問目</span>${btn('resume','続きから再開 '+icon('arrow',17),'textlink')}</div>`:''}
  <div class="row sectionTitle"><h2>今日の学習</h2>${link('stats','学習記録を見る')}</div>
  <section class="panel metrics">
    ${metric('flame','連続学習',consecutive(days),'日')}
    ${metric('pencil','解答数',today.n,'問')}
    ${metric('target','正答率',today.rate??'—','%')}
    ${metric('review','復習待ち',pending,'問')}
  </section>
  <div class="shortcuts">
    <a class="panel shortcut" href="#review"><div class="disc review">${icon('review',25)}</div><div><h3>復習する</h3><p>復習時期の問題や苦手な問題に挑戦</p></div>${icon('next')}</a>
    <a class="panel shortcut" href="#test"><div class="disc test">${icon('test',25)}</div><div><h3>確認テスト</h3><p>範囲を選んで実力をチェック</p></div>${icon('next')}</a>
  </div>`;
}
const selectField=(id,label,values,current)=>`<label>${label}<select id="${id}">${Object.entries(values).map(([v,name])=>`<option value="${esc(v)}" ${v==current?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`;
const fromList=arr=>Object.fromEntries(arr.map(x=>[x,x]));
const counts=()=>selectField('count','出題数',{5:'5問',10:'10問',20:'20問',30:'30問',50:'50問',99999:'全問'},count);
const tabs=(name,pairs,current)=>`<div class="tabs">${Object.entries(pairs).map(([key,v])=>`<button data-action="${name}:${key}" aria-pressed="${current===key}">${v}</button>`).join('')}</div>`;
function stagePool(){
  return bank.filter(q=>q.mode===mode && (!stage || q.stage===stage) && (!pos || q.item.pos===pos));
}
function course() {
  const kobun=subject==='kobun',pool=bank.filter(q=>q.mode===mode);
  const stages=unique(pool.map(q=>q.stage));
  if(!stages.includes(stage)) stage=stages[0];
  const list=stagePool(),size=select(list,db.stats,kind,count).length;
  return `<div class="${subject}">
    <a class="back" href="#home">${icon('back',17)}学習ホーム</a>
    <div class="row"><h1>${subjects[subject]}の学習</h1>${btn('book','問題一覧 '+icon('list',18),'outline')}</div>
    <h3 class="subhead">問題形式</h3>
    ${tabs('mode',Object.fromEntries(modesOf(subject).map(m=>[m,modes[m][0]+'<small>'+modes[m][2]+'</small>'])),mode)}
    <div class="row subhead"><h3>${kobun?'ステージ':'句法別ステージ'}</h3>
      ${kobun?selectField('pos','品詞',{'':'すべて',...fromList(unique(pool.map(q=>q.item.pos)))},pos):''}
    </div>
    <div class="stages ${kobun?'':'syntax'}">${stages.map((name,i)=>{
      const p=pool.filter(q=>q.stage===name && (!pos || pos===q.item.pos)),n=mastered(p);
      return `<button class="panel stage" data-action="stage:${i}" aria-pressed="${stage===name}" ${p.length?'':'disabled'}>
        <div class="row"><b>${esc(name)}</b>${stage===name?icon('check',18):''}</div>
        <small>習得 ${n} / ${p.length} 問</small>${bar(n,p.length)}</button>`;
    }).join('')}</div>
    <section class="panel controls">
      <div class="filters">${selectField('kind','出題順',{auto:'おすすめ順',weak:'苦手のみ',fresh:'未着手のみ',learning:'未習得のみ',due:'復習時期のみ',random:'ランダム'},kind)}${counts()}</div>
      ${btn('study',size?size+'問を始める '+icon('arrow'):'対象問題なし','primary',!size)}
      <p class="note">おすすめ順では、復習時期・苦手・未着手・未習得の問題を優先します。2回連続正解で習得です。</p>
    </section></div>`;
}
function reviewPool(){
  return select(bank.filter(q=>filter==='all'||q.subject===filter),db.stats,reviewKind,Infinity);
}
function review(){
  const pool=reviewPool();
  const upcoming=bank.filter(q=>(filter==='all'||q.subject===filter) && db.stats.get(q.key)?.due>Date.now())
    .sort((a,b)=>db.stats.get(a.key).due-db.stats.get(b.key).due)[0];
  return `<div class="row titleRow"><h1>復習</h1>${selectField('filter','科目',{all:'すべて',...subjects},filter)}</div>
    ${tabs('reviewKind',{due:'復習時期',weak:'苦手',learning:'未習得',fresh:'未着手'},reviewKind)}
    <section class="panel block">
      <div class="row"><h2>対象 ${pool.length} 問</h2>${counts()}</div>
      ${pool.length?`<div class="actionRow">${btn('review','復習を始める '+icon('arrow'),'primary')}${btn('reviewBook','対象の問題を見る','outline')}</div>`:
        empty(reviewKind==='due'?'今、復習が必要な問題はありません。':'対象の問題はありません。',link('home','学習ホームへ'))}
      ${upcoming?`<p>次の復習　${new Date(db.stats.get(upcoming.key).due).toLocaleString('ja-JP',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})} から</p>`:''}
    </section>
    <section class="panel block"><h3>復習のタイミング</h3>
      <p class="note">忘却曲線を参考に、正解後の復習間隔を1日、3日、7日、14日、30日、60日と延ばします。間違えた問題は10分後に復習時期を迎え、2回連続で正解するまで苦手リストに残ります。</p></section>`;
}
const testPool=()=>bank.filter(q=>q.subject===testSubject && (testMode==='all'||q.mode===testMode) && (testStage==='all'||q.stage===testStage));
function test(){
  const choices=modesOf(testSubject).map(m=>[m,modes[m][0]]);
  const stages=unique(bank.filter(q=>q.subject===testSubject && (testMode==='all'||q.mode===testMode)).map(q=>q.stage));
  const size=Math.min(count,testPool().length);
  return `<h1 class="titleRow">確認テスト</h1>${tabs('testSubject',subjects,testSubject)}
    <section class="panel block">
      <h2>出題範囲</h2><div class="filters">
      ${selectField('testMode','問題形式',{all:'すべて',...Object.fromEntries(choices)},testMode)}
      ${selectField('testStage','ステージ',{all:'すべて',...fromList(stages)},testStage)}${counts()}</div>
      <p class="note">選んだ範囲からランダムに出題します。採点結果と解説は最後にまとめて表示し、学習記録にも反映します。</p>
      ${btn('test',size+'問のテストを始める '+icon('arrow'),'primary',!size)}
    </section>`;
}
function book(pool,title){
  popup(title,`<p class="note">${pool.length} 問　項目を開くと、解答と解説を確認できます。</p>${pool.map(q=>{
    const s=db.stats.get(q.key);
    return `<details><summary>${esc(q.title)}<small>${q.label} ・ ${s?.mastered?'習得済み':s?.weak?'苦手':s?'学習中':'未着手'}</small></summary>${explain(q)}</details>`;
  }).join('')}`);
}

function stats(){
  const events=db.events.filter(e=>filter==='all'||lookup.get(e.key)?.subject===filter);
  const dates=byDate(events),total=summary(events);
  const start=new Date(month+'-01T12:00:00');
  const length=new Date(start.getFullYear(),start.getMonth()+1,0).getDate();
  const days=Array.from({length},(_,i)=>offsetDate(month+'-01',i));
  const selected=dates.get(selectedDay)||[],day=summary(selected);
  const points=Array.from({length:range},(_,i)=>{
    const d=offsetDate(dayKey(),i+1-range);
    return {d,...summary(dates.get(d)||[])};
  });
  const max=Math.max(1,...points.map(p=>p.n));
  const ticks=points.map(({rate},i)=>rate==null?'':`${(i+.5)*100/range},${100-rate}`).filter(Boolean);
  return `<div class="row titleRow"><h1>学習記録</h1>${selectField('filter','科目',{all:'すべて',...subjects},filter)}</div>
    <div class="panel metrics">
      ${metric('flame','連続学習',consecutive(dates),'日')}${metric('pencil','累計解答',total.n,'問')}
      ${metric('target','総正答率',total.rate??'—','%')}${metric('medal','習得済み',mastered(bank.filter(q=>filter==='all'||q.subject===filter)),'問')}
    </div>
    <div class="statsGrid">
      <section class="panel block">
        <div class="row"><h3>${fmt(start,{year:'numeric',month:'long'})}</h3><div class="row">
          <button class="plain" data-action="month:-1" aria-label="前の月">${icon('prev')}</button>
          ${btn('today','今日','textlink')}
          <button class="plain" data-action="month:1" aria-label="次の月">${icon('next')}</button>
        </div></div>
        <div class="calendar">${[...'日月火水木金土'].map(x=>`<small>${x}</small>`).join('')}${'<span></span>'.repeat(start.getDay())}
          ${days.map((d,i)=>`<button data-action="day:${d}" aria-pressed="${selectedDay===d}" class="${dates.has(d)?'studied':''} ${d===dayKey()?'today':''}">${i+1}<small>${dates.get(d)?.length||''}</small></button>`).join('')}
        </div>
        <p class="note">色の付いた日が学習日です。下の数字は解答数です。</p>
      </section>
      <section class="panel block">
        <div class="row"><h3>学習の推移</h3>${selectField('range','期間',{7:'7日間',30:'30日間'},range)}</div>
        <div class="legend"><span>解答数（問）</span><span>正答率（%）</span></div>
        <div class="chart"><div class="axis"><span>${max}</span><span>0</span></div>
          <div class="plot">
            ${points.map(({d,n,rate},i)=>`<button data-action="day:${d}" title="${d}　${n}問　${rate??'—'}%" aria-label="${d} ${n}問 正答率${rate??'—'}%" style="--h:${n/max*100}%">
              <i></i>${range===7||i%6===0?`<small>${Number(d.slice(-5,-3))}/${Number(d.slice(-2))}</small>`:''}
              ${rate==null?'':`<b style="bottom:${rate}%"></b>`}
            </button>`).join('')}
            <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline vector-effect="non-scaling-stroke" fill="none" stroke="#e88b43" stroke-width="2" points="${ticks.join(' ')}"/></svg>
          </div><div class="axis"><span>100</span><span>0</span></div>
        </div>
        <p class="note">日付を選ぶと、その日の学習履歴を確認できます。</p>
      </section>
    </div>
    <section class="panel block log"><div class="row"><h3>${fmt(selectedDay+'T12:00',{month:'long',day:'numeric'})}の学習履歴</h3><span>${day.n}問　正答率 ${day.rate??'—'}%</span></div>
      ${day.n?[...selected].reverse().map(e=>{
        const q=lookup.get(e.key);
        return `<div class="logItem"><span class="${e.ok?'good':'bad'}">${e.ok?'正解':'不正解'}</span><div>${esc(q?.title||e.key)}<small>${e.exam?'確認テスト ・ ':''}${q?subjects[q.subject]+' ・ '+q.label:''}</small></div>
          <small>${new Date(e.at).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})}</small></div>`;
      }).join(''):empty('この日の学習履歴はありません。')}
    </section>`;
}
const prompts={
  word:'この古文単語の意味を選びましょう。',context:'強調された部分の意味を選びましょう。',
  reading:'この例での読みを選びましょう。',meaning:'この例での意味を選びましょう。',
  translate:'この漢文の現代語訳を選びましょう。',marks:'書き下し文に合わせて返り点を付けましょう。',
  write:'返り点を参考に、書き下し文を入力しましょう。'
};
const focusWord=text=>esc(text).replace(/【(.+?)】/g,'<mark>$1</mark>');
function vertical(q,editable=false,value) {
  const marks=value===undefined?q.glyphs.map(g=>g.mark):value.split('|');
  return `<div class="vertical ${editable?'editable':''}" lang="ja">${q.glyphs.map(({char,kana},i)=>{
    const glyph=`<span class="glyph">${esc(char)}<small>${esc(kana)}</small><b>${esc(marks[i])}</b></span>`;
    return editable?`<button data-action="glyph:${i}" aria-pressed="${session.cursor===i}" aria-label="${esc(char)}の返り点 ${esc(marks[i]||'なし')}">${glyph}</button>`:glyph;
  }).join('')}</div>`;
}
function explain(q){
  const d=q.item;
  const syntax=q.glyphs?`<div class="sample">${vertical(q)}<div><strong>${esc(d.answers[0])}</strong><p>${esc(d.translation)}</p></div></div>`:'';
  const detail=d.pos?`<p>${esc(d.word)}（${esc(d.pos)}）　${esc(d.meanings.join('・'))}</p><p>${focusWord(d.example)}<br>${esc(d.translation)}</p>`:
    d.reading?`<p>${esc(d.word)}（${esc(d.reading)}）　${esc(d.meaning)}</p><p>${esc(d.example)}　→　${esc(d.kundoku)}</p>`:syntax;
  return `<div class="explain">${detail}<b>${icon('bulb',18)}解説</b><p>${esc(d.note)}</p></div>`;
}
function start(list,exam=false){
  if(!list.length) return;
  session={owner:db.owner,keys:list.map(q=>q.key),exam,index:0,results:[],origin:page};
  setupQuestion();
  go('quiz');
}
function current(){return lookup.get(session.keys[session.index])}
function setupQuestion(){
  const q=current();
  session.choices=['marks','write'].includes(q.mode)?[]:options(q,bank);
  session.cursor=0;
  session.marks=q.glyphs?.map(()=>'' )||[];
  session.input='';
  db.session(session);
}
function questionBody(q,result){
  const d=q.item;
  if(q.mode==='marks'){
    const marks=session.marks;
    const symbols=unique(['レ','一','二','三','上','中','下',...q.glyphs.map(g=>g.mark).filter(Boolean)]);
    return `<div class="markArea">${vertical(q,!result,marks.join('|'))}<div><small>書き下し文</small>
      <p class="serif">${esc(d.answers[0])}</p>
      ${result?'':`<p class="note">漢字を選び、左下に入る返り点を選択してください。不要な箇所は空欄にします。</p>
      <div class="symbols">${symbols.map(x=>btn('mark:'+x,x)).join('')}${btn('mark:','消す')}</div>`}</div></div>`;
  }
  if(q.mode==='write') return `<div class="markArea">${vertical(q)}<div>
    <label for="writing">書き下し文</label><textarea id="writing" placeholder="ここに入力" maxlength="200" ${result?'readonly':''}>${esc(session.input)}</textarea>
    <p class="note">漢字を残し、歴史的仮名遣いで入力。句読点と空白は採点に含みません。</p></div></div>`;
  const prompt=q.mode==='word'?esc(d.word):q.mode==='context'?focusWord(d.example):
    q.glyphs?vertical(q):`${esc(d.word)}<small>用例　${esc(d.example)}</small>`;
  return `<div class="stem serif ${q.mode}">${prompt}</div>
    <div class="options">${session.choices.map((x,i)=>{
      const cls=!result?'':x===q.answer?'right':x===result.value?'wrong':'';
      return btn('answer:'+i,`<small>${i+1}</small>${esc(x)}${cls?icon(cls==='right'?'check':'cross',19):''}`,cls,!!result);
    }).join('')}</div>`;
}
function quiz(){
  const {index,results,keys,exam}=session;
  if(index>=keys.length) return finishView();
  const q=current(),result=results[index];
  return `<div class="${q.subject}">
    <div class="row quizTop"><a href="#${session.origin}" class="back">${icon('back',17)}中断する</a><b>${exam?'確認テスト ・ ':''}${index+1} / ${keys.length} 問</b></div>
    ${bar(results.length,keys.length)}
    <section class="panel question">
      <small class="badge">${subjects[q.subject]} ・ ${q.label} ・ ${esc(q.stage)}${q.item.pos?' ・ '+esc(q.item.pos):''}</small>
      <h3>${prompts[q.mode]}</h3>${questionBody(q,result)}
      ${result?`<div id="feedback" tabindex="-1">
          <h2 class="${result.ok?'good':'bad'}">${icon(result.ok?'check':'cross',24)}${result.ok?'正解！':'不正解'}<small>${db.stats.get(q.key)?.mastered?'習得済み':result.ok?'あと1回正解で習得':'10分後に復習'}</small></h2>
          ${q.mode==='marks'?'':`<p>正解　<strong>${esc(q.answer)}</strong></p>`}
          ${explain(q)}
        </div>${btn('next',(index+1===keys.length?'結果を見る':'次の問題')+icon('arrow'),'primary wide')}`:
        `<div class="row quizActions">${btn('skip','わからない','outline')}${session.choices.length?'':btn('submit',exam?'解答を確定':'答え合わせ','primary')}</div>`}
    </section></div>`;
}
function answer(value){
  if(page!=='quiz'||!current()||session.results[session.index]) return;
  const q=current(),ok=value!==null && check(q,value);
  session.results.push({value,ok});
  if(session.exam) { next();return }
  db.record(q.key,ok,false);
  db.session(session);
  render();
  $('#feedback')?.focus({preventScroll:true});
  $('#feedback')?.scrollIntoView({block:'nearest'});
  if($('.wide')?.getBoundingClientRect().bottom>innerHeight-(innerWidth<=735?85:0)) $('.wide').scrollIntoView({block:'end'});
}
function next(){
  if(!session.results[session.index]) return;
  session.index++;
  if(session.index===session.keys.length){
    if(session.exam){
      const at=Date.now();
      db.append(session.results.map(({ok},i)=>({id:crypto.randomUUID(),key:session.keys[i],ok,exam:true,at})));
      db.sync();
    }
    db.session(null);
  } else setupQuestion();
  render();
  window.scrollTo(0,0);
}
function finishView(){
  const {results,keys,exam}=session,score=summary(results);
  return `<section class="panel block result">
    <div class="disc medal">${icon('medal',28)}</div>
    <h1>${exam?'確認テスト':'学習'}の結果</h1><strong>${score.rate}<small>%</small></strong>
    <p>${score.n}問中 ${score.correct}問正解</p>
    <div class="actionRow">${score.n>score.correct?btn('retry','間違えた問題を復習','primary'):''}<a class="outline" href="#${session.origin}">戻る</a><a class="outline" href="#home">学習ホーム</a></div>
    </section><section class="panel block"><h2>解答と解説</h2>
    ${results.map(({value,ok},i)=>{
      const q=lookup.get(keys[i]);
      return `<details ${ok?'':'open'}><summary><span class="${ok?'good':'bad'}">${ok?'正解':'不正解'}</span>　${esc(q.title)} <small>${q.label}</small></summary>
        <p>あなたの解答　${value===null?'わからない':q.mode==='marks'?vertical(q,false,value):esc(value)}</p>
        ${q.mode==='marks'?'':`<p>正解　${esc(q.answer)}</p>`}${explain(q)}</details>`;
    }).join('')}</section>`;
}

function settings(){
  popup('設定',`<h3>学習履歴</h3><p>${esc(db.user?.name||'ゲスト')} ・ <span id="syncState">${db.syncState}</span></p>
    <div class="actionRow">${btn('login',db.user?'アカウント設定':icon('google',18)+'Googleでログイン','outline')}
      ${db.user?btn('sync','今すぐ同期','outline'):''}</div>
    <h3>ホーム画面に追加</h3>
    <p>iPhone・iPad では Safari の共有メニューから「ホーム画面に追加」を選びます。Android・PC では Chrome のメニューから「アプリをインストール」または「ホーム画面に追加」を選びます。</p>
    ${installEvent?btn('install',icon('phone')+'インストール','primary'):''}
    <h3>データの保存先</h3>
    <p class="note">ゲストの履歴はこのブラウザに保存されます。ログインすると同じ Google アカウントの端末間で学習履歴を同期します。演習の途中経過は端末ごとに保存されます。</p>`);
}
async function signIn(){
  popup('Google ログイン','<p>接続を確認しています…</p>');
  try{
    const {clientId,user,firebase}=await db.profile();
    if(!modal.open) return;
    if(!clientId && !firebase){
      popup('Google ログイン',`<p>この環境では Google ログインがまだ設定されていません。ゲストの学習履歴は端末に保存されます。</p><p class="note">管理者は README に沿って Google クライアント ID とデータベースを設定してください。</p>${btn('close','閉じる','outline')}`);
      return;
    }
    if(user){
      popup('アカウント',`<h3>${esc(user.name)}</h3><p id="syncState">${db.syncState}</p><div class="actionRow">${btn('sync','今すぐ同期','outline')}${btn('logout','ログアウト','outline')}</div>`);
      return;
    }
    popup('Google ログイン',`<p>同じアカウントを使って、スマートフォンや PC で解答履歴を同期できます。</p>
      ${!db.user && db.events.length?'<label><input type="checkbox" id="copy">ゲストの履歴も取り込む</label>':''}
      <div id="googleButton">${firebase?btn('firebaseLogin',icon('google',18)+'Googleでログイン','outline'):''}</div>`);
    if(firebase) return;
    if(!window.google?.accounts){
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.onload=resolve;script.onerror=reject;
        script.src='https://accounts.google.com/gsi/client';
        document.head.append(script);
      });
    }
    if(!$('#googleButton')) return;
    google.accounts.id.initialize({client_id:clientId,callback:async({credential})=>{
      const copy=$('#copy')?.checked;
      try{
        const {user}=await request('login',{credential});
        db.switchUser(user,copy);
        close();toast('ログインしました');
      }catch{toast('認証できませんでした。もう一度お試しください。')}
    }});
    google.accounts.id.renderButton($('#googleButton'),{theme:'outline',size:'large',locale:'ja'});
  }catch{
    popup('接続できませんでした',`<p>ネットワークを確認して、もう一度お試しください。</p>${btn('login','再試行','outline')}${db.user?btn('logout','ログアウト','outline'):''}`);
  }
}
async function handle(action){
  const [type,arg]=action.split(':');
  switch(type){
    case 'close': close();return;
    case 'settings': settings();return;
    case 'install': if(installEvent){await installEvent.prompt();installEvent=null;close()}return;
    case 'login': await signIn();return;
    case 'sync': await db.sync();toast(db.syncState);return;
    case 'firebaseLogin': {
      const button=$('[data-action="firebaseLogin"]');
      button.disabled=true;
      try{
        const user=await db.firebase.login();
        db.switchUser(user,$('#copy')?.checked);
        close();toast('ログインしました');
      }catch(error){
        button.disabled=false;
        const message={
          'auth/operation-not-allowed':'FirebaseでGoogleログインを有効にしてください。',
          'auth/unauthorized-domain':'Firebaseの承認済みドメインにこのサイトを追加してください。'
        }[error.code];
        toast(message||'ログインできませんでした。もう一度お試しください。');
      }
      return;
    }
    case 'logout':
      try{
        if(db.user?.id.startsWith('firebase-')){
          const {firebaseConnection}=await import('./firebase-sync.js');
          await (await firebaseConnection()).logout();
        }else await request('logout',{});
        window.google?.accounts?.id?.disableAutoSelect();
        db.switchUser(null); close();toast('ログアウトしました');
      }catch{toast('通信できません。接続後にログアウトしてください。')}
      return;
    case 'resume': session=resumeData();go('quiz');return;
    case 'mode': mode=arg;stage='';break;
    case 'stage': stage=unique(bank.filter(q=>q.mode===mode).map(q=>q.stage))[Number(arg)];break;
    case 'book': book(stagePool(),stage+' ・ '+modes[mode][0]);return;
    case 'reviewBook': book(reviewPool(),'復習リスト');return;
    case 'study': start(select(stagePool(),db.stats,kind,count));return;
    case 'reviewKind': reviewKind=arg;break;
    case 'review': start(reviewPool().slice(0,count));return;
    case 'testSubject': testSubject=arg;testMode='all';testStage='all';break;
    case 'test': start(select(testPool(),db.stats,'random',count),true);return;
    case 'retry':
      session={owner:db.owner,keys:session.keys.filter((_,i)=>!session.results[i].ok),origin:session.origin,index:0,exam:false,results:[]};
      setupQuestion();window.scrollTo(0,0);break;
    case 'glyph':session.cursor=Number(arg);db.session(session);break;
    case 'mark':session.marks[session.cursor]=arg;db.session(session);break;
    case 'answer':answer(session.choices[Number(arg)]);return;
    case 'skip':answer(null);return;
    case 'submit':
      if(current().mode==='write' && !session.input.trim()) {toast('書き下し文を入力してください');return}
      answer(current().mode==='marks'?session.marks.join('|'):session.input);return;
    case 'next':next();return;
    case 'day':selectedDay=arg;month=arg.slice(0,7);break;
    case 'today':selectedDay=dayKey();month=selectedDay.slice(0,7);break;
    case 'month':{
      const d=new Date(month+'-01T12:00:00');d.setMonth(d.getMonth()+Number(arg));
      selectedDay=dayKey(d);month=selectedDay.slice(0,7);break;
    }
  }
  render();
}
document.addEventListener('click',e=>{
  const button=e.target.closest('button[data-action]');
  if(button && !button.disabled) handle(button.dataset.action);
});
root.addEventListener('change',({target:{id,value}})=>{
  switch(id){
    case 'pos':pos=value;if(!stagePool().length) stage=bank.find(q=>q.mode===mode && q.item.pos===pos)?.stage;break;
    case 'kind':kind=value;break;
    case 'count':count=Number(value);break;
    case 'filter':filter=value;break;
    case 'testMode':testMode=value;testStage='all';break;
    case 'testStage':testStage=value;break;
    case 'range':range=Number(value);break;
    default:return;
  }
  render();
});
root.addEventListener('input',e=>{if(e.target.id==='writing'){session.input=e.target.value;db.session(session)}});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e});
window.addEventListener('storage',e=>{
  if(e.key==='km:account'){location.reload();return}
  if(e.newValue && e.key?.startsWith('km:attempt:'+db.owner+':')){
    const item=JSON.parse(e.newValue);
    if(!db.events.some(r=>r.id===item.id)){
      db.append([item]);
      if(page!=='quiz')render();
    }
  }
});
async function init(){
  const entries=await Promise.all(['kobun','kanji','syntax'].map(async name=>{
    const r=await fetch('/data/'+name+'.json');
    if(!r.ok) throw Error(name);
    return [name,await r.json()];
  }));
  bank=buildBank(Object.fromEntries(entries));
  lookup=new Map(bank.map(q=>[q.key,q]));
  window.addEventListener('hashchange',route);
  route();
  const refresh=()=>{
    if(document.hidden) return;
    if(page!=='quiz' && !modal.open && !document.activeElement?.matches('select')) render();
    if(db.user)db.sync();
  };
  db.profile().catch(()=>{});
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',refresh);
  setInterval(refresh,60000);
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>toast('オフライン用データを保存できませんでした'));
}
init().catch(err=>{
  console.error(err);
  root.innerHTML='<p class="warning">教材を読み込めませんでした。通信環境を確認してから再読み込みしてください。</p><a href="/" class="outline">再読み込み</a>';
});
