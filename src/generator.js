import { AppError } from './maimemo.js';

export const CUSTOM_TOPIC_ID = 'custom';

export const STYLE_LABELS = {
  reading: '考研阅读短文',
  sentences: '长难句训练',
  story: '故事短文',
  bilingual: '中英对照精读',
};

export const TOPIC_LABELS = {
  social: '社会与文化',
  technology: '科技与人工智能',
  economy: '经济与商业',
  education: '教育与个人成长',
  psychology: '心理与认知',
  environment: '环境与可持续发展',
  history: '历史与文明',
  health: '健康与生活方式',
  science: '自然科学',
  philosophy: '哲学与思想',
  law: '法律与公共政策',
  media: '媒体与传播',
  workplace: '职场与组织管理',
  literature: '文学与艺术',
  international: '国际关系',
  urban: '城市与现代生活',
  custom: '自定义主题',
};

export const PRACTICE_MODE_LABELS = {
  partial: '填关键部分',
  full: '输入全文翻译',
};

export const DIFFICULTY_LABELS = {
  postgraduate: '考研',
  cet6: '大学英语六级',
  cet4: '大学英语四级',
  gaokao: '高考英语',
  ielts: '雅思阅读',
  toefl: '托福阅读',
};

export function parseManualWords(input) {
  return String(input ?? '')
    .split(/[\s,，;；、]+/)
    .map((word) => word.trim())
    .filter(Boolean)
    .map((spelling) => ({ spelling, source: 'manual', score: 1 }));
}

export function selectWords({ today = [], history = [], manual = [] }, config) {
  const target = config.dailyWordCount;
  if (manual.length > 0) return dedupe(manual).slice(0, target);

  const todayCount = Math.round((target * config.todayRatio) / 100);
  const historyCount = target - todayCount;
  const picked = [
    ...today.slice(0, todayCount),
    ...history.filter((item) => !today.some((todayItem) => sameWord(todayItem, item))).slice(0, historyCount),
  ];

  if (picked.length < target) {
    const rest = [...today, ...history].filter((item) => !picked.some((pickedItem) => sameWord(pickedItem, item)));
    picked.push(...rest.slice(0, target - picked.length));
  }

  return dedupe(picked).slice(0, target);
}

export async function generateContext({ config, words, style, topic, topicText, fetchImpl = fetch }) {
  assertCanGenerate(config, words);
  const content = await callChatCompletion({
    config,
    fetchImpl,
    temperature: 0.7,
    system: '你是一名考研英语老师。你必须输出严格 JSON，不要输出 Markdown。',
    user: buildPrompt(words, style, topic, topicText),
  });
  return normalizeGeneratedContent(content, words, style, topic, topicText);
}

export async function generatePractice({ config, words, topic, topicText, answerMode = 'partial', difficulty = 'postgraduate', fetchImpl = fetch }) {
  assertCanGenerate(config, words);
  const content = await callChatCompletion({
    config,
    fetchImpl,
    temperature: 0.68,
    system: '你是一名考研英语翻译训练出题老师。你必须输出严格 JSON，不要输出 Markdown。',
    user: buildPracticePrompt(words, topic, topicText, answerMode, difficulty),
  });
  return normalizePracticeContent(content, words, topic, topicText, answerMode, difficulty);
}

export async function gradePracticeAnswer({ config, challenge, answer, fetchImpl = fetch }) {
  if (!config.deepseekApiKey) throw new AppError('还没有配置 DeepSeek API Key。', 400);
  if (!String(answer ?? '').trim()) throw new AppError('请先填写你的翻译。', 400);
  if (!challenge?.english || !challenge?.referenceTranslation) throw new AppError('这道题缺少原文或参考答案。', 400);

  const content = await callChatCompletion({
    config,
    fetchImpl,
    temperature: 0.2,
    system: '你是一名严格但鼓励学生的考研英语翻译批改老师。你必须输出严格 JSON，不要输出 Markdown。',
    user: buildGradePrompt(challenge, answer),
  });
  return normalizeGradeContent(content, challenge);
}

export async function translateSelection({ config, text, fetchImpl = fetch }) {
  if (!config.deepseekApiKey) throw new AppError('还没有配置 DeepSeek API Key。', 400);
  const sourceText = String(text ?? '').trim();
  if (!sourceText) throw new AppError('请先选中一个单词、短语或句子。', 400);
  if (sourceText.length > 800) throw new AppError('选中的内容太长了，请缩短后再翻译。', 400);

  const content = await callChatCompletion({
    config,
    fetchImpl,
    temperature: 0.1,
    system: '你是一名考研英语阅读助手。你必须输出严格 JSON，不要输出 Markdown。',
    user: buildSelectionTranslationPrompt(sourceText),
  });
  return normalizeSelectionTranslation(content, sourceText);
}

export function resolveTopicName(topic = 'social', topicText = '') {
  const custom = String(topicText ?? '').trim();
  if (topic === CUSTOM_TOPIC_ID && custom) return custom.slice(0, 40);
  return TOPIC_LABELS[topic] ?? TOPIC_LABELS.social;
}

export function buildPrompt(words, style, topic = 'social', topicText = '') {
  const styleName = STYLE_LABELS[style] ?? STYLE_LABELS.reading;
  const topicName = resolveTopicName(topic, topicText);
  const wordList = words.map((word) => word.spelling).join(', ');
  return [
    `请围绕“${topicName}”主题，用这些考研英语词汇生成一份“${styleName}”学习材料：${wordList}`,
    '要求：',
    '1. 尽量自然地使用所有目标词，可按原形或必要变形使用。',
    '2. 内容要有知识性，像一篇能增长见识的小文章，不要只是为了塞单词。',
    '3. 难度接近考研英语阅读，句法可以有层次，但不要晦涩到不可读。',
    '4. 输出 JSON，字段必须是 english, chinese, vocabulary, sentenceAnalysis。',
    '5. vocabulary 是数组，每项包含 word, meaning, note。',
    '6. sentenceAnalysis 是数组，每项包含 sentence, explanation。',
    '7. english 和 chinese 使用普通字符串，不要 Markdown。',
  ].join('\n');
}

export function buildPracticePrompt(words, topic = 'social', topicText = '', answerMode = 'partial', difficulty = 'postgraduate') {
  const topicName = resolveTopicName(topic, topicText);
  const wordList = words.map((word) => word.spelling).join(', ');
  const mode = PRACTICE_MODE_LABELS[answerMode] ? answerMode : 'partial';
  const difficultyName = DIFFICULTY_LABELS[difficulty] ?? DIFFICULTY_LABELS.postgraduate;
  const modeRules = mode === 'full'
    ? [
      '作答方式：输入全文翻译。每道题的 promptTranslation 只给一句简短中文任务提示，例如“请翻译上面的整段英文。”，不要出现“____”。',
      'blankLabel 写“请翻译整段英文”。',
      'referenceTranslation 必须是整段英文的完整中文译文。',
    ]
    : [
      '作答方式：填关键部分。promptTranslation 是给学生看的中文提示译文，要保留非关键部分翻译，并用“____”标出需要学生填写的重要片段。',
      'blank 必须覆盖一个短语、从句或半句，尽量是 6 到 18 个英文词对应的意思，不能只挖一个单词。',
      'blankLabel 用一句中文说明学生要填什么，例如“请翻译表示原因和结果的关键部分”。',
      '不要让 promptTranslation 直接泄露 blank 的标准答案。',
    ];
  return [
    `请围绕“${topicName}”主题生成一篇${difficultyName}难度的英语每日翻译闯关练习，必须自然使用这些目标词：${wordList}`,
    '输出 JSON，字段必须是 title, topic, challenges, targetWords。',
    'challenges 是 4 到 6 个段落题，每项必须包含 id, english, promptTranslation, blankLabel, referenceTranslation, keyPoints。',
    'english 是一小段英文，1 到 3 句。',
    `难度要求：按${difficultyName}水平控制词汇、句长、抽象程度和从句密度。`,
    ...modeRules,
    'referenceTranslation 是完整参考译文。',
    'keyPoints 是数组，列出这个段落最重要的词义、短语或句法点。',
  ].join('\n');
}

export function buildGradePrompt(challenge, answer) {
  const fullTranslation = !String(challenge.promptTranslation ?? '').includes('____');
  return [
    `请批改下面这道${fullTranslation ? '全文翻译' : '关键片段翻译'}题。`,
    `英文原文：${challenge.english}`,
    `提示译文：${challenge.promptTranslation}`,
    `参考译文：${challenge.referenceTranslation}`,
    `考查重点：${(challenge.keyPoints ?? []).join('；')}`,
    `学生答案：${answer}`,
    '输出 JSON，字段必须是 correct, score, praise, summary, wordIssues, sentenceIssues, teaching。',
    'correct 是布尔值，score 是 0 到 100 的整数。',
    '批改标准：先看学生是否抓住主干意思、句间逻辑和关键词，再看中文表达是否自然；不要因为中文表达不够像参考译文而大幅扣分。',
    '全文翻译题要按整段理解评分：如果两句话的大意基本抓住，但有 2 到 4 个词义或逻辑问题，通常给 55 到 68 分，不要给 40 分以下。',
    '只有在大部分主干意思缺失、把核心逻辑译反、或答案与原文关系很弱时，才给 40 分以下。',
    '关键片段题如果目标片段的核心意思基本准确，即使表达不完全像参考译文，也应给 70 分以上。',
    '如果关键词义反了、遗漏否定/转折/因果、句子主干理解错，需要扣分并讲清楚。',
    '如果基本正确，praise 要真诚夸奖，并指出做得好的地方。',
    '如果有错误，wordIssues 列出词义或短语问题，sentenceIssues 列出句子理解问题，teaching 用简洁中文讲清正确理解。',
    '所有批改内容都必须只基于上面的英文原文、提示译文、参考译文和学生答案；不要引用英文原文里没有出现的单词、短语或句子。',
  ].join('\n');
}

export function buildSelectionTranslationPrompt(text) {
  return [
    '请翻译用户在英文文章中选中的片段。',
    `选中片段：${text}`,
    '输出 JSON，字段必须是 translation, note。',
    'translation 是自然准确的中文翻译。',
    'note 用一句简短中文解释可能影响理解的词义、搭配或句法；如果只是普通单词，也可以写常见词性和含义。',
    'note 只能解释“选中片段”本身，不要提到选中片段以外的英文单词或短语。',
    '不要扩写整篇文章，只解释这个选中片段。',
  ].join('\n');
}

export function normalizeGeneratedContent(raw, words, style, topic = 'social', topicText = '') {
  const parsed = parseJsonOrFallback(raw, { english: raw, chinese: '', vocabulary: [], sentenceAnalysis: [] });
  return {
    style,
    topic,
    topicText: topic === CUSTOM_TOPIC_ID ? String(topicText ?? '').trim() : '',
    english: String(parsed.english ?? ''),
    chinese: String(parsed.chinese ?? ''),
    vocabulary: Array.isArray(parsed.vocabulary) ? parsed.vocabulary : [],
    sentenceAnalysis: Array.isArray(parsed.sentenceAnalysis) ? parsed.sentenceAnalysis : [],
    targetWords: words.map((word) => word.spelling),
  };
}

export function normalizePracticeContent(raw, words, topic = 'social', topicText = '', answerMode = 'partial', difficulty = 'postgraduate') {
  const parsed = parseJsonOrFallback(raw, { title: '翻译闯关练习', challenges: [] });
  const challenges = Array.isArray(parsed.challenges) ? parsed.challenges : [];
  const mode = PRACTICE_MODE_LABELS[answerMode] ? answerMode : 'partial';
  const difficultyId = DIFFICULTY_LABELS[difficulty] ? difficulty : 'postgraduate';
  return {
    title: String(parsed.title ?? '翻译闯关练习'),
    topic,
    topicText: topic === CUSTOM_TOPIC_ID ? String(topicText ?? '').trim() : '',
    answerMode: mode,
    answerModeLabel: PRACTICE_MODE_LABELS[mode],
    difficulty: difficultyId,
    difficultyLabel: DIFFICULTY_LABELS[difficultyId],
    targetWords: Array.isArray(parsed.targetWords) && parsed.targetWords.length > 0
      ? parsed.targetWords.map(String)
      : words.map((word) => word.spelling),
    challenges: challenges.map((item, index) => ({
      id: String(item.id ?? `p${index + 1}`),
      english: String(item.english ?? ''),
      promptTranslation: String(item.promptTranslation ?? ''),
      blankLabel: String(item.blankLabel ?? '请填写关键片段的中文翻译。'),
      referenceTranslation: String(item.referenceTranslation ?? ''),
      keyPoints: Array.isArray(item.keyPoints) ? item.keyPoints.map(String) : [],
    })).filter((item) => item.english && item.referenceTranslation),
  };
}

export function normalizeGradeContent(raw, challenge = null) {
  const parsed = parseJsonOrFallback(raw, {});
  const wordIssues = sanitizeContextualList(parsed.wordIssues, challenge);
  const sentenceIssues = sanitizeContextualList(parsed.sentenceIssues, challenge);
  let teaching = sanitizeContextualText(parsed.teaching, challenge);
  const summary = sanitizeContextualText(parsed.summary, challenge);
  const praise = sanitizeContextualText(parsed.praise, challenge);
  const score = clampInt(parsed.score, 0, 100, 0);
  const correct = Boolean(parsed.correct);
  if (!correct && !teaching && challenge?.referenceTranslation) {
    teaching = `可以对照参考译文重新梳理：${challenge.referenceTranslation}`;
  }
  return {
    correct,
    score,
    praise,
    summary: summary || (wordIssues.length || sentenceIssues.length ? '这次批改中发现了需要调整的地方。' : ''),
    wordIssues,
    sentenceIssues,
    teaching,
  };
}

export function normalizeSelectionTranslation(raw, sourceText = '') {
  const parsed = parseJsonOrFallback(raw, { translation: raw, note: '' });
  const translation = String(parsed.translation ?? '').trim();
  const rawNote = String(parsed.note ?? '').trim();
  const suspicious = hasUnrelatedEnglish(translation, sourceText) || hasUnrelatedEnglish(rawNote, sourceText);
  const note = sanitizeSelectionNote(rawNote, sourceText);
  return {
    sourceText,
    translation: suspicious ? fallbackSelectionTranslation(sourceText) : translation,
    note: suspicious ? '翻译结果引用了选中片段以外的内容，已切换为保守提示。建议选中更完整的短语或句子再试一次。' : note,
  };
}

async function callChatCompletion({ config, fetchImpl, temperature, system, user }) {
  const response = await fetchImpl(`${config.deepseekBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.deepseekApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: config.deepseekModel,
      temperature,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) throw new AppError('DeepSeek API Key 无效或已过期。', 401);
    if (response.status === 429) throw new AppError('DeepSeek 请求太频繁，请稍后再试。', 429);
    throw new AppError(payload?.error?.message || 'DeepSeek 生成失败。', response.status || 502);
  }

  const content = payload?.choices?.[0]?.message?.content;
  if (!content) throw new AppError('DeepSeek 没有返回有效内容。', 502);
  return content;
}

function assertCanGenerate(config, words) {
  if (!config.deepseekApiKey) throw new AppError('还没有配置 DeepSeek API Key。', 400);
  if (words.length === 0) throw new AppError('没有可生成的单词。请先拉取墨墨数据，或手动导入单词。', 400);
}

function parseJsonOrFallback(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function dedupe(words) {
  const seen = new Set();
  return words.filter((word) => {
    const key = word.spelling.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sameWord(a, b) {
  return a.spelling.toLowerCase() === b.spelling.toLowerCase();
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function sanitizeContextualList(value, challenge) {
  if (!Array.isArray(value)) return [];
  return value.map(String).filter((item) => !hasUnrelatedEnglish(item, challengeText(challenge)));
}

function sanitizeContextualText(value, challenge) {
  const text = String(value ?? '');
  return hasUnrelatedEnglish(text, challengeText(challenge)) ? '' : text;
}

function sanitizeSelectionNote(value, sourceText) {
  const note = String(value ?? '').trim();
  return hasUnrelatedEnglish(note, sourceText) ? '' : note;
}

function challengeText(challenge) {
  if (!challenge) return '';
  return [
    challenge.english,
    challenge.promptTranslation,
    challenge.referenceTranslation,
    ...(challenge.keyPoints ?? []),
  ].join(' ');
}

function hasUnrelatedEnglish(text, allowedText) {
  const tokens = englishTokens(text);
  if (tokens.length === 0) return false;
  const allowed = new Set(englishTokens(allowedText));
  return tokens.some((token) => !allowed.has(token));
}

function englishTokens(text) {
  return String(text ?? '')
    .toLowerCase()
    .match(/[a-z][a-z'-]{2,}/g)?.map((token) => token.replace(/^'+|'+$/g, '')) ?? [];
}

function fallbackSelectionTranslation(sourceText) {
  const dictionary = {
    cope: '应对',
    sensory: '感官的',
    overload: '超负荷',
    guardian: '监护人；守护者',
    statistical: '统计的；统计学的',
    measure: '措施；测量；衡量',
    quantify: '量化',
    quantity: '数量',
    stimuli: '刺激物；刺激因素',
    stimulus: '刺激物；刺激因素',
    stimulate: '刺激；激发',
    numerical: '数字的；数值的',
    count: '计数；总数',
    overlooked: '被忽视的',
    overlook: '忽视',
    chronic: '长期的；慢性的',
    stress: '压力',
  };
  const normalized = String(sourceText ?? '').trim().toLowerCase();
  if (dictionary[normalized]) return dictionary[normalized];
  return String(sourceText ?? '').trim();
}
