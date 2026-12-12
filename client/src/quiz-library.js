// Local quiz library helpers. Storage is deliberately private to this browser
// until a reviewed public-sharing and account flow is implemented.
export function makeSavedQuizRecord({ id, name, description = '', category = 'ידע כללי', questions = [], played = 0 }) {
  const safeQuestions = Array.isArray(questions) ? questions.map((question) => ({
    ...question,
    options: Array.isArray(question?.options) ? question.options.map((option) => ({ ...option })) : [],
  })).filter((question) => String(question?.text || '').trim() && (question.type === 'courtroom' || question.options.filter((option) => String(option?.text || '').trim()).length >= 2)) : [];
  const safeName = String(name || '').trim().slice(0, 80);
  if (!safeName) throw new Error('חסר שם לחידון.');
  if (safeQuestions.length < 1) throw new Error('צריך לפחות שאלה אחת כדי לשמור חידון.');
  return {
    id: String(id || '').trim(),
    name: safeName,
    description: String(description || '').trim().slice(0, 280),
    category: String(category || 'ידע כללי').trim().slice(0, 40),
    isPublic: false,
    count: safeQuestions.length,
    played: Math.max(0, Math.floor(Number(played) || 0)),
    questions: safeQuestions,
  };
}

export function upsertSavedQuiz(list, record) {
  const current = Array.isArray(list) ? list : [];
  const index = current.findIndex((item) => item?.id === record.id);
  if (index < 0) return [record, ...current];
  return current.map((item, i) => i === index ? record : item);
}
