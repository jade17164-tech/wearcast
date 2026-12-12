// Run in a fresh browser. Pass two local clothing images, the HTML, and 'before', 'after', or 'live'.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright');
const [html, mode, ...files] = process.argv.slice(2);
const origin = 'http://127.0.0.1:'+(process.env.OVERLAP_PORT || '18765');
const hash = value => createHash('sha256').update(value).digest('hex').slice(0,16);
async function main() {
  if(!html||!['before','after','live'].includes(mode)||files.length!==2)
    throw Error('사용법: node overlap-check.cjs HTML파일 before|after|live 옷사진1 옷사진2');
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try {
    const page = await browser.newPage({viewport:{width:1100,height:800}});
    const errors=[], registrations=[], replies=[];
    let fitting;
    page.on('pageerror', e=>errors.push(e.message));
    await page.route('**/*', async route=>{
      const url=route.request().url();
      if(url===origin+'/') return route.fulfill({path:html,contentType:'text/html; charset=utf-8'});
      if(url===origin+'/api/try-on/status') return route.fulfill({json:{ready:true,provider:'subscription',service:'wearcast'}});
      if(url===origin+'/api/try-on') {fitting=route;return;}
      if(url===origin+'/api/wardrobe/product-photo'){
        const body=route.request().postDataJSON();
        registrations.push({route,hash:hash(body.image)});
        if(mode==='live')return route.continue();
        return;
      }
      await route.abort();
    });
    page.on('response', async response=>{
      if(response.url().endsWith('/product-photo')){
        const json=await response.json().catch(()=>({}));
        replies.push({status:response.status(),name:json.review?.name,error:json.error,hash:hash(response.request().postDataJSON().image)});
        console.log('PRODUCT',JSON.stringify(replies.at(-1)));
      }
    });
    await page.goto(origin+'/#room');
    await page.waitForFunction(()=>typeof serviceCheck!=='undefined' && !!serviceCheck);
    await page.evaluate(async()=>{
      await serviceCheck;
      // Keep the AI response deterministic. Preserve the real button, HTTP queue, persistence and navigation.
      editConfirmedPhoto=async(before,look,changes,provider,job)=>({image:await requestFitting({provider},job)});
      const newOuter=allItems().find(it=>it.category==='아우터'&&!takePhoto(captureLook([it.id])));
      setRoom([newOuter.id]);render();
    });
    const action=n=>page.locator('[data-action="'+n+'"]:visible').first();
    await action('room-apply').click();
    const until=async(check,seconds=15)=>{
      for(let i=0;i<seconds*10;i++){if(await check())return;await new Promise(r=>setTimeout(r,100));}
      throw Error('waiting for '+check);
    };
    await until(()=>!!fitting);
    const jobNames=[];
    const rects=[[21,38,84,100],[5,0,93,99]];
    for(const [n,file] of files.entries()){
      await action('closet').click();await action('add-item').click();
      await page.locator('#capture-file').setInputFiles(file);
      await page.waitForFunction(()=>draft?.captureOpen&&!document.querySelector('#capture-use').disabled);
      for(const [edge,value] of rects[n].entries())await page.locator('[data-edge="'+edge+'"]').fill(String(value));
      await page.locator('#capture-use').click();
      if(mode==='before'){
        await page.waitForFunction(()=>draft?.photos.length===1);
        await action('registration-hide').click();
      }
      await page.locator('dialog[open]').waitFor({state:'hidden'});
      jobNames.push(await page.evaluate(()=>Array.from(registrationJobs.keys()).at(-1)));
    }
    if(mode!=='live'){
      await page.waitForFunction(()=>[...registrationJobs.values()].length===2 && [...registrationJobs.values()].every(d=>d.creatingStudio));
    }
    if(mode==='before'){
      assert.equal(registrations.length,0);
      assert.equal(await page.evaluate(()=>[...registrationJobs.values()].filter(d=>d.waiting).length),2);
      console.log('BEFORE: fitting in progress, both clothing checks waiting, 0 product requests sent.');
    }else{
      await until(()=>registrations.length===2);
      console.log('AFTER: 2 product requests started before fitting completed.');
      if(process.env.OVERLAP_NOTICE_PATH)
        await page.locator('#registration-tray').screenshot({path:process.env.OVERLAP_NOTICE_PATH,animations:'disabled'});
    }
    const image=await page.evaluate(()=>IMAGES.studioCoat);
    await fitting.fulfill({json:{image}});
    await page.waitForFunction(()=>!pendingJobs.size && !!appliedLook());
    if(mode==='live'){
      await until(()=>replies.length===2,1200);
      await page.waitForFunction(()=>[...registrationJobs.values()].every(d=>!d.analyzing&&!d.busy));
      const states=await page.evaluate(keys=>keys.map(id=>{
        const d=registrationJobs.get(id), p=d?.photos[d.cover];
        return {id, saved:!!state.items.find(i=>i.id===id), error:d?.cutError, name:d?.form.elements.name.value,review:p?.studioReview,photo:p?.studioImg};
      }),jobNames);
      for(const [n,s] of states.entries()){
        if(s.photo&&process.env.OVERLAP_IMAGE_DIR){
          const ext=s.photo.match(/^data:image\/(png|webp|jpeg);/)[1];
          fs.writeFileSync(path.join(process.env.OVERLAP_IMAGE_DIR,'wardrobe-'+(n+1)+'.'+ext),Buffer.from(s.photo.split(',')[1],'base64'));
        }
        if(s.review===1 && !s.saved){
          await page.locator('#closet-incoming [data-action="registration-open"][data-id="'+s.id+'"]').click();
          const candidate=await page.locator('#draft-comparison img').last().getAttribute('src');
          assert.equal(candidate,s.photo);
          await page.locator('#garment-form [type=submit]').click();
          await page.locator('.garment-saved').waitFor();
          await action('close').click();
          await page.reload();
          await page.waitForFunction(id=>state.items.some(i=>i.id===id),s.id);
          assert.equal(await page.evaluate(id=>referencePiece(item(id)).image,s.id),s.photo);
          s.verifiedSaved=true;
        }
        delete s.photo;
      }
      console.log('ACTUAL PRODUCT RESULTS',JSON.stringify(states));
    }else{
      const approved=[];
      for(let n=0;n<2;n++){
        await until(()=>registrations.length>n);
        const {route}=registrations[n], img=route.request().postDataJSON().image;
        await route.fulfill({json:{image:img,review:{category:'상의',name:'테스트 상의 '+n,color:'기타',season:'사계절'}}});
        approved.push(img);
      }
      await page.waitForFunction(keys=>keys.every(id=>state.items.some(it=>it.id===id)||state.wardrobeDrafts?.[id]?.error),jobNames);
      // A passthrough response can correctly fail the local quality check for a worn photo.
      // Both revisions must keep the same source and the same individual verdict.
      const outcomes=()=>page.evaluate(keys=>keys.map(id=>{
        const it=state.items.find(it=>it.id===id), record=state.wardrobeDrafts?.[id];
        return {source:it?photos(it)[0].sourceImg:record?.photos[record.cover].sourceImg,error:record?.error||'',saved:!!it};
      }),jobNames);
      const result=await outcomes();
      assert.deepEqual(result.map(r=>hash(r.source)).sort(),approved.map(hash).sort());
      console.log('CONTROLLED RESULTS',JSON.stringify(result.map(r=>({source:hash(r.source),error:r.error,saved:r.saved}))));
      if(mode==='after'){
        assert.equal(await page.getByText('옷장 등록 완료',{exact:true}).count(),result.filter(r=>r.saved).length);
        await page.setViewportSize({width:390,height:844});
        const box=await page.locator('.registration-card').first().boundingBox();
        assert(box.width>=300 && box.x>=0 && box.x+box.width<=390 && box.height>=64);
      }
      await page.reload();
      await page.waitForFunction(keys=>keys.every(id=>state.items.some(it=>it.id===id)||state.wardrobeDrafts?.[id]?.error),jobNames);
      assert.deepEqual(await outcomes(),result);
    }
    console.log('CROPS',JSON.stringify(registrations.map(r=>r.hash)));
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
