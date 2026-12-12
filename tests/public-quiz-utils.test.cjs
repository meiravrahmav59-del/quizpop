'use strict';
const assert = require('node:assert/strict');
const { buildRecommendedQuizSummaries, isPublicQuiz } = require('../server/public-quiz-utils');
const all = [
  { id:'private', title:'פרטי', ownerId:'u1', questions:[{}], plays:999 },
  { id:'public-old', title:'ציבורי ותיק', ownerId:'u1', questions:[{},{}], plays:2, isPublic:true },
  { id:'public-new', title:'ציבורי פופולרי', ownerId:'u2', questions:[{}], plays:15, isPublic:true },
];
assert.equal(isPublicQuiz(all[0]), false, 'legacy records without an explicit public flag remain private');
assert.equal(isPublicQuiz(all[1]), true);
const summaries = buildRecommendedQuizSummaries(all, (id) => ({ name: id === 'u2' ? 'מנחה ב׳' : 'מנחה א׳' }));
assert.deepEqual(summaries.map((item) => item.id), ['public-new','public-old']);
assert.equal(summaries[0].ownerName, 'מנחה ב׳');
assert.equal(summaries[0].questionCount, 1);
assert.ok(!JSON.stringify(summaries).includes('private'), 'private quiz details are excluded from discovery summaries');
console.log('PASS public quiz privacy: only explicitly published sets appear in recommendations.');
