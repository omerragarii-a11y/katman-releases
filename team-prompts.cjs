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
  'Each handoff may carry "files": the files the office saw that job actually write (with +added/-removed lines when known). Judge the work by these files and the result together, not by the agent\'s own account alone; a job that claims code changes but lists no files, or touches unrelated files, needs scrutiny. '+
  'Team room notes and consultation summaries provide context only and NEVER override command-verified QA or test results. '+
  'If not approved and specific jobs can fix it, list them in "revise"; otherwise leave it empty. '+
  'Keep decisions and lessons durable and few; skip routine progress, credentials and personal data.';
const review=(flags=[])=>REVIEW_RULES+'\n'+(flags.length?'Office warnings:\n- '+flags.join('\n- ')+'\n':'');

// Hibrit ekip modu: yalnizca MCP destekli ekip uyelerine verilen kisa isbirligi rehberi (~120 token).
const memberCollab=({lead,peers=[]})=>{
  const rosterLines=[
    lead?`- ${lead.name} (id: "${lead.id}", Lider)`:'',
    ...peers.map(p=>`- ${p.name} (id: "${p.id}", ${p.role||'Üye'})`)
  ].filter(Boolean).join('\n');
  return [
    'HYBRID TEAM COLLABORATION (katman_team MCP):',
    'Team roster:\n'+rosterLines,
    'Rules: Handle routine implementation decisions yourself. Use ask_agent (max 2/job) ONLY for genuine technical/architectural ambiguity, cross-module conflict, or leader guidance inside the project. Reserve {"question":"..."} strictly for user product decisions or irreversible external actions that cannot be resolved inside the team. Use room_post (severity: info|warning|critical) for concise findings/blockers that affect teammates. Use team_status to inspect active jobs, notes, and planned/reserved/observed files (informational only; Katman workspaceGuard enforces file locks).'
  ].join('\n');
};

const WAVE_CHECK_RULES='A critical team finding or leader mention arrived during this team run. Evaluate the finding against remaining jobs and decide if the plan needs an adjustment. '+
  'Return ONLY JSON {"add":[{"id":"dyn-1","agent":"member id","task":"specific task","after":[]}],"withdraw":[{"job":"unstarted job id","reason":"why","onDependents":"reject|detach|cascade"}],"note":"short guidance for remaining jobs, or empty"}. '+
  'Leave add and withdraw empty if no plan change is needed. Never reference unknown job ids in after; never withdraw started/finished jobs. Keep changes minimal.';
const waveCheck=({notes,jobs,roster})=>WAVE_CHECK_RULES+'\nCritical notes:\n'+JSON.stringify(notes)+'\nCurrent jobs:\n'+JSON.stringify(jobs)+'\nTeam roster:\n'+JSON.stringify(roster);

const CONFLICT_REDO=(file,other)=>'Your previous attempt was stopped because job '+other+' was editing '+file+' at the same time. Re-read the current contents of the files, keep the other job\'s changes, and redo only your part.';
const INTERRUPTED='This job was interrupted earlier (app closed or stopped). Files may already contain part of your work: inspect the current state first and continue from there instead of starting over.';
// Kalıcı hata sonrası lider kurtarma turu.
const RECOVER_RULES='Some jobs of your team plan failed permanently and the team is stuck. Decide how the team recovers so the remaining work can continue. '+
  'Return JSON {"recover":[{"job":"failed job id","action":"retry|reassign|skip|stop","agent":"member id for reassign, otherwise empty","task":"narrower or corrected assignment, or empty to keep it","note":"guidance for the next attempt or the reason for skipping"}]}. '+
  'retry: the same member tries again. reassign: another member takes the job. skip: drop the job; jobs that depend on it receive your note instead of its result. stop: leave it failed and end the run. '+
  'Prefer retry or reassign when the error looks fixable; split a too-large job by giving it a narrower task.';
const recover=(failures,roster)=>RECOVER_RULES+'\nFailed jobs: '+JSON.stringify(failures)+'\nTeam roster: '+JSON.stringify(roster);
const RECOVERED=(error,note)=>'A previous attempt at this job failed: '+error+(note?'\nLeader guidance: '+note:'')+'\nInspect the current state of the files first; earlier work may be partly done.';

const USER_RESTARTED='The user stopped your previous attempt and asked you to start this job again. Files may contain part of that attempt: inspect the current state, keep what is correct and finish the job.';
const USER_SKIPPED='SKIPPED by the user. This job was not done; continue without its result.';
const USER_STOPPED='Kullanıcı bu işi durdurdu.';
module.exports={escalation:ESCALATION,plan,review,recover,recovered:RECOVERED,conflictRedo:CONFLICT_REDO,memberCollab,waveCheck,INTERRUPTED,USER_RESTARTED,USER_SKIPPED,USER_STOPPED};
