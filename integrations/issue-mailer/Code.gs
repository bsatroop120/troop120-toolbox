// Troop 120 Basecamp issue-notification mailer. Install in an administrator-owned
// standalone Google Apps Script project. Never commit its Script Properties.
const TOOLBOX_URL='https://vionsmadqxigjmygqtoe.supabase.co';
const TOOLBOX_PUBLIC_KEY='sb_publishable_JNtssN1rIQknWgW4oQhxNA_yMWPlH5Y';
const TOOLBOX_APP='https://bsatroop120.github.io/troop120-toolbox/';
function issueRpc_(name,body){
  const response=UrlFetchApp.fetch(TOOLBOX_URL+'/rest/v1/rpc/'+name,{
    method:'post',contentType:'application/json',headers:{apikey:TOOLBOX_PUBLIC_KEY},
    payload:JSON.stringify(body),muteHttpExceptions:true,followRedirects:false});
  if(response.getResponseCode()!==200)throw new Error('Basecamp mail request failed ('+response.getResponseCode()+').');
  return JSON.parse(response.getContentText());
}
function runIssueMailer(){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(500))return;
  try{
    const props=PropertiesService.getScriptProperties(),token=props.getProperty('TOOLBOX_ISSUE_MAIL_TOKEN');
    if(!token||!/^[a-f0-9]{64}$/.test(token))throw new Error('Configure TOOLBOX_ISSUE_MAIL_TOKEN in Script Properties.');
    const jobs=issueRpc_('claim_toolbox_issue_mail',{p_token:token,p_limit:Math.min(10,MailApp.getRemainingDailyQuota())});
    if(!Array.isArray(jobs))throw new Error('Invalid mail queue response.');
    for(const job of jobs){
      if(!/^[0-9a-f-]{36}$/i.test(job.delivery_id)||!/^[0-9a-f-]{36}$/i.test(job.report_id)||!/^[0-9a-f-]{36}$/i.test(job.lease_id)||typeof job.recipient!=='string'||!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(job.recipient))throw new Error('Invalid notification job.');
      const receipt='sent.'+job.delivery_id;
      let sent=props.getProperty(receipt)==='yes';
      if(!sent){
        try{
          MailApp.sendEmail({to:job.recipient,subject:'Troop 120 Basecamp: New issue report',name:'Troop 120 Basecamp',
            body:'A new issue report was submitted to Troop 120 Basecamp.\n\nSign in and open Administration > Issue Reports to read the subject and description.\n\n'+TOOLBOX_APP+'\n\nReport reference: '+job.report_id});
          sent=true;
          props.setProperty(receipt,'yes');
        }catch(e){if(sent)throw new Error('Mail accepted but receipt could not be stored.');}
      }
      const accepted=issueRpc_('finish_toolbox_issue_mail',{p_token:token,p_delivery_id:job.delivery_id,p_lease_id:job.lease_id,p_sent:sent});
      if(accepted&&sent)props.deleteProperty(receipt);
    }
  }finally{lock.releaseLock()}
}
function installIssueMailer(){
  // Validate authorization and connection before creating the recurring trigger.
  runIssueMailer();
  for(const trigger of ScriptApp.getProjectTriggers())if(trigger.getHandlerFunction()==='runIssueMailer')ScriptApp.deleteTrigger(trigger);
  ScriptApp.newTrigger('runIssueMailer').timeBased().everyMinutes(5).create();
}
function stopIssueMailer(){
  for(const trigger of ScriptApp.getProjectTriggers())if(trigger.getHandlerFunction()==='runIssueMailer')ScriptApp.deleteTrigger(trigger);
}
