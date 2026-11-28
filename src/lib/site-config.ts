/**
 * 站点品牌与元数据配置（开源部署友好）。
 * 可通过 NEXT_PUBLIC_* 环境变量覆盖为自定义实验室/机构名称与 Logo。
 */
export const SITE_CONFIG = {
  siteName: process.env.NEXT_PUBLIC_SITE_NAME?.trim() || "禾书耕文",
  englishName: process.env.NEXT_PUBLIC_SITE_ENGLISH_NAME?.trim() || "GrainScript",
  orgName:
    process.env.NEXT_PUBLIC_ORG_NAME?.trim() || "证据驱动科研写作工作台",
  tagline:
    process.env.NEXT_PUBLIC_SITE_TAGLINE?.trim() ||
    "基于本地 RAG、多代理核查与引用真实性门禁的开源科研论文 AI 写作工作台",
  footerSubtitle:
    process.env.NEXT_PUBLIC_FOOTER_SUBTITLE?.trim() ||
    "本地 RAG · 引用硬门禁 · GB/T 7713 + SCI 双轨排版",
  logoUrl: process.env.NEXT_PUBLIC_LOGO_URL?.trim() || "",
} as const;
