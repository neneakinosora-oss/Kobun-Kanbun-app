import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {extname} from 'node:path';
import pg from 'pg';
import {OAuth2Client} from 'google-auth-library';

const mime = {'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json',
  '.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp'};
const schema = [
  `CREATE TABLE IF NOT EXISTS sessions (
    digest text PRIMARY KEY, owner text NOT NULL, display_name text NOT NULL, expires timestamptz NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS attempts (
    seq bigserial PRIMARY KEY, owner text NOT NULL, id uuid NOT NULL, item text NOT NULL,
    at_ms bigint NOT NULL, correct boolean NOT NULL, exam boolean NOT NULL, UNIQUE(owner,id))`,
  'CREATE INDEX IF NOT EXISTS by_owner ON attempts(owner,seq)'
];
async function readJSON(req) {
  let size=0;
  const chunks=[];
  for await(const chunk of req) {
    if((size+=chunk.length)>65536) throw new Error('bad request');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
function valid(e) {
  return e && typeof e.id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(e.id) &&
    typeof e.key==='string' && /^[\w:-]{1,96}$/.test(e.key) &&
    Number.isSafeInteger(e.at) && e.at>0 && e.at<Date.now()+86400000 &&
    typeof e.ok==='boolean' && typeof e.exam==='boolean';
}
const digest = token => createHash('sha256').update(token).digest('hex');
const google = new OAuth2Client();
async function verifyGoogle(idToken,audience) {
  const ticket = await google.verifyIdToken({idToken, audience});
  const payload = ticket.getPayload();
  return {id:payload.sub, name:payload.name || '学習者'};
}
export async function makeServer({db,clientId,verify=verifyGoogle,secure=true,firebase=false}={}) {
  if (db) for(const sql of schema) await db.query(sql);
  const loginEnabled = !!(db && clientId);
  async function api(req,res,path) {
    const send = (status,data={})=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(JSON.stringify(data));
    };
    if(!loginEnabled) return path==='/api/profile'?send(200,{clientId:null,firebase}):send(503);
    const token = /(?:^|;\s*)koten=([\w-]+)/.exec(req.headers.cookie||'')?.[1];
    const hash = token && digest(token);
    const lookup = async()=>hash && (await db.query(
      'SELECT owner AS id, display_name AS name FROM sessions WHERE digest=$1 AND expires>now()',[hash])).rows[0];
    if (req.method==='GET' && path==='/api/profile') return send(200,{clientId,user:await lookup()||null});
    if(req.method!=='POST' || req.headers['content-type']!=='application/json' ||
       req.headers['x-koten']!=='1' || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')) return send(403);
    let body;
    try{body=await readJSON(req)}catch{return send(400)}
    if(!body || typeof body!=='object') return send(400);
    const cookie=(value,age)=>res.setHeader('Set-Cookie',
      'koten='+value+'; HttpOnly; Path=/; SameSite=Lax; Max-Age='+age+(secure?'; Secure':''));
    if(path==='/api/login') {
      if(typeof body.credential!=='string' || body.credential.length>8192) return send(400);
      let user;
      try {user=await verify(body.credential,clientId)}catch{return send(401)}
      if(!user?.id) return send(401);
      const fresh=randomBytes(32).toString('base64url');
      await db.query('DELETE FROM sessions WHERE expires<=now() OR digest=$1',[hash||'']);
      await db.query("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '30 days')",
        [digest(fresh),user.id,user.name]);
      cookie(fresh,2592000);
      return send(200,{user});
    }
    if(path==='/api/logout'){
      if(hash) await db.query('DELETE FROM sessions WHERE digest=$1',[hash]);
      cookie('',0);
      return send(200);
    }
    if(path!=='/api/sync') return send(404);
    const user=await lookup();
    if(!user || body.owner!==user.id) return send(401);
    const {events,since}=body;
    if(!Array.isArray(events) || events.length>200 || !events.every(valid) ||
       !Number.isSafeInteger(since) || since<0) return send(400);
    if(events.length) {
      // Serialize sequence allocation per learner so the sync cursor never skips an uncommitted page.
      await db.query(`WITH locked AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtext($1)))
        INSERT INTO attempts(owner,id,item,at_ms,correct,exam)
        SELECT $1,x.id,x.key,x.at,x.ok,x.exam FROM locked CROSS JOIN
        jsonb_to_recordset($2::jsonb) AS x(id uuid,key text,at bigint,ok boolean,exam boolean)
        ON CONFLICT(owner,id) DO NOTHING`,[user.id,JSON.stringify(events)]);
    }
    const {rows}=await db.query(`SELECT seq,id,item AS key,at_ms AS at,correct AS ok,exam
      FROM attempts WHERE owner=$1 AND seq>$2 ORDER BY seq LIMIT 1000`,[user.id,since]);
    return send(200,{events:rows.map(({id,key,at,ok,exam})=>({id,key,at:Number(at),ok,exam})),
      since:Number(rows.at(-1)?.seq??since),more:rows.length===1000});
  }
  return createServer(async (req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client https://www.gstatic.com https://apis.google.com; style-src 'self' 'unsafe-inline' https://accounts.google.com; frame-src https://accounts.google.com https://kotenkanbunapp.firebaseapp.com; connect-src 'self' https://accounts.google.com https://www.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com; img-src 'self' data: https://*.googleusercontent.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      const path = req.url.split('?')[0];
      if(path==='/healthz'){res.end('ok');return}
      if(path.startsWith('/api/')) return await api(req,res,path);
      const file=path==='/'?'/index.html':path;
      const type=mime[extname(file)];
      if(!['GET','HEAD'].includes(req.method) || !/^\/(?:assets\/|data\/)?[a-z0-9_-]+\.[a-z]+$/.test(file) || !type) {
        res.writeHead(404).end();return;
      }
      const data=await readFile(fileURLToPath(new URL('./public'+file,import.meta.url)));
      res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'});
      res.end(data);
    } catch(err) {
      if(err.code!=='ENOENT') console.error('Request failed:',err.code || err.name);
      if(!res.headersSent) res.writeHead(err.code==='ENOENT'?404:500);
      res.end();
    }
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {PORT=3000,DATABASE_URL,GOOGLE_CLIENT_ID,NODE_ENV}=process.env;
  const db=DATABASE_URL ? new pg.Pool({connectionString:DATABASE_URL,max:6}) : null;
  db?.on('error',err=>console.error('Database connection error',err.code));
  const server=await makeServer({db,clientId:GOOGLE_CLIENT_ID,secure:NODE_ENV==='production'||!!process.env.RENDER, firebase:!!process.env.RENDER});
  server.listen(Number(PORT),'0.0.0.0',()=>console.log('古典Master listening on port',PORT));
}
