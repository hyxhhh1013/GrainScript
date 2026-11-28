# 3 步快速启动

使用 Docker Compose，3 分钟即可在本地或服务器启动完整的 GrainScript（含 PostgreSQL 16、Python 科研绘图环境及可选内置示例数据集）。

## 方式一：Docker Compose 一键部署（推荐）

### 1. 克隆仓库并配置 `.env`

```bash
git clone https://github.com/hyxhhh1013/GrainScript.git
cd GrainScript
cp .env.example .env
```

编辑 `.env`，配置随机 `JWT_SECRET` 与**任意一个**大模型 API Key，首次体验推荐开启 `SEED_DEMO=1`：

```bash
JWT_SECRET=replace-with-a-32-byte-random-hex-string
DEEPSEEK_API_KEY=sk-your-key
SEED_DEMO=1
```

### 2. 启动容器

```bash
docker compose up -d --build
```

> 如需在容器内使用服务端 Chromium PDF 导出，可在 `.env` 中设置 `INSTALL_PLAYWRIGHT=true` 后构建。

### 3. 访问工作台

打开 **[http://localhost:3000](http://localhost:3000)**：
- 顶栏支持一键 **`EN / 中文`** 切换界面语言（也可通过 `?lang=en` 直达英文界面）；
- 开启 `SEED_DEMO=1` 后，可直接使用示范账号 `demo@grainscript.dev` / `demo123456` 登录，立即体验预置的示范论文项目与 4 篇本地检索文献。

---

## 方式二：本地 Node.js 开发启动

**环境要求**：Node.js 22+、PostgreSQL 15+、Python 3.10+（科研绘图所需 `matplotlib/numpy/pandas/scipy/openpyxl`）。

```bash
npm install --legacy-peer-deps
cp .env.example .env
npx prisma generate
npx prisma db push

# 可选：导入内置示例文献与示范项目
npm run seed:demo

# 启动开发服务
npm run dev
```

## 构建你自己的 PDF 文献库

1. 在网页端 `/knowledge` 直接上传 PDF，**或**
2. 将 PDF 放入 `./papers/<分类名>/` 目录后执行：

```bash
npm run index-docs
```
