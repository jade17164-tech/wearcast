// Runs the real page event handlers with controlled image responses, in both start orders.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const html=path.resolve(process.argv[2]||path.join(__dirname,'../wearcast-sample.html'));
const origin='http://127.0.0.1:8765';
async function scenario(browser,first){
 const p=await browser.newPage();
 const requests={},counts={fit:0,preview:0},cancelled=[],errors=[];
 try{
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.href===origin+'/')return route.fulfill({path:html,contentType:'text/html; charset=utf-8'});
   if(url.pathname==='/api/try-on/status')return route.fulfill({json:{ready:true,provider:'subscription',service:'wearcast'}});
   if(url.pathname==='/api/try-on/cancel'){cancelled.push(route.request().postDataJSON().requestId);return route.fulfill({json:{cancelled:true}})}
   const kind={'/api/try-on':'fit','/api/outfit-preview':'preview'}[url.pathname];
   if(kind){counts[kind]++;requests[kind]=route;return}
   return route.abort();
  });
  await p.goto(origin+'/#room');
  await p.waitForFunction(()=>typeof serverAvailable!=='undefined'&&serverAvailable);
  // Supply an uncached card and a fixed generated fit. Keep scheduling, UI and persistence real.
  const image=await p.evaluate(()=>{
   preparedGhostPhoto=()=>'';
   editConfirmedPhoto=async(before,look,changes,provider,job)=>({image:await requestFitting({provider},job)});
   requestOutfitForVisit(state.conditions.date);
   return IMAGES.studioCoat;
  });
  const nav=name=>p.locator('header nav [data-action="'+name+'"]').click();
  const startFit=async()=>{
   await nav('room');await p.locator('[data-action="put-on"][data-id="shirt"]').click();
   await p.locator('[data-action="room-apply"]').click();
  };
  const wait=async kind=>{
   for(let i=0;i<45&&!requests[kind];i++)await new Promise(r=>setTimeout(r,100));
   assert(requests[kind],kind+' 요청이 다른 작업을 기다림: '+await p.locator('.ghost-message').allTextContents());
  };
  if(first==='fit'){await startFit();await wait('fit');await nav('today');await wait('preview')}
  else{await nav('today');await wait('preview');await startFit();await wait('fit')}
  assert.deepEqual(cancelled,[]);
  await nav('closet');
  const ids=requests.preview.request().postDataJSON().pieces.map(it=>it.id);
  assert(ids.length>1);
  for(const kind of (first==='fit'?['preview','fit']:['fit','preview'])){
   await requests[kind].fulfill({json:{image}});
   if(kind==='fit')await p.waitForFunction(()=>!pendingJobs.size&&Boolean(takePhoto(captureLook(['shirt']))));
   else await p.waitForFunction(()=>ghostPhotos.size>0);
  }
  await nav('today');
  await p.locator('.ghost-ready .ghost-photo').waitFor();
  assert.deepEqual(await p.locator('.ghost-card').evaluate(el=>JSON.parse(el.dataset.ghostIds)),ids);
  assert.equal(await p.locator('.ghost-photo').getAttribute('src'),image);
  assert.deepEqual(counts,{fit:1,preview:1});assert.deepEqual(cancelled,[]);assert.deepEqual(errors,[]);
  console.log('PASS',first,'먼저 시작, 동시 요청 및 메뉴 이동 후 각각 완료');
 }finally{await p.close()}
}
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});try{for(const first of ['fit','preview'])await scenario(b,first)}finally{await b.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});
