import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const SESSION_ID = "cmsession0001";

const mocks = vi.hoisted(() => ({ save: vi.fn() }));

vi.mock("@/lib/agent/session/feedback-store", () => ({ saveAgentFeedback: mocks.save }));

import { POST } from "@/app/api/agent/sessions/[id]/feedback/route";

function postReq(body: unknown, userId: string | null = "u1") {
  return new NextRequest(`http://localhost/api/agent/sessions/${SESSION_ID}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(userId ? { "x-user-id": userId } : {}) },
    body: JSON.stringify(body),
  });
}

const ctx = { params: Promise.resolve({ id: SESSION_ID }) };

describe("POST /api/agent/sessions/:id/feedback", () => {
  beforeEach(() => {
    process.env.AGENT_ENABLED = "1";
    mocks.save.mockReset();
    mocks.save.mockResolvedValue(true);
  });
  afterEach(() => {
    delete process.env.AGENT_ENABLED;
  });

  it("saves a down-vote with tags for the caller", async () => {
    const res = await POST(postReq({ userTurn: 2, rating: "down", tags: ["stuck"], comment: "一直在读" }), ctx);
    expect(res.status).toBe(200);
    expect(mocks.save).toHaveBeenCalledWith(SESSION_ID, "u1", {
      userTurn: 2, rating: "down", tags: ["stuck"], comment: "一直在读",
    });
  });

  it("accepts rating=null as undo", async () => {
    const res = await POST(postReq({ userTurn: 0, rating: null }), ctx);
    expect(res.status).toBe(200);
  });

  it("rejects unknown tags and anonymous callers", async () => {
    expect((await POST(postReq({ userTurn: 0, rating: "down", tags: ["bad"] }), ctx)).status).toBe(400);
    expect((await POST(postReq({ userTurn: 0, rating: "up" }, null), ctx)).status).toBe(401);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("404s when the session is not the caller's", async () => {
    mocks.save.mockResolvedValue(false);
    expect((await POST(postReq({ userTurn: 0, rating: "up" }), ctx)).status).toBe(404);
  });
});
