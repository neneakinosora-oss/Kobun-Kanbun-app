// Every (mode, item) has its own progress. Stable keys let JSON files grow.
export const modes = {
  word: ['古文単語', 'kobun', '8択'],
  context: ['例文問題', 'kobun', '8択'],
  marks: ['返り点', 'syntax', '記号選択'],
  write: ['書き下し文', 'syntax', '記述'],
  reading: ['漢字の読み', 'kanji', '8択'],
  meaning: ['漢字の意味', 'kanji', '8択'],
  translate: ['例文問題', 'syntax', '8択']
};
export const subjects = { kobun: '古文', kanbun: '漢文' };
export const signs = {'㆑':'レ', '㆒':'一', '㆓':'二', '㆔':'三', '㆖':'上', '㆗':'中', '㆘':'下'};
export function parseText(text) {
  const glyphs = [];
  for (const char of text) {
    if (signs[char]) glyphs.at(-1).mark = signs[char];
    else if (/[ァ-ヶー]/u.test(char)) glyphs.at(-1).kana += char;
    else glyphs.push({char, mark:'', kana:''});
  }
  return glyphs;
}
export function buildBank(files) {
  const bank = [];
  for (const [mode, [label,file]] of Object.entries(modes)) {
    files[file].forEach((item, i) => {
      const subject = file === 'kobun' ? 'kobun' : 'kanbun';
      const stage = item.group || 'ステージ ' + (1 + Math.floor(i / 50));
      const glyphs = item.text ? parseText(item.text) : null;
      const title = item.word || glyphs.map(g => g.char).join('');
      const key = mode + ':' + item.id;
      const answer = {
        word:item.meanings?.join('・'), context:item.meanings?.[item.sense ?? 0],
        marks:glyphs?.map(g => g.mark).join('|'), write:item.answers?.[0],
        reading:item.reading, meaning:item.meaning, translate:item.translation
      }[mode];
      if (!answer || !/^[\w:-]{1,96}$/.test(key)) throw Error('問題データの形式が不正です ' + key);
      bank.push({key, mode, label, subject, stage, item, glyphs, title, answer});
    });
  }
  if (new Set(bank.map(q=>q.key)).size !== bank.length) throw Error('問題IDが重複しています');
  return bank;
}
export function shuffle(list) {
  const a = [...list];
  for (let i = a.length-1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i+1));
    [a[i],a[j]] = [a[j],a[i]];
  }
  return a;
}
function conflicts(a,b) {
  if (a.title === b.title || a.answer === b.answer) return true;
  if (a.item.exclude?.includes(b.item.id) || b.item.exclude?.includes(a.item.id)) return true;
  const left = a.item.meanings || [a.answer], right = b.item.meanings || [b.answer];
  return left.some(x => right.some(y => x===y || (Math.min(x.length,y.length)>=3 &&
    (x.includes(y) || y.includes(x)))));
}
export function options(q,bank) {
  if (q.item.wrong?.[q.mode]) {
    const other = [...new Set(q.item.wrong[q.mode])].filter(x => x && x !== q.answer);
    if (other.length>=7) return shuffle([q.answer,...shuffle(other).slice(0,7)]);
  }
  const pool = shuffle(bank.filter(p=>p.mode===q.mode && !conflicts(q,p)));
  if(q.item.pos) pool.sort((a,b)=>Number(b.item.pos===q.item.pos)-Number(a.item.pos===q.item.pos));
  const choices = [q];
  for (const p of pool) {
    if (choices.every(r => !conflicts(r,p))) choices.push(p);
    if (choices.length===8) break;
  }
  if (choices.length<8) throw Error('選択肢不足 ' + q.key);
  return shuffle(choices.map(p=>p.answer));
}
const normalize = str => str.normalize('NFKC').replace(/[\s、。，．,.「」『』！？!?]/gu,'');
export const check = (q,value) => q.mode==='write'
  ? q.item.answers.some(s=>normalize(s)===normalize(value)) : value===q.answer;
export const DAY = 86400000;
export function dayKey(now=Date.now()) {
  const d = new Date(now);
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
export function offsetDate(day,delta) {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate()+delta);
  return dayKey(d);
}
export function merge(...lists) {
  const all = new Map();
  for (const list of lists) for (const event of list) all.set(event.id,event);
  return [...all.values()].sort((a,b)=>a.at-b.at || a.id.localeCompare(b.id));
}
export function aggregate(events) {
  const map = new Map();
  for(const ev of events) {
    const s = map.get(ev.key) || {n:0, bad:0, streak:0};
    s.n++;
    if (!ev.ok) s.bad++;
    s.streak = ev.ok ? s.streak+1 : 0;
    s.mastered = s.streak >= 2;
    s.weak = !s.mastered && s.bad>0;
    s.due = ev.at + (ev.ok ? [0,1,3,7,14,30,60][Math.min(s.streak,6)]*DAY : 600000);
    map.set(ev.key,s);
  }
  return map;
}
export function select(pool,stats,kind='auto',count=10,now=Date.now()) {
  const rank = q=>{
    const s = stats.get(q.key);
    if(!s) return 2;
    if (s.due<=now) return 0;
    if (s.weak) return 1;
    return s.mastered ? 4 : 3;
  };
  const filtered = pool.filter(q=>{
    const s=stats.get(q.key);
    switch(kind){
      case 'due': return s?.due<=now;
      case 'weak': return s?.weak;
      case 'fresh': return !s;
      case 'learning': return !s?.mastered;
      default: return true;
    }
  });
  const list = shuffle(filtered);
  if(kind!=='random') list.sort((a,b)=>{
    const r=rank(a), other=rank(b);
    if (r!==other) return r-other;
    if (r===0) return stats.get(a.key).due - stats.get(b.key).due;
    if (r===1) return stats.get(b.key).bad - stats.get(a.key).bad;
    return 0;
  });
  return list.slice(0,count);
}
export function summary(events) {
  const n=events.length, correct=events.filter(e=>e.ok).length;
  return {n,correct,rate:n ? Math.round(correct/n*100) : null};
}
export function byDate(events) {
  const days = new Map();
  for(const e of events){
    const date=dayKey(e.at);
    if(!days.has(date)) days.set(date,[]);
    days.get(date).push(e);
  }
  return days;
}
export function consecutive(days,today=dayKey()) {
  let n=0, d=days.has(today)?today:offsetDate(today,-1);
  while(days.has(d)){ n++; d=offsetDate(d,-1); }
  return n;
}
