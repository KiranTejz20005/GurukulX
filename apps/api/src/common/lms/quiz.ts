export interface StoredQuestion {
  id: string;
  text: string;
  options?: string[];
  correctAnswer: string | string[];
  points?: number;
}

export function parseQuestions(
  raw: string | null | undefined,
): StoredQuestion[] {
  try {
    const v: unknown = JSON.parse(raw || '[]');
    return Array.isArray(v) ? (v as StoredQuestion[]) : [];
  } catch {
    return [];
  }
}

const norm = (s: unknown) =>
  (typeof s === 'string'
    ? s
    : typeof s === 'number' || typeof s === 'boolean'
      ? String(s)
      : ''
  )
    .trim()
    .toLowerCase();

function sameAnswer(expected: string | string[], given: unknown): boolean {
  if (Array.isArray(expected)) {
    if (!Array.isArray(given)) return false;
    const a = [...new Set(expected.map(norm))].sort();
    const b = [...new Set(given.map(norm))].sort();
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }
  if (Array.isArray(given)) return false;
  return norm(expected) !== '' && norm(expected) === norm(given);
}

/** Server-side grading against the stored questions. Returns points, never the correct answers. */
export function gradeQuiz(
  questions: StoredQuestion[],
  answers: Record<string, unknown>,
) {
  let totalPoints = 0;
  let score = 0;
  const results: { questionId: string; correct: boolean }[] = [];
  for (const q of questions) {
    const pts = typeof q.points === 'number' && q.points > 0 ? q.points : 10;
    totalPoints += pts;
    const correct = sameAnswer(q.correctAnswer, answers[q.id]);
    if (correct) score += pts;
    results.push({ questionId: q.id, correct });
  }
  const percentage =
    totalPoints > 0 ? Math.round((score / totalPoints) * 100) : 0;
  return { score, totalPoints, percentage, results };
}

/** What a student is allowed to see of a question. */
export function studentQuestion(q: StoredQuestion) {
  return {
    id: q.id,
    text: q.text,
    options: q.options ?? [],
    points: q.points ?? 10,
    multiple: Array.isArray(q.correctAnswer),
  };
}
