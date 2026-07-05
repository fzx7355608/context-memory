import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/store.js';
import {
  buildGradePrompt,
  buildPracticePrompt,
  buildPrompt,
  buildSelectionTranslationPrompt,
  normalizeGeneratedContent,
  normalizeGradeContent,
  normalizePracticeContent,
  normalizeSelectionTranslation,
  parseManualWords,
  resolveTopicName,
  selectWords,
} from '../src/generator.js';

test('parseManualWords accepts common separators', () => {
  const words = parseManualWords('apple, banana\ncat；dog、egg');
  assert.deepEqual(words.map((word) => word.spelling), ['apple', 'banana', 'cat', 'dog', 'egg']);
});

test('selectWords keeps a balanced default mix', () => {
  const config = normalizeConfig({ dailyWordCount: 6, todayRatio: 50 });
  const today = ['a', 'b', 'c', 'd'].map((spelling, index) => ({ spelling, source: 'today', score: 10 - index }));
  const history = ['e', 'f', 'g', 'h'].map((spelling, index) => ({ spelling, source: 'history', score: 10 - index }));
  const picked = selectWords({ today, history }, config);
  assert.equal(picked.length, 6);
  assert.equal(picked.filter((word) => word.source === 'today').length, 3);
  assert.equal(picked.filter((word) => word.source === 'history').length, 3);
});

test('manual words override maimemo words', () => {
  const config = normalizeConfig({ dailyWordCount: 2, todayRatio: 50 });
  const picked = selectWords({
    today: [{ spelling: 'today', source: 'today' }],
    history: [{ spelling: 'history', source: 'history' }],
    manual: parseManualWords('manual extra'),
  }, config);
  assert.deepEqual(picked.map((word) => word.spelling), ['manual', 'extra']);
});

test('custom topic is accepted and trimmed', () => {
  assert.equal(resolveTopicName('custom', '半导体产业链'), '半导体产业链');
});

test('normalizeGeneratedContent parses strict JSON result', () => {
  const result = normalizeGeneratedContent(JSON.stringify({
    english: 'An apple matters.',
    chinese: '一个苹果很重要。',
    vocabulary: [{ word: 'apple', meaning: '苹果', note: '名词' }],
    sentenceAnalysis: [{ sentence: 'An apple matters.', explanation: '主谓结构。' }],
  }), [{ spelling: 'apple' }], 'reading', 'technology');
  assert.equal(result.english, 'An apple matters.');
  assert.deepEqual(result.targetWords, ['apple']);
  assert.equal(result.topic, 'technology');
  assert.equal(result.vocabulary[0].meaning, '苹果');
});

test('buildPrompt includes selected knowledge topic', () => {
  const prompt = buildPrompt([{ spelling: 'algorithm' }], 'reading', 'technology');
  assert.match(prompt, /科技与人工智能/);
  assert.match(prompt, /algorithm/);
});

test('buildPracticePrompt asks for phrase or clause blanks', () => {
  const prompt = buildPracticePrompt([{ spelling: 'innovation' }], 'technology');
  assert.match(prompt, /翻译闯关练习/);
  assert.match(prompt, /6 到 18 个英文词/);
  assert.match(prompt, /innovation/);
});

test('buildPracticePrompt supports full translation mode and difficulty', () => {
  const prompt = buildPracticePrompt([{ spelling: 'stimulate' }], 'custom', '脑科学', 'full', 'cet6');
  assert.match(prompt, /脑科学/);
  assert.match(prompt, /大学英语六级/);
  assert.match(prompt, /输入全文翻译/);
  assert.match(prompt, /不要出现“____”/);
});

test('normalizePracticeContent keeps challenge fields', () => {
  const practice = normalizePracticeContent(JSON.stringify({
    title: '练习',
    challenges: [{
      id: 'p1',
      english: 'Innovation matters.',
      promptTranslation: '____ 很重要。',
      blankLabel: '请翻译主语',
      referenceTranslation: '创新很重要。',
      keyPoints: ['innovation 创新'],
    }],
  }), [{ spelling: 'innovation' }], 'technology');
  assert.equal(practice.challenges.length, 1);
  assert.equal(practice.challenges[0].blankLabel, '请翻译主语');
  assert.equal(practice.answerMode, 'partial');
  assert.equal(practice.difficulty, 'postgraduate');
});

test('normalizePracticeContent records selected mode and difficulty', () => {
  const practice = normalizePracticeContent(JSON.stringify({
    title: '练习',
    challenges: [{
      id: 'p1',
      english: 'The policy may stimulate debate.',
      promptTranslation: '请翻译上面的整段英文。',
      blankLabel: '请翻译整段英文',
      referenceTranslation: '这项政策可能会激发讨论。',
      keyPoints: ['stimulate 激发'],
    }],
  }), [{ spelling: 'stimulate' }], 'custom', '公共政策', 'full', 'cet6');
  assert.equal(practice.answerModeLabel, '输入全文翻译');
  assert.equal(practice.difficultyLabel, '大学英语六级');
  assert.equal(practice.topicText, '公共政策');
});

test('buildGradePrompt calibrates full translation scores', () => {
  const prompt = buildGradePrompt({
    english: 'Many people overlook the importance of cultural identity, but it is a key index of social cohesion.',
    promptTranslation: '请翻译上面的整段英文。',
    referenceTranslation: '许多人忽视了文化认同的重要性，但它是社会凝聚力的关键指标。',
    keyPoints: ['overlook 忽视', 'key index 关键指标'],
  }, '许多人忽视了文化认同的重要性，但是这是社会凝聚力指数增长的关键');
  assert.match(prompt, /全文翻译/);
  assert.match(prompt, /55 到 68 分/);
  assert.match(prompt, /不要给 40 分以下/);
});

test('normalizeGradeContent clamps score and preserves issues', () => {
  const grade = normalizeGradeContent(JSON.stringify({
    correct: false,
    score: 130,
    wordIssues: ['词义错误'],
    sentenceIssues: ['句子关系错误'],
    teaching: '先找主干。',
  }));
  assert.equal(grade.score, 100);
  assert.equal(grade.correct, false);
  assert.deepEqual(grade.wordIssues, ['词义错误']);
});

test('normalizeGradeContent removes issues that reference words outside current challenge', () => {
  const grade = normalizeGradeContent(JSON.stringify({
    correct: false,
    score: 58,
    wordIssues: ['eliminate 应理解为“消除”，不是“创造”。', 'quantify 应理解为“量化”。'],
    sentenceIssues: ['没有体现 can eliminate 的并列关系。'],
    teaching: '先找 eliminate。',
  }), {
    english: 'The guardian used a measure to quantify the quantity of stimuli.',
    promptTranslation: '监护人用一种方法来____。',
    referenceTranslation: '监护人用一种方法来量化刺激物的数量。',
    keyPoints: ['quantify 量化', 'stimuli 刺激物'],
  });
  assert.deepEqual(grade.wordIssues, ['quantify 应理解为“量化”。']);
  assert.deepEqual(grade.sentenceIssues, []);
  assert.match(grade.teaching, /参考译文/);
});

test('buildSelectionTranslationPrompt asks for selected text only', () => {
  const prompt = buildSelectionTranslationPrompt('obsolete assumptions');
  assert.match(prompt, /obsolete assumptions/);
  assert.match(prompt, /不要扩写整篇文章/);
});

test('normalizeSelectionTranslation parses translation result', () => {
  const result = normalizeSelectionTranslation(JSON.stringify({
    translation: '过时的假设',
    note: 'obsolete 表示过时的。',
  }), 'obsolete assumptions');
  assert.equal(result.sourceText, 'obsolete assumptions');
  assert.equal(result.translation, '过时的假设');
});

test('normalizeSelectionTranslation falls back when response mentions unrelated selected text', () => {
  const result = normalizeSelectionTranslation(JSON.stringify({
    translation: '消除过时的假设',
    note: 'eliminate 表示“消除”，obsolete assumptions 表示“过时的假设”。',
  }), 'quantify');
  assert.equal(result.translation, '量化');
  assert.match(result.note, /保守提示/);
});
