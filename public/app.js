const PASS_SCORE = 72;
const state = {
  styles: {},
  topics: {},
  config: {},
  currentPractice: null,
  practiceIndex: 0,
  passedCount: 0,
  practiceLoadingTimer: null,
  practiceLoadingValue: 0,
  selectedText: '',
  selectedRect: null,
};

const $ = (selector) => document.querySelector(selector);

init();

async function init() {
  bindTabs();
  bindForms();
  bindSelectionTranslator();
  await loadConfig();
  await loadHistory();
  if (state.config.maimemoTokenSet) previewMaimemo({ auto: true, force: false });
}

function bindTabs() {
  document.querySelectorAll('.tab').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((tab) => tab.classList.remove('active'));
      document.querySelectorAll('.panel').forEach((panel) => panel.classList.remove('active'));
      button.classList.add('active');
      $(`#${button.dataset.tab}`).classList.add('active');
      if (button.dataset.tab === 'practice' && !state.currentPractice) {
        setPracticeStatus('选好主题、作答方式和难度后，点击“生成闯关文章”。');
      }
    });
  });
}

function bindForms() {
  $('#configForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    await saveConfig();
  });
  $('#todayRatio').addEventListener('input', () => {
    $('#ratioText').textContent = `${$('#todayRatio').value}%`;
  });
  $('#topicSelect').addEventListener('change', syncCustomTopicControls);
  $('#practiceTopicSelect').addEventListener('change', () => {
    syncCustomTopicControls();
    resetPracticeDraft('已切换主题，点击“生成闯关文章”生成这个主题的闯关。');
  });
  $('#practiceCustomTopicInput').addEventListener('input', () => {
    if ($('#practiceTopicSelect').value === 'custom') resetPracticeDraft('自定义主题已更新，点击“生成闯关文章”。');
  });
  $('#practiceAnswerMode').addEventListener('change', () => resetPracticeDraft('作答方式已更新，点击“生成闯关文章”。'));
  $('#practiceDifficulty').addEventListener('change', () => resetPracticeDraft('难度已更新，点击“生成闯关文章”。'));
  $('#toggleManualBtn').addEventListener('click', () => toggleBox('#manualBox', '#toggleManualBtn'));
  $('#togglePracticeManualBtn').addEventListener('click', () => toggleBox('#practiceManualBox', '#togglePracticeManualBtn'));
  $('#previewBtn').addEventListener('click', () => previewMaimemo({ force: false }));
  $('#generateBtn').addEventListener('click', generate);
  $('#generatePracticeBtn').addEventListener('click', () => generatePractice({ replace: true }));
  $('#enterPracticeBtn').addEventListener('click', openPracticeModal);
  $('#refreshHistoryBtn').addEventListener('click', loadHistory);
  $('#closePracticeModalBtn').addEventListener('click', closePracticeModal);
}

function bindSelectionTranslator() {
  $('#translateSelectionBtn').addEventListener('mousedown', (event) => event.preventDefault());
  $('#translateSelectionBtn').addEventListener('click', translateSelectedText);
  document.addEventListener('mouseup', () => {
    window.setTimeout(updateSelectionToolbar, 0);
  });
  document.addEventListener('keyup', (event) => {
    if (event.key === 'Shift' || event.key.startsWith('Arrow')) updateSelectionToolbar();
  });
  document.addEventListener('scroll', () => {
    $('#selectionToolbar').classList.add('hidden');
  }, true);
  document.addEventListener('mousedown', (event) => {
    if (!event.target.closest('#selectionToolbar') && !event.target.closest('#translationPopover')) {
      $('#translationPopover').classList.add('hidden');
    }
  });
}

async function loadConfig() {
  const data = await api('/api/config');
  state.styles = data.styles;
  state.topics = data.topics;
  state.config = data.config;
  fillSelect($('#styleSelect'), state.styles);
  fillSelect($('#topicSelect'), state.topics);
  fillSelect($('#practiceTopicSelect'), state.topics);
  fillConfigForm(data.config);
  syncCustomTopicControls();
}

function fillSelect(select, options) {
  select.innerHTML = Object.entries(options)
    .map(([value, label]) => `<option value="${value}">${label}</option>`)
    .join('');
}

function fillConfigForm(config) {
  $('#maimemoToken').value = '';
  $('#deepseekApiKey').value = '';
  $('#maimemoTokenState').textContent = config.maimemoTokenSet ? '已保存' : '未保存';
  $('#deepseekApiKeyState').textContent = config.deepseekApiKeySet ? '已保存' : '未保存';
  $('#deepseekBaseUrl').value = config.deepseekBaseUrl;
  $('#deepseekModel').value = config.deepseekModel;
  $('#dailyWordCount').value = config.dailyWordCount;
  $('#todayRatio').value = config.todayRatio;
  $('#ratioText').textContent = `${config.todayRatio}%`;
}

function syncCustomTopicControls() {
  $('#customTopicLabel').classList.toggle('hidden', $('#topicSelect').value !== 'custom');
  $('#practiceCustomTopicLabel').classList.toggle('hidden', $('#practiceTopicSelect').value !== 'custom');
}

async function saveConfig() {
  setConfigStatus('正在保存配置...');
  const payload = {
    maimemoToken: $('#maimemoToken').value,
    deepseekApiKey: $('#deepseekApiKey').value,
    deepseekBaseUrl: $('#deepseekBaseUrl').value,
    deepseekModel: $('#deepseekModel').value,
    dailyWordCount: $('#dailyWordCount').value,
    todayRatio: $('#todayRatio').value,
  };
  const data = await api('/api/config', { method: 'POST', body: payload }, setConfigStatus);
  state.config = data.config;
  fillConfigForm(data.config);
  setConfigStatus('配置已保存。');
  if (state.config.maimemoTokenSet) previewMaimemo({ auto: true, force: true });
}

async function previewMaimemo({ auto = false, force = false } = {}) {
  setStatus(auto ? '正在自动同步墨墨数据...' : '正在刷新墨墨数据...');
  const data = await api(`/api/maimemo/preview${force ? '?force=1' : ''}`);
  renderWordPreview(data.selected, data.progress);
  renderCacheInfo(data);
  const source = data.cached ? '使用缓存' : '已同步';
  setStatus(`${source}：今日 ${data.today.length} 个，历史 ${data.history.length} 个。`);
}

async function generate() {
  const button = $('#generateBtn');
  button.disabled = true;
  renderGenerationSkeleton();
  setStatus('正在生成正文，先把框架给你摆出来...');
  try {
    const data = await api('/api/generate', {
      method: 'POST',
      body: {
        style: $('#styleSelect').value,
        topic: $('#topicSelect').value,
        topicText: $('#customTopicInput').value,
        manualWords: $('#manualWords').value,
      },
    });
    renderWordPreview(data.entry.words, data.entry.progress);
    renderResult(data.entry);
    await loadHistory();
    setStatus('生成完成。');
  } finally {
    button.disabled = false;
  }
}

async function generatePractice({ replace = false } = {}) {
  const button = $('#generatePracticeBtn');
  let ready = false;
  button.disabled = true;
  renderPracticePreparing(replace ? '正在准备新的闯关文章...' : '正在生成闯关文章...');
  setPracticeStatus('正在按当前设置生成闯关文章...');
  try {
    const data = await api('/api/practice/generate', {
      method: 'POST',
      body: {
        topic: $('#practiceTopicSelect').value,
        topicText: $('#practiceCustomTopicInput').value,
        answerMode: $('#practiceAnswerMode').value,
        difficulty: $('#practiceDifficulty').value,
        manualWords: $('#practiceManualWords').value,
      },
    }, setPracticeStatus);
    state.currentPractice = data.entry;
    state.practiceIndex = 0;
    state.passedCount = 0;
    $('#dailyTaskCount').textContent = data.entry.practice.challenges.length;
    markPracticeReady();
    ready = true;
    await loadHistory();
    $('#generatePracticeBtn').textContent = '下一篇文章';
    setPracticeStatus(replace ? '新的闯关文章已准备好。' : '闯关文章已生成。');
  } finally {
    stopPracticeFakeProgress(ready);
    if (!ready) {
      $('#practiceInlineProgress').classList.add('hidden');
      $('#enterPracticeBtn').classList.add('hidden');
    }
    button.disabled = false;
  }
}

async function gradeCurrentChallenge() {
  const entry = state.currentPractice;
  if (!entry) return;
  const challenge = entry.practice.challenges[state.practiceIndex];
  const answer = $('#practiceAnswer').value;
  const box = $('#practiceFeedback');
  box.innerHTML = '<p class="muted">正在批改...</p>';
  const data = await api('/api/practice/grade', {
    method: 'POST',
    body: { challenge, answer },
  }, (message, isError) => {
    box.innerHTML = `<p class="${isError ? 'feedback-error' : 'muted'}">${escapeHtml(message)}</p>`;
  });
  const passed = data.grade.correct || data.grade.score >= PASS_SCORE;
  box.innerHTML = renderGrade(data.grade, passed);
  $('#nextChallengeBtn')?.addEventListener('click', goNextChallenge);
}

async function loadHistory() {
  const data = await api('/api/history');
  const list = $('#historyList');
  if (data.history.length === 0) {
    list.innerHTML = '<p class="muted">还没有生成记录。</p>';
    return;
  }
  list.innerHTML = data.history
    .map((entry) => {
      const type = entry.type === 'practice' ? '闯关练习' : '语境材料';
      const style = entry.style ? `${state.styles[entry.style] ?? entry.style} · ` : '';
      const topic = displayTopic(entry.topic, entry.topicText);
      const source = entry.source === 'manual' ? '手动导入' : '墨墨数据';
      return `
        <article class="history-card">
          <h3>${formatDate(entry.createdAt)} · ${type} · ${style}${escapeHtml(topic)}</h3>
          <p class="muted">${source} · ${entry.words.map((word) => escapeHtml(word.spelling)).join(', ')}</p>
        </article>
      `;
    })
    .join('');
}

function renderGenerationSkeleton() {
  $('#result').classList.remove('hidden');
  $('#result').innerHTML = `
    <div class="skeleton-card">
      <div class="skeleton-title"></div>
      <div class="skeleton-line wide-line"></div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line short-line"></div>
      <div class="skeleton-grid">
        <div class="skeleton-panel"></div>
        <div class="skeleton-panel"></div>
      </div>
      <p class="muted">正在组织文章、翻译和讲解。你可以先看本次选词。</p>
    </div>
  `;
}

function renderPracticePreparing(message) {
  $('#enterPracticeBtn').classList.add('hidden');
  $('#practiceInlineProgress').classList.remove('hidden');
  $('#practiceInlineProgressBar').style.width = '8%';
  startPracticeFakeProgress();
  $('#dailyTaskCount').textContent = '...';
  setPracticeStatus(message);
}

function markPracticeReady() {
  $('#practiceInlineProgress').classList.add('hidden');
  $('#enterPracticeBtn').classList.remove('hidden');
}

function resetPracticeDraft(message) {
  if (state.practiceLoadingTimer) return;
  state.currentPractice = null;
  state.practiceIndex = 0;
  state.passedCount = 0;
  $('#enterPracticeBtn').classList.add('hidden');
  $('#generatePracticeBtn').textContent = '生成闯关文章';
  $('#dailyTaskCount').textContent = '--';
  if (message) setPracticeStatus(message);
}

function startPracticeFakeProgress() {
  stopPracticeFakeProgress(false);
  state.practiceLoadingValue = 8;
  state.practiceLoadingTimer = window.setInterval(() => {
    state.practiceLoadingValue = Math.min(88, state.practiceLoadingValue + Math.random() * 9 + 3);
    $('#practiceInlineProgressBar').style.width = `${state.practiceLoadingValue}%`;
  }, 420);
}

function stopPracticeFakeProgress(done) {
  if (state.practiceLoadingTimer) {
    window.clearInterval(state.practiceLoadingTimer);
    state.practiceLoadingTimer = null;
  }
  if (done) $('#practiceInlineProgressBar').style.width = '100%';
}

function renderWordPreview(words, progress) {
  $('#progressBox').textContent = progress
    ? `今日进度：${progress.finished}/${progress.total}，学习时长 ${Math.round((progress.study_time ?? 0) / 60)} 分钟`
    : '使用手动导入或暂无进度数据';
  $('#wordPreview').innerHTML = words
    .map((word) => `<span class="chip ${word.source}">${escapeHtml(word.spelling)}</span>`)
    .join('');
}

function renderCacheInfo(data) {
  const info = $('#cacheInfo');
  if (!data.fetchedAt) {
    info.textContent = '等待同步';
    return;
  }
  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(new Date(data.fetchedAt));
  info.textContent = `${data.cached ? '缓存' : '同步'} ${time}`;
}

function renderResult(entry) {
  const generated = entry.generated;
  const highlighted = highlightWords(generated.english, generated.targetWords);
  $('#result').classList.remove('hidden');
  $('#result').innerHTML = `
    <h2>${escapeHtml(state.styles[entry.style] ?? entry.style)} · ${escapeHtml(displayTopic(entry.topic, entry.topicText))}</h2>
    <div class="columns">
      <section>
        <h3>英文语境</h3>
        <p class="article translatable">${highlighted}</p>
      </section>
      <section>
        <h3>中文理解</h3>
        <p class="article">${escapeHtml(generated.chinese)}</p>
      </section>
    </div>
    <div class="columns">
      <section>
        <h3>目标词提示</h3>
        <div class="mini-list">${renderVocabulary(generated.vocabulary)}</div>
      </section>
      <section>
        <h3>长难句解析</h3>
        <div class="mini-list">${renderAnalysis(generated.sentenceAnalysis)}</div>
      </section>
    </div>
  `;
}

function openPracticeModal() {
  $('#practiceModal').classList.remove('hidden');
  renderPracticeQuestion();
}

function closePracticeModal() {
  $('#practiceModal').classList.add('hidden');
}

function renderPracticeQuestion() {
  const entry = state.currentPractice;
  const practice = entry.practice;
  const total = practice.challenges.length;
  const challenge = practice.challenges[state.practiceIndex];
  const fullMode = practice.answerMode === 'full';
  $('#practiceModalTitle').textContent = practice.title || '每日闯关';
  $('#practiceModalMeta').textContent = `${displayTopic(entry.topic, entry.topicText)} · ${practice.difficultyLabel ?? ''} · 第 ${state.practiceIndex + 1}/${total} 关`;
  $('#practiceProgressBar').style.width = `${((state.practiceIndex) / total) * 100}%`;
  $('#practiceQuestionHost').innerHTML = `
    <article class="challenge-card in-modal">
      <div class="challenge-title">
        <h3>第 ${state.practiceIndex + 1} 关</h3>
        <span>${escapeHtml(challenge.blankLabel)}</span>
      </div>
      <p class="english-text translatable">${escapeHtml(challenge.english)}</p>
      <div class="prompt-translation">${escapeHtml(challenge.promptTranslation)}</div>
      <label>
        ${fullMode ? '你的全文翻译' : '你的翻译'}
        <textarea id="practiceAnswer" rows="${fullMode ? '7' : '5'}" placeholder="${fullMode ? '输入整段英文的完整中文翻译' : '填写关键短语、从句或半句的中文意思'}"></textarea>
      </label>
      <button id="gradeCurrentBtn" class="primary wide" type="button">提交本关</button>
      <div id="practiceFeedback" class="feedback"></div>
    </article>
  `;
  $('#gradeCurrentBtn').addEventListener('click', gradeCurrentChallenge);
}

function goNextChallenge() {
  const total = state.currentPractice.practice.challenges.length;
  state.passedCount += 1;
  if (state.practiceIndex + 1 >= total) {
    $('#practiceProgressBar').style.width = '100%';
    $('#practiceQuestionHost').innerHTML = `
      <div class="complete-card">
        <h2>今日闯关完成</h2>
        <p>你完成了 ${total} 道翻译理解题。今天这些词不只是背过了，也真正放进语境里用过了。</p>
        <button class="primary" type="button" id="finishPracticeBtn">收下成果</button>
      </div>
    `;
    $('#finishPracticeBtn').addEventListener('click', closePracticeModal);
    return;
  }
  state.practiceIndex += 1;
  renderPracticeQuestion();
}

function renderGrade(grade, passed) {
  const title = passed ? '通过了，可以进入下一关。' : '还差一点，改完再闯。';
  const issues = [
    ...grade.wordIssues.map((item) => `<li>词义/短语：${escapeHtml(item)}</li>`),
    ...grade.sentenceIssues.map((item) => `<li>句子理解：${escapeHtml(item)}</li>`),
  ].join('');
  return `
    <div class="grade ${passed ? 'correct' : 'wrong'}">
      <h4>${title} ${Number.isFinite(grade.score) ? `${grade.score} 分` : ''}</h4>
      ${grade.praise ? `<p>${escapeHtml(grade.praise)}</p>` : ''}
      ${grade.summary ? `<p>${escapeHtml(grade.summary)}</p>` : ''}
      ${issues ? `<ul>${issues}</ul>` : ''}
      ${grade.teaching ? `<p class="teaching">${escapeHtml(grade.teaching)}</p>` : ''}
      ${passed ? '<button id="nextChallengeBtn" class="primary" type="button">下一关</button>' : '<p class="muted">可以修改答案后再次提交。</p>'}
    </div>
  `;
}

function renderVocabulary(items) {
  if (!items.length) return '<p class="muted">模型没有返回词义提示。</p>';
  return items.map((item) => `
    <div class="mini-item">
      <strong>${escapeHtml(item.word ?? '')}</strong>
      <p>${escapeHtml(item.meaning ?? '')}</p>
      <p class="muted">${escapeHtml(item.note ?? '')}</p>
    </div>
  `).join('');
}

function renderAnalysis(items) {
  if (!items.length) return '<p class="muted">模型没有返回长难句解析。</p>';
  return items.map((item) => `
    <div class="mini-item">
      <strong>${escapeHtml(item.sentence ?? '')}</strong>
      <p>${escapeHtml(item.explanation ?? '')}</p>
    </div>
  `).join('');
}

function updateSelectionToolbar() {
  const selection = window.getSelection();
  const text = selection?.toString().trim() ?? '';
  if (!selection || !text || text.length > 800 || !isTranslatableSelection(selection)) {
    $('#selectionToolbar').classList.add('hidden');
    return;
  }

  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (!rect.width && !rect.height) {
    $('#selectionToolbar').classList.add('hidden');
    return;
  }

  state.selectedText = text;
  state.selectedRect = rect;
  const toolbar = $('#selectionToolbar');
  toolbar.classList.remove('hidden');
  toolbar.style.left = `${Math.min(window.innerWidth - 84, Math.max(12, rect.left + rect.width / 2 - 32))}px`;
  toolbar.style.top = `${Math.max(12, rect.top + window.scrollY - 42)}px`;
}

function isTranslatableSelection(selection) {
  const anchor = selection.anchorNode?.nodeType === Node.TEXT_NODE
    ? selection.anchorNode.parentElement
    : selection.anchorNode;
  if (!anchor || anchor.closest('textarea, input, select, button')) return false;
  return Boolean(anchor.closest('.article, .english-text, .challenge-card, .result, .modal-card'));
}

async function translateSelectedText() {
  const text = state.selectedText;
  if (!text) return;
  const popover = $('#translationPopover');
  popover.classList.remove('hidden');
  popover.innerHTML = '<p class="muted">正在翻译...</p>';
  positionTranslationPopover();
  try {
    const data = await api('/api/translate', {
      method: 'POST',
      body: { text },
    }, (message) => {
      popover.innerHTML = `<p class="feedback-error">${escapeHtml(message)}</p>`;
    });
    popover.innerHTML = `
      <div class="translation-source">${escapeHtml(data.result.sourceText)}</div>
      <div class="translation-text">${escapeHtml(data.result.translation)}</div>
      ${data.result.note ? `<div class="translation-note">${escapeHtml(data.result.note)}</div>` : ''}
    `;
    positionTranslationPopover();
  } catch {
    positionTranslationPopover();
  }
}

function positionTranslationPopover() {
  const rect = state.selectedRect;
  if (!rect) return;
  const popover = $('#translationPopover');
  const width = Math.min(400, window.innerWidth - 24);
  const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.left));
  const top = Math.min(window.scrollY + window.innerHeight - 380, rect.bottom + window.scrollY + 10);
  popover.style.left = `${left}px`;
  popover.style.top = `${Math.max(window.scrollY + 12, top)}px`;
}

function toggleBox(boxSelector, buttonSelector) {
  const box = $(boxSelector);
  const hidden = box.classList.toggle('hidden');
  $(buttonSelector).textContent = hidden ? '手动输入单词' : '收起手动输入';
}

function highlightWords(text, words) {
  let escaped = escapeHtml(text);
  words
    .filter((word) => word.length > 1)
    .sort((a, b) => b.length - a.length)
    .forEach((word) => {
      const pattern = new RegExp(`\\b(${escapeRegExp(word)})\\b`, 'gi');
      escaped = escaped.replace(pattern, '<mark>$1</mark>');
    });
  return escaped;
}

async function api(path, options = {}, report = setStatus) {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) {
    report(data.error || '请求失败。', true);
    throw new Error(data.error || '请求失败。');
  }
  return data;
}

function displayTopic(topic, topicText = '') {
  if (topic === 'custom' && topicText) return topicText;
  return state.topics[topic] ?? '未记录主题';
}

function setStatus(message, isError = false) {
  const status = $('#status');
  status.textContent = message;
  status.classList.toggle('error', isError);
}

function setPracticeStatus(message, isError = false) {
  const status = $('#practiceStatus');
  status.textContent = message;
  status.classList.toggle('error', isError);
}

function setConfigStatus(message, isError = false) {
  const status = $('#configStatus');
  status.textContent = message;
  status.classList.toggle('error', isError);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatDate(value) {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
