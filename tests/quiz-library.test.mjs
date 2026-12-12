import assert from 'node:assert/strict';
import { makeSavedQuizRecord, upsertSavedQuiz } from '../client/src/quiz-library.js';

const sourceQuestions = [{ type: 'classic', text: 'שאלה?', options: [{ text: 'א', correct: true }, { text: 'ב', correct: false }] }];
const first = makeSavedQuizRecord({ id: 'q1', name: '  חידון בדיקה  ', description: 'תיאור', category: 'מדע', questions: sourceQuestions, played: 3 });
assert.equal(first.name, 'חידון בדיקה');
assert.equal(first.category, 'מדע');
assert.equal(first.count, 1);
assert.equal(first.questions.length, 1, 'blank editor rows are not saved as playable questions');
assert.equal(first.isPublic, false, 'local records are private by default');
assert.equal(first.played, 3);
assert.notEqual(first.questions, sourceQuestions);
assert.notEqual(first.questions[0].options, sourceQuestions[0].options);
sourceQuestions[0].options[0].text = 'שונה';
assert.equal(first.questions[0].options[0].text, 'א', 'saved questions are deep-copied');

const updated = makeSavedQuizRecord({ id: 'q1', name: 'חידון מתוקן', questions: first.questions, played: 4 });
const inserted = upsertSavedQuiz([first], updated);
assert.equal(inserted.length, 1, 'editing an existing quiz does not create duplicates');
assert.equal(inserted[0].name, 'חידון מתוקן');
const second = makeSavedQuizRecord({ id: 'q2', name: 'חידון נוסף', questions: first.questions });
const added = upsertSavedQuiz(inserted, second);
assert.deepEqual(added.map((q) => q.id), ['q2', 'q1']);
assert.throws(() => makeSavedQuizRecord({ id: 'bad', name: ' ', questions: first.questions }), /שם לחידון/);
assert.throws(() => makeSavedQuizRecord({ id: 'bad', name: 'ריק', questions: [] }), /לפחות שאלה אחת/);
assert.throws(() => makeSavedQuizRecord({ id: 'bad', name: 'שאלה ריקה', questions: [{ text:'', options:[] }] }), /לפחות שאלה אחת/);
console.log('PASS local quiz library: private-by-default saves, deep copy, edit/upsert, validation, and ordering.');
