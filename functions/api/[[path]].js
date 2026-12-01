import {MAX_CHUNKS,matchQuery,wordCount,choosePassages,promptFor,SYSTEM} from '../../lib/core.js';
const SCHEMA=[
 'CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
 'CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT \'\', filename TEXT NOT NULL, expected INTEGER NOT NULL, status TEXT NOT NULL DEFAULT \'pending\', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
 'CREATE INDEX IF NOT EXISTS books_profile ON books(profile_id,status)',
 'CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(id UNINDEXED, book_id UNINDEXED, profile_id UNINDEXED, seq UNINDEXED, page UNINDEXED, body, tokenize=\'unicode61 remove_diacritics 2\')'
];
class ApiError extends Error {constructor(status,message){super(message);this.status=status;}}
const fail=(status,msg)=>{throw new ApiError(status,msg);};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const bounded=(v,n,label,required=true)=>{if(typeof v!=='string'||v.trim().length>n||(required&&!v.trim()))fail(400,`${label}: valor inválido (máximo ${n} caracteres).`);return v.trim();};
const uuid=()=>crypto.randomUUID();
async function auth(request,secret){if(!secret||secret.length<12)fail(503,'Configurá COLUMNISTA_PASSWORD (mínimo 12 caracteres) en Cloudflare.');const token=request.headers.get('Authorization')||'';const enc=new TextEncoder();const a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(token))),b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode('Bearer '+secret)));let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];if(diff)fail(401,'Contraseña incorrecta.');}
async function payload(req){if(!req.headers.get('content-type')?.includes('application/json'))fail(415,'Se requiere JSON.');try{return await req.json();}catch{fail(400,'Solicitud inválida.');}}
const profile=async(db,id)=>{const row=await db.prepare('SELECT * FROM profiles WHERE id=?').bind(id).first();if(!row)fail(404,'Columnista inexistente.');return row;};
const book=async(db,id)=>{const row=await db.prepare('SELECT * FROM books WHERE id=?').bind(id).first();if(!row)fail(404,'Libro inexistente.');return row;};
async function gemini(env,topic,passages){
  if(!env.GEMINI_API_KEY)fail(503,'Falta configurar GEMINI_API_KEY en Cloudflare.');
  const model=(env.GEMINI_MODEL||'gemini-3.8-flash').replace(/^models\//,'');
  if(!/^[a-zA-Z0-9_.-]+$/.test(model))fail(503,'GEMINI_MODEL no es válido.');
  const base={systemInstruction:{parts:[{text:SYSTEM}]},contents:[{role:'user',parts:[{text:promptFor(topic,passages)}]}],generationConfig:{temperature:0.7,maxOutputTokens:4096}};
  async function call(body){let response;try{response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});}catch{fail(502,'No se pudo conectar con Gemini. Probá nuevamente.');}
    if(!response.ok){if(response.status===429)fail(429,'Gemini alcanzó su cuota o límite de solicitudes.');if(response.status===404)fail(503,'El modelo configurado no está disponible. Revisá GEMINI_MODEL.');if(response.status===401||response.status===403)fail(503,'Gemini rechazó la clave o sus permisos.');fail(502,`Gemini devolvió un error HTTP ${response.status}.`);}
    const data=await response.json();const candidate=data.candidates?.[0];const text=(candidate?.content?.parts||[]).filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('\n').trim();if(!text)fail(502,'Gemini no devolvió una columna.');return text;
  }
  let text=await call(base);let count=wordCount(text);
  // A second request only when necessary; no mechanical truncation.
  if(count<450||count>550){const revised=await call({...base,contents:[...base.contents,{role:'model',parts:[{text}]},{role:'user',parts:[{text:`Reescribí el texto anterior: tiene ${count} palabras. Ajustalo a aproximadamente 500 (450–550). Conservá su fundamentación. Solo entregá el cuerpo de la columna.`}]}]});if(Math.abs(wordCount(revised)-500)<Math.abs(count-500))text=revised;}
  return {text,count:wordCount(text),model};
}
export async function onRequest({request,env,params}){
 try{
  await auth(request,env.COLUMNISTA_PASSWORD);if(!env.DB)fail(503,'Falta vincular la base D1 como DB.');const db=env.DB;
  const path=Array.isArray(params.path)?params.path.join('/'):String(params.path||'');const method=request.method;
  if(path==='login'&&method==='POST'){for(const s of SCHEMA)await db.prepare(s).run();return json({ok:true});}
  if(path==='profiles'&&method==='GET'){const {results}=await db.prepare('SELECT p.*, (SELECT COUNT(*) FROM books b WHERE b.profile_id=p.id AND b.status=\'ready\') AS book_count FROM profiles p ORDER BY p.created_at DESC').all();return json(results);}
  if(path==='profiles'&&method==='POST'){const data=await payload(request);const name=bounded(data.name,100,'Nombre');const id=uuid();await db.prepare('INSERT INTO profiles(id,name) VALUES (?,?)').bind(id,name).run();return json({id,name},201);}
  const m=path.match(/^profiles\/([\w-]+)(?:\/(books|generate))?$/);
  if(m){const id=m[1],action=m[2];await profile(db,id);
   if(!action&&method==='PATCH'){const data=await payload(request);const name=bounded(data.name,100,'Nombre');await db.prepare('UPDATE profiles SET name=? WHERE id=?').bind(name,id).run();return json({ok:true});}
   if(!action&&method==='DELETE'){await db.batch([db.prepare('DELETE FROM passages WHERE profile_id=?').bind(id),db.prepare('DELETE FROM books WHERE profile_id=?').bind(id),db.prepare('DELETE FROM profiles WHERE id=?').bind(id)]);return json({ok:true});}
   if(action==='books'&&method==='GET'){const {results}=await db.prepare('SELECT * FROM books WHERE profile_id=? ORDER BY created_at DESC').bind(id).all();return json(results);}
   if(action==='books'&&method==='POST'){const d=await payload(request);const title=bounded(d.title,240,'Título'),author=bounded(d.author||'',160,'Autor',false),filename=bounded(d.filename,240,'Archivo');if(!Number.isInteger(d.expected)||d.expected<1||d.expected>MAX_CHUNKS)fail(400,'Cantidad de fragmentos inválida.');const bid=uuid();await db.prepare('INSERT INTO books(id,profile_id,title,author,filename,expected) VALUES (?,?,?,?,?,?)').bind(bid,id,title,author,filename,d.expected).run();return json({id:bid},201);}
   if(action==='generate'&&method==='POST'){const d=await payload(request);const topic=bounded(d.topic,1500,'Tema');const q=matchQuery(topic);
     const samples=(await db.prepare(`SELECT p.id,p.book_id,p.body,p.page,b.title,b.author FROM passages p JOIN books b ON b.id=p.book_id WHERE p.profile_id=? AND b.status='ready' AND (CAST(p.seq AS INTEGER)=0 OR CAST(p.seq AS INTEGER)=CAST(b.expected/3 AS INTEGER) OR CAST(p.seq AS INTEGER)=CAST(2*b.expected/3 AS INTEGER)) ORDER BY CAST(p.seq AS INTEGER),b.id LIMIT 90`).bind(id).all()).results;
     if(!samples.length)fail(400,'Incorporá al menos un libro completamente indexado.');
     const relevant=q?(await db.prepare(`SELECT p.id,p.book_id,p.body,p.page,b.title,b.author FROM passages p JOIN books b ON b.id=p.book_id WHERE passages MATCH ? AND p.profile_id=? AND b.status='ready' ORDER BY bm25(passages) LIMIT 40`).bind(q,id).all()).results:[];
     if(!relevant.length&&!d.allowGeneral) return json({needsConfirmation:true,message:'No se encontraron coincidencias textuales con el tema. Podés reformularlo o generar a partir de pasajes representativos de la biblioteca.'});
     const selected=choosePassages(relevant,samples);const result=await gemini(env,topic,selected);return json({...result,matched:relevant.length});
   }
  }
  const b=path.match(/^books\/([\w-]+)(?:\/(chunks|finish))?$/);
  if(b){const row=await book(db,b[1]),id=row.id,action=b[2];
   if(!action&&method==='DELETE'){await db.batch([db.prepare('DELETE FROM passages WHERE book_id=?').bind(id),db.prepare('DELETE FROM books WHERE id=?').bind(id)]);return json({ok:true});}
   if(action==='chunks'&&method==='POST'){if(row.status!=='pending')fail(409,'Libro ya indexado.');const {chunks}=await payload(request);if(!Array.isArray(chunks)||!chunks.length||chunks.length>15)fail(400,'Lote inválido.');const ops=[];for(const c of chunks){if(!Number.isInteger(c.seq)||c.seq<0||c.seq>=row.expected||!Number.isInteger(c.page)||c.page<0||c.page>100000)fail(400,'Fragmento inválido.');const body=bounded(c.body,2400,'Fragmento');const cid=id+':'+c.seq;ops.push(db.prepare('DELETE FROM passages WHERE id=?').bind(cid),db.prepare('INSERT INTO passages(id,book_id,profile_id,seq,page,body) VALUES (?,?,?,?,?,?)').bind(cid,id,row.profile_id,c.seq,c.page,body));}await db.batch(ops);return json({ok:true});}
   if(action==='finish'&&method==='POST'){const r=await db.prepare('SELECT COUNT(*) AS n,COUNT(DISTINCT seq) AS unique_n FROM passages WHERE book_id=?').bind(id).first();if(r.n!==row.expected||r.unique_n!==row.expected)fail(409,'Carga incompleta. Eliminá el libro pendiente y volvé a cargarlo.');await db.prepare('UPDATE books SET status=\'ready\' WHERE id=?').bind(id).run();return json({ok:true});}
  }
  fail(404,'Ruta inexistente.');
 }catch(e){if(e instanceof ApiError)return json({error:e.message},e.status);console.error('COLUMNISTA:',e?.message);return json({error:'Error interno. Revisá la configuración de D1 y los registros de Cloudflare.'},500);}
}
