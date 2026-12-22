const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=file=>fs.readFileSync(path.join(__dirname,"../",file),"utf8");
test("Dashboard cards are configured on existing buttons with a four-card server limit",()=>{
 const admin=read("docs/administration-layout-v2.js"),dashboard=read("docs/dashboard-v18.js"),sql=read("supabase/migrations/20261222120000_configurable_dashboard_button_cards.sql"),html=read("docs/index.html");
 assert.match(admin,/field\("Show on Dashboard",dashboardToggle\)/);
 assert.match(admin,/Dashboard cards: .*of 4 assigned/);
 assert.match(admin,/applyDashboardAssignment\(rowEntry,dashboardToggle\.checked,Number\(dashboardPosition\.value\)\)/);
 assert.match(sql,/dashboard_count>4/);
 assert.match(sql,/uniquely ordered Dashboard buttons/);
 assert.match(dashboard,/get_toolbox_admin_navigation_layout/);
 assert.match(dashboard,/button\.dashboard===true/);
 assert.match(dashboard,/button\.dashboardOrder/);
 assert.match(html,/dashboard-configurable-cards/);
 assert.match(html,/Scoutbook Reports/);
 assert.doesNotMatch(dashboard,/functions\.invoke\("plc-agendas"/);
 assert.doesNotMatch(html,/dashboard-resource-assignments-v1/);
 assert.doesNotMatch(admin,/#dashboard-plc-title/);
 assert.match(sql,/retired protected Dashboard PLC Agenda slot/i);
});
test("Dashboard card access follows the member-filtered layout and never creates resources",()=>{
 const admin=read("docs/administration-layout-v2.js"),dashboard=read("docs/dashboard-v18.js"),sql=read("supabase/migrations/20261222120000_configurable_dashboard_button_cards.sql");
 assert.match(dashboard,/p_edit:false/);
 assert.match(dashboard,/button\.hidden!==true/);
 assert.match(dashboard,/openAssignment\(button\)/);
 assert.match(admin,/Dashboard cards use the same title, icon, destination and access rules/);
 assert.match(sql,/where slot='plc-agenda'/);
 assert.match(sql,/toolbox_dashboard_resource_assignments/);
 assert.doesNotMatch(sql,/insert into public\.toolbox_resources/);
});
