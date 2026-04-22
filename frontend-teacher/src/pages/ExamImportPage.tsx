import { ChangeEvent, FormEvent, useState } from "react";

import { apiFetch } from "../api/client";
import { getApiBase, getToken } from "../utils/storage";

type CreateExamResponse = {
  success?: boolean;
  error?: string;
  data?: {
    id?: string;
    title?: string;
    grade?: string;
    term?: string;
    status?: string;
  };
};

type ParsedQuestion = {
  id?: string;
  q_number?: number | string | null;
  question_type?: string;
  content?: string | null;
};

type UploadExamResponse = {
  success?: boolean;
  error?: string;
  data?: {
    exam_id?: string;
    question_count?: number;
    questions?: ParsedQuestion[];
  };
};

const pageStyle = {
  minHeight: "100vh",
  padding: "32px 20px",
  background: "#f3f6fb",
  boxSizing: "border-box",
} as const;

const cardStyle = {
  width: "100%",
  maxWidth: "880px",
  margin: "0 auto",
  padding: "28px",
  borderRadius: "18px",
  background: "#ffffff",
  boxShadow: "0 18px 40px rgba(15, 23, 42, 0.08)",
  boxSizing: "border-box",
} as const;

const titleStyle = {
  margin: "0 0 8px",
  fontSize: "30px",
  lineHeight: 1.2,
  color: "#0f172a",
} as const;

const subtitleStyle = {
  margin: "0 0 24px",
  fontSize: "15px",
  color: "#475569",
} as const;

const errorStyle = {
  marginBottom: "20px",
  padding: "12px 14px",
  borderRadius: "12px",
  background: "#fee2e2",
  color: "#b91c1c",
  fontSize: "14px",
  border: "1px solid #fecaca",
} as const;

const sectionStyle = {
  padding: "20px",
  marginBottom: "20px",
  borderRadius: "16px",
  border: "1px solid #dbe4f0",
  background: "#f8fafc",
} as const;

const sectionTitleStyle = {
  margin: "0 0 8px",
  fontSize: "20px",
  color: "#0f172a",
} as const;

const sectionTextStyle = {
  margin: "0 0 16px",
  fontSize: "14px",
  color: "#64748b",
} as const;

const labelStyle = {
  display: "block",
  marginBottom: "8px",
  fontSize: "14px",
  fontWeight: 600,
  color: "#1e293b",
} as const;

const inputStyle = {
  width: "100%",
  minHeight: "40px",
  padding: "10px 12px",
  marginBottom: "16px",
  border: "1px solid #cbd5e1",
  borderRadius: "10px",
  fontSize: "15px",
  lineHeight: 1.4,
  boxSizing: "border-box",
  background: "#ffffff",
} as const;

const fileInputStyle = {
  ...inputStyle,
  padding: "8px 12px",
} as const;

const buttonStyle = {
  minHeight: "42px",
  padding: "0 18px",
  border: "none",
  borderRadius: "10px",
  background: "#2563eb",
  color: "#ffffff",
  fontSize: "15px",
  fontWeight: 600,
  cursor: "pointer",
} as const;

const disabledButtonStyle = {
  ...buttonStyle,
  background: "#94a3b8",
  cursor: "not-allowed",
} as const;

const examMetaStyle = {
  marginBottom: "16px",
  padding: "12px 14px",
  borderRadius: "12px",
  background: "#e0f2fe",
  color: "#0c4a6e",
  fontSize: "14px",
} as const;

const resultListStyle = {
  listStyle: "none",
  padding: 0,
  margin: "16px 0 0",
} as const;

const resultItemStyle = {
  padding: "12px 14px",
  borderRadius: "12px",
  border: "1px solid #dbe4f0",
  background: "#ffffff",
  marginBottom: "12px",
} as const;

const resultTitleStyle = {
  margin: "0 0 6px",
  fontSize: "15px",
  fontWeight: 700,
  color: "#0f172a",
} as const;

const resultContentStyle = {
  margin: 0,
  fontSize: "14px",
  color: "#475569",
  lineHeight: 1.5,
  whiteSpace: "pre-wrap",
} as const;

function parseErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null && "error" in payload) {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) {
      return error;
    }
  }
  return fallback;
}

function previewContent(content: string | null | undefined): string {
  const normalized = (content ?? "").trim();
  if (!normalized) {
    return "无题目内容";
  }
  return normalized.length > 50 ? normalized.slice(0, 50) + "..." : normalized;
}

export default function ExamImportPage() {
  const [title, setTitle] = useState("");
  const [grade, setGrade] = useState("");
  const [term, setTerm] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [examId, setExamId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [questions, setQuestions] = useState<ParsedQuestion[]>([]);

  async function handleCreateExam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setCreating(true);

    try {
      const response = await apiFetch("/api/teacher/exams", {
        method: "POST",
        body: JSON.stringify({
          title,
          grade,
          term,
        }),
      });
      const result = (await response.json()) as CreateExamResponse;

      if (!response.ok || !result.success || !result.data?.id) {
        setError(parseErrorMessage(result, "创建试卷失败"));
        return;
      }

      setExamId(result.data.id);
      setQuestions([]);
      setFile(null);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "创建试卷失败");
    } finally {
      setCreating(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setError("");
    setQuestions([]);
    setFile(event.target.files?.[0] ?? null);
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!examId) {
      setError("请先创建试卷");
      return;
    }
    if (!file) {
      setError("请选择 .docx 文件");
      return;
    }

    setError("");
    setUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(getApiBase() + `/api/teacher/exams/${examId}/upload`, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + (getToken() ?? ""),
        },
        body: formData,
      });
      const result = (await response.json()) as UploadExamResponse;

      if (!response.ok || !result.success) {
        setError(parseErrorMessage(result, "上传并解析试卷失败"));
        return;
      }

      setQuestions(result.data?.questions ?? []);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "上传并解析试卷失败");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div style={pageStyle}>
      <div style={cardStyle}>
        <h1 style={titleStyle}>教师端试卷导入</h1>
        <p style={subtitleStyle}>先创建试卷，再上传 `.docx` 文件，最后查看解析出的题目结果。</p>

        {error ? <div style={errorStyle}>{error}</div> : null}

        <form style={sectionStyle} onSubmit={handleCreateExam}>
          <h2 style={sectionTitleStyle}>步骤一：创建试卷</h2>
          <p style={sectionTextStyle}>填写试卷基础信息，系统会先生成一个试卷草稿。</p>

          <label style={labelStyle} htmlFor="title">
            试卷标题
          </label>
          <input
            id="title"
            name="title"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            style={inputStyle}
            placeholder="例如：高一数学期中测试"
          />

          <label style={labelStyle} htmlFor="grade">
            年级
          </label>
          <input
            id="grade"
            name="grade"
            type="text"
            value={grade}
            onChange={(event) => setGrade(event.target.value)}
            style={inputStyle}
            placeholder="例如：高一"
          />

          <label style={labelStyle} htmlFor="term">
            学期
          </label>
          <input
            id="term"
            name="term"
            type="text"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            style={inputStyle}
            placeholder="例如：2026 春季"
          />

          <button type="submit" style={creating ? disabledButtonStyle : buttonStyle} disabled={creating}>
            {creating ? "创建试卷中..." : "创建试卷"}
          </button>
        </form>

        <form style={sectionStyle} onSubmit={handleUpload}>
          <h2 style={sectionTitleStyle}>步骤二：上传 DOCX</h2>
          <p style={sectionTextStyle}>创建成功后，在这里上传 `.docx` 文件并触发解析。</p>

          {examId ? (
            <div style={examMetaStyle}>当前试卷 ID：{examId}</div>
          ) : (
            <div style={sectionTextStyle}>请先完成上一步创建试卷。</div>
          )}

          <label style={labelStyle} htmlFor="exam_file">
            试卷文件
          </label>
          <input
            id="exam_file"
            name="exam_file"
            type="file"
            accept=".docx"
            onChange={handleFileChange}
            style={fileInputStyle}
            disabled={!examId || uploading}
          />

          <button
            type="submit"
            style={!examId || uploading ? disabledButtonStyle : buttonStyle}
            disabled={!examId || uploading}
          >
            {uploading ? "上传并解析中..." : "上传并解析"}
          </button>
        </form>

        <section style={sectionStyle}>
          <h2 style={sectionTitleStyle}>步骤三：解析结果</h2>
          <p style={sectionTextStyle}>展示解析出的题目编号和题干摘要。</p>

          {questions.length === 0 ? (
            <p style={sectionTextStyle}>暂无解析结果。</p>
          ) : (
            <>
              <p style={sectionTextStyle}>共解析出 {questions.length} 道题。</p>
              <ul style={resultListStyle}>
                {questions.map((question, index) => (
                  <li key={question.id ?? `${question.q_number ?? "q"}-${index}`} style={resultItemStyle}>
                    <p style={resultTitleStyle}>第 {question.q_number ?? index + 1} 题</p>
                    <p style={resultContentStyle}>{previewContent(question.content)}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
