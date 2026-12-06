const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');
const { outputText } = ts.transpileModule(readFileSync(require.resolve('../src/ConversationHistory.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
});
const deps = {
  './KoreanText': { KoreanText: 'Text' },
  'react/jsx-runtime': require('react/jsx-runtime'),
  'react-native': { FlatList: 'FlatList', Text: 'Text', StyleSheet: { create: value => value } },
  './companionProfiles': { companionProfiles: { hodam: { name: '호담이' } } },
  './styles': { colors: {} }, './conversationStorage': { historyLimit: 30 },
  './ReplyPending': { ReplyPending: 'ReplyPending' },
};
const exported = {};
runInNewContext(outputText, { exports: exported, require: key => deps[key] });
const archive = { chats: { 'hodam/말동무': [{ id: 'a' }], 'hodam/건강정보': [{ id: 'b' }, { id: 'c' }], 'dodam/유머': [{ id: 'd' }] } };
const render = (topic, pending) => exported.ConversationHistory({ friend: 'hodam', topic, archive, pending });

test('선택된 기능의 목록만 바로 표시하고 다른 친구나 기능의 기록으로 대체하지 않는다', () => {
  const history = render('건강정보');
  assert.equal(history.type, 'FlatList');
  assert.deepEqual(Array.from(history.props.data, row => row.id), ['c', 'b']);
  assert.equal(render('말동무').props.data[0].id, 'a');
  assert.equal(render('유머').type, 'Text');
  assert.equal(render('끝말잇기', { topic: '말동무', id: 'pending', sent: '질문' }).type, 'Text');
  assert.ok(render('끝말잇기', { topic: '끝말잇기', id: 'pending', sent: '단어' }).props.ListHeaderComponent);
  assert.equal(render('말동무', { topic: '말동무', id: 'a', sent: '중복' }).props.ListHeaderComponent, undefined);
});
