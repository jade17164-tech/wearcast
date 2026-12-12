// node tests/fitting-reuse.cjs [html] [original-html] [--report=result.json]
// In a clean browser, capture the actual input to each edit and every
// generated request. Synthetic responses permit testing multi-step edits.
const path=require('node:path');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');
const {isDeepStrictEqual}=require('node:util');
async function inspect(){
 const digest=async value=>{
  if(value==null)return null;
  const bytes=new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 };
 const specs=['bomber','knit','slacks','derby','campusCap','blackFrames'];
 const ids=specs.map((id,n)=>{
  const stock=item(id),name='등록 '+stock.name,key='custom-'+n;
  const front={role:'정면',img:stock.img,studioImg:stock.img,studioLocalReview:1,studioReview:1,productKind:'studio'};
  state.items.push({...stock,name,id:key,revision:2,cover:0,photos:[{role:'후면',img:item('tee').img},front]});
  return key;
 });
 const clothes=['tee','jeans','sneakers'],other=specs.slice(0,4);
 const [hat,frame]=ids.slice(4);
 const specsToTest=ids.map(id=>['registered-'+item(id).category,[id]]);
 specsToTest.push(
  ['six-registered',ids],
  ['same-body-frames',[...clothes,frame],clothes],
  ['same-body-cap',[...clothes,hat],clothes],
  ['no-active-known-body-frames',[...clothes,frame]],
  ['no-active-known-body-hat-frames',[...clothes,hat,frame]],
  ['distinct-visible-known-body-frames',[...clothes,frame],other],
  ['distinct-visible-known-body-cap-frames',[...clothes,hat,frame],other],
  ['retake',[...clothes,frame],other,true],
  ['personal-exact-body',[...ids.slice(0,4),frame],other,false,true],
  ['remove-outer',other.slice(1),other],
  ['layered',['bomber','knit','tee','jeans','sneakers'],clothes]
 );
 const rows={},failuresList=[],edit=editConfirmedPhoto;
 let row;
 editConfirmedPhoto=async function(before,after,changes,provider,job,legacy){
  row.before=before?.ids??null;
  row.source=await digest(legacy||(before?takePhoto(before).src:targetModel(after).img));
  row.changes=changes;
  return edit(...arguments);
 };
 requestFitting=async body=>{
  const record={hash:await digest(body),changed:body.changed,restore:body.restore,
   tile:await digest(body.model),identity:await digest(body.identityImage),
   pieces:await Promise.all(body.pieces.map(async p=>[p.name,p.category,await digest(p.image),p.referenceView||'front']))};
  row.requests.push(record);
  if(body.changed.includes('모자'))throw Error('시험용 모자 요청 확인');
  const {canvas,ctx}=canvasForImage(await loadBitmap(body.model));
  const {width,height}=canvas,im=ctx.getImageData(0,0,width,height);
  for(let i=0;i<im.data.length;i+=4)for(let c=0;c<3;c++)im.data[i+c]+=18;
  ctx.putImageData(im,0,0);return canvas.toDataURL();
 };
 serverAvailable=true;fitProvider='subscription';page='test';persist=async()=>{};render=()=>{};showFitProgress=()=>{};
 for(const [name,selected,active=null,retake=false,personal=false] of specsToTest){
  const check=(condition,reason)=>{if(!condition)failuresList.push(name+': '+reason)};
  recentFitTiles.clear();state.tryPhotos={};state.model='sample';roomRequest=null;
  state.roomLookId='test';state.roomSelection=selected;
  state.roomApplied=active?captureLook(active):null;
  if(personal){
   const base=captureLook(ids.slice(0,4));
   state.tryPhotos[photoID(base)]={img:IMAGES.studioBomberV3,kind:'AI 착장',version:outfitFitVersion(base.ids)};
  }
  const before=retake?null:state.roomApplied,s=roomLook();
  const origin=before?takePhoto(before).src:targetModel(s).img;
  const changes=before?changedParts(before,s):[...new Set(idsInOrder(s.ids).map(it=>it.category))];
  rows[name]=row={requests:[]};
  if(retake)queueGeneration(s,true);else applySelected();
  for(let n=0;pendingJobs.has(photoID(s));n++){
   if(n>1200)throw Error(name+' timed out');await new Promise(r=>setTimeout(r,25));
  }
  row.error=failures.get(photoID(s))||null;
  row.photo=await digest(takePhoto(s)?.src);
  check(JSON.stringify(row.before)===JSON.stringify(before?.ids??null),'basis');
  check(row.source===await digest(origin),'source image');
  check(JSON.stringify(changes)===JSON.stringify(row.changes),'changes');
  const categories=[...new Set(row.requests.flatMap(r=>r.changed))].sort();
  check(JSON.stringify(categories)===JSON.stringify(changes.filter(c=>c!=='안경').sort()),'request categories');
  if(changes.includes('모자'))check(row.error==='시험용 모자 요청 확인','last request not reached');
  else check(!row.error&&row.photo,'incomplete '+row.error);
  const sent=row.requests.flatMap(r=>r.pieces);
  for(const id of selected){
   const it=item(id);
   if(!ids.includes(id)||it.category==='안경'||!changes.includes(it.category))continue;
   const img=await digest(it.img);
   check(sent.some(([n,c,p,v])=>n===it.name&&c===it.category&&p===img&&v==='front'),'registered reference '+it.category);
  }
 }
 return {rows,failuresList};
}
async function sample(browser,html){
 const p=await browser.newPage(),issues=[],origin='http://127.0.0.1:8765';
 try{
  p.on('pageerror',e=>issues.push(e.message));
  await p.route('**/*',r=>{
   const req=r.request();
   if(req.method()==='POST')issues.push('unexpected transmission');
   if(req.url()===origin+'/')return r.fulfill({path:html,contentType:'text/html; charset=utf-8'});
   if(req.url()===origin+'/api/try-on/status')return r.fulfill({json:{ready:true,provider:'subscription',service:'wearcast'}});
   return r.abort();
  });
  await p.goto(origin+'/#room');await p.waitForFunction(()=>!!serviceCheck);await p.evaluate(()=>serviceCheck);
  const result=await p.evaluate(inspect);
  result.failuresList.push(...issues);
  return result;
 }finally{await p.close()}
}
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const args=process.argv.slice(2),report=args.find(f=>f.startsWith('--report='))?.slice(9);
  const files=args.filter(f=>!f.startsWith('--report='));
  if(!files.length)files.push(path.join(__dirname,'..','wearcast-sample.html'));
  const sha=files.map(f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex'));
  const [current,...others]=await Promise.all(files.map(f=>sample(browser,path.resolve(f))));
  const failures=current.failuresList,all=Object.keys(current.rows);
  for(const other of others){
   failures.push(...other.failuresList);
   for(const name of all){
    const expected=other.rows[name],got=current.rows[name];
    const diffs=Object.keys(expected).filter(k=>!isDeepStrictEqual(expected[k],got[k]));
    if(diffs.length)failures.push(name+': different '+diffs.join(', '));
   }
  }
  const count=Object.values(current.rows).reduce((n,row)=>n+row.requests.length,0);
  const summary={cases:all.length,requests:count,compared:others.length,failures,sha};
  if(report)fs.writeFileSync(report,JSON.stringify({...summary,mode:'isolated browser, synthetic responses, final hat request intercepted',
   rows:current.rows,referenceRequests:others.map(v=>Object.values(v.rows).reduce((n,r)=>n+r.requests.length,0))},null,2));
  console.log(JSON.stringify(summary));
  if(failures.length)process.exitCode=1;
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
