import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, LockKeyhole, Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { resetPasswordByEmail, sendForgotPasswordCode } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { validateEmail } from "@/utils/auth/register-rules";

import { AUTH_ICON, AUTH_INPUT, AUTH_SUBMIT } from "./auth-panel";
import { PasswordField } from "./password-field";

/**
 * 找回密码：邮箱收验证码 → 设新密码。成功后回到登录页，不自动登录。
 * 邮箱是否存在不体现在响应里（后端做了防枚举），失败只给统一的就地提示。
 */
export function ForgotForm({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const sendCode = async () => {
    const bad = validateEmail(email);
    if (bad) {
      setError(bad);
      return;
    }
    setSending(true);
    setError("");
    try {
      await sendForgotPasswordCode({ email: email.trim() });
      setSent(true);
      toast.success("验证码已发送，10 分钟内有效");
    } catch {
      // 请求失败的全局 toast 由拦截器弹；这里不暴露邮箱是否注册过
    } finally {
      setSending(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      await resetPasswordByEmail({ email: email.trim(), code: code.trim(), password });
      toast.success("密码已重置，请用新密码登录");
      onDone();
    } catch {
      setError("重置失败，请检查验证码和新密码");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="mt-4 space-y-3" onSubmit={submit}>
      <div className="relative">
        <Label htmlFor="forgot-email" className="sr-only">
          邮箱
        </Label>
        <Mail className={AUTH_ICON} />
        <Input
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={128}
          placeholder="注册时使用的邮箱"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={sent || sending}
          className={AUTH_INPUT}
        />
      </div>

      <div className="relative">
        <Label htmlFor="forgot-code" className="sr-only">
          验证码
        </Label>
        <ShieldCheck className={AUTH_ICON} />
        <Input
          id="forgot-code"
          name="code"
          inputMode="numeric"
          pattern="[0-9]{6}"
          required
          minLength={6}
          maxLength={6}
          placeholder="6 位验证码"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          disabled={loading}
          className={AUTH_INPUT}
        />
        <button
          type="button"
          onClick={() => void sendCode()}
          disabled={sending || sent}
          className="text-on-stage-muted hover:text-on-stage absolute top-1/2 right-3 -translate-y-1/2 text-xs disabled:opacity-60"
        >
          {sending ? "发送中..." : sent ? "已发送" : "获取验证码"}
        </button>
      </div>

      <div className="relative">
        <Label htmlFor="forgot-password" className="sr-only">
          新密码
        </Label>
        <LockKeyhole className={AUTH_ICON} />
        <PasswordField
          id="forgot-password"
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          placeholder="新密码（至少 8 位）"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={loading}
          className={AUTH_INPUT}
        />
      </div>

      {error && (
        <p role="alert" className="text-destructive text-center text-sm">
          {error}
        </p>
      )}

      <Button type="submit" size="lg" disabled={loading || !sent} className={AUTH_SUBMIT}>
        {loading ? (
          <>
            <LoaderCircle className="size-4 animate-spin" /> 重置中...
          </>
        ) : (
          <>
            确认重置 <ArrowRight className="size-4" />
          </>
        )}
      </Button>

      <button
        type="button"
        onClick={onDone}
        className="text-on-stage-muted hover:text-on-stage mx-auto flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-3.5" /> 返回登录
      </button>
    </form>
  );
}
