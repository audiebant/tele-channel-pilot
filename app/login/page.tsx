import { redirect } from "next/navigation";
import { getTranslations, getLocale } from "next-intl/server";
import { currentUser } from "@/lib/auth/session";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";

const ERROR_KEYS = ["invalid", "notwhitelisted", "notconfigured"] as const;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await currentUser();
  if (user) redirect("/posts");

  const t = await getTranslations("login");
  const locale = await getLocale();
  const { error } = await searchParams;
  const errorKey =
    error && (ERROR_KEYS as readonly string[]).includes(error) ? error : null;

  const botUsername = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";

  return (
    <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm border border-neutral-200">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-semibold text-neutral-900">{t("title")}</h1>
            <p className="mt-1 text-sm text-neutral-500">{t("subtitle")}</p>
          </div>
          <LocaleSwitcher current={locale} />
        </div>

        <div className="mt-6 flex justify-center">
          {botUsername ? (
            <script
              async
              src="https://telegram.org/js/telegram-widget.js?22"
              data-telegram-login={botUsername}
              data-size="large"
              data-auth-url={`${appUrl}/api/auth/login`}
              data-request-access="write"
              data-lang={locale}
            />
          ) : (
            <p className="text-sm text-red-600">{t("botNotConfigured")}</p>
          )}
        </div>

        {errorKey && (
          <p className="mt-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {t(`errors.${errorKey}` as "invalid")}
          </p>
        )}
      </div>
    </main>
  );
}
