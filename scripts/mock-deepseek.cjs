const http = require('node:http');

http
  .createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/chat/completions') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const payload = JSON.parse(body || '{}');
        const user = payload.messages?.find((message) => message.role === 'user')?.content ?? '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(mockContent(user)) } }] }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  })
  .listen(8799, () => console.log('mock deepseek http://localhost:8799'));

function mockContent(user) {
  if (user.includes('请批改')) {
    return {
      correct: user.includes('创新') || user.includes('消除'),
      score: user.includes('创新') ? 92 : 58,
      praise: user.includes('创新') ? '关键词理解准确，句子主干抓得很好。' : '',
      summary: user.includes('创新') ? '整体意思正确。' : '关键动词和逻辑关系没有翻译清楚。',
      wordIssues: user.includes('创新') ? [] : ['eliminate 应理解为“消除”，不是“创造”。'],
      sentenceIssues: user.includes('创新') ? [] : ['没有体现 can eliminate 与 reinforce 的并列关系。'],
      teaching: '先找主语 Innovation，再看两个并列谓语 eliminate 和 reinforce。',
    };
  }
  if (user.includes('请翻译用户在英文文章中选中的片段')) {
    return {
      translation: '消除过时的假设',
      note: 'eliminate 表示“消除”，obsolete assumptions 表示“过时的假设”。',
    };
  }
  if (user.includes('翻译闯关练习')) {
    return {
      title: '科技创新翻译闯关',
      topic: 'technology',
      targetWords: ['innovation', 'eliminate', 'discipline'],
      challenges: [
        {
          id: 'p1',
          english: 'Innovation can eliminate obsolete assumptions and reinforce academic discipline when researchers question inherited models.',
          promptTranslation: '当研究者质疑继承下来的模型时，____。',
          blankLabel: '请翻译主句中表示作用的关键部分',
          referenceTranslation: '创新能够消除过时的假设，并强化学术纪律。',
          keyPoints: ['innovation 创新', 'eliminate 消除', 'obsolete assumptions 过时假设'],
        },
        {
          id: 'p2',
          english: 'When researchers question old models, they often discover a more reliable explanation.',
          promptTranslation: '当研究者质疑旧模型时，他们常常____。',
          blankLabel: '请翻译结果部分',
          referenceTranslation: '当研究者质疑旧模型时，他们常常发现一种更可靠的解释。',
          keyPoints: ['discover 发现', 'reliable 可靠的'],
        },
      ],
    };
  }
  return {
    english: 'Innovation can eliminate obsolete assumptions and reinforce academic discipline.',
    chinese: '创新能够消除过时假设，并强化学术纪律。',
    vocabulary: [
      { word: 'innovation', meaning: '创新', note: '考研高频抽象名词' },
      { word: 'eliminate', meaning: '消除', note: '常接 problem/risk' },
      { word: 'discipline', meaning: '纪律；学科', note: '注意一词多义' },
    ],
    sentenceAnalysis: [
      {
        sentence: 'Innovation can eliminate obsolete assumptions and reinforce academic discipline.',
        explanation: '并列谓语结构：eliminate 与 reinforce 共享主语 Innovation。',
      },
    ],
  };
}
