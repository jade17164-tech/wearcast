// Exercise background wardrobe registration in an isolated browser with controlled AI responses.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const html = path.resolve(process.argv[2] || path.join(__dirname, '..', 'wearcast-sample.html'));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:8765';
    const pending = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = route.request().url();
      if (url === origin + '/') return route.fulfill({ path: html, contentType: 'text/html; charset=utf-8' });
      if (url === origin + '/api/try-on/status') return route.fulfill({ json: { ready: true, service: 'wearcast', provider: 'subscription' } });
      if (url === origin + '/api/wardrobe/product-photo') { pending.push(route); return; }
      if (url === origin + '/api/try-on/cancel') return route.fulfill({ json: { cancelled: true } });
      return route.abort();
    });
    await page.goto(origin + '/#closet');
    const action = name => page.locator('[data-action="' + name + '"]:visible').first();
    const tray = page.locator('#registration-tray');
    const upload = async (id, filename) => {
      await action('closet').click();
      await action('add-item').click();
      const bytes = await page.evaluate(id => item(id).img.split(',')[1], id);
      await page.locator('#garment-photos').setInputFiles({ name: filename, mimeType: 'image/png', buffer: Buffer.from(bytes, 'base64') });
      await page.locator('dialog[open]').waitFor({state:'hidden'});
      await tray.getByText('옷 등록 중',{exact:true}).first().waitFor();
      assert.equal(await page.locator('dialog[open]').count(), 0);
    };
    const nextRequest = async () => {
      for (let n = 0; n < 300 && !pending.length; n++) await new Promise(r => setTimeout(r, 100));
      assert(pending.length, 'registration reached review');
      return pending.shift();
    };
    const approve = async (route, category, name, generated) => {
      let image = route.request().postDataJSON().image;
      if (generated) image = await page.evaluate(async url => {
        const bitmap = await loadBitmap(url);
        const c = document.createElement('canvas');
        c.width = bitmap.width; c.height = bitmap.height;
        c.getContext('2d').drawImage(bitmap, 0, 0);
        return c.toDataURL('image/png');
      }, image);
      await route.fulfill({ json: { image, review: { category, name, color: '기타', season: '사계절' } } });
      return image;
    };
    await upload('bomber', '재킷.png');
    const first = await nextRequest();
    await action('book').click();
    assert(await tray.isVisible());
    await upload('knit', '니트.png');
    await action('room').click();
    assert.equal(await tray.locator('button').count(), 2);
    await approve(first, '아우터', '첫 번째 재킷', false);
    await page.waitForFunction(() => state.items.some(it => it.name === '첫 번째 재킷'));
    assert(await page.locator('nav [data-action="room"][aria-current="page"]').isVisible());
    const second = await nextRequest();
    await second.fulfill({status: 422, json: { error: '사진 속 옷 전체를 확인해 주세요.' }});
    await tray.getByText(/확인 필요/).waitFor();
    await page.reload();
    await action('closet').click();
    await page.locator('#closet-incoming').getByText(/확인 필요/).click();
    assert.match(await page.locator('#garment-summary').innerText(), /옷 전체/);
    assert(await page.locator('#draft-photos img').first().isVisible());
    await page.getByRole('button', { name:'다시 시도', exact:true }).click();
    const retry = await nextRequest();
    assert.equal(retry.request().postDataJSON().image, second.request().postDataJSON().image);
    await page.locator('dialog[open]').waitFor({state:'hidden'});
    await action('today').click();
    const reviewed = await approve(retry, '상의', '두 번째 니트', true);
    await tray.getByText(/상품컷 확인/).waitFor();
    await page.reload();
    await tray.getByText(/상품컷 확인/).click();
    assert(await page.locator('#draft-comparison img').last().isVisible());
    await page.locator('#garment-form [type="submit"]').click();
    await page.locator('.garment-saved').waitFor();
    await page.reload();
    await page.waitForFunction(() => state.items.length === 2);
    assert(await page.evaluate(img => state.items.some(i => i.name === '두 번째 니트' && i.img === img), reviewed));
    assert.equal(await tray.locator('button').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: two uploads, navigation during review, automatic original save, failure + reload + retry, generated cut confirmation and persisted pixels.');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
