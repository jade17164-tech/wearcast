const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try {
  const page=await browser.newPage();
  const requests=[],forecasts=[];
  const origin='http://127.0.0.1:8765';
  let outage=false;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.href===origin+'/')return route.fulfill({path:path.resolve(process.argv[2]),contentType:'text/html; charset=utf-8'});
   if(url.pathname==='/api/recommend'){
    requests.push(route.request().postDataJSON());
    return route.fulfill({json:{outfits:[{title:'해변 산책',reason:'더운 날 가볍게 입어요.',ids:['tee','shorts','sneakers']}]}});
   }
   if(url.hostname==='api.open-meteo.com'){
    forecasts.push(url);
    if(outage)return route.abort();
    const d=url.searchParams.get('start_date');
    return route.fulfill({json:{hourly:{time:[d+'T12:00',d+'T19:00'],temperature_2m:[29,25],relative_humidity_2m:[72,80],weather_code:[1,3]},daily:{time:[d],temperature_2m_min:[23],temperature_2m_max:[31],weather_code:[1]}}});
   }
   return route.abort();
  });
  await page.goto(origin);
  await page.locator('#home-note').waitFor();
  await page.evaluate(()=>{Object.assign(state.conditions,{city:'충청남도 아산시',temp:5.7,sky:'비',humidity:92,origin:'live',dayForecast:{low:4.4,high:6.2}});render()});
  const submit=async note=>{
   await page.locator('#home-note').fill(note);
   await page.locator('#home-brief button[type=submit]').click();
   await page.waitForFunction(()=>!styleRequest);
  };
  for(const note of ['베트남 바닷가','베트남 바닧가']){
   await submit(note);
   console.log(note,requests.at(-1)?.weather.city||'도시 선택',await page.locator('.outfit-story').count());
   assert.equal(requests.length,0,'도시 선택 전에 아산 날씨로 추천을 보냄');
   assert(await page.getByRole('button',{name:'다낭',exact:true}).isVisible());
   assert.equal(await page.locator('.outfit-story').count(),0);
  }
  await page.getByRole('button',{name:'다낭',exact:true}).click();
  await page.waitForFunction(()=>!styleRequest);
  assert.match(requests[0].weather.city,/다낭/);
  assert.equal(requests[0].weather.temp,29);assert.equal(requests[0].weather.climate,'더위');
  assert.equal(requests[0].weather.high,31);
  assert(await page.locator('.outfit-story').isVisible());
  const count=requests.length;
  await submit('베트남 다낭 바닷가 저녁 7시');
  assert.equal(requests.at(-1).weather.temp,25);
  assert.equal(requests.at(-1).weather.forecastHour,'19:00');
  outage=true;
  const prev=requests.length;
  await submit('베트남 나트랑 바닷가');
  assert.equal(requests.length,prev);
  assert.equal(await page.locator('.outfit-story').count(),0);
  assert.match(await page.locator('#recommendations').locator('..').innerText(),/예보를 불러오지 못했어요/);
  outage=false;
  await submit('학교에 갈 거야');
  assert.match(requests.at(-1).weather.city,/아산/);
  console.log('현지 기온, 저녁 예보, 연결 실패, 국내 일정 복귀 확인');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
