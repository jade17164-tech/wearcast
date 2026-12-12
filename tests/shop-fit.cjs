// Local UI regression. The fitting response is mocked to check screen state and consent.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const file=path.resolve(process.argv[2]||path.join(__dirname,'../wearcast-sample.html'));
const out=process.env.SHOP_CAPTURE_DIR;
const url='http://127.0.0.1:8765/';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const p=await browser.newPage({viewport:{width:1170,height:850}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
   if(r.request().url()===url)return r.fulfill({path:file,contentType:'text/html; charset=utf-8'});
   if(r.request().url()===url+'api/try-on/status')return r.fulfill({json:{service:'wearcast',ready:true,provider:'api'}});
   if(r.request().url()===url+'api/recommend')return r.fulfill({json:{outfits:[
    {title:'티셔츠와 데님',reason:'가볍게 등교하기 좋은 조합이에요.',ids:['tee','jeans','sneakers']},
    {title:'니트와 데님',reason:'니트와 데님을 맞췄어요.',ids:['knit','jeans','sneakers']},
    {title:'패딩과 데님',reason:'패딩을 더해 보온을 챙겨요.',ids:['puffer','tee','jeans','sneakers']}
   ]}});
   if(r.request().method()==='POST')errors.push('unexpected POST');
   return r.abort();
  });
  await p.goto(url+'#room?items=tee,jeans,sneakers');
  await p.locator('.room-person').waitFor();
  const a=(v)=>p.locator('[data-action="'+v+'"]');
  await p.evaluate(async()=>{
   await serviceCheck;
   window.shopTest=[];
   window.releaseSale=undefined;
   previewShopFit=async o=>{
    shopTest.push({id:o.targetId,product:o.product.id,consent:o.apiConsent,ids:o.look.ids.slice()});
    if(shopTest.length===2)await new Promise(resolve=>{window.releaseSale=resolve});
    return {before:IMAGES.studioTee,after:IMAGES.studioTee};
   };
  });
  await a('room-apply').click();
  const count=await p.evaluate(()=>[state.items.length,state.saved.length,roomLook().ids]);
  await a('shop-look').click();
  await p.locator('[data-action=shop-piece][data-id=sneakers]').click();
  const call=a('shop-compare').filter({hasText:'이 코디에 입혀보기'});
  assert.equal(await call.count(),1);
  if(out){
   fs.mkdirSync(out,{recursive:true});
   await p.locator('.match-picture img:visible').evaluateAll(imgs=>Promise.allSettled(imgs.map(i=>i.decode())));
   await p.screenshot({path:path.join(out,'shop-fit-list.png')});
  }
  await call.click();
  await p.getByText('요금을 확인하고 입혀보기').waitFor();
  assert.equal(await p.evaluate(()=>shopTest.length),0);
  await a('shop-fit-run').click();
  await a('shop-fit-after').waitFor();
  const result=await p.evaluate(()=>shopTest[0]);
  assert.deepEqual(result,{id:'sneakers',product:'3177096',consent:true,ids:['tee','jeans','sneakers']});
  await a('shop-fit-before').click();
  assert.equal(await a('shop-fit-before').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await p.evaluate(()=>[state.items.length,state.saved.length,roomLook().ids]),count);
  await a('shop-fit-back').click();
  await call.click();
  await a('shop-fit-run').click();
  await p.waitForFunction(()=>typeof releaseSale==='function');
  await a('shop-fit-back').click();
  await p.evaluate(()=>releaseSale());
  await call.waitFor();
  await p.setViewportSize({width:390,height:780});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
  await p.locator('[data-action="close"]').click();
  await p.locator('nav [data-action="today"]').click();
  await p.locator('#home-note').fill('학교에 갈 때 입을 옷을 추천해 주세요');
  await p.locator('#home-brief [type=submit]').click();
  await a('swap-open').click();
  await p.locator('[data-action=swap-slot][data-id=sneakers]').click();
  await a('swap-shop').click();
  assert.equal(await p.locator('[data-action=shop-piece][data-id=sneakers]').getAttribute('aria-pressed'),'true');
  await a('shop-back-to-swap').click();
  assert.equal(await p.locator('[data-action=swap-slot][data-id=sneakers]').getAttribute('aria-pressed'),'true');
  assert.deepEqual(errors,[]);
  console.log('상품 3177096 · API 동의 · 전환 · 취소 · 원래 코디·옷장 보존 · 추천 교체 창에서 왕복 · 모바일 통과');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
