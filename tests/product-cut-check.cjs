// Controlled review response, real upload, confirmation, storage and fitting request.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const [html,upload,packshot]=process.argv.slice(2);
 const src='data:image/webp;base64,'+fs.readFileSync(packshot).toString('base64');
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const p=await b.newPage(); const origin='http://127.0.0.1:8765';
  let sent;
  await p.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.href===origin+'/')return route.fulfill({path:path.resolve(html),contentType:'text/html; charset=utf-8'});
   if(url.pathname==='/api/try-on/status')return route.fulfill({json:{ready:true,service:'wearcast',provider:'subscription'}});
   if(url.pathname==='/api/wardrobe/product-photo'){
    sent=route.request().postDataJSON().image;
    return route.fulfill({json:{image:src,review:{category:'상의',color:'오트밀',season:'여름',name:'오트밀 검증 상의'}}});
   }
   if(url.pathname==='/api/try-on')return route.fulfill({status:422,json:{error:'테스트 요청 캡처 완료'}});
   return route.abort();
  });
  await p.goto(origin+'/#closet');await p.getByRole('button',{name:'옷 등록',exact:true}).click();
  await p.locator('#garment-photos').setInputFiles(upload);
  await p.locator('#registration-tray').getByText('상품컷 확인',{exact:true}).click({timeout:90000});
  const review=p.locator('#draft-comparison img').last();
  await review.waitFor();
  const clean=await review.getAttribute('src');
  const metrics=await p.evaluate(async ([src,clean])=>{
   const before=canvasForImage(await loadBitmap(src)),after=canvasForImage(await loadBitmap(clean));
   const {width:w,height:h}=after.canvas;
   const corners=[[0,0],[w-1,0],[0,h-1],[w-1,h-1]].map(([x,y])=>after.ctx.getImageData(x,y,1,1).data[3]);
   const centre=(ctx)=>Array.from(ctx.getImageData(Math.floor(w*.5),Math.floor(h*.55),1,1).data);
   const fabric=centre(before.ctx),aligned=centre(after.ctx);
   const fabricDelta=Math.max(...fabric.map((c,i)=>Math.abs(c-aligned[i])));
   return {corners,fabricDelta,width:after.canvas.width,height:after.canvas.height,beforeWidth:before.canvas.width,beforeHeight:before.canvas.height};
  },[src,clean]);
  console.log(metrics);
  assert.deepEqual(metrics.corners,[0,0,0,0],'확인할 상품컷에 불투명한 회색 배경이 남음');
  assert(metrics.fabricDelta<20,'중앙 원단 색과 불투명도 보존');
  assert.equal(metrics.width,metrics.beforeWidth);assert.equal(metrics.height,metrics.beforeHeight);
  assert.equal(await p.locator('#draft-comparison img').first().getAttribute('src'),sent);
  await p.locator('#garment-form [type=submit]').click();await p.locator('.garment-saved').waitFor();
  await p.reload();await p.waitForFunction(()=>state?.items?.some(it=>it.name==='오트밀 검증 상의'));
  const id=await p.evaluate(()=>state.items.find(it=>it.name==='오트밀 검증 상의').id);
  assert(await p.evaluate(([id,clean])=>{const it=item(id);return [it.coverImg,it.img,it.photos[it.cover].studioImg,referencePiece(it).image].every(s=>s===clean)},[id,clean]));
  await p.locator('.closet-grid [data-id="'+id+'"]').click();
  await p.locator('[data-action="room-closet"]').click();
  const fitRequest=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/try-on',{timeout:60000});
  await p.locator('[data-action="room-apply"]').click();
  const body=(await fitRequest).postDataJSON();
  assert(body.pieces.some(it=>it.image===clean),'피팅 요청에 확인한 사진 전달');
  await p.evaluate(async ([id,src])=>{
   const it=item(id),photo=it.photos[it.cover];
   delete photo.clearPackshot;
   it.img=it.coverImg=photo.img=photo.studioImg=src;
   await persist();
  },[id,src]);
  await p.reload();
  await p.waitForFunction(id=>item(id)?.photos?.some(p=>p.clearPackshot),id);
  assert(await p.evaluate(async id=>{
   const it=item(id),photo=it.photos[it.cover];
   const {ctx}=canvasForImage(await loadBitmap(it.img));
   return ctx.getImageData(0,0,1,1).data[3]===0&&it.coverImg===photo.studioImg&&referencePiece(it).image===it.img;
  },id),'기존에 등록한 상품도 새로고침 뒤 배경 정리');
  console.log('PASS 등록 원본 비교, 확인 사진, 새로고침, 실제 피팅 요청 이미지 일치');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
