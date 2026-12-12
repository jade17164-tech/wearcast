// node tests/outfit-outer.cjs [wearcast-sample.html] [screenshot-directory]
// Requires Playwright and its Chromium, or CHROMIUM_PATH. The browser receives
// a local recommendation fixture; no request is forwarded to a service.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const html = path.resolve(process.argv[2] || path.join(__dirname, '..', 'wearcast-sample.html'));
const screenshotDir = process.argv[3];
const origin = 'http://127.0.0.1:8765';
const note = '학교 갈 때 편하게 입을 코디를 추천해 줘';
const first = ['puffer', 'campusOatHood', 'fatigue', 'sneakers'];
const remaining = first.slice(1);
const layered = ['puffer', 'knit', 'tee', 'thermal', 'sneakers'];
const casual = ['tee', 'jeans', 'sneakers'];
const outfits = [
  { title: '숏 패딩과 오트밀 후디', reason: '패딩 안에 후디를 입고 편한 팬츠를 맞췄어요.', ids: first },
  { title: '숏 패딩과 케이블 니트', reason: '티셔츠와 니트를 겹쳐 입어요.', ids: layered },
  { title: '티셔츠와 데님', reason: '편한 청바지에 운동화를 신어요.', ids: casual }
];

async function check(browser, viewport) {
  const context = await browser.newContext({viewport, serviceWorkers:'block', reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const issues = [];
  const requests = [];
  page.on('pageerror', error => issues.push(error.message));
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if(url.origin === origin && url.pathname === '/api/recommend' && request.method() === 'POST') {
      requests.push(request.postDataJSON().note);
      return route.fulfill({json:{outfits}});
    }
    if (request.method() !== 'GET') issues.push('예상 밖 요청 ' + url.pathname);
    if (url.origin === origin && url.pathname === '/') {
      return route.fulfill({path:html, contentType:'text/html; charset=utf-8', headers:{'Permissions-Policy':'geolocation=()'}});
    }
    if (url.origin === origin && url.pathname === '/api/try-on/status') {
      return route.fulfill({json:{service:'wearcast',provider:'none',ready:false}});
    }
    return route.abort();
  });
  const action = (name, id) => page.locator('[data-action="'+name+'"]'+(id?'[data-id="'+id+'"]':''));
  const open = action('swap-open');
  const omit = action('swap-remove-outer');
  const reset = action('swap-reset');
  const card = page.locator('.outfit-feature');
  const ids = locator => locator.evaluateAll(nodes => nodes.map(n => n.dataset.id));

  async function capture(label, element) {
    if (!screenshotDir) return;
    const file = path.join(screenshotDir, viewport.width+'-'+label+'.png');
    await element.screenshot({path:file, animations:'disabled'});
  }
  async function requestRecommendation() {
    await page.locator('#home-note').fill(note);
    await page.locator('#home-brief [type=submit]').click();
    await open.waitFor();
  }
  async function expectBoard(expected) {
    assert.deepEqual(await ids(card.locator('.board-piece')), expected);
    assert.deepEqual(await page.evaluate(() => snapshot().ids), expected);
    assert.equal(await card.getByRole('group',{name:'추천한 옷 '+expected.length+'개'}).count(),1);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '가로 넘침');
  }
  async function chooseSlot(id) {
    await open.click();
    const slot = action('swap-slot', id);
    await slot.click();
    assert.equal(await slot.getAttribute('aria-pressed'), 'true');
  }
  async function choose(id, replacement) {
    await chooseSlot(id);
    await action('swap-use', replacement).click();
  }
  async function savedDetail() {
    await page.locator('nav [data-action=book]').click();
    assert.equal(await action('saved-detail').count(), 1);
    await action('saved-detail').click();
    assert.deepEqual(await page.locator('dialog .look-list li').allTextContents(),
      ['오트밀 멜란지 후디','퍼티그 팬츠','레트로 러닝 스니커즈']);
    assert.equal(await page.locator('.saved-garment-board img').count(), remaining.length);
    assert.deepEqual(await page.evaluate(() => state.saved[0].ids),remaining);
  }

  try {
    await page.goto(origin);
    await requestRecommendation();
    await expectBoard(first);
    await capture('before',card);
    // Start with the hoodie selected, as in the reported situation.
    await chooseSlot('campusOatHood');
    await action('swap-slot', 'puffer').click();
    assert(await omit.isVisible());
    const bounds = await omit.boundingBox();
    assert(bounds.x >= 0 && bounds.x+bounds.width <= viewport.width && bounds.height >= 44);
    assert(await page.locator('dialog').evaluate(d => d.scrollWidth <= d.clientWidth));
    await capture('choose',page.locator('dialog'));
    await omit.focus();
    await page.keyboard.press('Enter');
    await expectBoard(remaining);
    assert(await open.evaluate(el => el === document.activeElement), '편집 버튼에 초점이 돌아와야 합니다.');
    assert((await card.innerText()).includes('아우터'));
    await capture('after',card);
    await action('save').click();
    await page.waitForSelector('[data-action="save"][aria-pressed="true"]');

    // Two independent recommendations happen to share the same puffer.
    await action('next').click();
    await expectBoard(layered);
    await chooseSlot('puffer');
    await omit.click();
    await expectBoard(layered.slice(1));
    await reset.click();
    await expectBoard(layered);
    await action('next').click();
    await expectBoard(casual);
    await open.click();
    assert.equal(await omit.count(),0);
    await page.keyboard.press('Escape');
    await action('next').click();
    await expectBoard(remaining);

    await page.reload();
    await savedDetail();
    await capture('saved',page.locator('dialog'));
    await page.keyboard.press('Escape');
    await page.locator('nav [data-action=today]').click();
    await requestRecommendation();
    await expectBoard(remaining);
    await action('try-today').click();
    await page.locator('.pieces').waitFor();
    assert.deepEqual(await ids(page.locator('[data-action="room-slot"][data-id]')), remaining);
    assert.deepEqual(await page.evaluate(() => roomLook().ids), remaining);
    assert.equal(await page.getByRole('button',{name:'아우터 선택하기',exact:true}).count(),1);
    await page.locator('nav [data-action=today]').click();
    await expectBoard(remaining);

    // Pick a different outer layer in the empty slot. Changing it back after
    // a top swap should keep the top swap until the full outfit is reset.
    await open.click();
    const empty = page.getByRole('button',{name:/아우터 없음/});
    await empty.click();
    assert.equal(await omit.count(),0);
    await capture('reselect',page.locator('dialog'));
    await page.locator('#swap-query').fill('울');
    await action('swap-use','woolCoat').click();
    await expectBoard(['woolCoat',...remaining]);
    await chooseSlot('woolCoat');
    await omit.click();
    await choose('campusOatHood','knit');
    await expectBoard(['knit','fatigue','sneakers']);
    await choose('puffer','puffer');
    await expectBoard(['puffer','knit','fatigue','sneakers']);
    await reset.click();
    await expectBoard(first);
    assert.equal(await reset.count(),0);
    await savedDetail();
    assert.deepEqual(requests,[note]);
    assert.deepEqual(issues,[]);
    console.log('통과',viewport.width+'px','아우터 제외·추천 이동·저장·새로고침·피팅룸·재선택·원복');
  } finally {
    await context.close();
  }
}

(async()=>{
  fs.accessSync(html,fs.constants.R_OK);
  if (screenshotDir) fs.mkdirSync(screenshotDir,{recursive:true});
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  try {
    for (const width of [390,1200]) await check(browser,{width,height:840});
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error);process.exitCode=1; });
