#!/usr/bin/env node
// Dig: Research any topic across Reddit, X/Twitter, YouTube, and the web
// Uses the browse MCP tool for research (no API keys required)
// Usage: node collect.mjs "<topic>" [--sources reddit,x,youtube,web]
//        node collect.mjs cleanup --all  (removes all stored research)

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const args = process.argv.slice(2);

// Parse --sources flag (handles --sources=reddit,x or --sources reddit,x)
let topic = '';
const sourcesDefault = ['reddit', 'x', 'youtube', 'web'];
let sources = sourcesDefault;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--sources') {
    sources = args[++i].split(',').map(s => s.trim()).filter(s => s);
  } else if (!topic) {
    topic = args[i];
  }
}

// Cleanup command
if (topic === 'cleanup') {
  const allFlag = args.includes('--all');
  if (!allFlag) {
    console.error('Usage: node collect.mjs cleanup --all');
    process.exit(1);
  }

  const researchBase = process.env.DIG_RESEARCH_DIR || (os.homedir || '') + '/dig-research/';

  if (!fs.existsSync(researchBase)) {
    console.log('No research directory found at:', researchBase);
    process.exit(0);
  }

  const entries = fs.readdirSync(researchBase).filter((f) => {
    const stat = fs.lstatSync(path.join(researchBase, f));
    return stat.isDirectory();
  });

  if (entries.length === 0) {
    console.log('No research projects found in:', researchBase);
    process.exit(0);
  }

  console.log(`Found ${entries.length} research project(s):`);
  entries.forEach((entry) => console.log(`  - ${entry}`));

  // Non-interactive for scripts - just delete if --yes is passed
  if (args.includes('--yes')) {
    entries.forEach((entry) => {
      const entryPath = path.join(researchBase, entry);
      fs.rmSync(entryPath, { recursive: true, force: true });
      console.log(`Deleted: ${entry}`);
    });
    console.log('All research projects deleted.');
  } else {
    console.log('Use --yes to confirm deletion without prompt.');
  }

  process.exit(0);
}

if (!topic) {
  console.error('Usage: node collect.mjs "<topic>" [--sources reddit,x,youtube,web]');
  process.exit(1);
}

// Config
const memoryDir = process.env.DIG_RESEARCH_DIR || (os.homedir || '') + '/dig-research/';
const saveDir = path.resolve(memoryDir);
const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Project subdirectory for this research run
const projectDir = path.join(saveDir, slug);
fs.mkdirSync(projectDir, { recursive: true });

// Ensure source subdirectories exist inside project dir
['reddit', 'x', 'youtube', 'web'].forEach(src => {
  fs.mkdirSync(path.join(projectDir, src), { recursive: true });
});

// Source configuration: search URLs and descriptions
const sourceConfig = {
  reddit: {
    searchUrl: (q) => `https://www.reddit.com/search.json?q=${encodeURIComponent(q)}&restrict_sr=on&sort=new&t=month`,
    description: 'Reddit posts and comments from the last 30 days'
  },
  x: {
    searchUrl: (q) => `https://x.com/search?q=${encodeURIComponent(q)}&f=live&src=typd`,
    description: 'X/Twitter posts from the last 30 days'
  },
  youtube: {
    searchUrl: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
    description: 'YouTube videos and descriptions from the last 30 days'
  },
  web: {
    searchUrl: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
    description: 'Web pages and articles from the last 30 days'
  }
};

// Main
async function main() {
  console.log(`🕳️  dig: researching "${topic}" across ${sources.join(', ')}\n`);

  const results = [];

  for (const source of sources) {
    const config = sourceConfig[source];
    if (!config) {
      console.error(`   ❌ Unknown source: ${source}`);
      results.push({ source, topic, status: 'error', error: 'unknown source' });
      continue;
    }

    console.log(`   🔍 ${source.toUpperCase()}: ${config.description}`);

    // Save source config reference inside project folder
    const filename = `${slug}-raw-${source}.md`;
    const filepath = path.join(projectDir, source, filename);
    const configText = `# ${source.toUpperCase()} Research for "${topic}"\n\n` +
      `## Source: ${config.description}\n\n` +
      `Research URL: ${config.searchUrl(topic)}\n\n` +
      `_This was researched via the browse MCP tool. Results will be synthesized by the model._\n`;
    fs.writeFileSync(filepath, configText);
    console.log(`   Saved: ${filename}`);

    results.push({
      source,
      topic,
      status: 'config-saved',
      searchUrl: config.searchUrl(topic)
    });
  }

  // Write summary inside project folder
  const summaryPath = path.join(projectDir, `${slug}-summary.md`);
  const summaryContent = [
    `# Dig Research Brief: "${topic}"`,
    `\n**Research topic:** ${topic}`,
    `\n**Sources researched:** ${sources.map(s => sourceConfig[s] ? sourceConfig[s].description : s).join(', ')}`,
    `\n**Saved to:** ${projectDir}`,
    `\nRun "/dig search library ${topic}" to search previous research library.`,
    ``,
    '## Source configurations:',
    ...sources.map(s => {
      const config = sourceConfig[s];
      return `- **${s.toUpperCase()}**: ${config.description}`;
    }),
    '',
    '## Raw files:',
    ...sources.map(s => `- ${s.toUpperCase()}/${slug}-raw-${s}.md`),
    `\n_Research completed at ${new Date().toISOString()}_`,
    ``,
    '## Next steps:',
    '1. The model will now use the browse MCP tool to navigate each source and extract top posts.',
    '2. Run "/dig <topic> --review" to review and refine the synthesized brief.',
    '3. Use "/dig search library <query>" to find previous research.',
    '4. Run "/dig cleanup --all --yes" to remove all old research projects.',
    ''
  ].join('\n');

  fs.writeFileSync(summaryPath, summaryContent);
  console.log(`\n✅ Summary saved to: ${summaryPath}`);
  console.log(`📁 All source configs saved in project folder: ${projectDir}/`);
  console.log(`🔬 Use "/dig <topic> --review" for model-led synthesis.`);
}

main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
