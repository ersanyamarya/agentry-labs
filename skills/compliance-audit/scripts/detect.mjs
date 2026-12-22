#!/usr/bin/env node
// Suggest which checklist applicability tags fit a project, with file evidence. Hints only: the model confirms.
// Usage: node detect.mjs [project-dir] [--limit N]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { limit: { type: 'string', default: '3' } },
});
const root = path.resolve(positionals[0] ?? '.');
const limit = Number(values.limit);

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', 'coverage', 'vendor', 'Pods', '.dart_tool', '.venv', '__pycache__', '.trail', '.claude', '.agents', '.opencode']);
// Code and config only. Prose (md) would match vendor names that are merely mentioned.
const TEXT = /\.(jsx?|tsx?|mjs|cjs|vue|svelte|astro|html?|json|ya?ml|toml|dart|py|rb|php|go|java|kt|swift|gradle|xml|plist)$/i;
const SELF = new URL(import.meta.url).pathname;
const MAX_FILES = 4000;
const MAX_BYTES = 200_000;

// tag -> regex over file text. Specific vendor or SDK names only, so a hit is real evidence.
const SIGNALS = {
  'Analytics, ads or pixels': /gtag\(|googletagmanager|fbq\(|connect\.facebook\.net|@vercel\/analytics|posthog|mixpanel|segment\.com|analytics\.js|hotjar|clarity\.ms|amplitude|firebase_analytics|firebase\/analytics|plausible\.io|tiktok.*pixel/i,
  Payments: /stripe|paypal|razorpay|lemonsqueezy|paddle|braintree|adyen|square(up)?\.com|checkout\.session|in_app_purchase|revenuecat/i,
  'Subscriptions or trials': /subscription|trial_period|trial_end|billing_portal|price_id|revenuecat|auto_?renew/i,
  'User accounts': /next-auth|auth0|clerk|supabase.*auth|firebase.*auth|passport|devise|django\.contrib\.auth|lucia|better-auth|sign_?up|signUp|createUser|register_user/i,
  'AI features': /openai|@anthropic-ai|anthropic|@google\/generative-ai|google_generative_ai|langchain|replicate|ollama|cohere|groq|vercel\/ai|"ai":/i,
  'User uploads or posts': /\bmulter\b|formidable|uploadthing|putObject|upload_file|type=["']file["']|image_picker|file_picker/i,
  'Health, money or location data': /navigator\.geolocation|CLLocationManager|geolocator|google_maps|healthkit|health_connect|\bplaid\b|bank_account/i,
  'Downloadable app or extension': /"manifest_version"|\belectron\b|\btauri\b|chrome\.runtime|browser\.runtime/i,
  'Marketing email or SMS': /sendgrid|mailchimp|mailgun|postmark|resend|twilio|klaviyo|brevo|ses\.sendEmail|nodemailer/i,
};

// Structural hints that need no text match.
const FILE_HINTS = [
  ['App Store / Play Store', ['ios/Runner', 'android/app', 'Info.plist', 'AndroidManifest.xml', 'pubspec.yaml', 'capacitor.config.ts', 'capacitor.config.json', 'app.json', 'eas.json', 'Package.swift']],
  ['Downloadable app or extension', ['electron-builder.yml', 'tauri.conf.json']],
];

const evidence = {};
const add = (tag, where) => {
  const list = (evidence[tag] ??= []);
  if (list.length < limit && !list.includes(where)) list.push(where);
};

let scanned = 0;
function walk(dir) {
  if (scanned >= MAX_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    const rel = path.relative(root, full);
    for (const [tag, names] of FILE_HINTS) if (names.some((n) => rel === n || rel.endsWith(`/${n}`) || rel.startsWith(`${n}/`))) add(tag, rel);
    if (e.isDirectory()) walk(full);
    else if (full !== SELF && TEXT.test(e.name) && scanned++ < MAX_FILES) {
      let text;
      try {
        if (fs.statSync(full).size > MAX_BYTES) continue;
        text = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      for (const [tag, re] of Object.entries(SIGNALS)) {
        const m = re.exec(text);
        if (m) add(tag, `${rel}: ${m[0].slice(0, 40)}`);
      }
    }
  }
}
walk(root);

console.log(
  JSON.stringify(
    {
      root,
      filesScanned: scanned,
      truncated: scanned >= MAX_FILES,
      suggestedTags: Object.entries(evidence).map(([tag, ev]) => ({ tag, evidence: ev })),
      // Code cannot show these; the model must ask the person.
      mustAsk: ['Kids or teens might use it', 'Where the users are (EU or UK, US, India, other)', 'Marketing email or SMS sent to people (if not listed above)', 'Health, money or location data (if not listed above)'],
    },
    null,
    2,
  ),
);
