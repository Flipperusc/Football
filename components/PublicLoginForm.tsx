"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Form, Input } from "antd";
import { LockKeyhole } from "lucide-react";
import { ApiRequestError, requestJson } from "@/lib/client-types";

type LoginValues = { username: string; password: string };

export default function PublicLoginForm({ onSuccess }: { onSuccess: () => void }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  async function login(values: LoginValues) {
    setLoading(true);
    try {
      await requestJson<{ ok: boolean }>("/api/admin/login", {
        method: "POST",
        body: JSON.stringify(values)
      });
      message.success("登录成功");
      onSuccess();
      router.push("/admin");
    } catch (error) {
      message.error(error instanceof ApiRequestError ? error.message : "登录失败，请检查网络后再试。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Form<LoginValues> layout="vertical" onFinish={login}>
      <Form.Item name="username" label="管理员账号" rules={[{ required: true, message: "请输入管理员账号" }]}>
        <Input autoComplete="username" />
      </Form.Item>
      <Form.Item name="password" label="管理员密码" rules={[{ required: true, message: "请输入管理员密码" }]}>
        <Input.Password autoComplete="current-password" />
      </Form.Item>
      <Button block type="primary" htmlType="submit" icon={<LockKeyhole size={16} />} loading={loading}>进入后台</Button>
    </Form>
  );
}
