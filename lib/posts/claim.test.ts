import { describe, it, expect, vi, beforeEach } from "vitest";

// Boundary doubles: Telegram HTTP, the DB and object storage. Everything in
// between (filtering, grouping, limits, ordering, confirmation) is real.

vi.mock("@/lib/telegram/client", () => ({ tgJson: vi.fn(), tgDownload: vi.fn() }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    post: { findFirst: vi.fn(), create: vi.fn() },
    postLog: { create: vi.fn() },
    botConfig: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/crypto", () => ({
  decryptToken: (stored: Uint8Array) => {
    const token = new TextDecoder().decode(stored);
    if (token === "corrupt") throw new Error("Unsupported state or unable to authenticate data");
    return token;
  },
}));

const storage = vi.hoisted(() => ({ put: vi.fn(), delete: vi.fn(), get: vi.fn() }));
vi.mock("@/lib/media/storage-adapter", () => ({ getStorage: () => storage }));

import { tgJson, tgDownload } from "@/lib/telegram/client";
import { prisma } from "@/lib/prisma";
import {
  claimForwardedPosts,
  collectForwarded,
  chatMatches,
  bindingsOfBot,
  type TgInboxUpdate,
  type TgInboxMessage,
  type Binding,
} from "./claim";

const json = vi.mocked(tgJson);
const download = vi.mocked(tgDownload);
const findFirst = vi.mocked(prisma.post.findFirst);
const create = vi.mocked(prisma.post.create);
const logCreate = vi.mocked(prisma.postLog.create);
const findMany = vi.mocked(prisma.botConfig.findMany);

const CH = { id: -1001, type: "channel" };
type Extra = Partial<TgInboxMessage> & Record<string, unknown>;
const fwd = (updateId: number, messageId: number, extra: Extra = {}): TgInboxUpdate => ({
  update_id: updateId,
  message: {
    forward_origin: { type: "channel", date: 1700000000, chat: CH, message_id: messageId },
    ...extra,
  } as TgInboxMessage,
});
const fromChat = (updateId: number, chat: { id: number; type: string }, messageId: number) => ({
  update_id: updateId,
  message: {
    forward_origin: { type: "channel", date: 1700000000, chat, message_id: messageId },
    text: "x",
  },
});
const enc = (s: string) => new TextEncoder().encode(s);

/** Route every Telegram method to a canned answer; records the calls. */
function telegram(answer: (method: string, fileId: unknown) => unknown) {
  const impl = async (_token: string, method: string, params: Record<string, unknown> = {}) =>
    answer(method, params.file_id);
  json.mockImplementation(impl as unknown as typeof tgJson);
}
const FILE_OK = (fileId: unknown) =>
  ({ ok: true, result: { file_path: String(fileId).startsWith("v") ? "videos/file_2.mp4" : "photos/file_1.jpg" } });
const inbox = (pages: TgInboxUpdate[][]) =>
  telegram((method, fileId) => {
    if (method === "getMe") return { ok: true, result: { username: "pub_bot" } };
    if (method === "getUpdates") return { ok: true, result: pages.shift() ?? [] };
    if (method === "getFile") return FILE_OK(fileId);
    throw new Error(`unexpected method ${method}`);
  });

const A: Binding = { channelId: 7, chatId: "-1001" };
const INPUT = { token: "t", bindings: [A], authorId: 5n };
let nextId = 40;

beforeEach(() => {
  vi.clearAllMocks();
  nextId = 40;
  findFirst.mockResolvedValue(null);
  const createImpl = async (args: unknown) => ({ id: BigInt(++nextId), ...(args as object) });
  create.mockImplementation(createImpl as unknown as typeof create);
  logCreate.mockResolvedValue({ id: 1n } as never);
  download.mockResolvedValue({ body: new Uint8Array([1, 2, 3]) });
});
const updatesCalls = () =>
  json.mock.calls.filter((c) => c[1] === "getUpdates").map((c) => c[2]);
const getFileIds = () =>
  json.mock.calls.filter((c) => c[1] === "getFile").map((c) => c[2]?.file_id);
/** Among all Telegram calls, the position of the one that confirms the inbox (-1 = never). */
const ackOrder = () => {
  const i = json.mock.calls.findIndex((c) => c[1] === "getUpdates" && c[2]?.limit === 1);
  return i === -1 ? -1 : json.mock.invocationCallOrder[i];
};

describe("bindingsOfBot", () => {
  it("lists the selected channel first, then the other channels on the same token", async () => {
    findMany.mockResolvedValue([
      { id: 1, chatId: "-1", botTokenEnc: enc("a") },
      { id: 2, chatId: "-2", botTokenEnc: enc("corrupt") },
      { id: 3, chatId: "-3", botTokenEnc: enc("a") },
    ] as never);

    // The row this key cannot open is skipped; it must not break the others.
    expect(await bindingsOfBot("a", { id: 3, chatId: "-3" })).toEqual([
      { channelId: 3, chatId: "-3" },
      { channelId: 1, chatId: "-1" },
    ]);
  });
});

describe("chatMatches", () => {
  it("accepts a numeric id, @username or bare username binding", () => {
    const chat = { id: -1001, type: "channel", username: "News" };
    expect(chatMatches("-1001", chat)).toBe(true);
    expect(chatMatches("@news", chat)).toBe(true);
    expect(chatMatches("News", chat)).toBe(true);
    expect(chatMatches("-1002", chat)).toBe(false);
    expect(chatMatches("@other", chat)).toBe(false);
  });

  it("never matches a private channel by username", () => {
    expect(chatMatches("@news", { id: -1001, type: "channel" })).toBe(false);
  });
});

describe("collectForwarded", () => {
  it("keeps only forwards from bound channels, merging album parts in channel order", () => {
    const out = collectForwarded(
      [
        { update_id: 9, message: { text: "/start" } },
        fwd(1, 103, { media_group_id: "g1", caption: "cap", video: { file_id: "v1" } }),
        { update_id: 2, message: { text: "not a forward" } },
        fwd(3, 101, { text: "hello" }),
        fwd(5, 102, { media_group_id: "g1", photo: [{ file_id: "p1", width: 10, height: 10 }] }),
        fwd(6, 102, { media_group_id: "g1", photo: [{ file_id: "p1", width: 10, height: 10 }] }), // forwarded twice
      ],
      [A],
    );

    expect(out).toEqual([
      { ok: true, binding: A, post: { messageIds: [101], date: 1700000000, text: "hello", entities: [], media: [] } },
      {
        ok: true,
        binding: A,
        // the album's caption sits on its second item here
        post: {
          messageIds: [102, 103],
          date: 1700000000,
          text: "cap",
          entities: [],
          media: [
            { type: "image", fileId: "p1" },
            { type: "video", fileId: "v1" },
          ],
        },
      },
    ]);
  });

  it("routes each forward to its own channel and reports the others, one line per post", () => {
    const B: Binding = { channelId: 8, chatId: "-1002" };
    const out = collectForwarded(
      [
        fromChat(1, { id: -1002, type: "channel" }, 900),
        fwd(2, 100, { text: "a" }),
        fromChat(3, { id: -1003, type: "channel" }, 950),
        fromChat(4, { id: -1004, type: "channel" }, 950), // another channel, same message id
      ],
      [A, B],
    );

    expect(out).toEqual([
      { ok: true, binding: A, post: { messageIds: [100], date: 1700000000, text: "a", entities: [], media: [] } },
      {
        ok: true,
        binding: B,
        post: { messageIds: [900], date: 1700000000, text: "x", entities: [], media: [] },
      },
      { ok: false, messageId: 950, reason: "来源频道未绑定到这个机器人" },
      { ok: false, messageId: 950, reason: "来源频道未绑定到这个机器人" },
    ]);
  });

  it("reports forwards that are not channel posts and ignores what is not a forward", () => {
    const out = collectForwarded(
      [
        { update_id: 1, message: { message_id: 500, text: "/start" } },
        { update_id: 2, message: { message_id: 501, text: "hi", forward_origin: { type: "user", date: 1700000000 } } },
        { update_id: 3, message: { message_id: 502, text: "x", forward_origin: { type: "hidden_user", date: 1700000000 } } },
        { update_id: 4, message: { message_id: 502, text: "x", forward_origin: { type: "hidden_user", date: 1700000000 } } },
        fwd(5, 100, { text: "a" }),
      ],
      [A],
    );

    expect(out).toEqual([
      { ok: true, binding: A, post: { messageIds: [100], date: 1700000000, text: "a", entities: [], media: [] } },
      { ok: false, messageId: null, reason: "不是频道帖子（只能导入频道里的帖子），共 2 条" },
    ]);
  });

  it("flags a post Telegram cannot hand over as text/photo/video", () => {
    const out = collectForwarded([fwd(1, 7, { sticker: { file_id: "s" } })], [A]);
    expect(out).toEqual([
      { ok: false, messageId: 7, reason: "不支持的消息类型（仅支持文字、图片、视频）" },
    ]);
  });
});

describe("claimForwardedPosts", () => {
  it("turns forwarded posts into PUBLISHED posts, media copied to storage", async () => {
    inbox([
      [
        { update_id: 9, message: { text: "/start" } }, // not ours, must not block anything
        fwd(10, 101, { text: "Hello world", entities: [{ type: "bold", offset: 0, length: 5 }] }),
        { update_id: 11, message: { text: "stranger" } },
        fwd(14, 104, { video: { file_id: "vbig", file_size: 21 * 1024 * 1024 } }),
        fwd(13, 102, {
          caption: "album",
          media_group_id: "g1",
          photo: [
            { file_id: "p1", width: 90, height: 90 },
            { file_id: "p1big", width: 1280, height: 720, file_size: 2048 },
          ],
        }),
        fwd(16, 103, { media_group_id: "g1", video: { file_id: "v1", file_size: 4096 } }),
        fwd(15, 105, { sticker: { file_id: "s" } }),
      ],
    ]);

    const report = await claimForwardedPosts(INPUT);

    expect(report).toEqual({
      ok: true,
      botUsername: "pub_bot",
      imported: [
        { id: "41", channelId: 7, messageId: 101, title: "Hello world" },
        { id: "42", channelId: 7, messageId: 102, title: "album" },
      ],
      skipped: [
        { messageId: 104, reason: "媒体 21.0MB 超过 Bot API 20MB 下载上限，无法导入" },
        { messageId: 105, reason: "不支持的消息类型（仅支持文字、图片、视频）" },
      ],
      more: false,
    });

    expect(create.mock.calls[0][0].data).toMatchObject({
      authorId: 5n,
      channelId: 7,
      status: "PUBLISHED",
      telegramMessageIds: [101n],
      publishedAt: new Date(1700000000_000),
      contentJson: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Hello", marks: [{ type: "bold" }] },
              { type: "text", text: " world" },
            ],
          },
        ],
      },
      mediaJson: [],
    });
    expect(create.mock.calls[1][0].data).toMatchObject({
      telegramMessageIds: [102n, 103n],
      mediaJson: [
        { key: expect.stringMatching(/^media\/.+\.jpg$/), type: "image" },
        { key: expect.stringMatching(/^media\/.+\.mp4$/), type: "video" },
      ],
    });

    // The oversized video is refused before any download; the largest photo size is the one fetched.
    expect(getFileIds()).toEqual(["p1big", "v1"]);
    expect(storage.put).toHaveBeenCalledTimes(2);
    expect(storage.delete).not.toHaveBeenCalled();

    // Each post opens its history with an IMPORT row naming the channel message:
    // written after its own row, and before the inbox is confirmed.
    expect(logCreate.mock.calls.map((c) => c[0].data)).toEqual([
      { postId: 41n, action: "IMPORT", outcome: "SUCCESS", errorMessage: "频道消息 101" },
      { postId: 42n, action: "IMPORT", outcome: "SUCCESS", errorMessage: "频道消息 102, 103" },
    ]);
    for (let i = 0; i < 2; i++) {
      expect(logCreate.mock.invocationCallOrder[i]).toBeGreaterThan(create.mock.invocationCallOrder[i]);
    }
    if (report.ok) expect(report.imported.map((p) => "note" in p)).toEqual([false, false]);

    // The whole inbox is confirmed — junk and all — but only after every row is written.
    expect(updatesCalls()).toEqual([
      { limit: 100, timeout: 0 },
      { offset: 17, limit: 1, timeout: 0 },
    ]);
    for (const order of create.mock.invocationCallOrder) expect(ackOrder()).toBeGreaterThan(order);
    expect(ackOrder()).toBeGreaterThan(logCreate.mock.invocationCallOrder[1]);
  });

  it("keeps the import when the history row cannot be written, and says so on the post", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    logCreate.mockRejectedValue(new Error('invalid input value for enum: "IMPORT"'));
    inbox([[fwd(1, 101, { text: "a" }), fwd(2, 102, { text: "b" })]]);

    const report = await claimForwardedPosts(INPUT);

    expect(report).toMatchObject({
      ok: true,
      imported: [
        { id: "41", messageId: 101, note: "导入记录没能写进历史，不影响编辑和发布" },
        { id: "42", messageId: 102, note: "导入记录没能写进历史，不影响编辑和发布" },
      ],
      skipped: [],
    });
    expect(JSON.stringify(report)).not.toContain("invalid input value");
    expect(create).toHaveBeenCalledTimes(2);
    expect(storage.delete).not.toHaveBeenCalled(); // the posts stand, so their media must
    // Nothing is left to retry: a missing history row must not hold the inbox hostage.
    expect(ackOrder()).toBeGreaterThan(logCreate.mock.invocationCallOrder[1]);
    expect(logged).toHaveBeenCalledTimes(2);
    logged.mockRestore();
  });

  it("imports the forwards of every channel bound to this bot, each into its own channel", async () => {
    const B: Binding = { channelId: 8, chatId: "-1002" };
    inbox([[fromChat(1, { id: -1002, type: "channel" }, 900), fwd(2, 100, { text: "a" })]]);

    const report = await claimForwardedPosts({ ...INPUT, bindings: [A, B] });

    expect(report).toMatchObject({
      imported: [
        { channelId: 7, messageId: 100 },
        { channelId: 8, messageId: 900 },
      ],
      skipped: [],
    });
    expect(create.mock.calls.map((c) => c[0].data.channelId)).toEqual([7, 8]);
  });

  it("reads nothing, writes nothing and confirms nothing on an empty inbox", async () => {
    inbox([[]]);
    const report = await claimForwardedPosts(INPUT);
    expect(report).toEqual({ ok: true, botUsername: "pub_bot", imported: [], skipped: [], more: false });
    expect(updatesCalls()).toEqual([{ limit: 100, timeout: 0 }]);
  });

  it("confirms the inbox when it holds nothing but irrelevant updates", async () => {
    inbox([[{ update_id: 9, message: { text: "/start" } }]]);
    const report = await claimForwardedPosts(INPUT);
    expect(report).toMatchObject({ imported: [], skipped: [] });
    expect(updatesCalls()).toEqual([
      { limit: 100, timeout: 0 },
      { offset: 10, limit: 1, timeout: 0 },
    ]);
  });

  it("runs one import per bot at a time: a second reader of the inbox would duplicate rows", async () => {
    let release!: () => void;
    download.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ body: new Uint8Array([1]) }))),
    );
    inbox([[fwd(1, 101, { photo: [{ file_id: "p", width: 1, height: 1 }] })]]);

    const first = claimForwardedPosts(INPUT);
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1)); // the first is mid-download
    expect(await claimForwardedPosts(INPUT)).toEqual({
      ok: false,
      message: "这个机器人正在导入中，请等它完成后再试",
    });

    release();
    expect(await first).toMatchObject({ imported: [{ messageId: 101 }] });
    expect(create).toHaveBeenCalledTimes(1);
    expect(await claimForwardedPosts(INPUT)).toMatchObject({ imported: [], skipped: [] }); // free again
  });

  it("skips a message that already has a post, without touching storage", async () => {
    inbox([[fwd(1, 101, { text: "again" })]]);
    findFirst.mockResolvedValue({ id: 10n } as never);

    const report = await claimForwardedPosts(INPUT);

    expect(report).toMatchObject({ imported: [], skipped: [{ messageId: 101, reason: "已存在，见帖子 #10" }] });
    // Dedup = a live row in the same channel holding the message.
    expect(findFirst).toHaveBeenCalledWith({
      where: { channelId: 7, telegramMessageIds: { hasSome: [101n] }, deletedAt: null },
      select: { id: true },
    });
    expect(create).not.toHaveBeenCalled();
    expect(logCreate).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalledWith("t", "getFile", expect.anything());
  });

  it("leaves the inbox for a retry when a download fails, dropping the media it stored", async () => {
    inbox([
      [
        fwd(1, 102, { media_group_id: "g1", photo: [{ file_id: "p1", width: 1, height: 1 }] }),
        fwd(2, 103, { media_group_id: "g1", video: { file_id: "v1" } }),
      ],
    ]);
    download.mockResolvedValueOnce({ body: new Uint8Array([1]) });
    download.mockRejectedValueOnce(new Error("boom"));

    const report = await claimForwardedPosts(INPUT);

    expect(report).toMatchObject({
      imported: [],
      skipped: [{ messageId: 102, reason: "从 Telegram 下载媒体失败（稍后再点一次导入会重试）" }],
    });
    expect(create).not.toHaveBeenCalled();
    expect(storage.put).toHaveBeenCalledTimes(1);
    expect(storage.delete).toHaveBeenCalledWith(expect.stringMatching(/^media\//));
    expect(ackOrder()).toBe(-1);
  });

  it("reports a Telegram rate limit as retryable and leaves the inbox alone", async () => {
    const pages: TgInboxUpdate[][] = [[fwd(1, 101, { video: { file_id: "v1" } })]];
    telegram((method) => {
      if (method === "getMe") return { ok: true, result: { username: "pub_bot" } };
      if (method === "getUpdates") return { ok: true, result: pages.shift() ?? [] };
      if (method === "getFile") {
        return { ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 7 } };
      }
      throw new Error(`unexpected method ${method}`);
    });

    const report = await claimForwardedPosts(INPUT);

    expect(report).toMatchObject({
      skipped: [{ messageId: 101, reason: "触发 Telegram 限流，请等待 7 秒后重试。（稍后再点一次导入会重试）" }],
    });
    expect(download).not.toHaveBeenCalled();
    expect(updatesCalls()).toEqual([{ limit: 100, timeout: 0 }]);
  });

  it("treats an unexpected failure as retryable without echoing its text", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    inbox([[fwd(1, 101, { photo: [{ file_id: "p", width: 1, height: 1 }] })]]);
    storage.put.mockRejectedValueOnce(new Error("MinIO bucket tele-media: AccessDenied"));

    const report = await claimForwardedPosts(INPUT);

    expect(report).toMatchObject({
      imported: [],
      skipped: [{ messageId: 101, reason: "导入失败（稍后再点一次导入会重试）" }],
    });
    expect(JSON.stringify(report)).not.toContain("AccessDenied");
    expect(updatesCalls()).toEqual([{ limit: 100, timeout: 0 }]);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it("reads one page per click: a second page's offset would confirm the first", async () => {
    let pending = Array.from({ length: 101 }, (_, i) => fwd(i + 1, 1000 + i, { text: `p${i}` }));
    // getUpdates as Telegram behaves: updates from `offset` on, everything below it confirmed.
    json.mockImplementation(
      (async (_token: string, method: string, params: Record<string, unknown> = {}) => {
        if (method === "getMe") return { ok: true, result: { username: "pub_bot" } };
        if (method === "getUpdates") {
          const { offset, limit } = params;
          if (typeof offset === "number") pending = pending.filter((u) => u.update_id >= offset);
          return { ok: true, result: pending.slice(0, Number(limit)) };
        }
        return FILE_OK(params.file_id);
      }) as unknown as typeof tgJson,
    );

    const first = await claimForwardedPosts(INPUT);

    expect(first).toMatchObject({ ok: true, more: true, skipped: [] });
    if (first.ok) expect(first.imported.length).toBe(100);
    expect(updatesCalls()).toEqual([{ limit: 100, timeout: 0 }, { offset: 101, limit: 1, timeout: 0 }]);

    const second = await claimForwardedPosts(INPUT);
    expect(second).toMatchObject({ ok: true, more: false, imported: [{ title: "p100" }] });
  });

  it("reports a bad token and a transport failure as errors", async () => {
    telegram(() => ({ ok: false, error_code: 401, description: "Unauthorized" }));
    expect(await claimForwardedPosts(INPUT)).toMatchObject({ ok: false, message: "Token 校验失败，请重新从 @BotFather 获取有效 Token。" });

    telegram((method) => {
      if (method === "getUpdates") throw new Error("offline");
      return { ok: true, result: { username: "pub_bot" } };
    });
    expect(await claimForwardedPosts(INPUT)).toMatchObject({ ok: false, message: "网络异常，无法连接 Telegram API，请稍后重试。" });
    expect(create).not.toHaveBeenCalled();
    // An inbox that could not be read is left untouched.
    expect(updatesCalls()).toEqual([{ limit: 100, timeout: 0 }]);
  });

  it("titles a media-only post by its kind", async () => {
    inbox([[fwd(1, 201, { photo: [{ file_id: "p", width: 1, height: 1 }] }), fwd(2, 202, { video: { file_id: "v" } })]]);
    const report = await claimForwardedPosts(INPUT);
    expect(report).toMatchObject({ imported: [{ title: "图片" }, { title: "视频" }] });
  });
});
