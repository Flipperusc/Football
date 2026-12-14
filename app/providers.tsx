"use client";

import "@ant-design/v5-patch-for-react-19";

import { App, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import type { ReactNode } from "react";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: "#155eef",
          colorText: "#17243b",
          colorTextSecondary: "#536580",
          colorBorder: "#ccd7e6",
          colorBorderSecondary: "#e4ebf4",
          colorLink: "#1056d9",
          borderRadius: 8,
          fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
        },
        components: {
          Button: { primaryShadow: "none", defaultShadow: "none" },
          Modal: { borderRadiusLG: 14 },
          Table: { headerBg: "#f2f6fc", headerColor: "#40577b", rowHoverBg: "#f5f9ff", cellPaddingBlock: 13 }
        }
      }}
    >
      <App>{children}</App>
    </ConfigProvider>
  );
}
