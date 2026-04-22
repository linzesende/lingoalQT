import { useState, useCallback, useEffect } from "react";
import { Users, Plus, Pencil, Trash2, UserPlus } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  type ClassInfo, type Student,
} from "@/lib/store";
import {
  getClasses, getStudents, createClass, updateClass, deleteClass as deleteClassApi,
  createStudent, updateStudent, deleteStudent as deleteStudentApi,
} from "@/lib/api";

export default function ClassesPage() {
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);

  const [classDialogOpen, setClassDialogOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassInfo | null>(null);
  const [className, setClassName] = useState("");

  const [studentDialogOpen, setStudentDialogOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [studentName, setStudentName] = useState("");
  const [batchDialogOpen, setBatchDialogOpen] = useState(false);
  const [batchStudentText, setBatchStudentText] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<{ type: "class" | "student"; id: string; name: string } | null>(null);

  const loadData = useCallback(async () => {
    const [classList, studentList] = await Promise.all([getClasses(), getStudents()]);
    setClasses(classList);
    setStudents(studentList);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openAddClass = () => { setEditingClass(null); setClassName(""); setClassDialogOpen(true); };
  const openEditClass = (c: ClassInfo) => { setEditingClass(c); setClassName(c.name); setClassDialogOpen(true); };

  const saveClass = async () => {
    if (!className.trim()) return;
    if (editingClass) {
      await updateClass(editingClass.id, { name: className.trim() });
    } else {
      await createClass({ name: className.trim() });
    }
    await loadData();
    setClassDialogOpen(false);
  };

  const deleteClass = async (id: string) => {
    await deleteClassApi(id);
    if (selectedClassId === id) setSelectedClassId(null);
    setDeleteTarget(null);
    await loadData();
  };

  const openAddStudent = () => { setEditingStudent(null); setStudentName(""); setStudentDialogOpen(true); };
  const openEditStudent = (s: Student) => { setEditingStudent(s); setStudentName(s.name); setStudentDialogOpen(true); };
  const openBatchAddStudents = () => { setBatchStudentText(""); setBatchDialogOpen(true); };

  const saveStudent = async () => {
    if (!studentName.trim() || !selectedClassId) return;
    if (editingStudent) {
      await updateStudent(editingStudent.id, { name: studentName.trim() });
    } else {
      await createStudent({ name: studentName.trim(), class_id: selectedClassId });
    }
    await loadData();
    setStudentDialogOpen(false);
  };

  const saveBatchStudents = async () => {
    if (!selectedClassId) return;
    const names = batchStudentText
      .split(/[\r\n,;，；]+/)
      .map(name => name.trim())
      .filter(Boolean);
    if (names.length === 0) return;

    for (const name of names) {
      await createStudent({ name, class_id: selectedClassId });
    }
    await loadData();
    setBatchDialogOpen(false);
  };

  const deleteStudent = async (id: string) => {
    await deleteStudentApi(id);
    setDeleteTarget(null);
    await loadData();
  };

  const selectedClass = classes.find(c => c.id === selectedClassId);
  const classStudents = students.filter(s => s.classId === selectedClassId);

  return (
    <div className="min-h-screen">
      <PageHeader
        title="班级管理"
        description="管理班级和学生信息"
        icon={<Users size={20} />}
        actions={<Button onClick={openAddClass} size="sm"><Plus size={16} className="mr-1" />新建班级</Button>}
      />

      <div className="px-8 pb-8">
        <div className="grid grid-cols-12 gap-6">
          <div className="col-span-4">
            <h3 className="font-display text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wider">班级列表</h3>
            <div className="space-y-2">
              {classes.length === 0 && (
                <p className="text-sm text-muted-foreground py-8 text-center">暂无班级，点击上方按钮创建</p>
              )}
              {classes.map(c => (
                <Card
                  key={c.id}
                  className={`flex items-center justify-between px-4 py-3 cursor-pointer transition-all duration-150 ${
                    selectedClassId === c.id
                      ? "ring-2 ring-primary bg-primary/5"
                      : "hover:bg-muted/50"
                  }`}
                  onClick={() => setSelectedClassId(c.id)}
                >
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/10 text-primary font-display font-bold text-xs">
                      {c.name.slice(0, 2)}
                    </div>
                    <div>
                      <p className="text-sm font-medium">{c.name}</p>
                      <p className="text-xs text-muted-foreground">{students.filter(s => s.classId === c.id).length} 名学生</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={e => { e.stopPropagation(); openEditClass(c); }}>
                      <Pencil size={14} />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={e => { e.stopPropagation(); setDeleteTarget({ type: "class", id: c.id, name: c.name }); }}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          <div className="col-span-8">
            {selectedClass ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="font-display text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                    {selectedClass.name} · 学生名单
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={openAddStudent} size="sm" variant="outline"><UserPlus size={14} className="mr-1" />添加学生</Button>
                    <Button type="button" onClick={openBatchAddStudents} size="sm" variant="secondary">批量加人</Button>
                  </div>
                </div>
                {classStudents.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">该班级暂无学生</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {classStudents.map((s, i) => (
                      <Card key={s.id} className="flex items-center justify-between px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-muted-foreground font-mono w-5">{i + 1}</span>
                          <span className="text-sm font-medium">{s.name}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditStudent(s)}>
                            <Pencil size={13} />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setDeleteTarget({ type: "student", id: s.id, name: s.name })}>
                            <Trash2 size={13} />
                          </Button>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                <Users size={40} className="mb-3 opacity-30" />
                <p className="text-sm">← 请先选择一个班级</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <Dialog open={classDialogOpen} onOpenChange={setClassDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingClass ? "编辑班级" : "新建班级"}</DialogTitle>
            <DialogDescription>请输入班级名称</DialogDescription>
          </DialogHeader>
          <Input value={className} onChange={e => setClassName(e.target.value)} placeholder="例如：三年级A班" onKeyDown={e => e.key === "Enter" && saveClass()} autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setClassDialogOpen(false)}>取消</Button>
            <Button onClick={saveClass}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={studentDialogOpen} onOpenChange={setStudentDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingStudent ? "编辑学生" : "添加学生"}</DialogTitle>
            <DialogDescription>请输入学生姓名</DialogDescription>
          </DialogHeader>
          <Input value={studentName} onChange={e => setStudentName(e.target.value)} placeholder="学生姓名" onKeyDown={e => e.key === "Enter" && saveStudent()} autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setStudentDialogOpen(false)}>取消</Button>
            <Button onClick={saveStudent}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={batchDialogOpen} onOpenChange={setBatchDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>批量添加学生</DialogTitle>
            <DialogDescription>每行一个学生姓名，支持换行、逗号、分号（含中文符号）分隔</DialogDescription>
          </DialogHeader>
          <Textarea
            value={batchStudentText}
            onChange={e => setBatchStudentText(e.target.value)}
            placeholder="张三\n李四\n王五"
            rows={8}
            autoFocus
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchDialogOpen(false)}>取消</Button>
            <Button onClick={saveBatchStudents}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除{deleteTarget?.type === "class" ? "班级" : "学生"}「{deleteTarget?.name}」吗？
              {deleteTarget?.type === "class" && "该班级下的所有学生也将被删除。"}此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => {
              if (deleteTarget?.type === "class") deleteClass(deleteTarget.id);
              else if (deleteTarget) deleteStudent(deleteTarget.id);
            }}>删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
