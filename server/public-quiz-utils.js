'use strict';

function isPublicQuiz(quiz) {
  return !!quiz && quiz.isPublic === true;
}

function buildRecommendedQuizSummaries(quizzes, findOwnerById) {
  const rows = Array.isArray(quizzes) ? quizzes : [];
  const ownerLookup = typeof findOwnerById === 'function' ? findOwnerById : () => null;
  return rows
    .filter(isPublicQuiz)
    .sort((a, b) => (Number(b.plays) || 0) - (Number(a.plays) || 0))
    .slice(0, 6)
    .map((quiz) => ({
      id: String(quiz.id || ''),
      title: String(quiz.title || '').slice(0, 80),
      plays: Math.max(0, Number(quiz.plays) || 0),
      questionCount: Array.isArray(quiz.questions) ? quiz.questions.length : 0,
      ownerName: String(ownerLookup(quiz.ownerId)?.name || 'מנחה').slice(0, 24),
      category: String(quiz.category || 'ידע כללי').slice(0, 40),
    }));
}

module.exports = { isPublicQuiz, buildRecommendedQuizSummaries };
