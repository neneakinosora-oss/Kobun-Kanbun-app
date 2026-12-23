import {firebaseConnection} from './firebase-sync.js';
import {merge,aggregate} from './study.js';
const read = (key,fallback) => {
  try{return JSON.parse(localStorage.getItem('km:'+key))??fallback}catch{return fallback}
};
export function writeLocal(key,data) {
  try{
    if(data==null) localStorage.removeItem('km:'+key);
    else localStorage.setItem('km:'+key,JSON.stringify(data));
    return true;
  }catch{return false}
}
export async function request(path,body) {
  const response = await fetch('/api/'+path,body===undefined?{cache:'no-store'}:{
    method:'POST',headers:{'Content-Type':'application/json','X-Koten':'1'},
    body:JSON.stringify(body)
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
function readEvents(owner) {
  const prefix='km:attempt:'+owner+':';
  try {
    return merge(Object.keys(localStorage).filter(k=>k.startsWith(prefix))
      .map(k=>read(k.slice(3),null)).filter(e=>e?.id && typeof e.key==='string'));
  }catch{return []}
}
export class History {
  constructor(changed) {
    this.changed=changed;
    this.use(read('account',null));
  }
  use(user) {
    this.user=user;
    this.owner=user?.id || 'guest';
    this.events=readEvents(this.owner);
    this.stats=aggregate(this.events);
    this.remote=new Set();
    this.cursor=user?.id.startsWith('firebase-')?null:0;
    this.pending=false;
    this.syncState=user?'同期を待っています':'この端末に保存';
    this.error=false;
    this.generation=(this.generation||0)+1;
  }
  session(session) { return writeLocal('session:'+this.owner,session) }
  resume() { return read('session:'+this.owner,null) }
  append(events) {
    for(const e of events) if(!writeLocal('attempt:'+this.owner+':'+e.id,e)) this.error=true;
    this.events=merge(this.events,events);
    this.stats=aggregate(this.events);
  }
  record(key,ok,exam) {
    const id=crypto.randomUUID();
    this.append([{id,key,ok,exam,at:Date.now()}]);
    this.sync();
    return id;
  }
  switchUser(user,copy=false) {
    const guests=copy?readEvents('guest'):[];
    this.use(user);
    writeLocal('account',user);
    if(guests.length) this.append(guests);
    this.changed(true);
    this.sync();
  }
  async profile() {
    const info=await request('profile');
    this.clientId=info.clientId;
    if(info.firebase){
      this.firebase=await firebaseConnection();
      info.user=this.firebase.user();
    }
    if(info.user && this.user?.id!==info.user.id) this.switchUser(info.user);
    else if(!info.user && this.user) {
      this.syncState='同期を再開するには再ログインしてください';
      this.changed(false);
    } else this.sync();
    return info;
  }
  async sync() {
    if(!this.user || this.pending) return;
    const generation=this.generation;
    this.pending=true;
    let changed=false;
    try{
      let more=true;
      while(more) {
        const events=this.events.filter(e=>!this.remote.has(e.id)).slice(0,200);
        const payload={owner:this.owner,events,since:this.cursor};
        const data=this.user.id.startsWith('firebase-')
          ? await (await firebaseConnection()).sync(payload,this.remote)
          : await request('sync',payload);
        if(this.generation!==generation) return;
        for(const e of [...(data.sent===false?[]:events),...data.events]) this.remote.add(e.id);
        const before=this.events.length;
        if(data.events.length) this.append(data.events);
        changed ||= before!==this.events.length;
        this.cursor=data.since;
        more=data.more || this.events.some(e=>!this.remote.has(e.id));
      }
      this.syncState='同期済み';
    }catch(err){
      if(this.generation!==generation) return;
      const details={
        'permission-denied':'同期できません。Firestoreのルールが公開済みか確認してください。',
        'unauthenticated':'再ログインが必要です。',
        'not-found':'Firestoreの既定データベースが見つかりません。',
        'failed-precondition':'Firestoreの設定を確認してください。',
        'unavailable':'通信できません。接続後に再試行します。'
      };
      this.syncState=err.message==='401'?'再ログインが必要です。':
        details[err.code]||'未同期 ・ 接続後に再試行します';
    }finally{
      if(this.generation===generation) {
        this.pending=false;
        this.changed(changed);
      }
    }
  }
}
