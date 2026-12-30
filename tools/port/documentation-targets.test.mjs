import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { test } from 'node:test';

const packageRoot = resolve(process.env.NARRATIVE_DOCS_ROOT ?? join(import.meta.dirname, '../..'));
const packageFile = join(packageRoot, 'package.json');
const manifest = existsSync(packageFile) && JSON.parse(readFileSync(packageFile, 'utf8'));

function* markdownFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory() && !['node_modules', '.git'].includes(entry.name)) yield* markdownFiles(file);
    if (entry.isFile() && extname(file).toLowerCase() === '.md') yield file;
  }
}

function prose(markdown) {
  return markdown.replace(/^[ \t]*(`{3,}|~{3,}).*\r?\n[\s\S]*?^[ \t]*\1[ \t]*$/gm, '');
}

function headingIds(markdown) {
  const ids = new Set();
  for (const [, heading] of prose(markdown).matchAll(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const slug = heading.toLowerCase().replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '').replaceAll(' ', '-');
    let id = slug;
    for (let count = 1; ids.has(id); count++) id = `${slug}-${count}`;
    ids.add(id);
  }
  for (const [, id] of markdown.matchAll(/\b(?:id|name)=["']([^"']+)["']/gi)) ids.add(id);
  return ids;
}

function localLinks(markdown) {
  const target = String.raw`(<[^>]+>|(?:[^\s()]|\([^()]*\))+)`;
  return [
    ...[...markdown.matchAll(new RegExp(String.raw`\]\(\s*${target}(?:\s+["'][^)]*["'])?\s*\)`, 'g'))].map(match => match[1]),
    ...[...markdown.matchAll(new RegExp(String.raw`^ {0,3}\[[^\]\n]+\]:\s*${target}`, 'gm'))].map(match => match[1]),
    ...[...markdown.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]),
  ].map(link => link.replace(/^<|>$/g, '')).filter(link => !/^(?:[\w+.-]+:|\/\/)/.test(link));
}

test('published Markdown links and commands resolve in the package', {
  skip: !process.env.NARRATIVE_DOCS_ROOT && manifest?.name !== '@archally/narrative-schema' && 'requires the prepared package',
}, () => {
  const failures = [];
  for (const file of markdownFiles(packageRoot)) {
    const markdown = readFileSync(file, 'utf8');
    const report = message => failures.push(`${relative(packageRoot, file)}: ${message}`);
    for (const link of localLinks(prose(markdown))) {
      const [pathname, fragment] = link.split('#', 2);
      const decoded = decodeURIComponent(pathname.split('?')[0]);
      const target = decoded ? resolve(isAbsolute(decoded) ? packageRoot : dirname(file), decoded.replace(/^\//, '')) : file;
      const location = relative(packageRoot, target);
      if (location === '..' || location.startsWith('../') || !existsSync(target)) {
        report(`missing link target ${link}`);
      } else if (fragment && extname(target).toLowerCase() === '.md' && !headingIds(readFileSync(target, 'utf8')).has(decodeURIComponent(fragment))) {
        report(`missing heading ${link}`);
      }
    }
    for (const [, tool] of markdown.matchAll(/\bnode\s+(?:\.\/)?(tools\/[\w./-]+)/g)) {
      const target = join(packageRoot, tool);
      if (!existsSync(target) || !statSync(target).isFile()) report(`missing executable ${tool}`);
    }
    for (const [, script] of markdown.matchAll(/\bnpm\s+run(?:\s+--?[\w-]+)*\s+["']?([\w:-]+)/g)) {
      if (!Object.hasOwn(manifest.scripts, script)) report(`missing npm script ${script}`);
    }
  }
  assert.deepEqual(failures, []);
});
