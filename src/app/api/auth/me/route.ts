import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import prisma from "@/lib/prisma";

const DEV_BYPASS_USER_ID = "cmotoc1u50000iey3u6ju4zia";

function isAuthBypassEnabled(): boolean {
  return process.env.AUTH_BYPASS === "true" && process.env.NODE_ENV !== "production";
}

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get("token")?.value;
    let userId: string | null = token ? await verifyToken(token) : null;

    if (!userId && isAuthBypassEnabled()) {
      userId = process.env.AUTH_BYPASS_USER_ID?.trim() || DEV_BYPASS_USER_ID;
    }

    if (!userId) {
      return NextResponse.json({ error: token ? "token 无效" : "未登录" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });

    if (!user) {
      return NextResponse.json({ error: "用户不存在" }, { status: 401 });
    }

    return NextResponse.json(user);
  } catch {
    return NextResponse.json({ error: "服务器错误" }, { status: 500 });
  }
}
