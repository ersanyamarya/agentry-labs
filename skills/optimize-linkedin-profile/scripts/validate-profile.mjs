#!/usr/bin/env node
// Validates an optimized LinkedIn profile output.
// Usage: node validate-profile.mjs <profile-json-file>
import fs from 'node:fs';
import { parseArgs } from 'node:util';

const { positionals } = parseArgs({
  allowPositionals: true,
  options: {},
});

if (positionals.length !== 1) {
  console.error('Usage: node validate-profile.mjs <profile.json>');
  process.exit(1);
}

const profile = JSON.parse(fs.readFileSync(positionals[0], 'utf8'));
const issues = [];

// Check headline length
if (profile.headline && profile.headline.length > 220) {
  issues.push({ type: 'FAIL', section: 'headline', message: `Headline is ${profile.headline.length} chars (max 220)` });
}

// Check headline formula
if (profile.headline && !profile.headline.includes('|')) {
  issues.push({ type: 'WARN', section: 'headline', message: 'Headline missing pipe separator' });
}

// Check About hook length (mobile preview)
if (profile.aboutHook && profile.aboutHook.length > 275) {
  issues.push({ type: 'FAIL', section: 'about', message: `About hook is ${profile.aboutHook.length} chars (max 275)` });
}

// Check experience bullets have action + metric
if (profile.experience) {
  profile.experience.forEach((exp, i) => {
    if (exp.bullets) {
      exp.bullets.forEach((bullet, j) => {
        if (!bullet.hasMetric) {
          issues.push({ type: 'WARN', section: 'experience', message: `Experience ${i}, bullet ${j} lacks metric` });
        }
      });
    }
  });
}

// Check Featured count
if (profile.featured && profile.featured.length < 3) {
  issues.push({ type: 'WARN', section: 'featured', message: `Only ${profile.featured.length} Featured items (recommend 3)` });
}

// Check skills count
if (profile.skills && profile.skills.length < 50) {
  issues.push({ type: 'WARN', section: 'skills', message: `Only ${profile.skills.length} skills (recommend 50)` });
}

console.log(JSON.stringify({ valid: issues.length === 0, issues }, null, 2));

process.exit(issues.some(i => i.type === 'FAIL') ? 1 : 0);