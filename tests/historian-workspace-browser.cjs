const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch(process.platform==='win32'?{channel:'chrome',headless:true}:{headless:true});
 try{
  const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('https://fixture.invalid/',r=>r.fulfill({contentType:'text/html',body:'<section id="historian"></section>'})); await page.goto('https://fixture.invalid/');
  for(const f of ['historian-model-v1.js','announcement-rich-text-v1.js','historian-workspace-v1.js'])await page.addScriptTag({path:path.join(__dirname,'../docs',f)});
  await page.evaluate(()=>{
   window.BasecampRSVPRules={key:e=>e.key};window.basecampNextOutingRules={isCancelled:e=>e.cancelled===true};
   window.testSetup={level:2,write:false,records:[],saves:[],events:Array.from({length:10},(_,i)=>({key:'e'+i,title:'Event '+i,starts_at:'2025-02-'+String(i+1).padStart(2,'0')+'T13:00:00Z',ends_at:'2025-02-'+String(i+1).padStart(2,'0')+'T15:00:00Z'}))};
   const f=window.testSetup;f.events[9].cancelled=true;
   const actor='act',unit='unit',client={from:()=>{const chain={select:()=>chain,eq:()=>chain,order:()=>chain,range:async()=>({data:[{title:"Fixture album",album_url:"https://photos.app.goo.gl/fixture",event_month:"2025-02",created_at:"2025-02-01"}]})};return chain;},rpc:async()=>({data:{can_edit:true,unit_edit:true},error:null}),functions:{invoke:async(_name,{body})=>{
    if(body.action==='historian-list')return {data:{level:f.level,records:f.records,write_ready:f.write,available_documents:f.records.length?[]:[{id:"precreatedDoc000",name:"Prepared doc"}],create_ready:false}};
    if(body.action==='historian-save'){f.saves.push(body);if(f.failOnce){f.failOnce=false;return {error:new Error('Connection interrupted')};}const r={...body.history,id:body.record_id,version:body.expected_version+1,google_revision:'mock-rev'};f.records=[r];return {data:r};}
    if(body.action==='historian-sync-deferred'){f.sync=(f.sync||0)+1;f.records=f.records.map(r=>({...r,attendance_dirty:false}));return {data:{synchronized:1,deferred:false}};}
    if(body.action==='historian-recover'){f.recover=(f.recover||0)+1;f.records=f.records.map(r=>({...r,pending:false,pending_kind:null}));return {data:{recovered:true}};}
    if(body.action==='historian-attendance-options')return {data:[{id:'att-1',event_date:'2025-02-01',title:'Fixture attendance'}]};
    return {error:new Error('unexpected')};
   }}};
   window.historian=window.createBasecampHistorian({client,container:document.querySelector('#historian'),getUnit:()=>unit,getGeneration:()=>1,getActor:()=>actor,getCalendarEvents:async()=>f.events,takeAttendance:()=>true,canTakeAttendance:()=>true});
  });
  await page.evaluate(()=>window.historian.open());
  assert.equal(await page.getByRole('button',{name:'New History Event'}).isVisible(),false);
  await page.evaluate(()=>{window.testSetup.write=true;return window.historian.open();});
  await page.getByRole('button',{name:'New History Event'}).click();
  await page.getByRole('button',{name:'Show Older Events'}).waitFor({state:'visible'});
  assert.equal(await page.locator('.historian-events button').count(),9);
  await page.getByRole('button',{name:'Show Older Events'}).click();
  assert.equal(await page.locator('.historian-events button').count(),10);
  await page.getByRole('button',{name:'Custom Event'}).click();
  assert.equal(await page.getByLabel('Google Document').inputValue(),'precreatedDoc000');
  await page.getByLabel('Event Name').fill('History fixture');
  await page.getByLabel('Photo Album').selectOption('https://photos.app.goo.gl/fixture');
  await page.getByLabel('Event Category').fill('Campout');
  await page.getByLabel('New tag').fill('Camping');await page.getByRole('button',{name:'Add Tag'}).click();
  await page.getByRole('button',{name:'Publish',exact:true}).click();
  assert.match(await page.locator('[role=status]').textContent(),/Link attendance/);
  assert.equal(await page.evaluate(()=>window.testSetup.saves.length),0);
  await page.getByRole('button',{name:'Take Attendance'}).click();
  await page.waitForFunction(()=>window.historian.isHandoff());
  await page.evaluate(()=>{window.historian.close(true);window.historian.resumeAttendance('att-1');return window.historian.open();});
  assert.equal(await page.getByLabel('Event Name').inputValue(),'History fixture');
  assert.match(await page.locator('.historian-attendance').textContent(),/Attendance linked/);
  await page.evaluate(()=>{window.testSetup.failOnce=true;});await page.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('button',{name:'Retry Save'}).waitFor({state:'visible'});assert.equal(await page.getByLabel('Event Name').isDisabled(),true);await page.getByRole('button',{name:'Retry Save'}).click();
  await page.getByRole('button',{name:'Save Changes'}).waitFor({state:'visible'});assert.equal(await page.evaluate(()=>window.testSetup.saves.at(-1).operation_id),await page.evaluate(()=>window.testSetup.saves.at(-2).operation_id));
  assert.equal(await page.evaluate(()=>window.testSetup.saves.at(-1).history.attendance_id),'att-1');assert.equal(await page.evaluate(()=>window.testSetup.saves.at(-1).history.document_id),'precreatedDoc000');assert.deepEqual(await page.evaluate(()=>window.testSetup.saves.at(-1).history.album_links),['https://photos.app.goo.gl/fixture']);assert.deepEqual(await page.evaluate(()=>window.testSetup.saves.at(-1).history.tags),['Camping']);
  await page.evaluate(()=>{window.testSetup.records[0].pending=true;window.testSetup.records[0].pending_kind='save';return window.historian.open();});
  await page.getByRole('button',{name:'Recover'}).click();await page.getByRole('button',{name:'Edit',exact:true}).waitFor({state:'visible'});assert.equal(await page.evaluate(()=>window.testSetup.recover),1);
  await page.evaluate(()=>{window.testSetup.records[0].attendance_dirty=true;return window.historian.open();});await page.waitForFunction(()=>window.testSetup.sync===1);await page.waitForFunction(()=>!document.querySelector('.historian-record').textContent.includes('Attendance update pending'));
  await page.evaluate(()=>{window.testSetup.level=1;window.testSetup.write=false;return window.historian.open();});
  assert.equal(await page.getByRole('button',{name:'View',exact:true}).isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Delete',exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('Historian browser: compatible-folder guard, 7 recent events, custom event, publication, attendance handoff, View permissions passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
