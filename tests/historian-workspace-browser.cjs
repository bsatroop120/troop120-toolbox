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
   window.BasecampEventSources={readVisibility:async()=>({band:true,scoutbook:true,google:false})};window.BasecampRSVPRules={key:e=>e.key};window.basecampNextOutingRules={isCancelled:e=>e.cancelled===true};
   window.testSetup={level:2,write:false,records:[],saves:[],events:Array.from({length:10},(_,i)=>({key:'e'+i,title:'Event '+i,starts_at:'2025-02-'+String(i+1).padStart(2,'0')+'T13:00:00Z',ends_at:'2025-02-'+String(i+1).padStart(2,'0')+'T15:00:00Z'}))};
   const f=window.testSetup;f.events[9].cancelled=true;
   const actor='act',unit='unit',client={from:()=>{const chain={select:()=>chain,eq:()=>chain,order:()=>chain,range:async()=>({data:[{title:"Fixture album",album_url:"https://photos.app.goo.gl/fixture",event_month:"2025-02",created_at:"2025-02-01"}]})};return chain;},rpc:async(name)=>name==='get_toolbox_annual_calendar_retention'?{data:1}:name==='get_toolbox_annual_calendar_classified_year'?{data:{events:f.events},error:null}:{data:{can_edit:true,unit_edit:true},error:null},functions:{invoke:async(_name,{body})=>{
    if(body.action==='historian-list')return {data:{level:f.level,records:f.records,write_ready:f.write,available_documents:f.records.length?[]:[{id:"precreatedDoc000",name:"Prepared doc"}],create_ready:false}};
    if(body.action==='historian-save'){f.saves.push(body);if(f.rejectOnce){f.rejectOnce=false;return {error:{context:{status:409,json:async()=>({error:"This calendar event is no longer eligible. No history record was reserved by this attempt."})}}};}if(f.failOnce){f.failOnce=false;return {error:new Error('Connection interrupted')};}const r={...body.history,id:body.record_id,version:body.expected_version+1,google_revision:'mock-rev'};f.records=[r];return {data:r};}
    if(body.action==='historian-sync-deferred'){f.sync=(f.sync||0)+1;f.records=f.records.map(r=>({...r,attendance_dirty:false}));return {data:{synchronized:1,deferred:false}};}
    if(body.action==='historian-recover'){f.recover=(f.recover||0)+1;f.records=f.records.map(r=>({...r,pending:false,pending_kind:null}));return {data:{recovered:true}};}
    if(body.action==='historian-attendance-options')return {data:{id:'att-1',event_date:'2025-02-09',title:'Event 8',attendees:[{member_type:'youth',display_name:'Fictional Scout'}],adult_attendance_recorded:false,guest_attendance_recorded:false}};
    return {error:new Error('unexpected')};
   }}};
   window.historian=window.createBasecampHistorian({client,container:document.querySelector('#historian'),getUnit:()=>unit,getGeneration:()=>1,getActor:()=>actor,getCalendarEvents:async()=>[],takeAttendance:()=>true,canTakeAttendance:()=>true});
  });
  await page.evaluate(()=>window.historian.open());
  assert.equal(await page.getByRole('button',{name:'Use Document'}).count(),0);
  await page.evaluate(()=>{window.testSetup.write=true;return window.historian.open();});
  assert.equal(await page.getByRole('button',{name:'New History Event'}).count(),0);
  await page.getByRole('button',{name:'Use Document'}).click();
  await page.getByRole('button',{name:'Show Older Events'}).waitFor({state:'visible'});
  assert.equal(await page.locator('.historian-event-options button').count(),8);
  await page.getByRole('button',{name:'Show Older Events'}).click();
  assert.equal(await page.locator('.historian-event-options button').count(),9);
  await page.getByLabel('Search past events').fill('Event 8');
  await page.getByRole('button',{name:/Event 8/}).click();
  assert.equal(await page.getByLabel('Event Name').inputValue(),'Event 8');
  assert.equal(await page.getByLabel('Start Date').getAttribute('type'),'date');
  assert.equal(await page.getByLabel('Google Document').count(),0);
  await page.getByRole('button',{name:'Cancel',exact:true}).first().click();
  assert.equal(await page.getByRole('button',{name:'Use Document'}).count(),1);
  assert.equal(await page.evaluate(()=>window.testSetup.saves.length),0);
  await page.getByRole('button',{name:'Use Document'}).click();
  await page.getByRole('button',{name:/Event 8/}).click();
  await page.getByText('Fictional Scout').waitFor();
  assert.equal(await page.locator('.historian-attendance').getByText(/Adults|Guests/).count(),0);
  await page.getByLabel('Event Name').fill('History fixture');
  await page.getByLabel('Photo Album').selectOption('https://photos.app.goo.gl/fixture');
  await page.getByLabel('Event Category').fill('Campout');
  await page.getByLabel('New tag').fill('Camping');await page.getByRole('button',{name:'Add Tag'}).click();
  await page.waitForTimeout(3600);assert.equal(await page.evaluate(()=>window.testSetup.saves.length),0);
  assert.equal(await page.getByRole('button',{name:'Save',exact:true}).count(),2);
  await page.evaluate(()=>{window.testSetup.rejectOnce=true;});await page.getByRole('button',{name:'Save',exact:true}).first().click();
  await page.waitForFunction(()=>document.querySelector('[role=status]').textContent.includes('no longer eligible'));
  assert.equal(await page.getByLabel('Event Name').isDisabled(),false);assert.equal(await page.getByLabel('Event Name').inputValue(),'History fixture');
  await page.evaluate(()=>{window.testSetup.failOnce=true;});await page.getByRole('button',{name:'Save',exact:true}).first().click();
  await page.waitForFunction(()=>document.querySelector('[role=status]').textContent.includes('remain'));
  assert.equal(await page.getByLabel('Event Name').isDisabled(),true);await page.getByRole('button',{name:'Save',exact:true}).last().click();
  await page.getByRole('button',{name:'Edit',exact:true}).waitFor({state:'visible'});
  assert.equal(await page.getByRole('button',{name:'Use Document'}).count(),0);
  assert.equal(await page.evaluate(()=>window.testSetup.saves.at(-1).operation_id),await page.evaluate(()=>window.testSetup.saves.at(-2).operation_id));
  assert.equal(await page.evaluate(()=>window.testSetup.saves.at(-1).history.original_event_name),'Event 8');
  assert.equal(await page.evaluate(()=>window.testSetup.saves.at(-1).history.attendance_id),'att-1');assert.equal(await page.evaluate(()=>window.testSetup.saves.at(-1).history.document_id),'precreatedDoc000');assert.deepEqual(await page.evaluate(()=>window.testSetup.saves.at(-1).history.album_links),['https://photos.app.goo.gl/fixture']);assert.deepEqual(await page.evaluate(()=>window.testSetup.saves.at(-1).history.tags),['Camping']);
  await page.evaluate(()=>{window.testSetup.records[0].pending=true;window.testSetup.records[0].pending_kind='save';return window.historian.open();});
  await page.getByRole('button',{name:'Recover'}).click();await page.getByRole('button',{name:'Edit',exact:true}).waitFor({state:'visible'});assert.equal(await page.evaluate(()=>window.testSetup.recover),1);
  await page.evaluate(()=>{window.testSetup.records[0].attendance_dirty=true;return window.historian.open();});await page.waitForFunction(()=>window.testSetup.sync===1);await page.waitForFunction(()=>!document.querySelector('.historian-record').textContent.includes('Attendance update pending'));
  await page.evaluate(()=>{window.testSetup.level=1;window.testSetup.write=false;return window.historian.open();});
  assert.equal(await page.getByRole('button',{name:'View',exact:true}).isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Delete',exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('Historian browser: document-first workflow, event search, cancel, explicit Save, attendance, retry, recovery and View permissions passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
