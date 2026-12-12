// node tests/capture-flow.cjs [html] [report.json] [--single]
// Capture six local mock product pages in Chromium. No public shopping
// site, AI service, personal profile, or remote model is used.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');
const single=process.argv.includes('--single');
const [source,report]=process.argv.slice(2).filter(arg=>arg!=='--single');
const file=path.resolve(source||path.join(__dirname,'..','wearcast-sample.html'));
const origin='http://127.0.0.1:8765';
const hash=x=>createHash('sha256').update(x).digest('hex');
const keys=['bomber','knit','slacks','derby','campusStar','blackFrames'];
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage(),catalog=await context.newPage(),items=[],reviews=[],calls=[],issues=[];
  let current=null;
  await context.route('**/*',async route=>{
   const req=route.request(),url=req.url();
   if(url===origin+'/')return route.fulfill({path:file,contentType:'text/html; charset=utf-8'});
   if(url===origin+'/api/try-on/status')return route.fulfill({json:{ready:true,provider:'api',service:'wearcast'}});
   if(url===origin+'/api/wardrobe/product-photo'){
    const {image,category}=req.postDataJSON(),s=current;
    const shape=await page.evaluate(async img=>{const photo=await loadBitmap(img);return [photo.width,photo.height]},image);
    reviews.push({name:s.name,guess:category,review:s.category,shape,photo:hash(image)});
    return route.fulfill({json:{image,review:{name:s.name,category:s.category,color:'기타',season:'사계절'}}});
   }
   if(url===origin+'/api/try-on'){
    const body=req.postDataJSON();
    calls.push({parts:body.changed,refs:body.pieces.map(p=>({name:p.name,category:p.category,photo:hash(p.image)}))});
    const image=await page.evaluate(async head=>{
     const {x,y,side,tile}=window.testTile,size=tile.width;
     const out=document.createElement('canvas');out.width=out.height=size;
     const ctx=out.getContext('2d');ctx.drawImage(tile,0,0);
     const donor=await loadBitmap(head?IMAGES.studioStarFront:IMAGES.studioBomberV3);
     ctx.scale(size/side,size/side);ctx.translate(-x,-y);ctx.drawImage(donor,0,0);
     return out.toDataURL('image/png');
    },body.changed.includes('모자'));
    return route.fulfill({json:{image}});
   }
   if(req.method()==='POST')issues.push('unexpected POST');
   return route.abort();
  });
  page.on('pageerror',e=>issues.push(e.message));
  await catalog.setViewportSize({width:600,height:600});
  const action=(key,root=page)=>root.locator('[data-action="'+key+'"]:visible').first();
  const loaded=async()=>{await page.waitForFunction(()=>!!serviceCheck);await page.evaluate(()=>serviceCheck)};
  await page.goto(origin+'/#closet');await loaded();
  const sources=await page.evaluate(ids=>ids.map(id=>{const s=item(id);return {stock:id,category:s.category,name:'시험 '+s.name,image:s.img}}),keys);
  for(const [n,s] of sources.entries()){
   current=s;
   await catalog.setContent('<meta charset="utf-8"><style>body{margin:0;font:18px sans-serif;background:#eef1f3}header,footer{height:60px;display:grid;place-items:center}main{background:white;margin:0 60px;width:480px;height:480px;display:grid;place-items:center}img{width:440px;height:440px;object-fit:contain}</style><header>상품 이미지 검색</header><main><img></main><footer>상품 보기 · 장바구니</footer>');
   await catalog.evaluate(async src=>{const i=document.querySelector('img');i.src=src;await i.decode()},s.image);
   await catalog.locator('main').evaluate(el=>el.style.marginLeft='30px');
   const buffer=single?await catalog.locator('main').screenshot():await catalog.screenshot({type:'png'});
   await action('add-item').click();
   const [choose]=await Promise.all([page.waitForEvent('filechooser'),
    page.locator(single?'#drop-area':'#capture-choose').click()]);
   await choose.setFiles({name:'capture-'+n+'.png',mimeType:'image/png',buffer});
   if(!single){
    await page.locator('#capture-editor').waitFor();
    await page.locator('[data-edge="0"]').fill('5');await page.locator('[data-edge="2"]').fill('85');
    await page.locator('#capture-use').click();
   }
   await page.locator('dialog[open]').waitFor({state:'hidden'});
   await page.waitForFunction(name=>state.items.some(it=>it.name===name),s.name);
   await action('registration-result').click();
   const data=await page.evaluate(name=>{
    const it=state.items.find(it=>it.name===name);
    return {id:it.id,category:it.category,name:it.name,source:photos(it)[0].sourceImg,photo:referencePiece(it).image};
   },s.name);
   assert.notEqual(data.id,s.stock);assert.equal(data.category,s.category);
   data.source=hash(data.source);data.photo=hash(data.photo);
   const review=reviews.find(r=>r.name===s.name);
   assert.ok(review,'product review');assert.deepEqual(review.shape,[480,480],'only product tile was submitted');
   assert.equal(data.source,review.photo);items.push(data);
   await action('close').click();
  }
  assert.equal(new Set(items.map(it=>it.id)).size,6);
  await page.reload();await loaded();
  assert.deepEqual(await page.evaluate(()=>state.items.map(it=>it.id).sort()),items.map(it=>it.id).sort());
  await page.evaluate(()=>{
   window.localLens=[];
   const part=partCanvas;partCanvas=function(...args){return window.testTile=part(...args)};
   const lens=opticalProduct;opticalProduct=function(it){window.localLens.push(referencePiece(it).image);return lens(it)};
  });
  await action('room').click();
  for(const it of items){
   await page.locator('[data-action=room-slot][data-category="'+it.category+'"]').click();
   await page.locator('[data-action=room-use][data-id="'+it.id+'"]').click();
  }
  assert.equal(calls.length,0);
  await action('room-apply').click();
  await page.waitForFunction(()=>!pendingJobs.has(photoID(roomLook()))&&
   ((appliedLook()&&photoID(appliedLook())===photoID(roomLook()))||failures.has(photoID(roomLook()))));
  const result=await page.evaluate(()=>({error:failures.get(photoID(roomLook())),ids:appliedLook()?.ids,photo:takePhoto(roomLook())?.src,lens:window.localLens}));
  assert.ok(result.photo,result.error);assert.deepEqual(result.ids,items.map(it=>it.id));
  assert.equal(calls.length,2);
  for(const it of items){
   if(it.category==='안경')assert.ok(result.lens.some(p=>hash(p)===it.photo),'local frame reference');
   else assert.ok(calls.flatMap(r=>r.refs).some(ref=>ref.name===it.name&&ref.category===it.category&&ref.photo===it.photo),it.category);
  }
  await page.reload();await loaded();
  const stored=await page.evaluate(ids=>takePhoto(captureLook(ids))?.src,items.map(it=>it.id));
  assert.equal(hash(stored),hash(result.photo),'finished fitting persisted');
  assert.deepEqual(issues,[]);
  const summary={html:hash(fs.readFileSync(file)),fixture:'screenshots of local mock store using stock product images',
    input:single?'photo upload of a single product screenshot':'crop an item from a shopping page screenshot',externalRequests:0,
    review:'known product classification and unaltered cropped image',fitting:'mock HTTP returns matching built-in portraits, local compositing',reload:true,
    items:items.map(({id,...rest})=>rest),reviews,calls,result:hash(result.photo)};
  if(report)fs.writeFileSync(report,JSON.stringify(summary,null,2));
  console.log({registered:items.length,reviewed:reviews.length,requests:calls.length,external:0});
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1});
