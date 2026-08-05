// Minimal locale switcher (server actions, no client JS). Sets the `locale`
// cookie + persists to User.locale when signed in, then revalidates the layout.

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { SUPPORTED } from "@/i18n/request";

async function setLocale(locale: string) {
  "use server";
  if (!(SUPPORTED as readonly string[]).includes(locale)) return;
  const user = await currentUser();
  const store = await cookies();
  store.set("locale", locale, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  if (user) {
    await prisma.user
      .update({ where: { id: BigInt(user.sub) }, data: { locale } })
      .catch(() => {});
  }
  revalidatePath("/", "layout");
}

const LABELS: Record<string, string> = { zh: "中文", en: "EN", ru: "RU" };

export function LocaleSwitcher({ current }: { current: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      {SUPPORTED.map((code) => (
        <form key={code} action={setLocale.bind(null, code)}>
          <button
            type="submit"
            className={
              current === code
                ? "font-semibold text-neutral-900"
                : "text-neutral-400 hover:text-neutral-700"
            }
          >
            {LABELS[code]}
          </button>
        </form>
      ))}
    </div>
  );
}
