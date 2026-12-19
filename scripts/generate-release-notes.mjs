import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
const tag = (args.find((a) => !a.startsWith('--')) || '').trim() || 'Unreleased';
const writeGithubOutput = args.includes('--github-output');
const repo = process.env.GITHUB_REPOSITORY || 'PGD618/Golden-Nanmu-Wood-Music';

function runGit(gitArgs) {
  try {
    return execFileSync('git', gitArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractFromChangelog(targetTag) {
  if (!existsSync('CHANGELOG.md')) return null;
  const content = readFileSync('CHANGELOG.md', 'utf8').replace(/\r\n/g, '\n');
  const bare = targetTag.replace(/^v/i, '');
  const candidates = [targetTag, `v${bare}`, bare];

  for (const name of candidates) {
    const pattern = new RegExp(
      `^##\\s+\\[?${escapeRegExp(name)}\\]?[^\\n]*\\n([\\s\\S]*?)(?=^---|^##\\s+|(?![\\s\\S]))`,
      'm',
    );
    const match = pattern.exec(content);
    if (match && match[1].trim()) {
      return match[1].trim();
    }
  }
  return null;
}

function findPreviousTag(targetTag) {
  const tagsRaw = runGit(['tag', '--list', 'v*', '--sort=-v:refname']);
  if (!tagsRaw) return null;
  const tags = tagsRaw.split('\n').map((t) => t.trim()).filter(Boolean);
  const idx = tags.indexOf(targetTag);
  if (idx >= 0) {
    return tags[idx + 1] || null;
  }
  return tags[0] || null;
}

function generateFromGitLog(prevTag) {
  const range = prevTag ? `${prevTag}..HEAD` : 'HEAD';
  const raw = runGit(['log', range, '--no-merges', '--pretty=format:%s\x1f%h']);
  if (!raw) {
    return '### 🔧 更新内容\n- 例行版本构建与打包更新。';
  }

  const buckets = {
    feat: [],
    fix: [],
    perf: [],
    refactor: [],
    other: [],
  };

  for (const line of raw.split('\n')) {
    const [subject, hash] = line.split('\x1f');
    if (!subject) continue;
    const m = /^([a-z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/i.exec(subject.trim());
    if (m) {
      const type = m[1].toLowerCase();
      const scope = m[2] ? `**${m[2]}**：` : '';
      const desc = `${scope}${m[3]} (\`${hash}\`)`;
      if (type === 'feat') buckets.feat.push(desc);
      else if (type === 'fix') buckets.fix.push(desc);
      else if (type === 'perf') buckets.perf.push(desc);
      else if (type === 'refactor' || type === 'style') buckets.refactor.push(desc);
      else buckets.other.push(desc);
    } else {
      buckets.other.push(`${subject.trim()} (\`${hash}\`)`);
    }
  }

  const sections = [];
  const pushSection = (title, items) => {
    if (items.length > 0) {
      sections.push(`### ${title}\n${items.map((item) => `- ${item}`).join('\n')}`);
    }
  };

  pushSection('✨ 新增功能', buckets.feat);
  pushSection('🐛 问题修复', buckets.fix);
  pushSection('⚡ 性能优化', buckets.perf);
  pushSection('♻️ 重构与视觉优化', buckets.refactor);
  pushSection('🔧 工程与维护', buckets.other);

  return sections.join('\n\n') || '### 🔧 更新内容\n- 例行版本构建与打包更新。';
}

const prevTag = findPreviousTag(tag);
const curated = extractFromChangelog(tag);
const notesContent = curated || generateFromGitLog(prevTag);

const installGuide = `---

### 📦 安装包说明
- **Windows (x64)**：\`*-setup.exe\`（NSIS 简体中文安装程序）或 \`*_zh-CN.msi\`
- **Linux (x64)**：\`*.deb\`（Ubuntu / Debian，执行 \`sudo apt install ./golden-nanmu-wood-music_*.deb\`）、\`*.rpm\` 或 \`*.AppImage\`
- **macOS**：Apple Silicon（M 系列）选择 \`*_aarch64.dmg\`，Intel 芯片选择 \`*_x64.dmg\``;

const compareLine =
  prevTag && tag !== 'Unreleased'
    ? `\n\n**完整变更对比**：https://github.com/${repo}/compare/${prevTag}...${tag}`
    : '';

const body = `## 金丝楠音乐 ${tag}\n\n${notesContent}\n\n${installGuide}${compareLine}\n`;

if (writeGithubOutput && process.env.GITHUB_OUTPUT) {
  const delimiter = `RELEASE_NOTES_${randomBytes(8).toString('hex')}`;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `body<<${delimiter}\n${body}\n${delimiter}\n`,
    'utf8',
  );
} else {
  process.stdout.write(body);
}
