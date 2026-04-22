import { useState, useEffect, useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { FolderArchive, Plus, Trash2 } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Exam, ExamTag } from "@/lib/store";
import { GRADES, TERMS, getTermSubType } from "@/lib/store";
import { getExams, createExam, deleteExam } from "@/lib/api";

function parseTags(markdown: string): ExamTag[] {
  const tags: ExamTag[] = [];
  const lines = markdown.split("\n").filter(l => l.trim().startsWith("- "));
  for (const line of lines) {
    const match = line.match(/^-\s*(\d+)\.\s*(.*)/);
    if (match) {
      const qNumber = parseInt(match[1]);
      const tagStr = match[2];
      const tagList = tagStr.match(/\[([^\]]+)\]/g)?.map(t => t.slice(1, -1)) || [];
      tags.push({ qNumber, questionType: "", tags: tagList });
    }
  }
  return tags;
}

export default function ExamsPage() {
  const [exams, setExams] = useState<Exam[]>([]);
  const [filterGrade, setFilterGrade] = useState<string>("");
  const [filterTerm, setFilterTerm] = useState<string>("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [grade, setGrade] = useState("");
  const [term, setTerm] = useState("");
  const [typeValue, setTypeValue] = useState("");
  const [tagsMarkdown, setTagsMarkdown] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const params = useParams<{ grade?: string; term?: string }>();
  const routeGrade = params.grade || "";
  const routeTerm = params.term || "";

  useEffect(() => {
    getExams().then(setExams);
  }, []);

  const openAdd = () => {
    setTitle(""); setGrade(""); setTerm(""); setTypeValue(""); setTagsMarkdown("");
    setDialogOpen(true);
  };

  const saveExam = async () => {
    if (!title.trim() || !grade || !term) return;
    const tags = parseTags(tagsMarkdown);
    const exam = {
      title: title.trim(),
      grade,
      term,
      typeValue: typeValue.trim(),
      tags,
      createdAt: new Date().toISOString(),
    };
    await createExam(exam as any);
    setExams(await getExams());
    setDialogOpen(false);
  };

  const deleteExamById = async (id: string) => {
    await deleteExam(id);
    setDeleteId(null);
    setExams(await getExams());
  };

  const filtered = exams.filter(e => {
    const gradeFilter = routeGrade || filterGrade;
    const termFilter = routeTerm || filterTerm;
    if (gradeFilter && e.grade !== gradeFilter) return false;
    if (termFilter && e.term !== termFilter) return false;
    return true;
  });

  const gradeGroups = useMemo(() => {
    return exams.reduce<Record<string, Exam[]>>((acc, exam) => {
      acc[exam.grade] = acc[exam.grade] || [];
      acc[exam.grade].push(exam);
      return acc;
    }, {});
  }, [exams]);

  const termGroups = useMemo(() => {
    return exams
      .filter(exam => exam.grade === routeGrade)
      .reduce<Record<string, Exam[]>>((acc, exam) => {
        acc[exam.term] = acc[exam.term] || [];
        acc[exam.term].push(exam);
        return acc;
      }, {});
  }, [exams, routeGrade]);

  const groupedExams = useMemo(() => {
    return filtered.reduce<Record<string, Record<string, Exam[]>>>((acc, exam) => {
      acc[exam.grade] = acc[exam.grade] || {};
      acc[exam.grade][exam.term] = acc[exam.grade][exam.term] || [];
      acc[exam.grade][exam.term].push(exam);
      return acc;
    }, {});
  }, [filtered]);

  return (
    <div className="min-h-screen">
      <PageHeader
        title="试卷备份中心"
        description="按年级/学期管理试卷，用 Markdown 标注考点"
        icon={<FolderArchive size={20} />}
        actions={<Button onClick={openAdd} size="sm"><Plus size={16} className="mr-1" />新建试卷</Button>}
      />

      <div className="px-8 pb-8">
        {routeGrade ? (
          <div className="mb-8">
            <div className="flex flex-wrap items-center gap-3 mb-4 text-sm text-muted-foreground">
              <Link to="/exams" className="text-primary underline">试卷备份</Link>
              {routeGrade && <span>／</span>}
              {routeGrade && !routeTerm && <span>{routeGrade} 年级</span>}
              {routeGrade && routeTerm && (
                <>
                  <Link to={`/exams/${routeGrade}`} className="text-primary underline">{routeGrade} 年级</Link>
                  <span>／</span>
                  <span>{routeTerm}季</span>
                </>
              )}
            </div>
            {!routeTerm ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {Object.entries(termGroups).sort(([a], [b]) => a.localeCompare(b)).map(([term, examsByTerm]) => (
                  <Link key={term} to={`/exams/${routeGrade}/${term}`}>
                    <Card className="p-5 hover:shadow-lg transition-shadow">
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <p className="text-sm font-semibold">{routeGrade} · {term}季</p>
                          <p className="text-xs text-muted-foreground">共 {examsByTerm.length} 份试卷</p>
                        </div>
                        <Badge variant="secondary">进入</Badge>
                      </div>
                    </Card>
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mb-8">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-4">按年级浏览试卷</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Object.entries(gradeGroups).sort(([a], [b]) => a.localeCompare(b)).map(([grade, examsByGrade]) => (
                <Link key={grade} to={`/exams/${grade}`}>
                  <Card className="p-5 hover:shadow-lg transition-shadow">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <p className="text-base font-semibold">{grade}</p>
                        <p className="text-xs text-muted-foreground">共 {examsByGrade.length} 份试卷</p>
                      </div>
                      <Badge variant="secondary">进入</Badge>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="flex items-center gap-3 mb-6">
          <Select value={filterGrade || "all"} onValueChange={v => setFilterGrade(v === "all" ? "" : v)}>
            <SelectTrigger className="w-32"><SelectValue placeholder="全部年级" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部年级</SelectItem>
              {GRADES.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filterTerm || "all"} onValueChange={v => setFilterTerm(v === "all" ? "" : v)}>
            <SelectTrigger className="w-28"><SelectValue placeholder="全部学期" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部</SelectItem>
              {TERMS.map(t => <SelectItem key={t} value={t}>{t}季</SelectItem>)}
            </SelectContent>
          </Select>
          {(filterGrade || filterTerm) && (
            <Button variant="ghost" size="sm" onClick={() => { setFilterGrade(""); setFilterTerm(""); }}>清除筛选</Button>
          )}
        </div>

        {/* Exam list */}
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
            <FolderArchive size={40} className="mb-3 opacity-30" />
            <p className="text-sm">暂无试卷</p>
          </div>
        ) : (
          <div className="space-y-6">
            {Object.entries(groupedExams).map(([grade, terms]) => (
              <section key={grade} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold">{grade}</h3>
                  <Badge variant="secondary">{Object.values(terms).flat().length} 份</Badge>
                </div>
                <div className="space-y-4">
                  {Object.entries(terms).sort(([a], [b]) => a.localeCompare(b)).map(([term, exams]) => (
                    <div key={term} className="space-y-3 rounded-2xl border border-border p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium">{term}季</p>
                          <p className="text-xs text-muted-foreground">共 {exams.length} 份试卷</p>
                        </div>
                        <Badge variant="outline">{term}</Badge>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {exams.map(exam => (
                          <Card key={exam.id} className="p-4 hover:shadow-md transition-shadow">
                            <div className="flex items-start justify-between mb-3">
                              <div>
                                <h4 className="font-display font-semibold text-sm">{exam.title}</h4>
                                <p className="text-xs text-muted-foreground mt-1">{new Date(exam.createdAt).toLocaleDateString("zh-CN")}</p>
                              </div>
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeleteId(exam.id)}>
                                <Trash2 size={14} />
                              </Button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Badge variant="secondary">{exam.grade}</Badge>
                              <Badge variant="outline">{exam.term}季</Badge>
                              {exam.typeValue && <Badge variant="outline">{exam.typeValue}</Badge>}
                            </div>
                          </Card>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Add Exam Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>新建试卷</DialogTitle>
            <DialogDescription>填写试卷信息，使用 Markdown 标注考点</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="试卷标题" />
            <div className="grid grid-cols-3 gap-3">
              <Select value={grade} onValueChange={setGrade}>
                <SelectTrigger><SelectValue placeholder="年级" /></SelectTrigger>
                <SelectContent>{GRADES.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={term} onValueChange={setTerm}>
                <SelectTrigger><SelectValue placeholder="学期" /></SelectTrigger>
                <SelectContent>{TERMS.map(t => <SelectItem key={t} value={t}>{t}季</SelectItem>)}</SelectContent>
              </Select>
              <Input value={typeValue} onChange={e => setTypeValue(e.target.value)}
                placeholder={term ? getTermSubType(term).label : "单元/课次"} />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">考点标注 (Markdown)</label>
              <Textarea value={tagsMarkdown} onChange={e => setTagsMarkdown(e.target.value)}
                placeholder={`- 1. [现在完成时] [have/has用法]\n- 2. [被动语态] [过去分词]`}
                rows={6} className="font-mono text-sm" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>取消</Button>
            <Button onClick={saveExam}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除试卷</AlertDialogTitle>
            <AlertDialogDescription>删除后无法恢复，是否继续？</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground" onClick={() => deleteId && deleteExamById(deleteId)}>删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
