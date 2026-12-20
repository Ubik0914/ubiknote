import { describe, it, expect, beforeEach, vi } from "vitest";
import { saveDraft, updateNote, renameNote } from "./save-note";

// Mock fetch globally
global.fetch = vi.fn();

describe("save-note API calls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("saveDraft", () => {
    it("sends a PUT request with ifAbsent=true for draft creation", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ sha: "abc123" }), { status: 201 })
      );

      const result = await saveDraft({
        owner: "user",
        repo: "workspace",
        path: "notes/test.md",
        branch: "main",
        content: "# Test",
        message: "Create notes/test.md",
      });

      expect(result.sha).toBe("abc123");
      expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
        "/api/github/file",
        expect.objectContaining({
          method: "PUT",
          body: expect.stringContaining('"ifAbsent":true'),
        })
      );
    });

    it("throws on 409 conflict (file already exists)", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "File exists" }), { status: 409 })
      );

      await expect(
        saveDraft({
          owner: "user",
          repo: "workspace",
          path: "notes/test.md",
          branch: "main",
          content: "# Test",
          message: "Create notes/test.md",
        })
      ).rejects.toMatchObject({ status: 409 });
    });

    it("throws on 401 authentication failure", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(null, { status: 401 })
      );

      await expect(
        saveDraft({
          owner: "user",
          repo: "workspace",
          path: "notes/test.md",
          branch: "main",
          content: "# Test",
          message: "Create notes/test.md",
        })
      ).rejects.toMatchObject({ status: 401 });
    });
  });

  describe("updateNote", () => {
    it("sends a PUT request with expectedSha for concurrent edit detection", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ sha: "def456" }), { status: 200 })
      );

      const result = await updateNote({
        owner: "user",
        repo: "workspace",
        path: "notes/test.md",
        branch: "main",
        content: "# Updated",
        message: "Update notes/test.md",
        expectedSha: "old-sha",
      });

      expect(result.sha).toBe("def456");
      expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
        "/api/github/file",
        expect.objectContaining({
          method: "PUT",
          body: expect.stringContaining('"expectedSha":"old-sha"'),
        })
      );
    });

    it("omits expectedSha when undefined (for overwrite case)", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ sha: "def456" }), { status: 200 })
      );

      await updateNote({
        owner: "user",
        repo: "workspace",
        path: "notes/test.md",
        branch: "main",
        content: "# Updated",
        message: "Update notes/test.md",
      });

      expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
        "/api/github/file",
        expect.not.objectContaining({
          body: expect.stringContaining('"expectedSha"'),
        })
      );
    });

    it("throws on 409 conflict (stale SHA)", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Conflict" }), { status: 409 })
      );

      await expect(
        updateNote({
          owner: "user",
          repo: "workspace",
          path: "notes/test.md",
          branch: "main",
          content: "# Updated",
          message: "Update notes/test.md",
          expectedSha: "old-sha",
        })
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  describe("renameNote", () => {
    it("sends a POST request to the rename endpoint", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ sha: "ghi789", updatedLinks: 3 }), {
          status: 200,
        })
      );

      const result = await renameNote({
        owner: "user",
        repo: "workspace",
        branch: "main",
        oldPath: "notes/old.md",
        newPath: "notes/new.md",
        content: "# Content",
        message: "Rename notes/old.md to notes/new.md",
      });

      expect(result.sha).toBe("ghi789");
      expect(result.updatedLinks).toBe(3);
      expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
        "/api/workspace/rename-note",
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining('"oldPath":"notes/old.md"'),
        })
      );
    });

    it("forwards keepalive so a rename fired on page-unload survives it (regression: renames used to drop silently on leave)", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ sha: "ghi789" }), { status: 200 })
      );

      await renameNote({
        owner: "user",
        repo: "workspace",
        branch: "main",
        oldPath: "notes/old.md",
        newPath: "notes/new.md",
        content: "# Content",
        message: "Rename notes/old.md to notes/new.md",
        keepalive: true,
      });

      expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
        "/api/workspace/rename-note",
        expect.objectContaining({ keepalive: true })
      );
    });

    it("defaults keepalive to false", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ sha: "ghi789" }), { status: 200 })
      );

      await renameNote({
        owner: "user",
        repo: "workspace",
        branch: "main",
        oldPath: "notes/old.md",
        newPath: "notes/new.md",
        content: "# Content",
        message: "Rename notes/old.md to notes/new.md",
      });

      expect(vi.mocked(global.fetch)).toHaveBeenCalledWith(
        "/api/workspace/rename-note",
        expect.objectContaining({ keepalive: false })
      );
    });

    it("includes updatedLinks count in response", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ updatedLinks: 5 }), { status: 200 })
      );

      const result = await renameNote({
        owner: "user",
        repo: "workspace",
        branch: "main",
        oldPath: "notes/old.md",
        newPath: "notes/new.md",
        content: "# Content",
        message: "Rename notes/old.md to notes/new.md",
      });

      expect(result.updatedLinks).toBe(5);
    });

    it("throws on 409 conflict (new name already exists)", async () => {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Name collision" }), {
          status: 409,
        })
      );

      await expect(
        renameNote({
          owner: "user",
          repo: "workspace",
          branch: "main",
          oldPath: "notes/old.md",
          newPath: "notes/new.md",
          content: "# Content",
          message: "Rename notes/old.md to notes/new.md",
        })
      ).rejects.toMatchObject({ status: 409 });
    });
  });
});
