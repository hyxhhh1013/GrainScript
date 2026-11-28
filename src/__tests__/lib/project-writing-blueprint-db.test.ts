import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  default: {
    project: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import prisma from "@/lib/prisma";
import {
  readWritingBlueprint,
  writeWritingBlueprint,
} from "@/lib/project-writing-blueprint-db";

describe("project-writing-blueprint-db", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("readWritingBlueprint returns serialized json string for JSONB object", async () => {
    vi.mocked(prisma.project.findUnique).mockResolvedValue({
      writingBlueprint: { version: 1 },
    } as never);
    await expect(readWritingBlueprint("p1")).resolves.toBe('{"version":1}');
  });

  it("readWritingBlueprint returns null when missing", async () => {
    vi.mocked(prisma.project.findUnique).mockResolvedValue(null);
    await expect(readWritingBlueprint("p1")).resolves.toBeNull();
  });

  it("writeWritingBlueprint updates column with parsed JSONB object", async () => {
    vi.mocked(prisma.project.update).mockResolvedValue({} as never);
    await writeWritingBlueprint("p1", '{"version":1}');
    expect(prisma.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { writingBlueprint: { version: 1 } },
    });
  });
});
