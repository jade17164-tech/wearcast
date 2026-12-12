// Run with Playwright installed: node tests/fitting-room.cjs [path-to-html]
// Uses an isolated profile and blocks all external requests.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const html = process.argv[2] || path.join(__dirname, '..', 'wearcast-sample.html');
const origin = 'http://127.0.0.1:8765';

async function check(browser, viewport) {
  const page = await browser.newPage({viewport});
  const issues = [];
  page.on('pageerror', e => issues.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST') issues.push('Unexpected write or generation: ' + url.pathname);
    if (url.origin === origin && url.pathname === '/') return route.fulfill({path:html,contentType:'text/html; charset=utf-8'});
    if (url.origin === origin && url.pathname === '/api/try-on/status') return route.fulfill({json:{service:'wearcast',provider:'subscription',ready:true}});
    return route.abort();
  });
  const click = action => page.locator('[data-action="'+action+'"]').click({timeout:5000});
  const photo = () => page.locator('.room-person').evaluate(async img => {
    await img.decode();
    return {view:img.alt.split(' ').at(-1),id:photoFingerprint(img.src)};
  });
  try {
    await page.goto(origin+'/#room?items=campusStar');
    await click('room-apply');
    const front = await photo();
    assert.equal(front.view,'정면');
    const metrics = await page.evaluate(async () => {
      const input=canvasForImage(await loadBitmap(baseModel.img));
      const output=canvasForImage(await loadBitmap(document.querySelector('.room-person').src));
      const {width,height}=output.canvas;
      // These coordinates belong to the studio fixture, never user photos.
      const motifs=knitMotifs(output.ctx.getImageData(465,25,185,130).data,185,130,131);
      const face=ctx=>ctx.getImageData(530,152,65,69).data;
      const original=face(input.ctx);
      return {width,height,marks:motifs.map(m=>[m.r-m.l+1,m.b-m.t+1]),
        sameFace:face(output.ctx).every((v,i)=>v===original[i])};
    });
    assert.equal(metrics.width,1120);assert.equal(metrics.height,1400);
    assert.equal(metrics.sameFace,true,'face should be unchanged below the beanie');
    assert.equal(metrics.marks.length,3,'three separate motifs surrounded by knits');
    for(const [w,h] of metrics.marks)assert(w/h>.75 && w/h<1.37,'star is squeezed or cut');
    let rear;
    for(let i=0;i<3;i++) {
      await click('view-back');
      const current=await photo();
      assert.equal(current.view,'후면');
      assert.notEqual(current.id,front.id);
      if(rear)assert.deepEqual(current,rear);
      rear=current;
      assert(!await page.getByText('AI가 예상한 뒷모습이에요.').isVisible());
      await click('view-front');
      assert.deepEqual(await photo(),front);
    }
    assert.deepEqual(issues,[]);
    console.log(viewport,metrics,'3 round trips, no network writes');
  } finally {await page.close()}
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {for(const width of [390,1200])await check(browser,{width,height:840})}
  finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
