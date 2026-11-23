# Graph Report - kaynak  (2026-11-21)

## Corpus Check
- 40 files · ~37,373 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 551 nodes · 1655 edges · 14 communities
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 10 edges (avg confidence: 0.8)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `5862d869`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- [[_COMMUNITY_Community 0|Community 0]]
- [[_COMMUNITY_Community 1|Community 1]]
- [[_COMMUNITY_Community 2|Community 2]]
- [[_COMMUNITY_Community 3|Community 3]]
- [[_COMMUNITY_Community 4|Community 4]]
- [[_COMMUNITY_Community 5|Community 5]]
- [[_COMMUNITY_Community 6|Community 6]]
- [[_COMMUNITY_Community 7|Community 7]]
- [[_COMMUNITY_Community 8|Community 8]]
- [[_COMMUNITY_Community 9|Community 9]]
- [[_COMMUNITY_Community 10|Community 10]]
- [[_COMMUNITY_Community 11|Community 11]]
- [[_COMMUNITY_Community 12|Community 12]]

## God Nodes (most connected - your core abstractions)
1. `esc()` - 110 edges
2. `icon()` - 81 edges
3. `dispatch()` - 53 edges
4. `$()` - 41 edges
5. `modal()` - 38 edges
6. `chat()` - 35 edges
7. `forms()` - 28 edges
8. `chatView()` - 25 edges
9. `stamp()` - 24 edges
10. `office()` - 20 edges

## Surprising Connections (you probably didn't know these)
- `taskRevisions()` --calls--> `open()`  [INFERRED]
  revisions.js → gardener.js
- `showGraph()` --calls--> `render()`  [INFERRED]
  tools.js → app.js
- `agentDetails()` --calls--> `avatar()`  [INFERRED]
  app.js → appearance.js
- `viewToggle()` --calls--> `b`  [INFERRED]
  composer.js → app.js
- `chatView()` --calls--> `avatar()`  [INFERRED]
  chat-view.js → appearance.js

## Communities (14 total, 0 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.05
Nodes (102): agentActions(), agentDetails(), agents(), api(), apply(), bar, bindCommonChatSpace(), bindDirectory() (+94 more)

### Community 1 - "Community 1"
Cohesion: 0.05
Nodes (66): appearanceColorNames, appearanceColors, appearanceEditor(), appearanceOf(), applyRigPose(), avatar(), avatarParts(), buildCharacterRig() (+58 more)

### Community 2 - "Community 2"
Cohesion: 0.07
Nodes (65): b, chatView(), extractSummary(), formatRichProse(), formatRichReport(), inlineFmt(), liveDiff(), renderMessageTrace() (+57 more)

### Community 3 - "Community 3"
Cohesion: 0.08
Nodes (56): chatSettings(), contextFor(), setActivityView(), reportFiles(), agentForm(), agentUsageMetrics(), api(), area() (+48 more)

### Community 4 - "Community 4"
Cohesion: 0.08
Nodes (38): confirmPublish(), renderEditorArea(), updateSelectedDirUi(), cursorLineCol(), detectLanguage(), fileBadgeHtml(), highlightCode(), highlightCss() (+30 more)

### Community 5 - "Community 5"
Cohesion: 0.09
Nodes (34): motors(), applyMemberFilter(), filterBar(), memberVisible(), normalizeMember(), bindGraph(), controls(), graph() (+26 more)

### Community 6 - "Community 6"
Cohesion: 0.11
Nodes (34): openNewFileModal(), openNewFolderModal(), api(), btn(), choice, done(), engineFields(), gardenerWindow() (+26 more)

### Community 7 - "Community 7"
Cohesion: 0.11
Nodes (23): BADGE_LABELS, FILTER_LABELS, newPicker(), rowActions(), rowAttrs(), rowHtml(), sessionDirectory(), STATUS_LABELS (+15 more)

### Community 8 - "Community 8"
Cohesion: 0.14
Nodes (20): browserStatus(), BY_KIND, cliStatus(), COMMANDS, editStatus(), ERRORS, EVENT_STATUS, GROUP_ANIM (+12 more)

### Community 9 - "Community 9"
Cohesion: 0.14
Nodes (11): collectPanes(), findPane(), findPaneBySession(), removeNode(), replacePane(), splitNode(), AGENT_META, AI_LAUNCH_KEYS (+3 more)

### Community 10 - "Community 10"
Cohesion: 0.15
Nodes (13): ANNOTATE_COLORS, ANNOTATE_WIDTHS, api(), contexts, hydrateMessageImages(), messageContext(), openImageAnnotator(), pasteIntoContext() (+5 more)

### Community 11 - "Community 11"
Cohesion: 0.24
Nodes (8): bindCommands(), commandPopHtml(), COMMANDS, filterCommands(), fold(), helpText(), lower(), parseCommand()

### Community 12 - "Community 12"
Cohesion: 0.36
Nodes (7): tagged(), bindMentions(), filterMembers(), insertMention(), lower(), mentionQuery(), mentionTarget()

## Knowledge Gaps
- **119 isolated node(s):** `memberFilters`, `soloMembers`, `soloConsultMap`, `menus`, `names` (+114 more)
  These have ≤1 connection - possible missing edges or undocumented components.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `esc()` connect `Community 4` to `Community 0`, `Community 1`, `Community 2`, `Community 3`, `Community 5`, `Community 6`, `Community 7`, `Community 8`, `Community 9`, `Community 10`, `Community 11`, `Community 12`?**
  _High betweenness centrality (0.154) - this node is a cross-community bridge._
- **Why does `icon()` connect `Community 6` to `Community 0`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 7`, `Community 9`, `Community 10`, `Community 11`?**
  _High betweenness centrality (0.068) - this node is a cross-community bridge._
- **Why does `createScene()` connect `Community 1` to `Community 0`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **What connects `memberFilters`, `soloMembers`, `soloConsultMap` to the rest of the system?**
  _119 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.05 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.05 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.07 - nodes in this community are weakly interconnected._