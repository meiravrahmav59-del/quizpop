// Import a complete quiz from pasted text: ChatGPT/Claude output, markdown,
// numbered lists, pipe-separated tables, or a JSON array. The parser is
// intentionally forgiving — the host can paste almost any readable quiz shape
// and fix the odd field afterwards in the builder.

const HEB_LETTERS = { 'א': 0, 'ב': 1, 'ג': 2, 'ד': 3, 'ה': 4, 'ו': 5 }
const LAT_LETTERS = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 5 }
const MAX_OPTIONS = 4

const CORRECT_DECL = /^(?:תשובה\s*נכונה|התשובה\s*הנכונה|התשובה|נכון|correct(?:\s*answer)?|answer)\s*[:\-–—]\s*(.+)$/i
const QUESTION_PREFIX = /^(?:#{1,6}\s*)?(?:\*\*)?(?:שאלה|שאלה\s*מס'?|q(?:uestion)?)\s*[#\d]*\s*[.:)\-–—]\s*/i
const NUMBER_PREFIX = /^(?:#{1,6}\s*)?(?:\*\*)?(\d{1,3})\s*[.)\-–—:]\s*/i
const OPTION_PREFIX = /^(?:[-*•▪◦]|\(?[א-ו]\)?[.)\-–—]|\(?[A-Fa-f]\)?[.)\-–—]|\(?\d{1,2}\)?[.)\-–—])\s*/
const CORRECT_MARK = /(?:\(\s*נכון\s*\)|\[\s*נכון\s*\]|\(\s*correct\s*\)|✓|✔|✅|\*+\s*$)/i
const EXPLANATION_DECL = /^(?:הסבר|explanation|הערה)\s*[:\-–—]\s*(.+)$/i

function stripMarkdown(value) {
  return String(value ?? '')
    .replace(/```[a-zA-Z]*\n?/g, '')
    .replace(/```/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^[\s>*•\-–—]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanOptionText(value) {
  return stripMarkdown(value)
    .replace(/\s*(?:\(\s*נכון\s*\)|\[\s*נכון\s*\]|\(\s*correct\s*\))\s*$/i, '')
    .replace(/\s*[✓✔✅]+\s*$/, '')
    .replace(/\s*\*+\s*$/, '')
    .trim()
}

function isMarkedCorrect(raw) {
  const text = String(raw ?? '')
  if (CORRECT_MARK.test(text)) return true
  return /^\s*[✓✔✅]/.test(text)
}

function matchCorrectValue(value, options, rawText) {
  const raw = stripMarkdown(value).replace(/[.():]/g, '').trim()
  if (!raw) return -1
  const lower = raw.toLowerCase()
  // A letter such as א / ב / A / B
  if (raw.length === 1) {
    if (Object.prototype.hasOwnProperty.call(HEB_LETTERS, raw)) return HEB_LETTERS[raw]
    if (Object.prototype.hasOwnProperty.call(LAT_LETTERS, lower)) return LAT_LETTERS[lower]
  }
  // A 1-based index, as in "תשובה נכונה: 2"
  const numeric = Number(lower)
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= options.length) return numeric - 1
  // The exact option text
  const exact = options.findIndex((option) => option.text.toLowerCase() === raw.toLowerCase())
  if (exact >= 0) return exact
  // An option text contained in the declaration (or the reverse)
  const partial = options.findIndex((option) => option.text && (raw.toLowerCase().includes(option.text.toLowerCase()) || option.text.toLowerCase().includes(raw.toLowerCase())))
  if (partial >= 0) return partial
  // A digit inside the line, e.g. "התשובה הנכונה היא 3"
  const embedded = String(rawText || '').match(/\d+/)
  if (embedded) {
    const n = Number(embedded[0])
    if (n >= 1 && n <= options.length) return n - 1
  }
  return -1
}

function normalizeOptions(rawOptions) {
  const options = []
  for (const raw of rawOptions) {
    const text = cleanOptionText(raw.text)
    if (!text) continue
    options.push({ text, correct: !!raw.correct })
  }
  if (!options.length) return []
  let correctIndex = options.findIndex((option) => option.correct)
  if (correctIndex < 0) correctIndex = 0
  // Keep at most four options; never drop the correct one.
  let kept = options.slice(0, MAX_OPTIONS)
  if (correctIndex >= MAX_OPTIONS) {
    kept = [options[correctIndex], ...options.filter((_, i) => i !== correctIndex).slice(0, MAX_OPTIONS - 1)]
    correctIndex = 0
  }
  return kept.map((option, index) => ({ text: option.text.slice(0, 140), correct: index === correctIndex }))
}

function parsePipeLine(line) {
  const parts = line.split('|').map((part) => stripMarkdown(part)).filter(Boolean)
  if (parts.length < 3) return null
  const question = parts[0].replace(NUMBER_PREFIX, '')
  let correctRaw = null
  let optionParts = parts.slice(1)
  const last = optionParts[optionParts.length - 1]
  const looksLikeAnswer = last && (/^(?:[א-וa-f]|\d{1,2})$/i.test(last) || /^(?:תשובה|נכון|correct|answer)/i.test(last))
  if (looksLikeAnswer) { correctRaw = last; optionParts = optionParts.slice(0, -1) }
  if (optionParts.length < 2) return null
  const options = optionParts.map((text) => ({ text, correct: false }))
  if (correctRaw) {
    const index = matchCorrectValue(correctRaw, options, correctRaw)
    if (index >= 0) options[index].correct = true
  }
  return { type: 'classic', text: question, options, timeLimit: 20, points: 1000 }
}

function parseBlock(block) {
  const lines = block.map((line) => line.trim()).filter(Boolean)
  if (!lines.length) return null

  // A single pipe-separated line is a compact table row.
  if (lines.length === 1 && lines[0].includes('|')) return parsePipeLine(lines[0])

  let question = ''
  const rawOptions = []
  let correctIndex = -1
  let explanation = ''

  for (const originalLine of lines) {
    let line = originalLine
    const correctDecl = line.match(CORRECT_DECL)
    if (correctDecl) {
      correctIndex = matchCorrectValue(correctDecl[1], rawOptions.map((option) => ({ text: cleanOptionText(option.text) })), line)
      continue
    }
    const explanationDecl = line.match(EXPLANATION_DECL)
    if (explanationDecl) { explanation = stripMarkdown(explanationDecl[1]).slice(0, 300); continue }
    if (!question) {
      question = stripMarkdown(line).replace(QUESTION_PREFIX, '').replace(NUMBER_PREFIX, '')
      continue
    }
    if (OPTION_PREFIX.test(line)) {
      rawOptions.push({ text: line.replace(OPTION_PREFIX, '').replace(/^\s*[-–—]\s*/, ''), correct: isMarkedCorrect(line) })
      continue
    }
    if (/^[-–—]{3,}$/.test(line)) continue
    // An unlabelled second line right after the question belongs to the question.
    if (!rawOptions.length) question = `${question} ${stripMarkdown(line)}`.trim()
    else rawOptions[rawOptions.length - 1].text += ` ${stripMarkdown(line)}`
  }

  if (!question) return null
  if (!rawOptions.length) return null
  if (correctIndex >= 0) rawOptions.forEach((option, index) => { option.correct = index === correctIndex })
  const options = normalizeOptions(rawOptions)
  if (options.length < 2) return null
  return { type: 'classic', text: question.slice(0, 220), options, timeLimit: 20, points: 1000, explanation }
}

function fromJsonValue(questions) {
  const list = Array.isArray(questions) ? questions : Array.isArray(questions?.questions) ? questions.questions : null
  if (!list) return []
  const parsed = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const text = stripMarkdown(item.question ?? item.text ?? item.שאלה ?? item.title ?? '')
    if (!text) continue
    const type = item.type === 'courtroom' ? 'courtroom' : 'classic'
    if (type === 'courtroom') {
      parsed.push({ type, text: text.slice(0, 220), options: [], timeLimit: 20, points: 0 })
      continue
    }
    const sourceOptions = item.options ?? item.answers ?? item.תשובות ?? []
    let rawOptions = []
    if (Array.isArray(sourceOptions)) {
      rawOptions = sourceOptions.map((option, index) => {
        if (option && typeof option === 'object') {
          return { text: String(option.text ?? option.answer ?? option.label ?? ''), correct: option.correct === true || option.isCorrect === true }
        }
        const optionText = String(option ?? '')
        const marked = /^\s*[✓✔✅*]/.test(optionText)
        return { text: optionText.replace(/^\s*[✓✔✅*]\s*/, ''), correct: marked }
      })
    }
    const correctIndex = item.correctIndex ?? item.correct ?? item.answerIndex
    const correctText = item.correctAnswer ?? item.answer
    if (Number.isInteger(correctIndex) && rawOptions[correctIndex]) rawOptions.forEach((option, index) => { option.correct = index === correctIndex })
    else if (typeof correctIndex === 'string' && rawOptions.length) {
      const index = matchCorrectValue(correctIndex, rawOptions.map((option) => ({ text: cleanOptionText(option.text) })), correctIndex)
      if (index >= 0) rawOptions.forEach((option, i) => { option.correct = i === index })
    } else if (typeof correctText === 'string' && rawOptions.length) {
      const index = matchCorrectValue(correctText, rawOptions.map((option) => ({ text: cleanOptionText(option.text) })), correctText)
      if (index >= 0) rawOptions.forEach((option, i) => { option.correct = i === index })
    }
    const options = normalizeOptions(rawOptions)
    if (options.length < 2) continue
    parsed.push({
      type: 'classic', text: text.slice(0, 220), options,
      timeLimit: [10, 15, 20, 30, 45, 60].includes(Number(item.timeLimit)) ? Number(item.timeLimit) : 20,
      points: [500, 1000, 2000].includes(Number(item.points)) ? Number(item.points) : 1000,
      explanation: String(item.explanation ?? '').slice(0, 300),
    })
  }
  return parsed
}

export function parseQuizText(rawText) {
  const text = String(rawText ?? '').replace(/\r\n?/g, '\n').trim()
  const result = { title: '', questions: [], warnings: [], skipped: 0 }
  if (!text) { result.warnings.push('לא הודבק טקסט.'); return result }

  // 1) JSON (object or array), possibly inside a markdown code fence.
  const unfenced = text.replace(/^```(?:json|js|javascript)?\s*/i, '').replace(/```\s*$/, '').trim()
  if (/^[[{]/.test(unfenced)) {
    try {
      const data = JSON.parse(unfenced)
      if (data && !Array.isArray(data) && typeof data.title === 'string') result.title = stripMarkdown(data.title).slice(0, 80)
      const questions = fromJsonValue(data)
      if (questions.length) { result.questions = questions; return result }
      result.warnings.push('ה־JSON לא הכיל שאלות קריאות.');
    } catch {
      result.warnings.push('ה־JSON לא תקין — מנסה לפענח כטקסט חופשי.');
    }
  }

  // 2) Blank-line separated blocks first (typical ChatGPT output).
  let blocks = text.split(/\n\s*\n+/).map((block) => block.split('\n'))

  // 3) If that produced a single long block, split on explicit question markers
  //    (שאלה / Q / #) or on numbered lines once the options are lettered.
  if (blocks.length <= 1) {
    const lines = text.split('\n')
    const split = []
    let current = []
    let letterOptions = false
    for (const line of lines) {
      if (/^\(?[א-וA-Fa-f]\)?[.)\-–—]\s+\S/.test(line)) letterOptions = true
      const explicitMarker = QUESTION_PREFIX.test(line)
      const numberedStart = /^\s*\d{1,3}\s*[.)]\s+\S/.test(line) && letterOptions
      if ((explicitMarker || numberedStart) && current.length > 1) {
        split.push(current); current = [line]
      } else {
        current.push(line)
      }
    }
    if (current.length) split.push(current)
    if (split.length > 1) blocks = split
  }

  for (const block of blocks) {
    const parsed = parseBlock(block)
    if (parsed) result.questions.push(parsed)
    else if (block.join('').trim()) result.skipped += 1
  }

  if (!result.questions.length) result.warnings.push('לא זוהו שאלות. נסה מבנה של שורה לשאלה ושורות עם א. ב. ג. ד. לתשובות.')
  return result
}

export const QUIZ_IMPORT_EXAMPLE = `1. מהי עיר הבירה של ישראל?
א. תל אביב
ב. ירושלים ✓
ג. חיפה
ד. באר שבע

2. כמה כוכבי לכת במערכת השמש?
א. 7
ב. 8
ג. 9
ד. 10
תשובה נכונה: ב`
