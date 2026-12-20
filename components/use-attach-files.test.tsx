// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BatchApiError } from "@/lib/workspace/backend-types";

const upload = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/workspace/tree-settle", () => ({ workspaceWasWritten: vi.fn() }));
vi.mock("@/lib/workspace/backend", () => ({
  backendFor: () => ({ capabilities: { assets: true }, maxAttachmentBytes: 3 * 1024 * 1024 }),
}));
vi.mock("@/lib/workspace/file-api", async () => {
  const types = await import("@/lib/workspace/backend-types");
  return {
    BatchApiError: types.BatchApiError,
    apiUploadAsset: (...args: unknown[]) => upload(...args),
  };
});

const { attachmentFilename, useAttachFiles } = await import("@/components/use-attach-files");

const mp3 = (name: string) => {
  const bytes = new Uint8Array(64);
  bytes.set([0x49, 0x44, 0x33, 3]);
  return new File([bytes], name, { type: "audio/mpeg" });
};

function attach(knownPaths: string[] = []) {
  const insert = vi.fn();
  const { result } = renderHook(() =>
    useAttachFiles({
      owner: "o",
      repo: "r",
      branch: "main",
      attachmentFolder: ".media",
      noteDir: "Inbox",
      knownPaths,
      insert,
    }),
  );
  return { run: result.current, insert };
}

describe("useAttachFiles", () => {
  beforeEach(() => upload.mockReset());

  it("writes into the attachment folder and inserts an embed", async () => {
    upload.mockResolvedValue(undefined);
    const { run, insert } = attach();
    await run([mp3("talk.mp3")]);
    expect(upload.mock.calls[0][3]).toBe(".media/talk.mp3");
    expect(insert).toHaveBeenCalledWith("![[talk.mp3]]\n");
  });

  it("moves to the next name when the first is taken by a file it didn't know", async () => {
    upload
      .mockRejectedValueOnce(new BatchApiError("exists", 409))
      .mockResolvedValueOnce(undefined);
    const { run, insert } = attach();
    await run([mp3("talk.mp3")]);
    expect(upload.mock.calls.map((c) => c[3])).toEqual([".media/talk.mp3", ".media/talk 1.mp3"]);
    expect(insert).toHaveBeenCalledWith("![[talk 1.mp3]]\n");
  });

  it("skips names it already knows", async () => {
    upload.mockResolvedValue(undefined);
    const { run } = attach([".media/talk.mp3"]);
    await run([mp3("talk.mp3")]);
    expect(upload.mock.calls[0][3]).toBe(".media/talk 1.mp3");
  });

  it("ignores files that are not attachments", async () => {
    const { run, insert } = attach();
    await run([new File(["x"], "notes.txt", { type: "text/plain" })]);
    expect(upload).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });
});

describe("attachmentFilename", () => {
  it("names a clipboard image by its time", () => {
    expect(attachmentFilename(new File(["x"], "image.png", { type: "image/png" }))).toMatch(
      /^Pasted image \d{14}\.png$/,
    );
  });

  it("keeps a real file name", () => {
    expect(attachmentFilename(mp3("Interview.mp3"))).toBe("Interview.mp3");
  });
});
