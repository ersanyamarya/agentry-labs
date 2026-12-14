#!/usr/bin/env node
// Computes a 9-section LinkedIn profile scorecard and identifies priority fixes.
// Usage: node scorecard.mjs <profile-json-file> [--goal clients|job-seeking|authority]
import fs from 'node:fs';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { goal: { type: 'string', default: 'clients' } },
});

if (positionals.length !== 1) {
  console.error('Usage: node scorecard.mjs <profile.json> [--goal clients|job-seeking|authority]');
  process.exit(1);
}

const goal = values.goal;
const profile = JSON.parse(fs.readFileSync(positionals[0], 'utf8'));

// 9-section criteria (2026 best practices)
const sections = [
  { id: 'photo', name: 'Photo', pass: (p) => p.photo?.dimensions?.width >= 400 && p.photo?.dimensions?.height >= 400 && p.photo?.faceFill >= 60 },
  { id: 'banner', name: 'Banner', pass: (p) => p.banner?.dimensions?.width >= 1584 && p.banner?.dimensions?.height >= 396 },
  { id: 'headline', name: 'Headline', pass: (p) => p.headline?.length <= 220 && p.headline?.includes('|') },
  { id: 'about', name: 'About', pass: (p) => (p.about?.length || 0) >= 200 && (p.about?.length || 0) <= 4500 },
  { id: 'featured', name: 'Featured', pass: (p) => (p.featured?.length || 0) >= 3 },
  { id: 'experience', name: 'Experience', pass: (p) => (p.experience?.every?.(e => e.bullets?.some?.(b => b.hasMetric)) || false) },
  { id: 'skills', name: 'Skills', pass: (p) => (p.skills?.length || 0) >= 50 },
  { id: 'customUrl', name: 'Custom URL', pass: (p) => p.customUrl && !p.customUrl?.match(/-\d+$/) },
  { id: 'recommendations', name: 'Recommendations', pass: (p) => (p.recommendations?.length || 0) >= 3 },
];

const scorecard = sections.map((s) => ({
  section: s.id,
  name: s.name,
  status: s.pass(profile) ? 'PASS' : 'NEEDS_WORK',
}));

const priorityOrder = ['banner', 'photo', 'headline', 'about', 'featured', 'experience', 'skills', 'customUrl', 'recommendations'];

const priorityFixes = scorecard
  .filter((s) => s.status === 'NEEDS_WORK')
  .sort((a, b) => priorityOrder.indexOf(a.section) - priorityOrder.indexOf(b.section));

console.log(JSON.stringify({ goal, scorecard, priorityFixes }, null, 2));