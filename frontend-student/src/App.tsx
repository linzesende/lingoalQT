import { useEffect, useState } from "react";

import LoginPage from "./pages/LoginPage";
import { clearToken, getApiBase, getToken, setApiBase } from "./utils/storage";

const shellStyle = {
  minHeight: "100vh",
  background: "linear-gradient(180deg, #eff6ff 0%, #f8fafc 100%)",
} as const;

const homeStyle = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "24px",
} as const;

const cardStyle = {
  width: "100%",
  maxWidth: "420px",
  padding: "28px",
  borderRadius: "18px",
  background: "#ffffff",
  boxShadow: "0 18px 44px rgba(15, 23, 42, 0.12)",
  color: "#0f172a",
} as const;

const metaStyle = {
  marginTop: "16px",
  fontSize: "13px",
  color: "#64748b",
  lineHeight: 1.6,
} as const;

const buttonStyle = {
  marginTop: "16px",
  minHeight: "44px",
  padding: "0 16px",
  border: "none",
  borderRadius: "12px",
  background: "#0f172a",
  color: "#ffffff",
  fontSize: "15px",
  cursor: "pointer",
} as const;

function normalizeApiBase(value: string | null): string | null {
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value);
    return url.origin;
  } catch {
    return null;
  }
}

function HomePage({ apiBase }: { apiBase: string }) {
  return (
    <div style={homeStyle}>
      <div style={cardStyle}>
        <h1 style={{ margin: "0 0 8px" }}>登录成功</h1>
        <p style={{ margin: 0, color: "#334155", lineHeight: 1.6 }}>
          学生端会话已经写入本地存储，后续页面可以继续基于 Token 扩展。
        </p>
        <div style={metaStyle}>当前 API 服务：{apiBase}</div>
        <button
          type="button"
          style={buttonStyle}
          onClick={() => {
            clearToken();
            window.location.href = "/";
          }}
        >
          退出登录
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [apiBase, setApiBaseState] = useState(() => getApiBase());
  const pathname = window.location.pathname;
  const token = getToken();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextApiBase = normalizeApiBase(params.get("api"));

    if (!nextApiBase) {
      return;
    }

    setApiBase(nextApiBase);
    setApiBaseState(nextApiBase);
  }, []);

  useEffect(() => {
    if (pathname === "/home" && !token) {
      window.history.replaceState({}, "", "/");
    }
  }, [pathname, token]);

  if (pathname === "/home" && token) {
    return (
      <div style={shellStyle}>
        <HomePage apiBase={apiBase} />
      </div>
    );
  }

  return (
    <div style={shellStyle}>
      <LoginPage />
    </div>
  );
}
