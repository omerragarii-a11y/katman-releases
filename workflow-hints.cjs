// Single source for Katman's per-turn workflow rules (team/solo agents and Normal CLI chat).
// Each rule is sent exactly once per turn:
// - Claude gets them through --append-system-prompt. A stable system prompt stays cache-friendly
//   and does not pile up in the conversation history.
// - Other engines have no system-hint channel, so the same rules go into the prompt text.
const BACKGROUND_RULE='You are running in non-interactive headless mode: NEVER end your turn while a build, test, or command is still running in the background (the session cannot wake up on its own after you finish your turn). Always wait synchronously or poll until commands finish, and report the actual final result in the same turn.';
const CHECKLIST_RULE='For substantial multi-step coding, debugging, or analysis tasks (3+ distinct phases), create a concise 3-6 step Turkish checklist using your native todo tool (TodoWrite, TaskCreate/TaskUpdate, update_steps, todo_list, todowrite) and batch updates alongside real tool calls so you do not waste extra turns just toggling status. Skip checklists for short questions or quick 1-2 step edits. Batch independent read/search calls in parallel, avoid redundant re-reads, and keep tool outputs bounded (targeted line ranges or head/tail on long logs) so context does not bloat.';
const NARRATE_RULE='During long multi-step work, add 1 short Turkish sentence when transitioning between major phases so the user sees progress without interrupting tool batching.';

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
function workflowHints({engine,schema=false,progress=true,resumed=false,extra=[]}={}){
  if(schema)return {system:'',prompt:[]};
  const notes=extra.filter(Boolean);
  if(usesSystemHint(engine))return {system:[BACKGROUND_RULE,CHECKLIST_RULE,NARRATE_RULE,...notes].join(' '),prompt:[]};
  // Prompt-kanal motorlarında (Codex, Antigravity/Gemini, OpenCode) devam eden, sıkıştırılmamış aynı oturumda
  // aynı iş akışı kurallarını her turda geçmişe tekrar yazma; yeni oturum, sıkıştırma veya sağlayıcı değişiminde yeniden ilet.
  if(resumed)return {system:'',prompt:[]};
  return {system:'',prompt:[BACKGROUND_RULE,...(progress?[CHECKLIST_RULE,NARRATE_RULE]:[]),...notes]};
}

module.exports={workflowHints,usesSystemHint,BACKGROUND_RULE,CHECKLIST_RULE,NARRATE_RULE};
