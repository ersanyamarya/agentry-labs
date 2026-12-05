# Phased Plan: Copilot Agent Sharing and Documentation

**Generated:** 2026-12-05
**Branch:** Work directly on main
**Tier roster:** haiku-5.5 (small), sonnet-5.5 (mid), opus-5.5 (large)

## Summary

This plan implements Copilot agent sharing (currently missing) and fills documentation gaps for users working with multiple agents. Phase 1 writes documentation about the Copilot agent sharing limitation. Phase 2 implements the Copilot agent sharing feature. Phase 3 validates everything works.

---

## Phase 1: Write Copilot Agent Sharing Documentation

| Task | Model | Status |
|------|-------|--------|
| Add Copilot agent sharing limitation to README.md | haiku-5.5 | TODO |
| Create docs/copilot-agent-sharing.md explaining the gap and workaround | haiku-5.5 | TODO |
| Update bundles.tsv comment to mention video bundle purpose | haiku-5.5 | DONE |
| Update CLAUDE.md with agent sharing notes | haiku-5.5 | TODO |

**Reasoning for large-tier tasks:** N/A - all tasks use haiku-5.5 which is sufficient for documentation.

### Test commands
```bash
# Verify documentation builds and reads correctly
node -e "const fs = require('fs'); const readme = fs.readFileSync('README.md', 'utf8'); console.log('README exists:', readme.length > 0);"
```

---

## Phase 2: Implement Copilot Agent Sharing

| Task | Model | Status |
|------|-------|--------|
| Research Copilot agent file format | haiku-5.5 | TODO |
| Create cli/packages/core/src/copilot-agents.ts | sonnet-5.5 | TODO |
| Update cli/packages/core/src/copilot-share.ts to add agent support | sonnet-5.5 | TODO |
| Implement shareAgent() in copilot-share engine | sonnet-5.5 | TODO |
| Add copilot-agent-states to data.ts | haiku-5.5 | TODO |
| Add Agent column to TUI sidebar and flow | sonnet-5.5 | TODO |
| Add Agent column to web UI contract and components | sonnet-5.5 | TODO |
| Add keys for agent sharing in TUI and web UI | haiku-5.5 | TODO |

**Reasoning for large-tier tasks:** The implementation requires careful analysis of Copilot's agent storage format, which opus-5.5 could better handle if it requires web research. However, based on available docs, sonnet-5.5 should suffice.

### Test commands
```bash
cd cli && npm run typecheck && npm test
node scripts/check-bundles.mjs
```

---

## Phase 3: Validation and Release

| Task | Model | Status |
|------|-------|--------|
| Run full test suite | haiku-5.5 | TODO |
| Validate bundle counts in README cover | haiku-5.5 | TODO |
| Update version for release | haiku-5.5 | TODO |
| Commit and prepare for 0.10.0 | haiku-5.5 | TODO |

**Reason:** Verification steps, no code changes.

---

## Current State Notes

- **Bundles.tsv correctly updated** with video bundle and youtube-upload-kit (from earlier session)
- **check-bundles.mjs validated** - all 27 components, 6 bundles pass
- **Copilot agent sharing is MISSING** - only OpenCode agents are shared via reconcile
- **The `agentry opencode share/unshare` commands were removed in 0.9.0**
- **Agent reconciliation works through `agents-reconcile.ts`** for OpenCode only

---

## Open Questions

1. **Copilot agent format:** Does Copilot use `~/.copilot/agents/*.md` with frontmatter? Need to verify the exact format.

2. **Model translation:** Claude model IDs (e.g., `claude-opus-5-5`) need translation for Copilot, similar to OpenCode's `anthropic/` prefix.

3. **Tools translation:** Copilot may not have the same tool permissions system as OpenCode - need to check.

---

## Prerequisites

Before starting Phase 2:
- [ ] Confirm Copilot agent file location and format
- [ ] Check if Copilot supports the same tool/permission model as OpenCode
- [ ] Verify model ID translation requirements

---

## Risk Assessment

**Risk:** Copilot may not support agent files in the same way as Claude Code, or may have different limitations.

**Mitigation:** Phase 1 documentation will clarify the current limitations upfront, so users know what to expect even if full implementation is blocked.

---

## Files Changed by Phase

### Phase 1
- `README.md` (add agent sharing limitation note)
- `docs/copilot-agent-sharing.md` (new file explaining gap)
- `docs/agent-sharing-plan.md` (this file)

### Phase 2  
- `cli/packages/core/src/copilot-agents.ts` (new file)
- `cli/packages/core/src/copilot-share.ts` (add agent support)
- `cli/packages/core/src/data.ts` (add copilotAgentStates)
- `packages/tui/src/sidebar.tsx` (add agent column)
- `packages/tui/src/rows.ts` (add agent keys)
- `packages/web/src/contract/opencode.ts` → rename/add copilot agents
- `packages/web/src/components/sidebar.tsx` (add agent column)
- `packages/web/src/components/agents-screen.tsx` (new or update)
- `cli/packages/core/src/messages/en.ts` (add agent messages)
- `cli/packages/core/src/messages.ts` (add agent keys)

### Phase 3
- All test and validation files (no net change)

---

## Cost Estimate

**Phase 1 (Documentation):** ~15 minutes reading/analysis, ~30 minutes writing, ~5 minutes testing = ~50 minutes

**Phase 2 (Implementation):** ~1 hour research, ~2 hours coding, ~30 minutes testing = ~3.5 hours

**Phase 3 (Validation):** ~10 minutes = ~10 minutes

**Total estimated effort:** ~4 hours