import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, Upload, Download, FileText, Trash2 } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getExams, listDocx, uploadDocx, deleteDocx } from "@/lib/api";
import type { Exam } from "@/lib/store";

interface DocItem {
  id: string;
  filename: string;
  original_name: string;
  exam_id?: string;
  uploaded_at: string;
}

export default function DocsPage() {
  const [exams, setExams] = useState<Exam[]>([]);
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    getExams().then(setExams);
    listDocx().then(setDocs);
  }, []);

  const filteredDocs = useMemo(() => {
    if (!selectedExamId) return docs;
    return docs.filter(doc => doc.exam_id === selectedExamId);
  }, [docs, selectedExamId]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
  };

  const handleUpload = async () => {
    if (!file) return;
    setUploading(true);
    try {
      await uploadDocx(file, selectedExamId || undefined);
      setFile(null);
      setSelectedExamId("");
      if (inputRef.current) {
        inputRef.current.value = "";
      }
      setDocs(await listDocx());
    } catch (error) {
      console.error(error);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("确认删除该文档吗？此操作不可恢复。")) return;
    await deleteDocx(id);
    setDocs(await listDocx());
  };

  return (
    <div className="min-h-screen">
      <PageHeader
        title="Word 文档管理"
        description="集中管理试卷原稿，不存题目图片，支持上传与下载"
        icon={<FolderOpen size={20} />}
      />

      <div className="px-8 pb-8 space-y-6">
        <Card className="p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="space-y-2">
              <h3 className="font-display text-sm font-semibold text-muted-foreground uppercase tracking-wider">上传新文档</h3>
              <p className="text-sm text-muted-foreground">上传 `.docx` 文件并可选关联到当前试卷。</p>
            </div>
            <div className="grid gap-3 w-full md:w-auto md:grid-cols-[minmax(0,1fr)_auto]">
              <input
                ref={inputRef}
                type="file"
                accept=".docx"
                onChange={handleFileChange}
                className="file:border-0 file:bg-muted file:px-3 file:py-2 file:text-sm file:font-medium file:text-muted-foreground"
              />
              <Button onClick={handleUpload} disabled={!file || uploading}>
                <Upload size={16} className="mr-2" />
                {uploading ? "上传中..." : "上传"}
              </Button>
            </div>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground">关联试卷（可选）</label>
              <Select value={selectedExamId} onValueChange={setSelectedExamId}>
                <SelectTrigger className="w-full"><SelectValue placeholder="选择试卷" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="">不关联</SelectItem>
                  {exams.map(exam => (
                    <SelectItem key={exam.id} value={exam.id}>{exam.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold">文档列表</h3>
              <p className="text-xs text-muted-foreground">支持下载与按试卷筛选</p>
            </div>
            <Badge variant="secondary">共 {filteredDocs.length} 个</Badge>
          </div>

          <div className="flex flex-wrap gap-3 mb-4">
            <Button variant="outline" size="sm" onClick={() => setSelectedExamId("")}>全部文档</Button>
            {exams.slice(0, 6).map(exam => (
              <Button key={exam.id} variant={selectedExamId === exam.id ? "secondary" : "outline"} size="sm" onClick={() => setSelectedExamId(exam.id)}>
                {exam.title}
              </Button>
            ))}
          </div>

          {filteredDocs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <FileText size={48} className="mb-3 opacity-30" />
              <p className="text-sm">暂无文档</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredDocs.map(doc => (
                <Card key={doc.id} className="p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-sm font-medium">{doc.original_name}</p>
                    <p className="text-xs text-muted-foreground">上传时间：{new Date(doc.uploaded_at).toLocaleString("zh-CN")}</p>
                    {doc.exam_id && (
                      <Badge variant="outline" className="mt-2">关联试卷：{exams.find(e => e.id === doc.exam_id)?.title || "未知"}</Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <a href={`/api/docx/${doc.filename}`} target="_blank" rel="noreferrer">
                      <Button variant="secondary" size="sm"><Download size={14} className="mr-2" />下载</Button>
                    </a>
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => handleDelete(doc.id)}>
                      <Trash2 size={14} className="mr-2" />删除
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
