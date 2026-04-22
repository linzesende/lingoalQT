/**
 * PromptGenPage.tsx — F4 AI 预处理管道
 *
 * 完整流程：
 * 1. 输入 exam_id → 选择 Prompt 类型 → 生成 Prompt 文本（一键复制）
 * 2. 老师去豆包/DeepSeek/Gemini 粘贴 → 得到 JSON
 * 3. 回到此页上传 JSON → 系统解析 + 预览告警 → 确认导入
 */

import { ChangeEvent, FormEvent, useState } from "react";

import { apiFetch } from "../api/client";
import { getApiBase, getToken } from "../utils/storage";

// ---------------------------------------------------------------------------
// 类型定义
// ---------------------------------------------------------------------------

type PromptData = {
  prompt_type: string;
  prompt_text: string;
  output_schema: string;
  expected_keys: number[];
  question_count?: number;
};

type ImportResult = {
  exam_id: string;
  student_name: string | null;
  student_id: string | null;
  answer_sheet_id: string | null;
  total_questions: number;
  results_written: number;
  null_count: number;
  warnings: string[];
};

// ---------------------------------------------------------------------------
// 样式（与 ExamImportPage 完全同色系）
// ---------------------------------------------------------------------------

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
  boxSizing: "border-box",
  background: "#ffffff",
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

const secondaryButtonStyle = {
  ...buttonStyle,
  background: "#475569",
  marginLeft: "10px",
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

const successStyle = {
  marginBottom: "20px",
  padding: "12px 14px",
  borderRadius: "12px",
  background: "#dcfce7",
  color: "#166534",
  fontSize: "14px",
  border: "1px solid #bbf7d0",
} as const;

const warningStyle = {
  marginBottom: "12px",
  padding: "10px 14px",
  borderRadius: "10px",
  background: "#fef9c3",
  color: "#854d0e",
  fontSize: "13px",
  border: "1px solid #fde68a",
} as const;

const promptBoxStyle = {
  width: "100%",
  minHeight: "280px",
  padding: "14px",
  border: "1px solid #cbd5e1",
  borderRadius: "10px",
  fontSize: "13px",
  fontFamily: "monospace",
  lineHeight: 1.6,
  background: "#f1f5f9",
  color: "#1e293b",
  boxSizing: "border-box",
  resize: "vertical",
} as const;

const metaBoxStyle = {
  padding: "10px 14px",
  borderRadius: "10px",
  background: "#e0f2fe",
  color: "#0c4a6e",
  fontSize: "13px",
  marginBottom: "12px",
} as const;

const schemaBoxStyle = {
  padding: "10px 14px",
  borderRadius: "10px",
  background: "#f0fdf4",
  color: "#166534",
  fontSize: "13px",
  fontFamily: "monospace",
  marginBottom: "16px",
} as const;

// ---------------------------------------------------------------------------
// 主组件
// ---------------------------------------------------------------------------

export default function PromptGenPage() {
  const [examId, setExamId] = useState("");
  const [promptType, setPromptType] = useState<"answer_recognition" | "structure_parsing">(
    "answer_recognition"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [promptData, setPromptData] = useState<PromptData | null>(null);
  const [copied, setCopied] = useState(false);

  // 上传阶段
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState("");

  // ---- Step 1: 生成 Prompt ----

  async function handleGeneratePrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const eid = examId.trim();
    if (!eid) {
      setError("请输入试卷 ID");
      return;
    }
    setError("");
    setPromptData(null);
    setCopied(false);
    setLoading(true);

    try {
      const res = await apiFetch(`/api/teacher/exams/${eid}/prompt?type=${promptType}`);
      const json = (await res.json()) as { success?: boolean; error?: string; data?: PromptData };

      if (!res.ok || !json.success || !json.data) {
        setError(json.error ?? "生成 Prompt 失败");
        return;
      }
      setPromptData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成 Prompt 失败");
    } finally {
      setLoading(false);
    }
  }

  function handleCopy() {
    if (!promptData) return;
    navigator.clipboard
      .writeText(promptData.prompt_text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      })
      .catch(() => {
        // fallback：select + copy
        const ta = document.getElementById("prompt-textarea") as HTMLTextAreaElement | null;
        if (ta) {
          ta.select();
          document.execCommand("copy");
          setCopied(true);
          setTimeout(() => setCopied(false), 2500);
        }
      });
  }

  // ---- Step 2: 上传 AI 返回的 JSON ----

  function handleImportFileChange(event: ChangeEvent<HTMLInputElement>) {
    setImportError("");
    setImportResult(null);
    setImportFile(event.target.files?.[0] ?? null);
  }

  async function handleImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const eid = examId.trim();
    if (!eid) {
      setImportError("请先在上方输入试卷 ID 并生成 Prompt");
      return;
    }
    if (!importFile) {
      setImportError("请选择 AI 返回的 JSON 文件");
      return;
    }

    setImportError("");
    setImportResult(null);
    setImporting(true);

    try {
      const formData = new FormData();
      formData.append("file", importFile);

      const res = await fetch(
        getApiBase() + `/api/teacher/exams/${eid}/import-ai-answers`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + (getToken() ?? ""),
          },
          body: formData,
        }
      );
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: ImportResult;
      };

      if (!res.ok || !json.success || !json.data) {
        setImportError(json.error ?? "导入失败");
        return;
      }
      setImportResult(json.data);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "导入失败");
    } finally {
      setImporting(false);
    }
  }

  // ---------------------------------------------------------------------------
  // 渲染
  // ---------------------------------------------------------------------------

  return (
    <div style={pageStyle}>
      <div style={cardStyle}>
        <h1 style={titleStyle}>F4 · AI 预处理管道</h1>
        <p style={subtitleStyle}>
          生成可复制给豆包 / DeepSeek / Gemini 的 Prompt，
          再将 AI 返回的 JSON 上传导入系统。全程无需付费 API。
        </p>

        {/* ── 步骤一：生成 Prompt ── */}
        <form style={sectionStyle} onSubmit={handleGeneratePrompt}>
          <h2 style={sectionTitleStyle}>步骤一：选择试卷，生成 Prompt</h2>
          <p style={sectionTextStyle}>
            选择 Prompt 类型后，系统会根据该试卷的题型自动组装提示词。
          </p>

          {error ? <div style={errorStyle}>{error}</div> : null}

          <label style={labelStyle} htmlFor="exam-id">
            试卷 ID
          </label>
          <input
            id="exam-id"
            type="text"
            value={examId}
            onChange={(e) => setExamId(e.target.value)}
            style={inputStyle}
            placeholder="粘贴已创建的试卷 ID"
          />

          <label style={labelStyle}>Prompt 类型</label>
          <div style={{ marginBottom: "16px", display: "flex", gap: "12px" }}>
            <label style={{ fontSize: "14px", color: "#1e293b", cursor: "pointer" }}>
              <input
                type="radio"
                name="promptType"
                value="answer_recognition"
                checked={promptType === "answer_recognition"}
                onChange={() => setPromptType("answer_recognition")}
                style={{ marginRight: "6px" }}
              />
              答卷识别（识别学生手写答案 → JSON）
            </label>
            <label style={{ fontSize: "14px", color: "#1e293b", cursor: "pointer" }}>
              <input
                type="radio"
                name="promptType"
                value="structure_parsing"
                checked={promptType === "structure_parsing"}
                onChange={() => setPromptType("structure_parsing")}
                style={{ marginRight: "6px" }}
              />
              试卷结构解析（图片/PDF → 题目列表 JSON）
            </label>
          </div>

          <button
            type="submit"
            style={loading ? disabledButtonStyle : buttonStyle}
            disabled={loading}
          >
            {loading ? "生成中..." : "生成 Prompt"}
          </button>
        </form>

        {/* ── Prompt 结果展示 ── */}
        {promptData ? (
          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>步骤二：复制 Prompt，去免费 AI 处理</h2>
            <p style={sectionTextStyle}>
              将下方 Prompt 复制后，打开{" "}
              <strong>豆包 / DeepSeek / Gemini（任选其一）</strong>，
              粘贴 Prompt 并附上答卷图片或试卷文字，让 AI 返回 JSON 结果。
            </p>

            {promptData.question_count !== undefined ? (
              <div style={metaBoxStyle}>
                共 {promptData.question_count} 道题 · 预期题号：
                {promptData.expected_keys.slice(0, 10).join(", ")}
                {promptData.expected_keys.length > 10
                  ? ` … 等 ${promptData.expected_keys.length} 题`
                  : ""}
              </div>
            ) : null}

            <div style={{ marginBottom: "8px" }}>
              <label style={labelStyle}>期望 AI 返回的 JSON 格式</label>
              <div style={schemaBoxStyle}>{promptData.output_schema}</div>
            </div>

            <label style={labelStyle}>Prompt 文本（可直接复制）</label>
            <textarea
              id="prompt-textarea"
              style={promptBoxStyle}
              readOnly
              value={promptData.prompt_text}
            />

            <div style={{ marginTop: "12px" }}>
              <button type="button" style={buttonStyle} onClick={handleCopy}>
                {copied ? "✓ 已复制" : "一键复制 Prompt"}
              </button>
              <span style={{ marginLeft: "12px", fontSize: "13px", color: "#64748b" }}>
                复制后前往豆包 / DeepSeek / Gemini 粘贴使用
              </span>
            </div>
          </section>
        ) : null}

        {/* ── 步骤三：上传 AI 返回的 JSON ── */}
        <form style={sectionStyle} onSubmit={handleImport}>
          <h2 style={sectionTitleStyle}>步骤三：上传 AI 返回的 JSON</h2>
          <p style={sectionTextStyle}>
            AI 处理完成后，将返回的 JSON 内容保存为 .json 文件，在此上传导入系统。
            系统会自动校验结构完整性，null 题会在人工批改队列中标记。
          </p>

          {importError ? <div style={errorStyle}>{importError}</div> : null}

          <label style={labelStyle} htmlFor="import-file">
            AI 返回的 JSON 文件
          </label>
          <input
            id="import-file"
            type="file"
            accept=".json,application/json"
            onChange={handleImportFileChange}
            style={{ ...inputStyle, padding: "8px 12px" }}
            disabled={importing}
          />

          <button
            type="submit"
            style={importing ? disabledButtonStyle : buttonStyle}
            disabled={importing}
          >
            {importing ? "导入中..." : "上传并导入"}
          </button>

          {/* ── 导入结果 ── */}
          {importResult ? (
            <div style={{ marginTop: "20px" }}>
              <div style={successStyle}>
                ✅ 导入成功：共写入 {importResult.results_written} 条答案
                {importResult.student_name ? `（学生：${importResult.student_name}）` : ""}
              </div>

              {importResult.warnings.length > 0 ? (
                <div>
                  {importResult.warnings.map((w, i) => (
                    <div key={i} style={warningStyle}>
                      ⚠️ {w}
                    </div>
                  ))}
                </div>
              ) : null}

              <div style={metaBoxStyle}>
                <div>答卷 ID：{importResult.answer_sheet_id ?? "（学生未匹配，仅记录答案）"}</div>
                <div>试卷共 {importResult.total_questions} 题 · null 题数：{importResult.null_count}</div>
              </div>

              {importResult.null_count > 0 ? (
                <div style={sectionTextStyle}>
                  null 题已写入人工批改队列，请在批改页面手动核查。
                </div>
              ) : null}
            </div>
          ) : null}
        </form>

        {/* ── 使用说明 ── */}
        <section style={sectionStyle}>
          <h2 style={sectionTitleStyle}>使用说明</h2>
          <p style={sectionTextStyle}>
            F4 全流程说明，无需付费 API：
          </p>
          <ol style={{ paddingLeft: "20px", fontSize: "14px", color: "#475569", lineHeight: 2 }}>
            <li>在步骤一输入试卷 ID，选择「答卷识别」（识别学生答卷）或「试卷结构解析」（解析新试卷）</li>
            <li>点击「生成 Prompt」，系统根据题型自动组装提示词</li>
            <li>点击「一键复制」，打开 <strong>豆包（免费）</strong>、<strong>DeepSeek（免费）</strong> 或 <strong>Gemini（免费）</strong> 粘贴</li>
            <li>在 AI 对话中附上学生答卷截图或试卷文字，等待 AI 返回 JSON</li>
            <li>将 AI 返回的 JSON 文本保存为 <code>.json</code> 文件</li>
            <li>回到步骤三上传，系统自动校验并写入数据库</li>
            <li>若有 null 题（AI 无法识别），会在批改页面显示提醒</li>
          </ol>
        </section>
      </div>
    </div>
  );
}
