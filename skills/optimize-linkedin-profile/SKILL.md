---
name: optimize-linkedin-profile
author: Sanyam Arya
description: "Audit and rewrite a LinkedIn profile using a 9-component scorecard and proven optimization patterns. Analyze photo, banner, headline, About section, Featured section, Experience, Skills, custom URL, and recommendations. Use when the user asks to 'audit my LinkedIn profile', 'optimize my headline', 'rewrite my About section', 'LinkedIn profile review', or wants professional profile optimization."
argument-hint: "[profile sections, goal (clients/job-seeking/authority), optional: draft content to grade]"
---

# Optimize LinkedIn Profile

Audit the nine components of a LinkedIn profile against 2026 best practices, then rewrite each section that needs it. Optimized profiles get ~3.9x more views and convert visitors 3-5x better.

## 1. Check input and goal

- Parse the user's profile sections and goal. If only a URL arrives, ask for pasted text—profiles cannot be fetched.
- Flag missing sections (photo screenshot, banner description, etc.).
- Validate the goal: **clients**, **job-seeking**, or **authority**.

## 2. Run the scorecard check

Write the pasted profile to a temp JSON file from `mktemp` with these keys: `headline`, `about`, `photo` (`dimensions`, `faceFill`), `banner` (`dimensions`), `featured[]`, `experience[]` (`bullets[]` with `text`, `hasMetric`), `skills[]`, `customUrl`, `recommendations[]`. Leave out keys for sections the user did not show.

Execute `node ${CLAUDE_SKILL_DIR}/scripts/scorecard.mjs <file> --goal <goal>` to get PASS or NEEDS_WORK for each of 9 sections. Score visual sections the user only described by judgment, not by the script.

## 3. Read the reference playbooks

- `references/scorecard.md` — criteria for all 9 sections
- `references/headline-formulas.md` — 220-char format with examples
- `references/about-templates.md` — 7-step structure and character budgets
- `references/featured-playbook.md` — goal-matched content types
- `references/experience-rules.md` — bullet formulas and skills strategy
- `references/visual-specs.md` — banner/photo dimensions and photo tips

Read the relevant reference(s) when reviewing each section in step 4.

## 4. Rewrite each failing section

Using the references, rewrite:

1. **Headline** using `[What You Do] | [Who You Help] [Achieve What Result]` (fit 220 chars)
2. **About** with 7-step structure; verify first 265-275 chars hook
3. **Featured** curated to goal:
   - **Clients**: lead magnet + case study + calendar link
   - **Job seeking**: portfolio + best work + top post
   - **Authority**: best content + media feature + newsletter signup
4. **Experience bullets** as `action verb + metric`
5. **Custom URL** suggestion (`linkedin.com/in/firstnamelastname`)
6. **Recommendations** request template

## 5. Run humanize-and-unslop on every rewrite

This skill requires `humanize-and-unslop` and uses no other text-quality pass.

- Resolve its folder as `${CLAUDE_SKILL_DIR}/../humanize-and-unslop`. When `scripts/scan.mjs` is missing there, stop and tell the user to install it. Do not skip the pass and do not substitute other style rules.
- Write all rewritten text (headline, About, bullets, Featured titles, recommendation request) to one temp file from `mktemp`.
- Execute `node ${CLAUDE_SKILL_DIR}/../humanize-and-unslop/scripts/scan.mjs <file>`.
- Apply the `humanize-and-unslop` edit workflow to the text. Repeat until the scan reports zero `fix` findings.

## 6. Validate the output

Write the final profile to a temp JSON file and execute `node ${CLAUDE_SKILL_DIR}/scripts/validate-profile.mjs <file>`. It checks:
- Character limits (headline ≤220, About hook ≤275)
- A pipe separator in the headline
- A metric in every Experience bullet
- At least 3 Featured items and 50 skills

## 7. Deliver structured audit

- **Scorecard** (9 sections, pass/fail/needs-work)
- **Priority fixes** (ranked by impact)
- **Before → After rewrites** for each failing section
- **Expected uplift** (3.9x views, 71% more interviews, 2.1x view duration)

## Output format

See `assets/scorecard-template.md` for the output structure template.