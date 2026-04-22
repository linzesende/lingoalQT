import { FormEvent, useState } from "react";

import { apiFetch } from "../api/client";
import { setToken } from "../utils/storage";

type LoginResponse = {
  success: boolean;
  error?: string;
  data?: {
    token: string;
    student: {
      id: string;
      name: string;
      class_id: string;
    };
  };
};

const pageStyle = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "24px",
  background: "#f4f7fb",
} as const;

const cardStyle = {
  width: "100%",
  maxWidth: "360px",
  padding: "28px",
  borderRadius: "16px",
  background: "#ffffff",
  boxShadow: "0 14px 40px rgba(15, 23, 42, 0.08)",
} as const;

const titleStyle = {
  margin: "0 0 8px",
  fontSize: "28px",
  color: "#0f172a",
} as const;

const subtitleStyle = {
  margin: "0 0 20px",
  fontSize: "14px",
  color: "#475569",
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
  minHeight: "48px",
  padding: "12px 14px",
  marginBottom: "16px",
  border: "1px solid #cbd5e1",
  borderRadius: "12px",
  fontSize: "16px",
  boxSizing: "border-box",
} as const;

const buttonStyle = {
  width: "100%",
  minHeight: "48px",
  border: "none",
  borderRadius: "12px",
  background: "#2563eb",
  color: "#ffffff",
  fontSize: "16px",
  fontWeight: 600,
  cursor: "pointer",
} as const;

const errorStyle = {
  marginBottom: "16px",
  padding: "10px 12px",
  borderRadius: "10px",
  background: "#fee2e2",
  color: "#b91c1c",
  fontSize: "14px",
} as const;

export default function LoginPage() {
  const [studentNo, setStudentNo] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");

    try {
      const response = await apiFetch("/api/student/login", {
        method: "POST",
        body: JSON.stringify({
          student_no: studentNo,
          login_code: loginCode,
        }),
      });
      const result = (await response.json()) as LoginResponse;

      if (!response.ok || !result.success || !result.data?.token) {
        setError(result.error ?? "登录失败");
        return;
      }

      setToken(result.data.token);
      window.location.href = "/home";
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "网络请求失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={pageStyle}>
      <form style={cardStyle} onSubmit={handleSubmit}>
        <h1 style={titleStyle}>学生登录</h1>
        <p style={subtitleStyle}>请输入学号和登录码进入学习空间。</p>

        {error ? <div style={errorStyle}>{error}</div> : null}

        <label style={labelStyle} htmlFor="student_no">
          学号
        </label>
        <input
          id="student_no"
          name="student_no"
          type="text"
          value={studentNo}
          onChange={(event) => setStudentNo(event.target.value)}
          style={inputStyle}
          autoComplete="username"
          placeholder="请输入学号"
        />

        <label style={labelStyle} htmlFor="login_code">
          登录码
        </label>
        <input
          id="login_code"
          name="login_code"
          type="password"
          value={loginCode}
          onChange={(event) => setLoginCode(event.target.value)}
          style={inputStyle}
          autoComplete="current-password"
          placeholder="请输入登录码"
        />

        <button type="submit" style={buttonStyle} disabled={loading}>
          {loading ? "登录中..." : "登录"}
        </button>
      </form>
    </div>
  );
}
