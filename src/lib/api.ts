import type { ClassInfo, Student, Exam, ExamTag, MistakeRecord } from "./store";

const API_BASE = "/api";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `API request failed: ${response.status}`);
  }
  if (response.status === 204) {
    return undefined as unknown as T;
  }
  return response.json();
}

export function getClasses(): Promise<ClassInfo[]> {
  return request<ClassInfo[]>('/classes');
}

export function createClass(data: { name: string }): Promise<ClassInfo> {
  return request<ClassInfo>('/classes', { method: 'POST', body: JSON.stringify(data) });
}

export function updateClass(id: string, data: { name: string }): Promise<ClassInfo> {
  return request<ClassInfo>(`/classes/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export function deleteClass(id: string): Promise<void> {
  return request<void>(`/classes/${id}`, { method: 'DELETE' });
}

export function getStudents(classId?: string): Promise<Student[]> {
  const query = classId ? `?class_id=${encodeURIComponent(classId)}` : '';
  return request<Student[]>(`/students${query}`);
}

export function createStudent(data: { name: string; class_id: string }): Promise<Student> {
  return request<Student>('/students', { method: 'POST', body: JSON.stringify(data) });
}

export function updateStudent(id: string, data: { name: string }): Promise<Student> {
  return request<Student>(`/students/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export function deleteStudent(id: string): Promise<void> {
  return request<void>(`/students/${id}`, { method: 'DELETE' });
}

export function getExams(): Promise<Exam[]> {
  return request<Exam[]>('/exams');
}

export function createExam(data: {
  title: string;
  grade: string;
  term: string;
  typeValue: string;
  tags: ExamTag[];
  createdAt: string;
}): Promise<Exam> {
  return request<Exam>('/exams', { method: 'POST', body: JSON.stringify(data) });
}

export function deleteExam(id: string): Promise<void> {
  return request<void>(`/exams/${id}`, { method: 'DELETE' });
}

export function getMistakes(params: { student_id?: string; class_id?: string; exam_id?: string } = {}): Promise<MistakeRecord[]> {
  const query = new URLSearchParams();
  if (params.student_id) query.append('student_id', params.student_id);
  if (params.class_id) query.append('class_id', params.class_id);
  if (params.exam_id) query.append('exam_id', params.exam_id);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<MistakeRecord[]>(`/mistakes${suffix}`);
}

export function updateMistake(id: string, data: Partial<{ wrongCount: number; isMastered: boolean; tags: string[] }>): Promise<MistakeRecord> {
  return request<MistakeRecord>(`/mistakes/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export function saveMistakesBatch(records: Array<{
  studentId: string;
  examId: string;
  qNumber: number;
  tags: string[];
  wrongCount: number;
  isMastered?: boolean;
}>): Promise<{ saved: string[] }> {
  return request<{ saved: string[] }>('/mistakes/batch', { method: 'POST', body: JSON.stringify({ records }) });
}

export function uploadDocx(file: File, examId?: string): Promise<{ id: string; filename: string; original_name: string; exam_id?: string; uploaded_at: string }> {
  const form = new FormData();
  form.append('file', file);
  if (examId) form.append('exam_id', examId);
  return fetch(`${API_BASE}/docx/upload`, { method: 'POST', body: form })
    .then(async response => {
      if (!response.ok) {
        throw new Error(await response.text());
      }
      return response.json();
    });
}

export function listDocx(): Promise<Array<{ id: string; filename: string; original_name: string; exam_id?: string; uploaded_at: string }>> {
  return request(`/docx`);
}

export function deleteDocx(id: string): Promise<void> {
  return request<void>(`/docx/${id}`, { method: 'DELETE' });
}
