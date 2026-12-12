// Offline regression for a white printed detail inside a dark garment.
// node tests/capture-details.cjs [wearcast-sample.html]
const {chromium}=require('playwright'),path=require('node:path'),assert=require('node:assert/strict');
const html=path.resolve(process.argv[2]||path.join(__dirname,'../wearcast-sample.html'));
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage(),host='http://127.0.0.1:8765/';
  await page.route('**/*',r=>r.request().url()===host?r.fulfill({path:html,contentType:'text/html;charset=utf-8'}):r.abort());
  await page.goto(host);await page.waitForSelector('#recommendations');
  const report=await page.evaluate(async()=>{
   garmentForm();
   const canvas=document.createElement('canvas');canvas.width=canvas.height=320;
   const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,320,320);
   c.fillStyle='#24282e';c.beginPath();
   const p=[[28,80],[125,37],[145,52],[175,52],[195,37],[292,80],[270,141],[234,126],[234,276],[86,276],[86,126],[49,141]];
   for(const [x,y] of p)c.lineTo(x,y);c.closePath();c.fill();
   c.fillStyle='white';c.fillRect(125,135,70,44);
   const candidate=canvas.toDataURL();
   c.fillStyle='#52606a';c.fillRect(0,0,320,14);const capture=canvas.toDataURL();
   window.fetch=async (url,init)=>{
    if(url!='/api/wardrobe/product-photo'||JSON.parse(init.body).image!==capture)throw Error('wrong source');
    return Response.json({image:candidate,review:{name:'흰색 프린트 티셔츠',category:'상의',color:'블랙',keepName:false,season:'여름'}});
   };
   const photo=await studioProduct({img:capture,role:'정면',ratio:1},'상의',draft);
   const im=await loadBitmap(photo.img),ctx=canvasForImage(im).ctx;
   const pixel=Array.from(ctx.getImageData(Math.floor(im.width/2),Math.floor(im.height/2),1,1).data);
   return {sourcePreserved:photo.sourceImg===capture,previewIsReviewedImage:photo.img===candidate,print:pixel,size:[im.width,im.height]};
  });
  console.log(report);assert.deepEqual(report.print,[255,255,255,255]);assert(report.sourcePreserved);assert(report.previewIsReviewedImage);
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
