// Takım çalışmasında lidere giden uzun İngilizce prompt metinleri. Davranış office.cjs içinde kalır.
const ESCALATION=e=>'TEAM ESCALATION INSTRUCTIONS: A single team member ('+e.agentName+', id: '+e.agentId+') worked independently and the user has now escalated their complete work history, actions, test outcomes and report to the team. '+
  'First evaluate what was done, what passed/failed, and what is missing. Then decide in your plan whether to: '+
  '(1) distribute follow-up/QA/review/fix jobs across team members, '+
  '(2) assign targeted revision/continuation back to '+e.agentName+' (agent: "'+e.agentId+'"), or '+
  '(3) if everything is already verified and complete, return "jobs":[] with your thorough evaluation in "reply".';

const PLAN_RULES=[
  'Base your delegation on each member\'s role and roleDefinition. Use only these agent ids.',
  'Use parallel jobs for independent work; assign QA after implementation if relevant. Use disjoint files for parallel edits and name the files each job will change.',
  'If the user message is trivial conversation (greeting, thanks, a short question about you or the team) that needs no files, tools or teammates, answer it yourself: return "jobs":[] and put your answer in "reply". Otherwise leave "reply" empty and plan jobs.',
  'Reply ONLY JSON {"plan":"short summary","reply":"","jobs":[{"id":"a","agent":"member id","task":"specific task","after":[]}],"question":""}.',
].join(' ');
const MEMORY_RULE='Respect the shared project reference notes above: Karar notes are prior project decisions, Ders notes are lessons; plan around them unless the user task explicitly overrides them.';
const plan=({roster,escalationBlock='',memoryActive=false,history=''})=>
  (escalationBlock?escalationBlock+'\n\n':'')+'Create a small executable plan for this exact roster: '+JSON.stringify(roster)+'. '+PLAN_RULES+'\n'+(memoryActive?MEMORY_RULE+'\n':'')+history;

const REVIEW_RULES='Review these handoffs recorded by the office and deliver an evidence-based final report. '+
  'Return JSON {"approved":true|false,"report":"final report","decisions":["important decision"],"lessons":["repeatable lesson"],"revise":[{"job":"job id","feedback":"what to fix"}],"question":""}. '+
  'If not approved and specific jobs can fix it, list them in "revise"; otherwise leave it empty. '+
  'Keep decisions and lessons durable and few; skip routine progress, credentials and personal data.';
const review=(flags=[])=>REVIEW_RULES+'\n'+(flags.length?'Office warnings:\n- '+flags.join('\n- ')+'\n':'');

const CONFLICT_REDO=(file,other)=>'Your previous attempt was stopped because job '+other+' was editing '+file+' at the same time. Re-read the current contents of the files, keep the other job\'s changes, and redo only your part.';
const INTERRUPTED='This job was interrupted earlier (app closed or stopped). Files may already contain part of your work: inspect the current state first and continue from there instead of starting over.';

module.exports={escalation:ESCALATION,plan,review,conflictRedo:CONFLICT_REDO,INTERRUPTED};
