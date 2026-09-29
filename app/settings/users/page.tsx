import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import type { UserRole } from "@prisma/client";

async function createUser(formData: FormData) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) return;
  const tidStr = String(formData.get("telegramId") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const role = (String(formData.get("role")) === "ADMIN" ? "ADMIN" : "EDITOR") as UserRole;
  if (!/^\d+$/.test(tidStr) || !name) return;
  await prisma.user
    .create({ data: { telegramId: BigInt(tidStr), name, role } })
    .catch(() => {
      // duplicate telegramId — ignore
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

export default async function UsersPage() {
  const admin = await requireAdmin();
  if (!admin) redirect("/posts");

  const users = await prisma.user.findMany({ orderBy: { createdAt: "desc" } });

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-3xl">
        <a href="/posts" className="text-sm text-neutral-500 hover:text-neutral-800">
          ← 返回
        </a>
        <h1 className="mt-2 mb-6 text-2xl font-semibold text-neutral-900">用户管理</h1>

        <section className="mb-8 rounded-2xl border border-neutral-200 bg-white p-6">
          <h2 className="mb-3 text-sm font-semibold text-neutral-700">邀请用户（按 Telegram ID 加入白名单）</h2>
          <form action={createUser} className="flex flex-wrap items-end gap-3">
            <label className="text-xs text-neutral-500">
              Telegram ID
              <input
                name="telegramId"
                required
                pattern="\d+"
                placeholder="123456789"
                className="mt-1 block w-40 rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
              />
            </label>
            <label className="text-xs text-neutral-500">
              显示名
              <input
                name="name"
                required
                placeholder="张三"
                className="mt-1 block w-40 rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
              />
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
            <button
              type="submit"
              className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white"
            >
              添加
            </button>
          </form>
        </section>

        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-2 font-medium">显示名</th>
                <th className="px-4 py-2 font-medium">Telegram ID</th>
                <th className="px-4 py-2 font-medium">角色</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id.toString()} className="border-t border-neutral-100">
                  <td className="px-4 py-3 text-neutral-900">
                    {u.name}
                    {u.id.toString() === admin.sub && (
                      <span className="ml-2 text-xs text-neutral-400">（你）</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-neutral-500">
                    {u.telegramId?.toString() ?? "—"}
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
