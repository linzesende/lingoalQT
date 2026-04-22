import { ChangeEvent, useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../api/client";
import { getApiBase, getToken } from "../utils/storage";

type Step = 1 | 2 | 3;
type ImportMode = "paste" | "upload";
type Provider = "openai" | "doubao" | "gemini";
type CorrectnessValue = "true" | "false" | "null";

type ApiResponse<T> = {
  success?: boolean;
  error?: string;
  data?: T;
};

type PromptData = {
  prompt_text?: string;
  question_count?: number;
  expected_keys?: string[];
};

type ImportResult = {
  imported_count?: number;
  warnings?: string[];
};

type AnswerSheet = {
  id?: string;
  student_id?: string | null;
  student_name?: string | null;
  status?: string | null;
  submitted_at?: string | null;
  created_at?: string | null;
};

type GradingResult = {
  id?: string;
  question_id?: string;
  q_number?: number;
  question_content?: string | null;
  reference_answer?: string | null;
  student_answer?: string | null;
  is_correct?: boolean | null;
  score?: number | null;
  ai_feedback?: string | null;
  skipped?: boolean;
};

type ResultsPayload = {
  sheet_id?: string;
  student_id?: string;
  results?: GradingResult[];
};

type AutoGradePayload = {
  answer_sheet_id?: string;
  updated_count?: number;
  skipped_count?: number;
  results?: GradingResult[];
};

const pageStyle = {
  minHeight: "100vh",
  padding: "32px 20px",
  background: "#f3f6fb",
  boxSizing: "border-box",
} as const;

const cardStyle = {
  width: "100%",
  maxWidth: "980px",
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

const stepsWrapStyle = {
  display: "flex",
  gap: "12px",
  flexWrap: "wrap" as const,
  marginBottom: "24px",
} as const;

const stepBaseStyle = {
  flex: "1 1 180px",
  minWidth: "180px",
  padding: "14px 16px",
  borderRadius: "14px",
  border: "1px solid #dbe4f0",
  background: "#f8fafc",
  boxSizing: "border-box",
} as const;

const stepActiveStyle = {
  ...stepBaseStyle,
  border: "1px solid #93c5fd",
  background: "#dbeafe",
} as const;

const stepDoneStyle = {
  ...stepBaseStyle,
  border: "1px solid #bbf7d0",
  background: "#dcfce7",
} as const;

const stepLabelStyle = {
  display: "block",
  marginBottom: "4px",
  fontSize: "13px",
  fontWeight: 700,
  color: "#1e3a8a",
} as const;

const stepTextStyle = {
  margin: 0,
  fontSize: "13px",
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
  lineHeight: 1.6,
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

const textareaStyle = {
  ...inputStyle,
  minHeight: "220px",
  resize: "vertical" as const,
  fontFamily: "monospace",
  fontSize: "13px",
  whiteSpace: "pre-wrap" as const,
} as const;

const compactTextareaStyle = {
  ...inputStyle,
  minHeight: "96px",
  resize: "vertical" as const,
} as const;

const readonlyTextareaStyle = {
  ...textareaStyle,
  background: "#f1f5f9",
  color: "#1e293b",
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
} as const;

const ghostButtonStyle = {
  ...buttonStyle,
  background: "#e2e8f0",
  color: "#1e293b",
} as const;

const warningButtonStyle = {
  ...buttonStyle,
  background: "#0f766e",
} as const;

const errorTextStyle = {
  margin: "0 0 16px",
  color: "#b91c1c",
  fontSize: "14px",
} as const;

const infoBoxStyle = {
  marginBottom: "16px",
  padding: "12px 14px",
  borderRadius: "12px",
  background: "#e0f2fe",
  color: "#0c4a6e",
  fontSize: "14px",
  lineHeight: 1.6,
} as const;

const successBoxStyle = {
  marginBottom: "16px",
  padding: "12px 14px",
  borderRadius: "12px",
  background: "#dcfce7",
  color: "#166534",
  fontSize: "14px",
  lineHeight: 1.6,
  border: "1px solid #bbf7d0",
} as const;

const tabWrapStyle = {
  display: "flex",
  gap: "10px",
  marginBottom: "16px",
  flexWrap: "wrap" as const,
} as const;

const tabStyle = {
  padding: "10px 14px",
  borderRadius: "10px",
  border: "1px solid #cbd5e1",
  background: "#ffffff",
  color: "#334155",
  fontSize: "14px",
  fontWeight: 600,
  cursor: "pointer",
} as const;

const tabActiveStyle = {
  ...tabStyle,
  border: "1px solid #93c5fd",
  background: "#dbeafe",
  color: "#1d4ed8",
} as const;

const warningListStyle = {
  margin: "10px 0 0",
  paddingLeft: "18px",
} as const;

const actionRowStyle = {
  display: "flex",
  gap: "12px",
  alignItems: "center",
  flexWrap: "wrap" as const,
  marginTop: "20px",
} as const;

const tableWrapStyle = {
  overflowX: "auto" as const,
} as const;

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse" as const,
  fontSize: "14px",
} as const;

const thStyle = {
  padding: "10px 12px",
  textAlign: "left" as const,
  background: "#e2e8f0",
  color: "#1e293b",
  fontWeight: 600,
  borderBottom: "1px solid #cbd5e1",
  whiteSpace: "nowrap" as const,
} as const;

const tdStyle = {
  padding: "10px 12px",
  borderBottom: "1px solid #e2e8f0",
  color: "#334155",
  verticalAlign: "top" as const,
} as const;

const questionCardStyle = {
  padding: "18px",
  borderRadius: "16px",
  border: "1px solid #dbe4f0",
  background: "#ffffff",
  marginTop: "16px",
} as const;

const questionHeaderStyle = {
  margin: "0 0 12px",
  fontSize: "16px",
  color: "#0f172a",
} as const;

const twoColStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
  gap: "12px",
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

async function parseJsonResponse<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function uploadJsonFile(path: string, file: File): Promise<Response> {
  const formData = new FormData();
  formData.append("file", file);

  return fetch(getApiBase() + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + (getToken() ?? ""),
    },
    body: formData,
  });
}

function getStatusLabel(status: string | null | undefined): string {
  const map: Record<string, string> = {
    pending: "待批改",
    grading: "批改中",
    graded: "已批改",
  };
  return map[status ?? ""] ?? (status || "未知");
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("zh-CN", { hour12: false });
}

function extractSheets(payload: ApiResponse<AnswerSheet[] | { sheets?: AnswerSheet[] }> | null): AnswerSheet[] {
  if (!payload?.data) {
    return [];
  }
  if (Array.isArray(payload.data)) {
    return payload.data;
  }
  return payload.data.sheets ?? [];
}

function toCorrectnessValue(value: boolean | null | undefined): CorrectnessValue {
  if (value === true) {
    return "true";
  }
  if (value === false) {
    return "false";
  }
  return "null";
}

function parseCorrectnessValue(value: CorrectnessValue): boolean | null {
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return null;
}

function normalizeResults(results: GradingResult[] | undefined): GradingResult[] {
  return (results ?? []).map((item) => ({
    ...item,
    student_answer: item.student_answer ?? "",
    ai_feedback: item.ai_feedback ?? "",
    score:
      typeof item.score === "number" && Number.isFinite(item.score)
        ? item.score
        : item.score === null
          ? null
          : null,
    is_correct:
      typeof item.is_correct === "boolean" || item.is_correct === null
        ? item.is_correct
        : null,
  }));
}

export default function GradingPage() {
  const { examId } = useParams<{ examId: string }>();

  const [step, setStep] = useState<Step>(1);

  const [promptData, setPromptData] = useState<PromptData | null>(null);
  const [promptLoading, setPromptLoading] = useState(false);
  const [promptError, setPromptError] = useState("");
  const [copied, setCopied] = useState(false);

  const [importMode, setImportMode] = useState<ImportMode>("paste");
  const [jsonText, setJsonText] = useState("");
  const [jsonFile, setJsonFile] = useState<File | null>(null);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  const [sheetsLoading, setSheetsLoading] = useState(false);
  const [sheetsError, setSheetsError] = useState("");
  const [sheets, setSheets] = useState<AnswerSheet[]>([]);
  const [sheetReloadSeed, setSheetReloadSeed] = useState(0);

  const [selectedSheetId, setSelectedSheetId] = useState("");
  const [resultsLoading, setResultsLoading] = useState(false);
  const [resultsError, setResultsError] = useState("");
  const [results, setResults] = useState<GradingResult[]>([]);
  const [resultsStudentId, setResultsStudentId] = useState("");

  const [provider, setProvider] = useState<Provider>("openai");
  const [model, setModel] = useState("");
  const [autoGradeLoading, setAutoGradeLoading] = useState(false);
  const [autoGradeMessage, setAutoGradeMessage] = useState("");
  const [autoGradeError, setAutoGradeError] = useState("");

  const [manualSaveLoading, setManualSaveLoading] = useState(false);
  const [manualSaveMessage, setManualSaveMessage] = useState("");
  const [manualSaveError, setManualSaveError] = useState("");

  const selectedSheet = sheets.find((sheet) => sheet.id === selectedSheetId) ?? null;

  useEffect(() => {
    let cancelled = false;

    async function loadPrompt() {
      if (!examId) {
        setPromptError("缺少 examId 路由参数");
        setPromptData(null);
        return;
      }

      setPromptLoading(true);
      setPromptError("");
      setCopied(false);

      try {
        const response = await apiFetch(
          `/api/teacher/exams/${examId}/prompt?type=answer_recognition`
        );
        const payload = await parseJsonResponse<ApiResponse<PromptData>>(response);

        if (cancelled) {
          return;
        }

        if (!response.ok || !payload?.success || !payload.data?.prompt_text) {
          setPromptError(parseErrorMessage(payload, "生成 Prompt 失败"));
          setPromptData(null);
          return;
        }

        setPromptData(payload.data);
      } catch (error) {
        if (!cancelled) {
          setPromptError(error instanceof Error ? error.message : "生成 Prompt 失败");
          setPromptData(null);
        }
      } finally {
        if (!cancelled) {
          setPromptLoading(false);
        }
      }
    }

    void loadPrompt();

    return () => {
      cancelled = true;
    };
  }, [examId]);

  useEffect(() => {
    let cancelled = false;

    async function loadSheets() {
      if (step !== 3) {
        return;
      }
      if (!examId) {
        setSheetsError("缺少 examId 路由参数");
        setSheets([]);
        return;
      }

      setSheetsLoading(true);
      setSheetsError("");

      try {
        const response = await apiFetch(`/api/teacher/exams/${examId}/answer-sheets`);
        const payload =
          await parseJsonResponse<ApiResponse<AnswerSheet[] | { sheets?: AnswerSheet[] }>>(response);

        if (cancelled) {
          return;
        }

        if (!response.ok || !payload?.success) {
          setSheetsError(parseErrorMessage(payload, "加载答卷列表失败"));
          setSheets([]);
          return;
        }

        setSheets(extractSheets(payload));
      } catch (error) {
        if (!cancelled) {
          setSheetsError(error instanceof Error ? error.message : "加载答卷列表失败");
          setSheets([]);
        }
      } finally {
        if (!cancelled) {
          setSheetsLoading(false);
        }
      }
    }

    void loadSheets();

    return () => {
      cancelled = true;
    };
  }, [examId, step, sheetReloadSeed]);

  useEffect(() => {
    if (step !== 3) {
      return;
    }
    if (selectedSheetId && sheets.some((sheet) => sheet.id === selectedSheetId)) {
      return;
    }
    const firstId = sheets[0]?.id;
    setSelectedSheetId(firstId ?? "");
  }, [selectedSheetId, sheets, step]);

  useEffect(() => {
    let cancelled = false;

    async function loadResults() {
      if (step !== 3 || !selectedSheetId) {
        setResults([]);
        setResultsError("");
        setResultsStudentId("");
        return;
      }

      setResultsLoading(true);
      setResultsError("");
      setAutoGradeError("");
      setAutoGradeMessage("");
      setManualSaveError("");
      setManualSaveMessage("");

      try {
        const response = await apiFetch(`/api/teacher/sheets/${selectedSheetId}/results`);
        const payload = await parseJsonResponse<ApiResponse<ResultsPayload>>(response);

        if (cancelled) {
          return;
        }

        if (!response.ok || !payload?.success || !payload.data) {
          setResultsError(parseErrorMessage(payload, "加载批改结果失败"));
          setResults([]);
          setResultsStudentId("");
          return;
        }

        setResults(normalizeResults(payload.data.results));
        setResultsStudentId(payload.data.student_id ?? selectedSheet?.student_id ?? "");
      } catch (error) {
        if (!cancelled) {
          setResultsError(error instanceof Error ? error.message : "加载批改结果失败");
          setResults([]);
          setResultsStudentId("");
        }
      } finally {
        if (!cancelled) {
          setResultsLoading(false);
        }
      }
    }

    void loadResults();

    return () => {
      cancelled = true;
    };
  }, [selectedSheet?.student_id, selectedSheetId, step]);

  async function handleCopyPrompt() {
    if (!promptData?.prompt_text) {
      return;
    }

    try {
      await navigator.clipboard.writeText(promptData.prompt_text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      setPromptError(error instanceof Error ? error.message : "复制失败");
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setSubmitError("");
    setImportResult(null);
    setJsonFile(event.target.files?.[0] ?? null);
  }

  async function handleSubmitImport() {
    if (!examId) {
      setSubmitError("缺少 examId 路由参数");
      return;
    }

    setSubmitLoading(true);
    setSubmitError("");
    setImportResult(null);

    try {
      let response: Response;

      if (importMode === "paste") {
        if (!jsonText.trim()) {
          setSubmitError("请先粘贴 AI 返回的 JSON");
          setSubmitLoading(false);
          return;
        }

        response = await apiFetch(`/api/teacher/exams/${examId}/answer-sheets`, {
          method: "POST",
          headers: {
            "Content-Type": "text/plain",
          },
          body: jsonText.trim(),
        });
      } else {
        if (!jsonFile) {
          setSubmitError("请选择 .json 文件");
          setSubmitLoading(false);
          return;
        }

        response = await uploadJsonFile(`/api/teacher/exams/${examId}/answer-sheets`, jsonFile);
      }

      const payload = await parseJsonResponse<ApiResponse<ImportResult>>(response);

      if (!response.ok || !payload?.success || !payload.data) {
        setSubmitError(parseErrorMessage(payload, "导入答卷失败"));
        return;
      }

      setImportResult({
        imported_count: payload.data.imported_count ?? 0,
        warnings: payload.data.warnings ?? [],
      });
      setSheetReloadSeed((value) => value + 1);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "导入答卷失败");
    } finally {
      setSubmitLoading(false);
    }
  }

  function handleResultChange(questionId: string | undefined, patch: Partial<GradingResult>) {
    if (!questionId) {
      return;
    }
    setResults((current) =>
      current.map((item) =>
        item.question_id === questionId
          ? {
              ...item,
              ...patch,
            }
          : item
      )
    );
  }

  async function handleAutoGrade() {
    if (!examId || !selectedSheetId) {
      setAutoGradeError("请先选择答卷");
      return;
    }

    setAutoGradeLoading(true);
    setAutoGradeError("");
    setAutoGradeMessage("");
    setManualSaveMessage("");

    try {
      const response = await apiFetch(`/api/teacher/exams/${examId}/auto-grade`, {
        method: "POST",
        body: JSON.stringify({
          sheet_id: selectedSheetId,
          provider,
          model: model.trim() || undefined,
        }),
      });
      const payload = await parseJsonResponse<ApiResponse<AutoGradePayload>>(response);

      if (!response.ok || !payload?.success || !payload.data) {
        setAutoGradeError(parseErrorMessage(payload, "AI 自动批改失败"));
        return;
      }

      setResults(normalizeResults(payload.data.results));
      setAutoGradeMessage(
        `AI 已完成批改：更新 ${payload.data.updated_count ?? 0} 题，跳过 ${
          payload.data.skipped_count ?? 0
        } 题。已有人工结果不会被强制覆盖。`
      );
      setSheetReloadSeed((value) => value + 1);
    } catch (error) {
      setAutoGradeError(error instanceof Error ? error.message : "AI 自动批改失败");
    } finally {
      setAutoGradeLoading(false);
    }
  }

  async function handleSaveManualGrades() {
    if (!examId) {
      setManualSaveError("缺少 examId 路由参数");
      return;
    }
    if (!resultsStudentId) {
      setManualSaveError("当前答卷缺少 student_id，无法保存人工批改");
      return;
    }
    if (results.length === 0) {
      setManualSaveError("当前没有可保存的题目");
      return;
    }

    setManualSaveLoading(true);
    setManualSaveError("");
    setManualSaveMessage("");
    setAutoGradeMessage("");

    try {
      const response = await apiFetch(`/api/teacher/exams/${examId}/grade`, {
        method: "POST",
        body: JSON.stringify({
          student_id: resultsStudentId,
          answers: results
            .filter((item) => Boolean(item.question_id))
            .map((item) => ({
              question_id: item.question_id,
              student_answer: item.student_answer ?? "",
              is_correct: item.is_correct ?? null,
              score: item.score ?? null,
              ai_feedback: item.ai_feedback ?? "",
            })),
        }),
      });
      const payload = await parseJsonResponse<ApiResponse<{ results?: GradingResult[] }>>(response);

      if (!response.ok || !payload?.success) {
        setManualSaveError(parseErrorMessage(payload, "保存人工批改失败"));
        return;
      }

      setManualSaveMessage("人工批改结果已保存，后续仍可再次调用 AI 辅助或继续修改。");
      setSheetReloadSeed((value) => value + 1);
    } catch (error) {
      setManualSaveError(error instanceof Error ? error.message : "保存人工批改失败");
    } finally {
      setManualSaveLoading(false);
    }
  }

  return (
    <div style={pageStyle}>
      <div style={cardStyle}>
        <h1 style={titleStyle}>F4 AI 辅助批改</h1>
        <p style={subtitleStyle}>
          试卷 ID：{examId || "未提供"}。按照 Prompt 生成、JSON 导入、答卷批改三个步骤完成流程。
        </p>

        <div style={stepsWrapStyle}>
          {[
            { id: 1 as Step, title: "Step 1", text: "生成 Prompt" },
            { id: 2 as Step, title: "Step 2", text: "上传 AI JSON" },
            { id: 3 as Step, title: "Step 3", text: "批改与覆写" },
          ].map((item) => (
            <div
              key={item.id}
              style={step === item.id ? stepActiveStyle : step > item.id ? stepDoneStyle : stepBaseStyle}
            >
              <span style={stepLabelStyle}>{item.title}</span>
              <p style={stepTextStyle}>{item.text}</p>
            </div>
          ))}
        </div>

        {step === 1 ? (
          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>Step 1：生成 Prompt</h2>
            <p style={sectionTextStyle}>
              页面加载后会自动请求答卷识别 Prompt。复制后可直接粘贴到 AI 工具中使用。
            </p>

            {promptError ? <p style={errorTextStyle}>{promptError}</p> : null}

            {promptData ? (
              <>
                <div style={infoBoxStyle}>
                  <div>question_count：{promptData.question_count ?? "—"}</div>
                  <div>
                    expected_keys：
                    {(promptData.expected_keys ?? []).length > 0
                      ? (promptData.expected_keys ?? []).join(", ")
                      : "—"}
                  </div>
                </div>

                <label htmlFor="grading-prompt-text" style={labelStyle}>
                  Prompt 文本
                </label>
                <textarea
                  id="grading-prompt-text"
                  readOnly
                  value={promptData.prompt_text ?? ""}
                  style={readonlyTextareaStyle}
                  onFocus={(event) => event.currentTarget.select()}
                />

                <div style={actionRowStyle}>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    style={buttonStyle}
                    disabled={promptLoading}
                  >
                    {promptLoading ? "处理中…" : copied ? "已复制" : "复制"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    style={buttonStyle}
                    disabled={promptLoading}
                  >
                    下一步
                  </button>
                </div>
              </>
            ) : (
              <p style={sectionTextStyle}>{promptLoading ? "处理中…" : "暂无 Prompt 内容"}</p>
            )}
          </section>
        ) : null}

        {step === 2 ? (
          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>Step 2：上传 AI 返回的 JSON</h2>
            <p style={sectionTextStyle}>
              支持直接粘贴 JSON 文本，或上传 AI 返回的 `.json` 文件。
            </p>

            <div style={tabWrapStyle}>
              <button
                type="button"
                onClick={() => {
                  setImportMode("paste");
                  setSubmitError("");
                }}
                style={importMode === "paste" ? tabActiveStyle : tabStyle}
              >
                粘贴文本
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportMode("upload");
                  setSubmitError("");
                }}
                style={importMode === "upload" ? tabActiveStyle : tabStyle}
              >
                上传文件
              </button>
            </div>

            {submitError ? <p style={errorTextStyle}>{submitError}</p> : null}

            {importMode === "paste" ? (
              <>
                <label htmlFor="grading-json-text" style={labelStyle}>
                  AI 返回的 JSON
                </label>
                <textarea
                  id="grading-json-text"
                  value={jsonText}
                  onChange={(event) => setJsonText(event.target.value)}
                  style={textareaStyle}
                  placeholder="将 AI 返回的 JSON 粘贴到这里"
                />
              </>
            ) : (
              <>
                <label htmlFor="grading-json-file" style={labelStyle}>
                  选择 JSON 文件
                </label>
                <input
                  id="grading-json-file"
                  type="file"
                  accept=".json"
                  onChange={handleFileChange}
                  style={inputStyle}
                />
              </>
            )}

            <div style={actionRowStyle}>
              <button
                type="button"
                onClick={handleSubmitImport}
                style={submitLoading ? disabledButtonStyle : buttonStyle}
                disabled={submitLoading}
              >
                {submitLoading ? "处理中…" : "提交"}
              </button>
              <button
                type="button"
                onClick={() => setStep(1)}
                style={ghostButtonStyle}
                disabled={submitLoading}
              >
                返回上一步
              </button>
            </div>

            {importResult ? (
              <div style={{ ...successBoxStyle, marginTop: "20px" }}>
                <div>imported_count：{importResult.imported_count ?? 0}</div>
                <div>warnings：</div>
                {(importResult.warnings ?? []).length > 0 ? (
                  <ul style={warningListStyle}>
                    {(importResult.warnings ?? []).map((warning, index) => (
                      <li key={`${warning}-${index}`}>{warning}</li>
                    ))}
                  </ul>
                ) : (
                  <div>无</div>
                )}

                <div style={actionRowStyle}>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    style={secondaryButtonStyle}
                    disabled={submitLoading}
                  >
                    进入批改
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {step === 3 ? (
          <section style={sectionStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
                marginBottom: "8px",
              }}
            >
              <h2 style={{ ...sectionTitleStyle, marginBottom: 0 }}>Step 3：手动批改与 AI 自动批改</h2>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button type="button" onClick={() => setSheetReloadSeed((value) => value + 1)} style={ghostButtonStyle}>
                  刷新答卷
                </button>
                <button type="button" onClick={() => setStep(2)} style={ghostButtonStyle}>
                  重新导入
                </button>
              </div>
            </div>
            <p style={sectionTextStyle}>
              先选择一张答卷，再决定是否用 AI 预批改。AI 结果写入后，老师仍可继续逐题手动覆写并保存。
            </p>

            {sheetsError ? <p style={errorTextStyle}>{sheetsError}</p> : null}

            {sheetsLoading ? (
              <p style={sectionTextStyle}>正在加载答卷列表…</p>
            ) : sheets.length === 0 ? (
              <p style={sectionTextStyle}>暂无答卷数据。</p>
            ) : (
              <div style={tableWrapStyle}>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>student_name</th>
                      <th style={thStyle}>status</th>
                      <th style={thStyle}>submitted_at</th>
                      <th style={thStyle}>created_at</th>
                      <th style={thStyle}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheets.map((sheet, index) => {
                      const active = sheet.id === selectedSheetId;
                      return (
                        <tr key={sheet.id ?? `${sheet.student_name ?? "sheet"}-${index}`}>
                          <td style={tdStyle}>{sheet.student_name || "—"}</td>
                          <td style={tdStyle}>{getStatusLabel(sheet.status)}</td>
                          <td style={tdStyle}>{formatDateTime(sheet.submitted_at)}</td>
                          <td style={tdStyle}>{formatDateTime(sheet.created_at)}</td>
                          <td style={tdStyle}>
                            <button
                              type="button"
                              onClick={() => setSelectedSheetId(sheet.id ?? "")}
                              style={active ? secondaryButtonStyle : ghostButtonStyle}
                            >
                              {active ? "当前答卷" : "查看批改"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {selectedSheet ? (
              <div style={{ ...infoBoxStyle, marginTop: "20px" }}>
                <div>当前答卷：{selectedSheet.student_name || "未命名学生"}</div>
                <div>student_id：{selectedSheet.student_id || resultsStudentId || "—"}</div>
                <div>status：{getStatusLabel(selectedSheet.status)}</div>
              </div>
            ) : null}

            {resultsError ? <p style={{ ...errorTextStyle, marginTop: "16px" }}>{resultsError}</p> : null}
            {autoGradeError ? <p style={errorTextStyle}>{autoGradeError}</p> : null}
            {manualSaveError ? <p style={errorTextStyle}>{manualSaveError}</p> : null}
            {autoGradeMessage ? <div style={successBoxStyle}>{autoGradeMessage}</div> : null}
            {manualSaveMessage ? <div style={successBoxStyle}>{manualSaveMessage}</div> : null}

            {selectedSheetId ? (
              <div style={{ ...sectionStyle, marginTop: "20px", marginBottom: 0, background: "#ffffff" }}>
                <h3 style={{ ...sectionTitleStyle, fontSize: "18px" }}>批改工具栏</h3>
                <p style={sectionTextStyle}>
                  选择 provider 与模型后可执行 AI 自动批改。保存人工批改时会以当前表单值为准。
                </p>

                <div style={twoColStyle}>
                  <div>
                    <label htmlFor="grader-provider" style={labelStyle}>
                      AI Provider
                    </label>
                    <select
                      id="grader-provider"
                      value={provider}
                      onChange={(event) => setProvider(event.target.value as Provider)}
                      style={inputStyle}
                    >
                      <option value="openai">OpenAI</option>
                      <option value="doubao">豆包</option>
                      <option value="gemini">Gemini</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="grader-model" style={labelStyle}>
                      模型名称（可选）
                    </label>
                    <input
                      id="grader-model"
                      value={model}
                      onChange={(event) => setModel(event.target.value)}
                      style={inputStyle}
                      placeholder="留空则走后端默认模型"
                    />
                  </div>
                </div>

                <div style={actionRowStyle}>
                  <button
                    type="button"
                    onClick={handleAutoGrade}
                    style={autoGradeLoading ? disabledButtonStyle : warningButtonStyle}
                    disabled={autoGradeLoading || resultsLoading || !selectedSheetId}
                  >
                    {autoGradeLoading ? "AI 批改中…" : "AI 自动批改"}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveManualGrades}
                    style={manualSaveLoading ? disabledButtonStyle : buttonStyle}
                    disabled={manualSaveLoading || resultsLoading || results.length === 0}
                  >
                    {manualSaveLoading ? "保存中…" : "保存人工批改"}
                  </button>
                </div>
              </div>
            ) : null}

            {resultsLoading ? (
              <p style={{ ...sectionTextStyle, marginTop: "20px" }}>正在加载题目明细…</p>
            ) : results.length > 0 ? (
              <div style={{ marginTop: "20px" }}>
                {results.map((result, index) => (
                  <article key={result.question_id ?? `question-${index}`} style={questionCardStyle}>
                    <h3 style={questionHeaderStyle}>
                      第 {result.q_number ?? index + 1} 题
                      {result.skipped ? "（保留现有结果）" : ""}
                    </h3>

                    <div style={twoColStyle}>
                      <div>
                        <label style={labelStyle}>题目内容</label>
                        <textarea
                          readOnly
                          value={result.question_content ?? ""}
                          style={{ ...readonlyTextareaStyle, minHeight: "120px", marginBottom: "12px" }}
                        />
                      </div>
                      <div>
                        <label style={labelStyle}>参考答案</label>
                        <textarea
                          readOnly
                          value={result.reference_answer ?? ""}
                          style={{ ...readonlyTextareaStyle, minHeight: "120px", marginBottom: "12px" }}
                          placeholder="暂无参考答案"
                        />
                      </div>
                    </div>

                    <label style={labelStyle}>学生答案</label>
                    <textarea
                      value={result.student_answer ?? ""}
                      onChange={(event) =>
                        handleResultChange(result.question_id, { student_answer: event.target.value })
                      }
                      style={{ ...compactTextareaStyle, marginBottom: "12px" }}
                    />

                    <div style={twoColStyle}>
                      <div>
                        <label style={labelStyle}>是否正确</label>
                        <select
                          value={toCorrectnessValue(result.is_correct)}
                          onChange={(event) =>
                            handleResultChange(result.question_id, {
                              is_correct: parseCorrectnessValue(event.target.value as CorrectnessValue),
                            })
                          }
                          style={inputStyle}
                        >
                          <option value="null">待定</option>
                          <option value="true">正确</option>
                          <option value="false">错误</option>
                        </select>
                      </div>
                      <div>
                        <label style={labelStyle}>score（AI 默认 0~1，可人工改）</label>
                        <input
                          type="number"
                          step="0.1"
                          value={result.score ?? ""}
                          onChange={(event) =>
                            handleResultChange(result.question_id, {
                              score:
                                event.target.value === ""
                                  ? null
                                  : Number.isNaN(Number(event.target.value))
                                    ? null
                                    : Number(event.target.value),
                            })
                          }
                          style={inputStyle}
                        />
                      </div>
                    </div>

                    <label style={labelStyle}>AI / 人工反馈</label>
                    <textarea
                      value={result.ai_feedback ?? ""}
                      onChange={(event) =>
                        handleResultChange(result.question_id, { ai_feedback: event.target.value })
                      }
                      style={{ ...compactTextareaStyle, marginBottom: 0 }}
                    />
                  </article>
                ))}
              </div>
            ) : selectedSheetId ? (
              <p style={{ ...sectionTextStyle, marginTop: "20px" }}>当前答卷暂无题目明细。</p>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
