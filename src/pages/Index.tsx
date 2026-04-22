import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LayoutDashboard, Users, FolderArchive, FileText, AlertTriangle, BarChart3 } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getClasses, getExams, getMistakes, listDocx } from "@/lib/api";
import type { ClassInfo, Exam, MistakeRecord } from "@/lib/store";

export default function Index() {
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [docs, setDocs] = useState([]);
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([getClasses(), getExams(), listDocx(), getMistakes()]).then(([classesData, examsData, docsData, mistakesData]) => {
      setClasses(classesData);
      setExams(examsData);
      setDocs(docsData);
      setMistakes(mistakesData);
    });
  }, []);

  const totalStudents = useMemo(() => {
    const studentIds = new Set<string>();
    mistakes.forEach(m => studentIds.add(m.studentId));
    return studentIds.size;
  }, [mistakes]);

  return (
    <div className="min-h-screen">
      <PageHeader
        title="教研智能仪表盘"
        description="概览班级、试卷、文档与错题数据，快速进入各模块"
        icon={<LayoutDashboard size={20} />}
      />

      <div className="px-8 pb-8 space-y-6">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Card className="p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-sm text-muted-foreground">班级数量</p>
                <p className="text-3xl font-bold">{classes.length}</p>
              </div>
              <Users className="text-primary" size={28} />
            </div>
            <Badge variant="secondary">实时同步后台</Badge>
          </Card>
          <Card className="p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-sm text-muted-foreground">试卷数量</p>
                <p className="text-3xl font-bold">{exams.length}</p>
              </div>
              <FolderArchive className="text-primary" size={28} />
            </div>
            <Badge variant="secondary">按年级/学期管理</Badge>
          </Card>
          <Card className="p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-sm text-muted-foreground">文档数量</p>
                <p className="text-3xl font-bold">{docs.length}</p>
              </div>
              <FileText className="text-primary" size={28} />
            </div>
            <Badge variant="secondary">Word 原稿归档</Badge>
          </Card>
          <Card className="p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-sm text-muted-foreground">错题记录</p>
                <p className="text-3xl font-bold">{mistakes.length}</p>
              </div>
              <AlertTriangle className="text-primary" size={28} />
            </div>
            <Badge variant="secondary">已生成错题库</Badge>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <Card className="p-6 space-y-4">
            <h2 className="text-lg font-semibold">快速导航</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Button onClick={() => navigate('/classes')} variant="outline">班级管理</Button>
              <Button onClick={() => navigate('/exams')} variant="outline">试卷备份</Button>
              <Button onClick={() => navigate('/docs')} variant="outline">文档管理</Button>
              <Button onClick={() => navigate('/answers')} variant="outline">答案录入</Button>
              <Button onClick={() => navigate('/mistakes')} variant="outline">错题库</Button>
              <Button onClick={() => navigate('/reports')} variant="outline">报告系统</Button>
            </div>
          </Card>
          <Card className="p-6">
            <h2 className="text-lg font-semibold mb-4">数据趋势</h2>
            <div className="space-y-3 text-sm text-muted-foreground">
              <p>当前错题记录覆盖 {classes.length} 个班级。</p>
              <p>平均每张试卷包含 {exams.length ? Math.round(mistakes.length / exams.length) : 0} 条错题统计。</p>
              <p>文档归档已接入试卷关联与下载管理。</p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
