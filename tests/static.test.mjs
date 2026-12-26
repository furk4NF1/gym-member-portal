import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(project, 'public');

async function listFiles(dir, prefix = '') {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await listFiles(path.join(dir, entry.name), relative + '/'));
    else result.push(relative);
  }
  return result;
}

const files = await listFiles(publicDir);
const fileSet = new Set(files);
const pages = files.filter(file => file.endsWith('.html'));
const pageSources = new Map(await Promise.all(pages.map(async file => [file, await readFile(path.join(publicDir, file), 'utf8')])));

function localTarget(reference, owner) {
  const value = reference.replaceAll('&amp;', '&').trim();
  if (/^(?:https?:|mailto:|tel:|data:|blob:)/i.test(value)) return null;
  assert.ok(value && value !== '#', `${owner}: empty placeholder link`);
  assert.ok(!/^javascript:/i.test(value), `${owner}: javascript URL`);
  const url = new URL(value, `http://gym.test/${owner}`);
  if (url.origin !== 'http://gym.test') return null;
  let target = decodeURIComponent(url.pathname).replace(/^\//, '');
  if (!target) target = 'home.html';
  return { file: target, hash: decodeURIComponent(url.hash.slice(1)) };
}

test('all HTML page links and assets resolve with the exact filename case', () => {
  assert.ok(pages.length >= 6, 'Original public pages must remain available');
  for (const [file, source] of pageSources) {
    for (const match of source.matchAll(/\b(?:href|src)\s*=\s*(["'])(.*?)\1/gi)) {
      const target = localTarget(match[2], file);
      if (!target || target.file.startsWith('api/')) continue;
      assert.ok(fileSet.has(target.file), `${file}: missing or incorrectly cased file ${match[2]}`);
      if (target.hash && pageSources.has(target.file)) {
        const document = pageSources.get(target.file);
        const ids = [...document.matchAll(/\bid\s*=\s*(["'])(.*?)\1/gi)].map(item => item[2]);
        assert.ok(ids.includes(target.hash), `${file}: missing anchor ${match[2]}`);
      }
    }
  }
});

test('stylesheets used by pages have valid local image and import references', async () => {
  const usedStyles = new Set();
  for (const [file, source] of pageSources) {
    for (const match of source.matchAll(/\bhref\s*=\s*(["'])([^"']+\.css(?:\?[^"']*)?)\1/gi)) {
      const target = localTarget(match[2], file);
      if (target) usedStyles.add(target.file);
    }
  }
  for (const file of usedStyles) {
    const source = await readFile(path.join(publicDir, file), 'utf8');
    for (const match of source.matchAll(/url\(\s*['"]?([^'"\)]+)['"]?\s*\)/gi)) {
      const target = localTarget(match[1], file);
      if (target) assert.ok(fileSet.has(target.file), `${file}: missing CSS asset ${match[1]}`);
    }
  }
});

test('static buttons have a visible or accessible label', () => {
  for (const [file, source] of pageSources) {
    for (const match of source.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
      const label = /aria-label\s*=\s*(["'])[^"']+\1/i.test(match[1]);
      const text = match[2].replace(/<[^>]*>/g, '').trim();
      assert.ok(label || text, `${file}: unlabeled button`);
    }
  }
});

test('catalog entries use available local media and unique IDs', async () => {
  const { default: catalog } = await import('../server/catalog.mjs');
  for (const collection of ['trainers', 'courses', 'workshops', 'plans']) {
    const entries = catalog[collection];
    assert.ok(Array.isArray(entries) && entries.length > 0, `${collection}: empty catalog`);
    assert.equal(new Set(entries.map(item => item.id)).size, entries.length, `${collection}: duplicate ID`);
    for (const item of entries) {
      assert.ok(item.id && item.title, `${collection}: entry missing identity`);
      if (item.image) {
        const target = localTarget(item.image, 'home.html');
        assert.ok(target && fileSet.has(target.file), `${collection}/${item.id}: unavailable image`);
      }
    }
  }
});
