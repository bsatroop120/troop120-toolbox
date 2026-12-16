"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

async function verify() {
 const browser = await chromium.launch({headless:true, executablePath:process.env.BASECAMP_CHROME||undefined, args:process.env.BASECAMP_CHROME?["--no-sandbox"]:[]});
 try {
  for (const mobile of [false,true]) {
   for (const colorScheme of ["light","dark"]) {
    const page = await browser.newPage({
     viewport: mobile ? {width:390,height:844} : {width:1366,height:800},
     isMobile:mobile, hasTouch:mobile, colorScheme
    });
    try {
     const errors=[];
     page.on("pageerror",error=>errors.push(error.message));
     await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <div id="event-details-panel"><div class="event-detail-actions"><button id="event-detail-trip-details" hidden></button></div><div id="event-meal-choices"><button>Fictional Patrol</button></div></div><div id="manage-dialog"><div id="adult" class="manage-body"></div></div>
      <dialog id="trip-details-dialog">
      <h2>Trip Details</h2><button id="trip-details-close">Close</button>
      <div id="trip-details-fields"></div><p id="trip-details-status" role="status"></p>
      <button id="trip-details-retry" hidden>Retry</button><button id="trip-details-delete">Delete</button>
      </dialog>`);
     const docs=path.resolve(__dirname,"../docs");
     for(const style of ["styles-v149.css","event-information-v15.css","family-directory-v4.css","trip-details-v1.css"]) await page.addStyleTag({content:fs.readFileSync(path.join(docs,style),"utf8")});
     for (const file of ["trip-details-model-v1.js","trip-details-autosave-v1.js","event-information-v11.js",
       "adult-trip-details-v1.js","trip-details-layout-v1.js","trip-details-view-v1.js"]) {
      await page.addScriptTag({path:path.join(docs,file)});
     }
     await page.evaluate(async ()=>{
      const el=id=>document.getElementById(id);
      const context={key:"fictional",unit:"fictional"};
      const state={id:"trip",version:1,show_trip_details:true,can_edit:true,can_delete:true,overrides:{},selections:{},
       automatic:{title:"Fictional Trip",location:"Keowee",starts_at:"2026-12-18T16:00:00Z",adults:[{name:"Fictional Leader",certifications:[{name:"First Aid"}]}]},
       directory:[{id:"driver",name:"Fictional Leader",passenger_capacity:3}],
       settings:{version:0,layout:window.BasecampTripDetailsModel.defaultLayout(),travel_defaults:{},can_publish:true}};
      const adult={version:0,phone:"555-0100",share_phone:false,certifications:[],driver_eligible:false,passenger_capacity:0};
      const client={rpc:async (name,args)=>{
       if(name==="get_toolbox_adult_trip_details")return {data:adult};
       if(name==="save_toolbox_adult_trip_details"){
        window.savedAdult=args;
        return {data:{...adult,share_phone:args.p_share_phone,version:1}};
       }
       if(name==="publish_toolbox_trip_details_settings"){
        state.settings={...state.settings,version:1,layout:args.p_layout,travel_defaults:args.p_travel_defaults};
        return {data:state.settings};
       }
       if(name==="write_toolbox_trip_details"){
        for(const change of args.p_changes){
         if(change.field==="show_trip_details")state.show_trip_details=change.value;
         else if(change.reset)delete state.overrides[change.field];
         else if(change.field==="drivers") {
          state.selections.drivers=change.value;
          state.overrides.drivers=state.directory.filter(row=>change.value.includes(row.id));
         }else state.overrides[change.field]=change.value;
        }
        state.version++;
       }
       return {data:structuredClone(state)};
      }};
      const details=window.createBasecampAdultTripDetails({client,unit:"fictional",member:{id:"driver"},isCurrent:()=>true});
      el("adult").append(details.form);
      await details.load();
      window.print=()=>{window.printed=document.getElementById("trip-details-print-sheet").innerText;};
      const trip=window.createBasecampTripDetails({client,el,isCurrent:()=>true,
       getReferences:()=>({meal_plan:[{title:"Fictional Patrol",open:()=>{}}]})});
      window.trip=trip;
      window.mockTrip=state;
      await trip.load(context);
     });
     const consent=page.getByLabel("Adult has consented to share this phone in Trip Details");
     const adultForm=page.locator(".adult-trip-details");
     await adultForm.getByRole("button",{name:"Add training or certification"}).click();
     for (const checkbox of await adultForm.getByRole("checkbox").all()) {
      const geometry=await checkbox.evaluate(input=>{
       const box=input.getBoundingClientRect();
       const label=input.closest("label").getBoundingClientRect();
       return {width:box.width,height:box.height,offset:box.left-label.left};
      });
      assert.ok(geometry.width<=20 && geometry.height<=20 && geometry.offset<=2);
     }
     await adultForm.getByRole("button",{name:"Remove record"}).click();
     const formWidth=(await adultForm.boundingBox()).width;
     for (const button of await adultForm.getByRole("button").all()) {
      assert.ok((await button.boundingBox()).width<formWidth*.85);
     }
     assert.equal(await consent.isChecked(),false);
     await consent.check();
     await page.getByRole("button",{name:"Save details",exact:true}).click();
     await page.waitForFunction(()=>window.savedAdult?.p_share_phone===true);
     const tripButton=page.getByRole("button",{name:"Trip Details",exact:true});
     const compact=await tripButton.boundingBox();
     assert.ok(compact.width<170 && compact.height<52);
     assert.ok((await page.locator("#event-meal-choices button").boundingBox()).width<180);
     await tripButton.click();
     assert.equal(await page.getByLabel("Drivers",{exact:true}).count(),0);
     await page.getByText("Dec 18, 2026, 11:00 AM EST",{exact:true}).waitFor();
     await page.getByRole("button",{name:"Edit trip",exact:true}).click();
     assert.equal(await page.getByLabel("Show Trip Details",{exact:true}).isChecked(),true);
     const dimensions=await page.locator("#trip-details-dialog").evaluate(d=>({client:d.clientWidth,scroll:d.scrollWidth,buttons:[...d.querySelectorAll(".trip-details-actions > button")].filter(b=>!b.hidden).map(b=>b.getBoundingClientRect().width)}));
     assert.ok(dimensions.scroll<=dimensions.client+1);
     assert.ok(dimensions.buttons.every(width=>width<155));
     await page.getByLabel("Drivers",{exact:true}).selectOption("driver");
     await page.getByRole("button",{name:"Print",exact:true}).click();
     const print=await page.waitForFunction(()=>window.printed);
     const printed=await print.jsonValue();
     assert.match(printed,/Fictional Leader.*3 passenger seats/);
     assert.match(printed,/First Aid/);
     assert.match(printed,/11:00 AM EST/);
     assert.match(printed,/Fictional Patrol/);
     assert.doesNotMatch(printed,/555-0100|Reset to Automatic/);
     await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
     await page.getByText("Layout Editor and travel defaults",{exact:true}).click();
     await page.getByLabel("Section name",{exact:true}).first().fill("Trip Overview");
     await page.getByRole("button",{name:"Preview",exact:true}).click();
     await page.waitForFunction(()=>[...document.querySelectorAll("#trip-details-fields h3")].some(h=>h.textContent==="Trip Overview"));
     await page.getByRole("button",{name:"Publish layout and defaults",exact:true}).click();
     await page.getByText("Layout and travel defaults published.",{exact:true}).waitFor();
     assert.equal(await page.locator("#trip-details-fields").getByText("Trip Overview",{exact:true}).count(),1);
     await page.getByRole("button",{name:"Done editing",exact:true}).click();
     assert.equal(await page.getByLabel("Drivers",{exact:true}).count(),0);
     await page.getByRole("button",{name:"Edit trip",exact:true}).click();
     await page.getByLabel("Show Trip Details",{exact:true}).uncheck();
     await page.getByRole("button",{name:"Close",exact:true}).click();
     await page.waitForFunction(()=>window.mockTrip.show_trip_details===false);
     assert.equal(await tripButton.isVisible(),false);
     await page.evaluate(()=>window.trip.setEditing(true));
     await page.getByRole("button",{name:"Edit Trip Details",exact:true}).click();
     await page.getByLabel("Show Trip Details",{exact:true}).check();
     await page.getByRole("button",{name:"Close",exact:true}).click();
     await page.evaluate(()=>window.trip.setEditing(false));
     assert.equal(await tripButton.isVisible(),true);
     assert.deepEqual(errors,[]);
     console.log(`Trip Details browser fixture passed (${mobile?"mobile":"desktop"}, ${colorScheme})`);
    } finally { await page.close(); }
   }
  }
 } finally { await browser.close(); }
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
