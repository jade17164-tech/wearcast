// node tests/jobs-check.cjs [wearcast-sample.html]. All responses are local.
// Optional CHROMIUM_PATH selects a browser, FIT_CAPTURE_DIR saves screenshots.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),fs=require("node:fs");
const path=require('node:path');
const html=fs.readFileSync(process.argv[2]||path.join(__dirname,'../wearcast-sample.html'));
const shots=process.env.FIT_CAPTURE_DIR,viewports=[];
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--disable-background-networking']});
 try{
 const p=await b.newPage({viewport:{width:320,height:620}});
 p.setDefaultTimeout(10000);
 const errors=[];p.on("pageerror",e=>errors.push(e.message));
 await p.route('**/*',r=>r.request().url()==='http://127.0.0.1:9999/'?r.fulfill({contentType:'text/html;charset=utf-8',body:html}):r.abort());
 await p.exposeFunction("inspectProgress",async()=>{
  for(const [name,width,height] of [['desktop',1280,860],['mobile',390,844]]){
   await p.setViewportSize({width,height});
   await p.evaluate(async()=>{
    window.scrollTo({top:0,behavior:"instant"});
    await document.querySelector('.room-person').decode();
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   });
   const status=p.locator('.fit-ring');
   assert(await status.isVisible());
   const box=await status.boundingBox(),photo=await p.locator('.fitting-picture.portrait').boundingBox();
   assert(box.x>=0&&box.x+box.width<=width,'대기 안내 가로 잘림');
   assert(box.y+box.height<=photo.y,'대기 안내가 모델 사진을 가림');
   assert((await status.innerText()).includes('사진을 만들고 있어요'));
   assert(!(await status.innerText()).includes('%'));
   assert(await status.getByRole('button',{name:'피팅 취소'}).isVisible());
   viewports.push({name,width,height,gap:Math.round(photo.y-box.y-box.height)});
   if(shots){
    fs.mkdirSync(shots,{recursive:true});
    await p.screenshot({path:path.join(shots,'pending-'+name+'.png'),animations:'disabled'});
   }
  }
 });
 await p.goto("http://127.0.0.1:9999/");await p.waitForFunction(()=>typeof state!=="undefined"&&!!state?.conditions&&main.querySelector('#recommendations'));
 const passed=await p.evaluate(async()=>{
  await serviceCheck;fitProvider='api';serverAvailable=true;
  const calls=[],reports=[];
  editConfirmedPhoto=(before,look,changes,provider,job)=>new Promise((resolve,reject)=>{
   fitStage(job,job.local?'local':'clothing');
   calls.push({ids:look.ids,job,resolve,reject});
  });
  const until=async f=>{for(let i=0;i<120;i++){if(f())return;await new Promise(r=>setTimeout(r,20))}throw Error('응답 대기 시간 초과')};
  const sel=a=>main.querySelector('[data-action="'+a+'"]'),tap=a=>sel(a).click();
  const choose=(...ids)=>setRoom(ids),apply=()=>tap('room-apply');
  const done=(n)=>calls[n].resolve({image:IMAGES.studioCoat});
  const ids=()=>appliedLook()?.ids.join(','),error=()=>main.querySelector('.fit-status.failed')?.innerText;
  const check=(title,ok)=>{if(!ok)throw Error(title+' 실패 '+JSON.stringify({shown:ids(),wanted:roomLook().ids,waiting:pendingJobs.size,calls:calls.length}));reports.push(title)};
  const star='campusStar',glass=allItems().find(i=>i.category==='안경').id;
  const [a,b,c,d]=allItems().filter(it=>it.category==='아우터'&&!takePhoto(captureLook([it.id]))).map(it=>it.id);
  navigate("room");choose(a);
  check('선택만 할 때 생성 없음',calls.length===0&&!pendingJobs.size);
  apply();await until(()=>calls.length===1);const first=generationQueue;
  await inspectProgress();
  check('대기 안내는 사진 상단에 표시',!main.querySelector('.fit-ring').hidden);
  navigate('closet');navigate('room');
  check('탭 왕복 시 같은 요청 표시',roomRequest?.ids[0]===a&&pendingJobs.size===1);
  choose(b);apply();applySelected();
  check('추가 서버 생성 차단 및 안내',!!sel('cancel-running-fit')&&sel('room-apply').disabled&&pendingJobs.size===1);
  tap('view-running-fit');
  check('진행 중인 코디 보기',roomRequest?.ids[0]===a&&roomLook().ids[0]===a);
  choose(star);apply();
  check('대기 중 내장 코디 즉시 적용',ids()===star&&calls.length===1&&!sel('room-save').disabled);
  check('저장된 착장은 진행 표시 즉시 숨김',main.querySelector('.fit-ring').hidden);
  tap('view-back');check('저장된 후면 즉시 보기',rearViewKey===photoID(appliedLook()));
  choose(star,glass);apply();await until(()=>calls.length===2);done(1);await generationQueue;
  check('로컬 안경 먼저 적용',ids()===[star,glass].join(',')&&calls[1].job.local&&pendingJobs.size===1);
  done(0);await first;
  check('늦은 응답은 현재 코디 유지',ids()===[star,glass].join(',')&&!pendingJobs.size);
  choose(a);apply();check('늦은 결과는 저장되어 즉시 재사용',ids()===a&&calls.length===2);
  choose(b);apply();await until(()=>calls.length===3);
  choose(a);apply();calls[2].reject(Error('실패 재현'));await generationQueue;
  check('다른 코디 오류 숨김',!error()&&ids()===a&&!sel('room-save').disabled);
  choose(b);check('해당 코디로 돌아오면 원인과 재시도 표시',error()?.includes('실패 재현')&&!sel('room-apply').disabled);
  const fitNotice=()=>document.querySelector('#registration-tray [data-action="fit-result"]');
  check('실패한 피팅은 완료 알림을 만들지 않음',!fitNotice());
  apply();await until(()=>calls.length===4);choose(a);choose(b);navigate('today');
  const field=main.querySelector('#home-note');field.value='작성 중인 일정';field.focus();
  const headerProgress=()=>document.querySelector('header #fit-activity');
  check('오늘의 코디 상단에서 피팅 중을 확인',headerProgress()?.getBoundingClientRect().width>0&&headerProgress().textContent.includes('피팅 중'));
  const progressBounds=headerProgress().getBoundingClientRect(),mainBounds=main.getBoundingClientRect();
  check('진행 표시는 메뉴 안에 있고 본문을 가리지 않음',progressBounds.bottom<=mainBounds.top+1&&progressBounds.left>=0&&progressBounds.right<=innerWidth);
  done(3);await generationQueue;
  check('완료하면 진행 표시가 사라지고 작성 중인 일정 유지',headerProgress().hidden&&document.activeElement===field&&field.value==='작성 중인 일정');
  check('다른 메뉴에서 완료돼도 보던 화면 유지',ids()===b&&page==='today'&&!dialog.open);
  await new Promise(resolve=>setTimeout(resolve,3100));
  check('오늘의 코디에 결과 보기 알림이 계속 표시됨',fitNotice()?.getBoundingClientRect().width>0&&fitNotice().textContent.includes('결과 보기'));
  navigate('closet');
  fitNotice().click();
  check('결과 보기가 완료된 착장 사진을 엶',dialog.open&&modal.querySelector('img')?.getAttribute('src')===state.tryPhotos[photoID(captureLook([b]))].img);
  check('확인한 알림은 사라짐',!fitNotice());leave();
  navigate('room');choose(c);apply();await until(()=>calls.length===5);
  choose(d);tap('cancel-running-fit');apply();await until(()=>calls.length===6);
  done(4);done(5);await generationQueue;
  check('사용자 취소 후 새 요청 처리',calls[4].job.controller.signal.aborted&&ids()===d&&!takePhoto(captureLook([c])));
  check('새 착장 완료 즉시 진행 표시 숨김',main.querySelector('.fit-ring').hidden);
  check('피팅룸에서 본 결과와 취소한 작업은 추가 알림이 없음',!fitNotice());
  choose(c);apply();await until(()=>calls.length===7);
  navigate('closet');modelList();
  const openSheet=modal.firstElementChild;
  done(6);await generationQueue;
  check('열린 창을 유지한 채 피팅 완료를 안내',dialog.open&&openSheet===modal.firstElementChild&&dialog.querySelector('[role="status"]:not([hidden])')?.textContent.includes('피팅이 완료됐어요'));
  leave();
  const dismiss=document.querySelector('#registration-tray [data-action="fit-dismiss"]');
  check('창을 닫은 뒤에도 알림을 확인할 수 있음',!!fitNotice()&&!!dismiss);
  dismiss.click();navigate('today');
  check('닫은 알림은 메뉴를 바꿔도 다시 뜨지 않음',!fitNotice());
  return reports;
 });
 // Exercise the Oxford shirt through the normal image pipeline and retry button.
 await p.reload();
 await p.waitForFunction(()=>typeof state!=="undefined"&&!!state?.conditions);
 await p.evaluate(async()=>{await serviceCheck;fitProvider="api";serverAvailable=true;navigate("room");setRoom(["shirt"])});
 const responses=[
  ["이미지 해독 오류",r=>r.fulfill({json:{image:"data:image/png;base64,aGVsbG8="}}),"착장 사진을 읽을 수 없어요"],
  ["요청 연결 실패",r=>r.abort("connectionrefused"),"생성 서버에 연결할 수 없어요"],
  ["응답 형식 오류",r=>r.fulfill({contentType:"text/html",body:"Unexpected response"}),"생성 서버의 응답을 읽을 수 없어요"],
  ["서버가 보낸 오류",r=>r.fulfill({status:422,json:{error:"선택한 옷을 확인해 주세요."}}),"선택한 옷을 확인해 주세요."]
 ];
 const messages=[];
 let handler;
 await p.route("**/api/try-on",r=>handler(r));
 for(const [label,respond,expected] of responses){
  handler=respond;
  const request=p.waitForRequest(r=>new URL(r.url()).pathname==="/api/try-on");
  await p.locator('[data-action="room-apply"]').click();
  await request;
  await p.locator('.fit-status.failed').waitFor();
  const message=await p.locator('.fit-status.failed small').innerText();
  messages.push([label,message,expected]);
  assert.equal(await p.locator('[data-action="room-apply"]').innerText(),"다시 시도");
 }
 for(const [label,message,expected] of messages){
  assert(message.includes(expected),JSON.stringify(messages));
  passed.push(label);
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({test:'offline, mocked responses',sha256:require('node:crypto').createHash('sha256').update(html).digest('hex'),passed:passed.length,steps:passed,viewports},null,2));
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});
