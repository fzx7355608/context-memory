const MAIMEMO_BASE_URL = 'https://open.maimemo.com/open';

export class AppError extends Error {
  constructor(message, status = 400, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.details = details;
  }
}

export async function fetchMaimemoWords(config, fetchImpl = fetch) {
  if (!config.maimemoToken) {
    throw new AppError('还没有配置墨墨 Token。可以先用手动导入模式。', 400);
  }

  const [progress, todayItems, recordsResult] = await Promise.all([
    maimemoPost('/api/v1/study/get_study_progress', {}, config.maimemoToken, fetchImpl),
    maimemoPost('/api/v1/study/get_today_items', { limit: 1000 }, config.maimemoToken, fetchImpl),
    maimemoPost('/api/v1/study/query_study_records', { limit: 1000 }, config.maimemoToken, fetchImpl),
  ]);

  const today = (todayItems.today_items ?? []).map((item) => ({
    spelling: item.voc_spelling,
    source: 'today',
    isNew: Boolean(item.is_new),
    isFinished: Boolean(item.is_finished),
    response: item.first_response ?? '',
    score: todayScore(item),
  }));

  const history = (recordsResult.records ?? []).map((record) => ({
    spelling: record.voc_spelling,
    source: 'history',
    addDate: record.add_date,
    firstStudyDate: record.first_study_date,
    lastStudyDate: record.last_study_date,
    nextStudyDate: record.next_study_date,
    response: record.last_response ?? '',
    studyCount: record.study_count ?? 0,
    score: historyScore(record),
  }));

  return {
    progress: progress.progress ?? null,
    today: uniqueWords(today),
    history: uniqueWords(history),
  };
}

async function maimemoPost(path, body, token, fetchImpl) {
  const response = await fetchImpl(`${MAIMEMO_BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const payload = await readJson(response);
  if (!response.ok || payload?.success === false) {
    throw mapMaimemoError(response.status, payload);
  }
  return payload.data ?? {};
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function mapMaimemoError(status, payload) {
  const code = payload?.errors?.[0]?.code;
  const msg = payload?.errors?.[0]?.msg || payload?.errors?.[0]?.info;
  if (status === 401) return new AppError('墨墨 Token 无效或已过期，请重新配置。', 401, payload);
  if (status === 429) return new AppError('墨墨接口请求太频繁，请稍后再试。', 429, payload);
  if (code === 'study_data_not_found') return new AppError('墨墨学习数据还没同步，请在 App 中开启自动同步后再试。', 400, payload);
  return new AppError(msg || '墨墨接口暂时不可用，请稍后再试或使用手动导入。', status || 502, payload);
}

function todayScore(item) {
  let score = 10;
  if (!item.is_finished) score += 8;
  if (item.is_new) score += 4;
  if (item.first_response === 'FORGET') score += 10;
  if (item.first_response === 'VAGUE') score += 6;
  return score;
}

function historyScore(record) {
  let score = 4;
  if (record.last_response === 'FORGET') score += 12;
  if (record.last_response === 'VAGUE') score += 8;
  if ((record.study_count ?? 0) <= 2) score += 4;
  if (record.next_study_date) {
    const days = (new Date(record.next_study_date) - new Date()) / 86400000;
    if (days <= 1) score += 6;
    if (days < 0) score += 4;
  }
  return score;
}

export function uniqueWords(words) {
  const seen = new Set();
  return words
    .filter((word) => word.spelling)
    .sort((a, b) => b.score - a.score || a.spelling.localeCompare(b.spelling))
    .filter((word) => {
      const key = word.spelling.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
