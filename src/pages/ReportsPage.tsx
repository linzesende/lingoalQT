import { useState, useMemo, useEffect } from "react";
import { BarChart3 } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import type { ClassInfo, Student, Exam, MistakeRecord } from "@/lib/store";
import { getClasses, getStudents, getMistakes, getExams } from "@/lib/api";

export default function ReportsPage() {
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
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

  // Class-level: high-frequency error tags across all students in class
  const classReport = useMemo(() => {
    if (!selectedClassId) return [];
    const classStudentIds = new Set(students.map(s => s.id));
    const tagCounts = new Map<string, number>();
    mistakes
      .filter(m => classStudentIds.has(m.studentId) && !m.isMastered)
      .forEach(m => m.tags.forEach(tag => tagCounts.set(tag, (tagCounts.get(tag) || 0) + m.wrongCount)));
    return Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);
  }, [selectedClassId, mistakes]);

  // Student-level: radar chart data
  const studentReport = useMemo(() => {
    if (!selectedStudentId) return [];
    const tagCounts = new Map<string, number>();
    mistakes
      .filter(m => m.studentId === selectedStudentId && !m.isMastered)
      .forEach(m => m.tags.forEach(tag => tagCounts.set(tag, (tagCounts.get(tag) || 0) + m.wrongCount)));
    return Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count, fullMark: Math.max(...Array.from(tagCounts.values()), 5) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [selectedStudentId, mistakes]);

  return (
    <div className="min-h-screen">
      <PageHeader
        title="报告系统"
        description="班级高频错误黑榜 + 个人考点缺陷雷达图"
        icon={<BarChart3 size={20} />}
      />

      <div className="px-8 pb-8">
        <div className="flex items-center gap-4 mb-6">
          <Select value={selectedClassId} onValueChange={v => { setSelectedClassId(v); setSelectedStudentId(""); }}>
            <SelectTrigger className="w-44"><SelectValue placeholder="选择班级" /></SelectTrigger>
            <SelectContent>{classes.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>

        <Tabs defaultValue="class">
          <TabsList>
            <TabsTrigger value="class">📊 班级黑榜</TabsTrigger>
            <TabsTrigger value="student">🎯 个人雷达</TabsTrigger>
          </TabsList>

          <TabsContent value="class" className="mt-6">
            {!selectedClassId ? (
              <p className="text-sm text-muted-foreground text-center py-16">请先选择一个班级</p>
            ) : classReport.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-16">该班级暂无错题数据</p>
            ) : (
              <div className="grid grid-cols-12 gap-6">
                <div className="col-span-7">
                  <Card className="p-6">
                    <h4 className="font-display font-semibold mb-4">高频错误知识点</h4>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={classReport.slice(0, 10)} layout="vertical" margin={{ left: 80 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis type="number" />
                        <YAxis type="category" dataKey="tag" tick={{ fontSize: 12 }} width={75} />
                        <Tooltip />
                        <Bar dataKey="count" fill="hsl(var(--destructive))" radius={[0, 4, 4, 0]} name="错误频次" />
                      </BarChart>
                    </ResponsiveContainer>
                  </Card>
                </div>
                <div className="col-span-5">
                  <Card className="p-6">
                    <h4 className="font-display font-semibold mb-4">错题排行</h4>
                    <div className="space-y-2">
                      {classReport.slice(0, 10).map((item, i) => (
                        <div key={item.tag} className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className={`font-display font-bold text-sm w-5 ${i < 3 ? "text-destructive" : "text-muted-foreground"}`}>
                              {i + 1}
                            </span>
                            <Badge variant="outline">{item.tag}</Badge>
                          </div>
                          <span className="text-sm font-mono text-destructive">{item.count}</span>
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="student" className="mt-6">
            <div className="mb-4">
              <Select value={selectedStudentId} onValueChange={setSelectedStudentId} disabled={!selectedClassId}>
                <SelectTrigger className="w-36"><SelectValue placeholder="选择学生" /></SelectTrigger>
                <SelectContent>{students.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>

            {!selectedStudentId ? (
              <p className="text-sm text-muted-foreground text-center py-16">请选择一位学生查看个人报告</p>
            ) : studentReport.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-16">该学生暂无错题数据</p>
            ) : (
              <div className="grid grid-cols-12 gap-6">
                <div className="col-span-7">
                  <Card className="p-6">
                    <h4 className="font-display font-semibold mb-4">考点缺陷雷达图</h4>
                    <ResponsiveContainer width="100%" height={350}>
                      <RadarChart data={studentReport}>
                        <PolarGrid stroke="hsl(var(--border))" />
                        <PolarAngleAxis dataKey="tag" tick={{ fontSize: 11 }} />
                        <PolarRadiusAxis />
                        <Radar dataKey="count" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.3} name="错误频次" />
                      </RadarChart>
                    </ResponsiveContainer>
                  </Card>
                </div>
                <div className="col-span-5">
                  <Card className="p-6">
                    <h4 className="font-display font-semibold mb-4">薄弱考点详情</h4>
                    <div className="space-y-3">
                      {studentReport.map(item => (
                        <div key={item.tag} className="flex items-center justify-between">
                          <Badge variant="secondary">{item.tag}</Badge>
                          <div className="flex items-center gap-2">
                            <div className="w-24 h-2 rounded-full bg-muted overflow-hidden">
                              <div className="h-full rounded-full bg-destructive" style={{ width: `${Math.min(100, (item.count / item.fullMark) * 100)}%` }} />
                            </div>
                            <span className="text-sm font-mono text-destructive w-6 text-right">{item.count}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
