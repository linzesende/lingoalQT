import { useState, useEffect } from "react";
import { PenLine, CheckCircle2 } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Exam, MistakeRecord, ClassInfo, Student } from "@/lib/store";
import { getExams, getClasses, getStudents, saveMistakesBatch } from "@/lib/api";

interface GradeResult {
  studentName: string;
  wrongs: { qNumber: number; tags: string[] }[];
  skipped: number[];
}

function parseStandardAnswers(text: string): Map<number, string> {
  const answers = new Map<number, string>();
  const lines = text.split("\n");
  let currentQ = 0;
  for (const line of lines) {
    const headingMatch = line.match(/^#{1,3}\s*(\d+)/);
    const dashMatch = line.match(/^-\s*(\d+)\.\s*(.*)/);
    if (headingMatch) {
      currentQ = parseInt(headingMatch[1]);
      const rest = line.replace(/^#{1,3}\s*\d+\.?\s*/, "").trim();
      if (rest) answers.set(currentQ, rest);
    } else if (dashMatch) {
      answers.set(parseInt(dashMatch[1]), dashMatch[2].trim());
    } else if (currentQ && line.trim()) {
      const prev = answers.get(currentQ) || "";
      answers.set(currentQ, (prev + "\n" + line.trim()).trim());
    }
  }
  return answers;
}

function parseBatchAnswers(text: string): Map<string, Map<number, string>> {
  const students = new Map<string, Map<number, string>>();
  let currentStudent = "";
  let currentQ = 0;

  for (const line of text.split("\n")) {
    const studentMatch = line.match(/^#\s*(.+)/);
    if (studentMatch) {
      currentStudent = studentMatch[1].trim();
      students.set(currentStudent, new Map());
      currentQ = 0;
      continue;
    }
    if (!currentStudent) continue;
    const map = students.get(currentStudent)!;
    const qMatch = line.match(/^-?\s*(\d+)\.\s*(.*)/);
    if (qMatch) {
      currentQ = parseInt(qMatch[1]);
      map.set(currentQ, qMatch[2].trim());
    } else if (currentQ && line.trim()) {
      const prev = map.get(currentQ) || "";
      map.set(currentQ, (prev + " " + line.trim()).trim());
    }
  }
  return students;
}

function gradeAnswers(
  standard: Map<number, string>,
  studentAnswers: Map<string, Map<number, string>>,
  examTags: { qNumber: number; tags: string[] }[]
): GradeResult[] {
  const tagMap = new Map(examTags.map(t => [t.qNumber, t.tags]));
  const results: GradeResult[] = [];

  studentAnswers.forEach((answers, name) => {
    const wrongs: { qNumber: number; tags: string[] }[] = [];
    const skipped: number[] = [];

    standard.forEach((correctAns, qNum) => {
      const studentAns = answers.get(qNum);
      if (!studentAns || studentAns.trim() === "") {
        skipped.push(qNum);
        return;
      }
      if (studentAns.trim().toLowerCase() !== correctAns.trim().toLowerCase()) {
        wrongs.push({ qNumber: qNum, tags: tagMap.get(qNum) || [] });
      }
    });

    results.push({ studentName: name, wrongs, skipped });
  });

  return results;
}

export default function AnswersPage() {
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedExamId, setSelectedExamId] = useState("");
  const [standardText, setStandardText] = useState("");
  const [batchText, setBatchText] = useState("");
  const [results, setResults] = useState<GradeResult[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);

  useEffect(() => {
    getClasses().then(setClasses);
    getExams().then(setExams);
  }, []);

  const selectedExam = exams.find(e => e.id === selectedExamId);

  const runGrading = () => {
    const standard = parseStandardAnswers(standardText);
    const batch = parseBatchAnswers(batchText);
    const examTags = selectedExam?.tags.map(t => ({ qNumber: t.qNumber, tags: t.tags })) || [];
    const res = gradeAnswers(standard, batch, examTags);
    setResults(res);
    setSaved(false);
  };

  const saveResults = async () => {
    if (!results || !selectedExamId || !selectedClassId) return;
    const students = await getStudents(selectedClassId);
    const records = [] as Array<{
      studentId: string;
      examId: string;
      qNumber: number;
      tags: string[];
      wrongCount: number;
      isMastered: boolean;
    }>;

    for (const r of results) {
      const student = students.find(s => s.name === r.studentName);
      if (!student) continue;
      for (const w of r.wrongs) {
        records.push({
          studentId: student.id,
          examId: selectedExamId,
          qNumber: w.qNumber,
          tags: w.tags,
          wrongCount: 1,
          isMastered: false,
        });
      }
    }

    if (records.length > 0) {
      await saveMistakesBatch(records);
    }
    setSaved(true);
  };

  return (
    <div className="min-h-screen">
      <PageHeader
        title="答案录入"
        description="批量对比标准答案与学生答案，自动生成错题记录"
        icon={<PenLine size={20} />}
      />

      <div className="px-8 pb-8 space-y-6">
        {/* Selectors */}
        <div className="flex items-center gap-4">
          <Select value={selectedClassId} onValueChange={setSelectedClassId}>
            <SelectTrigger className="w-44"><SelectValue placeholder="选择班级" /></SelectTrigger>
            <SelectContent>{classes.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={selectedExamId} onValueChange={setSelectedExamId}>
            <SelectTrigger className="w-56"><SelectValue placeholder="选择试卷" /></SelectTrigger>
            <SelectContent>{exams.map(e => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}</SelectContent>
          </Select>
        </div>

        {/* Input areas */}
        <div className="grid grid-cols-2 gap-6">
          <div>
            <label className="text-sm font-medium mb-2 block">① 标准答案 (Markdown)</label>
            <Textarea value={standardText} onChange={e => setStandardText(e.target.value)}
              placeholder={`# 1. was\n# 2. have been\n# 3. is going to`}
              rows={12} className="font-mono text-sm" />
          </div>
          <div>
            <label className="text-sm font-medium mb-2 block">② 全班答案 (# 姓名 为切分锚点)</label>
            <Textarea value={batchText} onChange={e => setBatchText(e.target.value)}
              placeholder={`# 张三\n- 1. was\n- 2. has been\n- 3. will\n\n# 李四\n- 1. were\n- 2. have been`}
              rows={12} className="font-mono text-sm" />
          </div>
        </div>

        <Button onClick={runGrading} disabled={!standardText.trim() || !batchText.trim()}>
          <CheckCircle2 size={16} className="mr-1" />开始批改
        </Button>

        {/* Results */}
        {results && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold">批改结果</h3>
              <Button onClick={saveResults} disabled={saved || !selectedClassId || !selectedExamId} size="sm">
                {saved ? "✓ 已保存" : "保存到错题库"}
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {results.map((r, i) => (
                <Card key={i} className="p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-medium text-sm">{r.studentName}</span>
                    <Badge variant={r.wrongs.length === 0 ? "default" : "destructive"}>
                      {r.wrongs.length === 0 ? "全对" : `错 ${r.wrongs.length} 题`}
                    </Badge>
                  </div>
                  {r.wrongs.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {r.wrongs.map(w => (
                        <span key={w.qNumber} className="text-xs px-1.5 py-0.5 rounded bg-destructive/10 text-destructive">
                          第{w.qNumber}题{w.tags.length > 0 && `: ${w.tags.join(", ")}`}
                        </span>
                      ))}
                    </div>
                  )}
                  {r.skipped.length > 0 && (
                    <p className="text-xs text-muted-foreground mt-1">跳过: 第{r.skipped.join(", ")}题</p>
                  )}
                </Card>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
