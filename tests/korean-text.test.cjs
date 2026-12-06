const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(readFileSync(require.resolve('../src/KoreanText.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
});

function render(os, props) {
  const exports = {};
  const deps = {
    'react-native': { Platform: { OS: os }, Text: 'Text' },
    'react/jsx-runtime': require('react/jsx-runtime'),
  };
  runInNewContext(outputText, { exports, require: name => deps[name] });
  return exports.KoreanText(props).props;
}

test('Android groups Hangul for display and preserves readable and selectable text', () => {
  const question = '왕이 넘어지면 뭐라고 할까요?\n한번 맞혀 보세요!';
  const display = render('android', { children: question });
  assert.ok(display.children.includes('할\u2060까\u2060요'));
  assert.equal(display.children.replaceAll('\u2060', ''), question);
  assert.equal(display.accessibilityLabel, question);
  assert.equal(render('android', { children: '받아쓰기', accessibilityLabel: '말로 입력' }).accessibilityLabel, '말로 입력');
  assert.equal(render('android', { children: question, selectable: true }).children, question);
  assert.equal(render('android', { children: ['오늘 ', 2, '번째 만남'] }).accessibilityLabel, '오늘 2번째 만남');
});

test('iOS uses native Hangul wrapping and the browser receives ordinary text', () => {
  const text = '오늘 하루는 어땠습니꺼?';
  const ios = render('ios', { children: text });
  assert.equal(ios.lineBreakStrategyIOS, 'hangul-word');
  assert.equal(ios.children, text);
  assert.equal(render('web', { children: text }).children, text);
});

test('Android keeps numbers, quoted syllables and game initials with their Korean endings', () => {
  for (const word of ['20초', '2글자', '‘두’로', 'ㅂ입니다', 'AI가']) {
    const text = '말풍선 ' + word;
    const display = render('android', { children: text });
    assert.equal(display.children.split(' ')[1], [...word].join('\u2060'));
    assert.equal(display.accessibilityLabel, text);
    assert.equal(render('android', { children: text, selectable: true }).children, text);
  }
});
