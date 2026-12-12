const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { buildRecommendedQuizSummaries } = require('./public-quiz-utils');

const DB_PATH = path.join(__dirname, 'data.json');

function load() {
  try {
    if (!fs.existsSync(DB_PATH)) return seed();
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch {
    return seed();
  }
}
function seed() {
  const data = { users: [], quizzes: [], history: [] };
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
  return data;
}
let data = load();
function save() { fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2)); }

function createUser({ name, email, passwordHash }) {
  const user = { id: uuidv4(), name, email: email.toLowerCase(), passwordHash, avatar: pickAvatar(name), createdAt: new Date().toISOString() };
  data.users.push(user); save(); return publicUser(user);
}
function pickAvatar(name='') {
  const icons = ['🌀','⚡','🔥','🎮','🌈','🚀','👾','🎯','🧠','💎'];
  let s=0; for(const c of name) s+=c.charCodeAt(0);
  return icons[s % icons.length];
}
function publicUser(u) { if(!u) return null; return { id:u.id, name:u.name, email:u.email, avatar:u.avatar, createdAt:u.createdAt }; }
function findUserByEmail(email) { return data.users.find(u => u.email === String(email||'').toLowerCase()); }
function findUserById(id) { return data.users.find(u => u.id === id); }
function listQuizzesByUser(userId) { return data.quizzes.filter(q => q.ownerId === userId).sort((a,b)=> (b.updatedAt||b.createdAt).localeCompare(a.updatedAt||a.createdAt)); }
function getQuiz(id) { return data.quizzes.find(q => q.id === id) || null; }
function saveQuiz({ id, ownerId, title, description, category, isPublic, questions }) {
  const now = new Date().toISOString();
  if (id) {
    const q = data.quizzes.find(x => x.id === id && x.ownerId === ownerId);
    if (q) { q.title=title; q.description=description||''; q.category=String(category||q.category||'ידע כללי').slice(0,40); q.isPublic=isPublic===true; q.questions=questions; q.updatedAt=now; save(); return q; }
  }
  const q = { id: uuidv4(), ownerId, title, description: description||'', category:String(category||'ידע כללי').slice(0,40), isPublic:isPublic===true, questions, createdAt: now, updatedAt: now, plays: 0 };
  data.quizzes.push(q); save(); return q;
}
function deleteQuiz(id, ownerId) {
  const before = data.quizzes.length;
  data.quizzes = data.quizzes.filter(q => !(q.id===id && q.ownerId===ownerId));
  if (data.quizzes.length !== before) save();
  return before !== data.quizzes.length;
}
function duplicateQuiz(id, ownerId) {
  const q = getQuiz(id); if(!q || q.ownerId!==ownerId) return null;
  const copy = { ...JSON.parse(JSON.stringify(q)), id: uuidv4(), title: q.title + ' (עותק)', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), plays: 0 };
  data.quizzes.push(copy); save(); return copy;
}
function incPlays(id) { const q=getQuiz(id); if(q){ q.plays=(q.plays||0)+1; save(); } }
function addHistory(entry) { data.history.unshift({ id: uuidv4(), ...entry, createdAt: new Date().toISOString() }); data.history = data.history.slice(0,200); save(); return entry; }
function listHistoryByUser(userId) { return data.history.filter(h => h.ownerId === userId).slice(0,30); }
function recommendedQuizzes() {
  return buildRecommendedQuizSummaries(data.quizzes, findUserById);
}

module.exports = { createUser, publicUser, findUserByEmail, findUserById, listQuizzesByUser, getQuiz, saveQuiz, deleteQuiz, duplicateQuiz, incPlays, addHistory, listHistoryByUser, recommendedQuizzes };
