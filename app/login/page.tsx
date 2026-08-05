import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";

const ERRORS: Record<string, string> = {
  invalid: "登录校验失败或已过期，请重试。",
  notwhitelisted: "你的账号不在白名单中，请联系管理员添加。",
  notconfigured: "系统尚未配置 Bot Token，请联系管理员设置 TELEGRAM_BOT_TOKEN。",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await currentUser();
  if (user) redirect("/posts");

  const { error } = await searchParams;
  const botUsername = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";

  return (
    <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm border border-neutral-200">
        <h1 className="text-xl font-semibold text-neutral-900">频道管理后台</h1>
        <p className="mt-1 text-sm text-neutral-500">使用 Telegram 账号登录</p>

        <div className="mt-6 flex justify-center">
          {botUsername ? (
            <script
              async
              src="https://telegram.org/js/telegram-widget.js?22"
              data-telegram-login={botUsername}
              data-size="large"
              data-auth-url={`${appUrl}/api/auth/login`}
              data-request-access="write"
            />
          ) : (
            <p className="text-sm text-red-600">
              未配置 NEXT_PUBLIC_TELEGRAM_BOT_USERNAME。
            </p>
          )}
        </div>

        {error && ERRORS[error] && (
          <p className="mt-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {ERRORS[error]}
          </p>
        )}
      </div>
    </main>
  );
}
