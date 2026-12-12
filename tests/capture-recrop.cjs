// node tests/capture-recrop.cjs [html] [report.json]
// Local synthetic capture, no real network or user files.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createHash}=require('node:crypto');
const html=path.resolve(process.argv[2]||path.join(__dirname,'..','wearcast-sample.html'));
const origin='http://127.0.0.1:8765',requests=[],problems=[];
const shape=async(p,src)=>p.evaluate(async src=>{const x=await loadBitmap(src);return [x.naturalWidth,x.naturalHeight]},src);

async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const p=await ctx.newPage();p.setDefaultTimeout(12000);
  p.on('pageerror',e=>problems.push(e.message));
  await ctx.route('**/*',async r=>{
    const url=r.request().url();
    if(url===origin+'/')return r.fulfill({path:html,contentType:'text/html; charset=utf-8'});
    if(url===origin+'/api/wardrobe/product-photo'){
      const body=r.request().postDataJSON();requests.push(body);
      await p.waitForFunction(()=>draft?.analyzing && document.querySelector('#garment-form')?.isConnected);
      if(requests.length===1)return r.fulfill({status:422,json:{error:'한 벌 전체를 다시 선택해 주세요.'}});
      return r.fulfill({json:{image:body.image,review:{category:'아우터',name:'다시 자른 재킷',color:'기타',season:'가을'}}});
    }
    if(r.request().method()==='POST')problems.push('unexpected POST');
    return r.abort();
  });
  await p.addInitScript(()=>{
    window.urls=new Set();
    const create=URL.createObjectURL.bind(URL),drop=URL.revokeObjectURL.bind(URL);
    URL.createObjectURL=obj=>{const url=create(obj);if(obj.name==='whole-capture.png')urls.add(url);return url};
    URL.revokeObjectURL=url=>{urls.delete(url);drop(url)};
  });
  await p.goto(origin+'/#closet');
  const action=key=>p.locator('[data-action="'+key+'"]:visible').first();
  const fixture=await p.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=600;c.height=400;
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,600,400);
    g.drawImage(await loadBitmap(item('bomber').img),83,110,192,180);
    g.fillStyle='red';g.fillRect(530,0,70,400);
    return c.toDataURL('image/png').split(',')[1];
  });
  const upload=()=>p.locator('#capture-file').setInputFiles({name:'whole-capture.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});
  const editor=async(size,rect)=>{
    await p.waitForFunction(()=>!document.querySelector('#capture-use')?.disabled&&draft?.captureOpen);
    const info=await p.evaluate(()=>{
      const i=document.querySelector('.capture-picture img');
      return {size:[i.naturalWidth,i.naturalHeight],rect:[...document.querySelectorAll('[data-edge]')].map(f=>+f.value)};
    });
    assert.deepEqual(info.size,size);if(rect)assert.deepEqual(info.rect,rect);
  };
  const crop=async rect=>{
    for(let n=0;n<rect.length;n++)await p.locator('[data-edge="'+n+'"]').fill(String(rect[n]));
    await p.locator('#capture-use').click();
    await p.locator('dialog[open]').waitFor({state:'hidden'});
    await action('registration-open').click();
    await p.waitForFunction(()=>draft?.photos.length===1&&!draft.captureOpen&&!draft.busy&&!draft.analyzing);
    assert.equal(await p.evaluate(()=>urls.size),0,'release preview');
  };
  const initial=[20,25,40,65],retry=[10,20,50,80],last=[5,10,55,90],whole=[600,400];
  const expected=await p.evaluate(async src=>{
    const full=await loadBitmap('data:image/png;base64,'+src);
    return [[120,100,120,160],[60,80,240,240],[30,40,300,320]].map(([x,y,w,h])=>{
      const cut=document.createElement('canvas');cut.width=w;cut.height=h;
      cut.getContext('2d').drawImage(full,x,y,w,h,0,0,w,h);
      return [cut.toDataURL('image/png'),cut.toDataURL('image/webp',.86)];
    });
  },fixture);
  const again=()=>p.locator('#garment-recrop').click();
  const save=p.locator('#garment-form [type=submit]');
  await action('add-item').click();await upload();await editor(whole);
  await crop(initial);assert(await save.isDisabled());assert.equal(requests.length,1);
  await again();await editor(whole,initial);
  await crop(retry);assert(await save.isEnabled());assert.equal(requests.length,2);
  await again();await editor(whole,retry);assert(await save.isDisabled());
  await p.locator('#capture-cancel').click();assert(await save.isEnabled());
  assert.equal(await p.evaluate(()=>document.activeElement.id),'garment-recrop');
  assert.equal(await p.evaluate(()=>urls.size),0);
  await again();await editor(whole,retry);await crop(last);
  assert(await save.isEnabled());assert.equal(requests.length,3);
  const sent=[];
  for(const req of requests){
    assert(!JSON.stringify(req).includes(fixture));
    assert.deepEqual(Object.keys(req).filter(k=>String(req[k]).startsWith('data:image')),['image']);
    sent.push(await shape(p,req.image));
  }
  assert.deepEqual(sent,[[120,160],[240,240],[300,320]]);
  assert(requests.every((r,i)=>expected[i].includes(r.image)),'exact crop from whole capture for every request');
  await save.click();await p.locator('.garment-saved').waitFor();
  assert.equal(await p.evaluate(()=>!!draft?.cropSources),false,'release capture on save');
  const ownedId=await p.evaluate(()=>state.items[0].id);
  await p.reload();await p.waitForFunction(id=>state.items.some(it=>it.id===id),ownedId);
  const saved=await p.evaluate(id=>{
    const it=state.items.find(it=>it.id===id);
    const images=[],visit=v=>{
      if(v instanceof Blob||String(v).startsWith('blob:'))throw Error('File or object URL retained');
      if(typeof v==='string'&&v.startsWith('data:image'))images.push(v);
      if(v&&typeof v==='object')Object.values(v).forEach(visit);
    };
    visit(it);garmentForm(id);return [...new Set(images)];
  },ownedId);
  assert.deepEqual(saved,[requests[2].image]);
  await again();await editor([300,320]);
  await action('close').click();assert.equal(await p.evaluate(()=>!!draft?.cropSources),false);
  await action('add-item').click();await upload();await editor(whole);
  assert.equal(await p.evaluate(()=>urls.size),1);
  await action('close').click();assert.equal(requests.length,3);assert.deepEqual(problems,[]);
  assert.deepEqual(await p.evaluate(()=>[urls.size,!!draft?.cropSources]),[0,false]);
  const report={sha:createHash('sha256').update(fs.readFileSync(html)).digest('hex'),
    mode:'local synthetic capture and mock product review',initial:whole,submitted:sent,stored:sent[2],
    afterFailure:true,afterSuccess:true,previousRange:true,cancel:true,exactCrop:true,
    lossless:requests.every((r,i)=>r.image===expected[i][0]),releaseOnSave:true,releaseOnClose:true,reload:true,external:0};
  if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify(report,null,2));
  console.log(report);
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
