# 私有化部署与品牌定制

## 自定义站点与实验室品牌

GrainScript 默认使用通用开源科研品牌，也支持课题组通过环境变量一键定制页头名称、标语和 Logo：

```bash
NEXT_PUBLIC_SITE_NAME=某某课题组写作台
NEXT_PUBLIC_SITE_ENGLISH_NAME=GrainScript
NEXT_PUBLIC_ORG_NAME=计算材料与催化实验室
NEXT_PUBLIC_SITE_TAGLINE=面向课题组的证据驱动科研论文工作台
NEXT_PUBLIC_LOGO_URL=/custom-logo.png
```

将 `custom-logo.png` 放入 `public/` 目录（或在 Docker 中挂载到 `/app/public/`）即可生效。

## 功能模块按需开关

可在 `.env` 中关闭不需要的专项模块：

```bash
NEXT_PUBLIC_ENABLE_XRD=false
NEXT_PUBLIC_ENABLE_PLAGIARISM=true
NEXT_PUBLIC_ENABLE_CHART=true
```

## 生产安全加固清单

1. 使用高强度随机 `JWT_SECRET`：
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. 生产环境切勿开启 `AUTH_BYPASS=true` 或 `EXPORT_FORCE_BYPASS=1`。
3. PostgreSQL 仅绑定内网或本机回环地址，禁止暴露到公网。
4. 使用 Nginx / Caddy 配置 HTTPS 反代，并务必关闭缓冲（`proxy_buffering off;`）以保证 SSE 写作流实时到达。
5. 8 GB 内存 VPS 建议保持并发限流默认配置：
   ```bash
   WRITING_MAX_CONCURRENT=2
   WRITING_DEFAULT_MODE=fast
   ```
