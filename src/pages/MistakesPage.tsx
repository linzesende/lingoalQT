import { useState, useEffect } from "react";
import { AlertTriangle, Plus, Minus, CheckCircle } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ClassInfo, Student, Exam, MistakeRecord } from "@/lib/store";
import { getClasses, getStudents, getMistakes, updateMistake, getExams } from "@/lib/api";

export default function MistakesPage() {
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [showMastered, setShowMastered] = useState(false);
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);

  useEffect(() => {
    getClasses().then(setClasses);
    getExams().then(setExams);
    getMistakes().then(setMistakes);
  }, []);

  useEffect(() => {
    if (!selectedClassId) {
      setStudents([]);
      setSelectedStudentId("");
      return;
    }
    getStudents(selectedClassId).then(setStudents);
  }, [selectedClassId]);

  const examMap = new Map(exams.map(e => [e.id, e]));

  const studentMistakes = mistakes
    .filter(m => m.studentId === selectedStudentId)
    .filter(m => showMastered || !m.isMastered);

  const tagGroups = new Map<string, MistakeRecord[]>();
  studentMistakes.forEach(m => {
    if (m.tags.length === 0) {
      const key = "未标注";
      tagGroups.set(key, [...(tagGroups.get(key) || []), m]);
    }
    m.tags.forEach(tag => {
      tagGroups.set(tag, [...(tagGroups.get(tag) || []), m]);
    });
  });

  const handleUpdateMistake = async (id: string, updates: Partial<MistakeRecord>) => {
    const updatedMistake = await updateMistake(id, {
      wrongCount: updates.wrongCount,
      isMastered: updates.isMastered,
      tags: updates.tags,
    });
    setMistakes(prev => prev.map(m => m.id === id ? { ...m, ...updatedMistake } : m));
  };

  return (
    <div className="min-h-screen">
      <PageHeader
        title="错题库"
        description="以考点标签为核心，追踪每位学生的知识薄弱项"
        icon={<AlertTriangle size={20} />}
      />

      <div className="px-8 pb-8">
        {/* Filters */}
        <div className="flex items-center gap-4 mb-6">
          <Select value={selectedClassId} onValueChange={v => { setSelectedClassId(v); setSelectedStudentId(""); }}>
            <SelectTrigger className="w-44"><SelectValue placeholder="选择班级" /></SelectTrigger>
            <SelectContent>{classes.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={selectedStudentId} onValueChange={setSelectedStudentId} disabled={!selectedClassId}>
            <SelectTrigger className="w-36"><SelectValue placeholder="选择学生" /></SelectTrigger>
            <SelectContent>{students.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
          <div className="flex items-center gap-2 ml-auto">
            <span className="text-xs text-muted-foreground">显示已掌握</span>
            <Switch checked={showMastered} onCheckedChange={setShowMastered} />
          </div>
        </div>

        {!selectedStudentId ? (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
            <AlertTriangle size={40} className="mb-3 opacity-30" />
            <p className="text-sm">请先选择班级和学生</p>
          </div>
        ) : studentMistakes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
            <CheckCircle size={40} className="mb-3 opacity-30" />
            <p className="text-sm">{showMastered ? "暂无错题记录" : "太棒了，没有未掌握的错题！"}</p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Tag tree */}
            {Array.from(tagGroups.entries()).sort((a, b) => b[1].length - a[1].length).map(([tag, records]) => (
              <div key={tag}>
                <div className="flex items-center gap-2 mb-3">
                  <Badge variant="secondary" className="text-sm px-3 py-1">{tag}</Badge>
                  <span className="text-xs text-muted-foreground">共 {records.length} 条</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 ml-4">
                  {records.map(record => {
                    const exam = examMap.get(record.examId);
                    return (
                      <Card key={record.id} className={`p-4 transition-opacity ${record.isMastered ? "opacity-50" : ""}`}>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs text-muted-foreground">{exam?.title || "未知试卷"} · 第{record.qNumber}题</span>
                          <Button
                            variant={record.isMastered ? "default" : "outline"}
                            size="sm"
                            className="h-6 text-xs"
                            onClick={() => handleUpdateMistake(record.id, { isMastered: !record.isMastered })}
                          >
                            {record.isMastered ? "已掌握" : "标记掌握"}
                          </Button>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">错误次数</span>
                          <div className="flex items-center gap-1 ml-auto">
                            <Button variant="ghost" size="icon" className="h-6 w-6"
                              onClick={() => handleUpdateMistake(record.id, { wrongCount: Math.max(1, record.wrongCount - 1) })}>
                              <Minus size={12} />
                            </Button>
                            <span className="font-display font-bold text-lg min-w-[2ch] text-center text-destructive">
                              {record.wrongCount}
                            </span>
                            <Button variant="ghost" size="icon" className="h-6 w-6"
                              onClick={() => handleUpdateMistake(record.id, { wrongCount: record.wrongCount + 1 })}>
                              <Plus size={12} />
                            </Button>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
