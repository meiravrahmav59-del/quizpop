import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuizText, QUIZ_IMPORT_EXAMPLE } from '../client/src/quizImport.js';
import { CHANUKAH_QUIZ, DEFAULT_LIBRARY } from '../client/src/chanukahQuiz.js';

const correctIndexes = (question) => question.options.flatMap((option, index) => (option.correct ? [index] : []));

test('parses the built-in Hebrew example', () => {
  const result = parseQuizText(QUIZ_IMPORT_EXAMPLE);
  assert.equal(result.questions.length, 2);
  assert.equal(result.questions[0].text, 'מהי עיר הבירה של ישראל?');
  assert.deepEqual(result.questions[0].options.map((option) => option.text), ['תל אביב', 'ירושלים', 'חיפה', 'באר שבע']);
  assert.deepEqual(correctIndexes(result.questions[0]), [1]);
  assert.deepEqual(correctIndexes(result.questions[1]), [1]);
});

test('understands a "תשובה נכונה" declaration by letter and by index', () => {
  const byLetter = parseQuizText('מהו 2+2?\nא. 3\nב. 4\nג. 5\nתשובה נכונה: ב');
  assert.deepEqual(correctIndexes(byLetter.questions[0]), [1]);
  const byNumber = parseQuizText('מהו 3+3?\n1. 5\n2. 6\n3. 7\nהתשובה הנכונה: 2');
  assert.deepEqual(correctIndexes(byNumber.questions[0]), [1]);
});

test('reads English markdown with asterisk and letter answers', () => {
  const result = parseQuizText('Q1: Capital of France?\nA) Paris *\nB) Rome\nC) Madrid\n\nQ2: 5+5?\nA) 9\nB) 10\nCorrect Answer: B');
  assert.equal(result.questions.length, 2);
  assert.deepEqual(correctIndexes(result.questions[0]), [0]);
  assert.deepEqual(correctIndexes(result.questions[1]), [1]);
});

test('reads a pipe-separated row with a 1-based answer index', () => {
  const result = parseQuizText('מהו הצבע של השמיים? | אדום | כחול | ירוק | 2');
  assert.equal(result.questions.length, 1);
  assert.deepEqual(result.questions[0].options.map((option) => option.text), ['אדום', 'כחול', 'ירוק']);
  assert.deepEqual(correctIndexes(result.questions[0]), [1]);
});

test('parses JSON arrays with options objects and direct answer text', () => {
  const result = parseQuizText(JSON.stringify([
    { question: '2+2?', options: ['3', '4', '5'], correctIndex: 1 },
    { question: 'מים רותחים ב־?', options: [{ text: '50' }, { text: '100', correct: true }] },
  ]));
  assert.equal(result.questions.length, 2);
  assert.deepEqual(correctIndexes(result.questions[0]), [1]);
  assert.deepEqual(correctIndexes(result.questions[1]), [1]);
});

test('keeps courtroom questions from JSON', () => {
  const result = parseQuizText(JSON.stringify([{ type: 'courtroom', text: 'מי לקח את העוגה?' }]));
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].type, 'courtroom');
  assert.deepEqual(result.questions[0].options, []);
});

test('marks the first option when the source has no correct marker', () => {
  const result = parseQuizText('שאלה בלי סימון?\nא. ראשונה\nב. שנייה\nג. שלישית');
  assert.equal(result.questions.length, 1);
  assert.deepEqual(correctIndexes(result.questions[0]), [0]);
});

test('never loses the correct option when more than four are supplied', () => {
  const result = parseQuizText('בחר את הנכונה\nא. 1\nב. 2\nג. 3\nד. 4\nה. 5 ✓');
  assert.equal(result.questions[0].options.length, 4);
  assert.deepEqual(correctIndexes(result.questions[0]), [0]);
  assert.equal(result.questions[0].options[0].text, '5');
});

test('strips markdown emphasis from the question text', () => {
  const result = parseQuizText('**שאלה 1**: מהי בירת צרפת?\n- פריז ✓\n- רומא');
  assert.equal(result.questions[0].text, 'מהי בירת צרפת?');
});

test('reports unparsable text instead of inventing questions', () => {
  const result = parseQuizText('סתם פסקה בלי שום שאלה או תשובות');
  assert.equal(result.questions.length, 0);
  assert.ok(result.warnings.length > 0);
});

test('the built-in Chanukah quiz has 36 trivia questions plus 3 courtroom interludes', () => {
  assert.equal(CHANUKAH_QUIZ.questions.length, 39);
  assert.equal(CHANUKAH_QUIZ.questions.filter((question) => question.type === 'courtroom').length, 3);
  assert.equal(CHANUKAH_QUIZ.questions.filter((question) => question.type !== 'courtroom').length, 36);
  assert.equal(CHANUKAH_QUIZ.count, 39);
  assert.ok(DEFAULT_LIBRARY.some((quiz) => quiz.id === CHANUKAH_QUIZ.id));
});

test('every Chanukah question has exactly one correct answer and readable options', () => {
  for (const question of CHANUKAH_QUIZ.questions) {
    if (question.type === 'courtroom') {
      assert.deepEqual(question.options, []);
      assert.ok(question.text.trim().length > 3);
      continue;
    }
    assert.equal(question.options.length, 4, question.text);
    assert.equal(question.options.filter((option) => option.correct).length, 1, question.text);
    assert.ok(question.options.every((option) => option.text.trim().length > 0), question.text);
    assert.equal(question.points, 1000);
  }
});

test('the courtroom interludes sit in the middle of the quiz, not at its edges', () => {
  const positions = CHANUKAH_QUIZ.questions
    .map((question, index) => (question.type === 'courtroom' ? index : -1))
    .filter((index) => index >= 0);
  assert.deepEqual(positions, [9, 19, 29]);
});
