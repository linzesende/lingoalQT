// Rex错题宝 - Local data store with localStorage persistence

export interface ClassInfo {
  id: string;
  name: string;
}

export interface Student {
  id: string;
  name: string;
  classId: string;
}

export interface Exam {
  id: string;
  title: string;
  grade: string;
  term: string;
  typeValue: string; // 单元/课次 name
  tags: ExamTag[];
  createdAt: string;
}

export interface ExamTag {
  qNumber: number;
  questionType: string;
  tags: string[]; // knowledge point tags
}

export interface MistakeRecord {
  id: string;
  studentId: string;
  examId: string;
  qNumber: number;
  tags: string[];
  wrongCount: number;
  isMastered: boolean;
}

const STORAGE_KEYS = {
  classes: 'rex_classes',
  students: 'rex_students',
  exams: 'rex_exams',
  mistakes: 'rex_mistakes',
} as const;

function load<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function save<T>(key: string, data: T[]) {
  localStorage.setItem(key, JSON.stringify(data));
}

// Classes
export function getClasses(): ClassInfo[] { return load(STORAGE_KEYS.classes, []); }
export function saveClasses(c: ClassInfo[]) { save(STORAGE_KEYS.classes, c); }

// Students
export function getStudents(): Student[] { return load(STORAGE_KEYS.students, []); }
export function saveStudents(s: Student[]) { save(STORAGE_KEYS.students, s); }
export function getStudentsByClass(classId: string): Student[] {
  return getStudents().filter(s => s.classId === classId);
}

// Exams
export function getExams(): Exam[] { return load(STORAGE_KEYS.exams, []); }
export function saveExams(e: Exam[]) { save(STORAGE_KEYS.exams, e); }

// Mistakes
export function getMistakes(): MistakeRecord[] { return load(STORAGE_KEYS.mistakes, []); }
export function saveMistakes(m: MistakeRecord[]) { save(STORAGE_KEYS.mistakes, m); }
export function getMistakesByStudent(studentId: string): MistakeRecord[] {
  return getMistakes().filter(m => m.studentId === studentId);
}

// ID generator
export function genId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Grade/Term constants
export const GRADES = [
  '小一', '小二', '小三', '小四', '小五', '小六',
  '初一', '初二', '初三',
  '高一', '高二', '高三',
];

export const TERMS = ['春', '夏', '秋', '冬'];

export function getTermSubType(term: string): { label: string; prefix: string } {
  if (term === '春' || term === '秋') return { label: '单元', prefix: '第' };
  return { label: '课次', prefix: '第' };
}
