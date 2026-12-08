const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, statSync } = require('node:fs');
const { resolve } = require('node:path');

const intro = resolve(__dirname, '../../public/intro');
const html = readFileSync(resolve(intro, 'index.html'), 'utf8');

test('랜딩과 설치 안내에 연결한 파일을 하나의 체크아웃에서 제공한다', () => {
  const download = readFileSync(resolve(intro, 'download.html'), 'utf8');
  const styles = readFileSync(resolve(intro, 'styles.css'), 'utf8');
  const source = [html, download, styles].join('\n');
  const paths = new Set(source.match(/assets\/[\w./-]+\.(?:webp|png|mp4|woff2|txt|svg)/g));
  for (const match of source.matchAll(/(?:src|href)="([\w./-]+\.(?:js|css|html|apk))"/g)) {
    paths.add(match[1]);
  }
  assert(paths.has('downloads/malddokmu.apk'));
  for (const path of paths) assert(statSync(resolve(intro, path)).size > 0, path);
});

test('페이지에서 선택할 수 있는 모든 캐릭터와 장면의 이미지가 있다', () => {
  const friends = [...html.matchAll(/data-character-select="([\w-]+)"/g)].map(match => match[1]);
  const scenes = new Set([...html.matchAll(/data-screen="([\w-]+)"/g)].map(match => match[1]));
  assert(friends.length && scenes.size);
  for (const friend of friends) {
    for (const scene of scenes) {
      const image = resolve(intro, 'assets/optimized/app-scenes', `${friend}-${scene}.webp`);
      assert(statSync(image).size > 0, image);
    }
  }
});
