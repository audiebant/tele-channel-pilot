import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import type { UserRole } from "@prisma/client";
import { hashPassword, normalizeUsername } from "@/lib/auth/password";

const ERROR_BANNERS: Record<string, string> = {
  missingFields: "需要提供 Telegram ID，或用户名 + 初始密码（二选一）",
  badTelegram: "Telegram ID 只能是数字",
  badUsername: "用户名需为 3-64 位小写字母、数字、_.-",
  shortPassword: "初始密码至少 8 位",
  duplicateUsername: "用户名已存在",
  duplicateTelegram: "该 Telegram ID 已在白名单中",
  shortResetPassword: "新密码至少 8 位",
};

async function createUser(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) return;

  const tidStr = String(formData.get("telegramId") ?? "").trim();
  const username = normalizeUsername(String(formData.get("username") ?? ""));
  const password = String(formData.get("password") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const role = (String(formData.get("role")) === "ADMIN" ? "ADMIN" : "EDITOR") as UserRole;

  const hasTelegram = tidStr.length > 0;
  const hasPassword = username.length > 0 || password.length > 0;
  if (!name || (!hasTelegram && !hasPassword)) {
    redirect("/settings/users?error=missingFields");
  }
  // Exactly one identity kind per invite — keep accounts legible.
  if (hasTelegram && hasPassword) {
    redirect("/settings/users?error=missingFields");
  }
  let telegramId: bigint | null = null;
  if (hasTelegram) {
    if (!/^\d+$/.test(tidStr)) redirect("/settings/users?error=badTelegram");
    telegramId = BigInt(tidStr);
  }
  if (hasPassword) {
    if (!/^[a-z0-9_.-]{3,64}$/.test(username)) redirect("/settings/users?error=badUsername");
    if (password.length < 8 || password.length > 128) {
      redirect("/settings/users?error=shortPassword");
    }
  }

  // Note: redirect() throws NEXT_REDIRECT — never place it inside a catch that
  // swallows. Capture the error, branch outside.
  const result = await prisma.user
    .create({
      data: {
        telegramId,
        username: hasPassword ? username : null,
        passwordHash: hasPassword ? await hashPassword(password) : null,
        name,
        role,
      },
    })
    .catch((e: unknown) => e);

  if (
    typeof result === "object" &&
    result !== null &&
    "code" in result &&
    (result as { code?: string }).code === "P2002"
  ) {
    const target = JSON.stringify(
      (result as { meta?: { target?: unknown } }).meta?.target ?? "",
    );
    redirect(
      target.includes("username")
        ? "/settings/users?error=duplicateUsername"
        : "/settings/users?error=duplicateTelegram",
    );
  }
  revalidatePath("/settings/users");
}

async function resetPassword(id: string, formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) return;
  const password = String(formData.get("password") ?? "");
  if (password.length < 8 || password.length > 128) {
    redirect("/settings/users?error=shortResetPassword");
  }
  await prisma.user.update({
    where: { id: BigInt(id) },
    data: { passwordHash: await hashPassword(password) },
  });
  revalidatePath("/settings/users");
}

async function setRole(id: string, role: UserRole) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) return;
  await prisma.user.update({ where: { id: BigInt(id) }, data: { role } });
  revalidatePath("/settings/users");
}

async function deleteUser(id: string) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) return;
  // refuse to delete yourself
  if (id === admin.sub) return;
  await prisma.user.delete({ where: { id: BigInt(id) } }).catch(() => {});
  revalidatePath("/settings/users");
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect("/posts");

  const [users, { error }] = await Promise.all([
    prisma.user.findMany({ orderBy: { createdAt: "desc" } }),
    searchParams,
  ]);
  const banner = error && ERROR_BANNERS[error] ? ERROR_BANNERS[error] : null;

  const input =
    "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-3xl">
        <a href="/posts" className="text-sm text-neutral-500 hover:text-neutral-800">
          ← 返回
        </a>
        <h1 className="mt-2 mb-6 text-2xl font-semibold text-neutral-900">用户管理</h1>

        {banner && (
          <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{banner}</p>
        )}

        <section className="mb-8 rounded-2xl border border-neutral-200 bg-white p-6">
          <h2 className="mb-1 text-sm font-semibold text-neutral-700">邀请用户</h2>
          <p className="mb-3 text-xs text-neutral-400">
            填 Telegram ID（白名单登录），或填用户名 + 初始密码（账号密码登录），二选一。
          </p>
          <form action={createUser} className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-neutral-500">
                Telegram ID（可选）
                <input name="telegramId" pattern="\d+" placeholder="123456789" className={`${input} w-40`} />
              </label>
              <label className="text-xs text-neutral-500">
                显示名
                <input name="name" required placeholder="张三" className={`${input} w-32`} />
              </label>
              <label className="text-xs text-neutral-500">
                角色
                <select
                  name="role"
                  defaultValue="EDITOR"
                  className="mt-1 block rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
                >
                  <option value="EDITOR">editor</option>
                  <option value="ADMIN">admin</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-end gap-3 border-t border-neutral-100 pt-3">
              <label className="text-xs text-neutral-500">
                用户名（可选，小写字母/数字/_.-）
                <input name="username" autoCapitalize="none" spellCheck={false} placeholder="alice" className={`${input} w-40`} />
              </label>
              <label className="text-xs text-neutral-500">
                初始密码（至少 8 位）
                <input name="password" type="password" placeholder="••••••••" className={`${input} w-40`} />
              </label>
              <button
                type="submit"
                className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white"
              >
                添加
              </button>
            </div>
          </form>
        </section>

        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-2 font-medium">显示名</th>
                <th className="px-4 py-2 font-medium">Telegram ID</th>
                <th className="px-4 py-2 font-medium">用户名</th>
                <th className="px-4 py-2 font-medium">角色</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id.toString()} className="border-t border-neutral-100 align-top">
                  <td className="px-4 py-3 text-neutral-900">
                    {u.name}
                    {u.id.toString() === admin.sub && (
                      <span className="ml-2 text-xs text-neutral-400">（你）</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-neutral-500">
                    {u.telegramId?.toString() ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-neutral-500">
                    {u.username ?? "—"}
                    <details className="mt-1">
                      <summary className="cursor-pointer text-[11px] text-neutral-400 hover:text-neutral-600">
                        {u.passwordHash ? "重置密码" : "设置密码（开启账密登录）"}
                      </summary>
                      <form action={resetPassword.bind(null, u.id.toString())} className="mt-1 flex gap-1">
                        <input
                          name="password"
                          type="password"
                          placeholder="新密码（≥8 位）"
                          minLength={8}
                          maxLength={128}
                          required
                          className="w-40 rounded border border-neutral-300 px-2 py-1 text-xs outline-none focus:border-neutral-900"
                        />
                        <button
                          type="submit"
                          className="rounded bg-neutral-900 px-2 py-1 text-xs text-white"
                        >
                          保存
                        </button>
                      </form>
                    </details>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${
                        u.role === "ADMIN"
                          ? "bg-purple-100 text-purple-700"
                          : "bg-neutral-100 text-neutral-600"
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2 text-xs">
                      {u.role !== "ADMIN" ? (
                        <form action={setRole.bind(null, u.id.toString(), "ADMIN")}>
                          <button type="submit" className="text-neutral-600 hover:underline">
                            设为 admin
                          </button>
                        </form>
                      ) : (
                        <form action={setRole.bind(null, u.id.toString(), "EDITOR")}>
                          <button type="submit" className="text-neutral-600 hover:underline">
                            设为 editor
                          </button>
                        </form>
                      )}
                      <form action={deleteUser.bind(null, u.id.toString())}>
                        <button
                          type="submit"
                          className="text-red-600 hover:underline disabled:opacity-30"
                          disabled={u.id.toString() === admin.sub}
                        >
                          删除
                        </button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
