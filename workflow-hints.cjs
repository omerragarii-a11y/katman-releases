// Single source for Katman's per-turn workflow rules (team/solo agents and Normal CLI chat).
// Each rule is sent exactly once per turn:
// - Claude gets them through --append-system-prompt. A stable system prompt stays cache-friendly
//   and does not pile up in the conversation history.
// - Other engines have no system-hint channel, so the same rules go into the prompt text.
const BACKGROUND_RULE='You are running in non-interactive headless mode: NEVER end your turn while a build, test, or command is still running in the background (the session cannot wake up on its own after you finish your turn). Always wait synchronously or poll until commands finish, and report the actual final result in the same turn.';
const CHECKLIST_RULE='For any multi-step coding, debugging, or analysis task, ALWAYS start by creating a concise 3-6 step Turkish checklist using your native todo tool (TodoWrite, TaskCreate/TaskUpdate, update_steps, todo_list, todowrite) and update each step (in_progress -> completed) as you work. If no native todo tool exists, include a compact markdown checklist (- [ ] / - [~] / - [x]) in your progress updates. Skip only for trivial one-line questions.';
const NARRATE_RULE='During multi-step work, write 1-2 short sentences between tool calls whenever you finish a phase or switch focus (what you found, what you finished, what you will do next) so the user can follow progress live. Do this at least every 5-8 tool calls; never run 10+ tool calls silently. These progress notes MUST be in Turkish, even when the code, files, or tool output are in English.';

// Engines whose invocation forwards agent.systemHint (see engine.cjs, claude branch).
const SYSTEM_HINT_ENGINES=new Set(['claude']);
const usesSystemHint=engine=>SYSTEM_HINT_ENGINES.has(engine);

/**
 * Decide where each workflow rule goes for one turn.
 * @param {object} o
 * @param {string} o.engine     CLI engine id
 * @param {boolean} [o.schema]  structured (JSON schema) turn: no workflow rules at all
 * @param {boolean} [o.progress] include checklist/narration rules in the prompt path
 *                               (the system hint always carries them to stay stable)
 * @param {string[]} [o.extra]  additional guidance (e.g. memory location) placed the same way
 * @returns {{system:string,prompt:string[]}}
 */
function workflowHints({engine,schema=false,progress=true,extra=[]}={}){
  if(schema)return {system:'',prompt:[]};
  const notes=extra.filter(Boolean);
  if(usesSystemHint(engine))return {system:[BACKGROUND_RULE,CHECKLIST_RULE,NARRATE_RULE,...notes].join(' '),prompt:[]};
  return {system:'',prompt:[BACKGROUND_RULE,...(progress?[CHECKLIST_RULE,NARRATE_RULE]:[]),...notes]};
}

module.exports={workflowHints,usesSystemHint,BACKGROUND_RULE,CHECKLIST_RULE,NARRATE_RULE};
