import { PrismaClient } from '@prisma/client'

/** 变更 Schema 结构 / Prisma 外部化后递增，强制丢弃 HMR 缓存的旧 PrismaClient */
const PRISMA_CLIENT_STAMP = 'schema-hardening-v1'

const prismaClientSingleton = () => {
  const dbUrl = process.env.DATABASE_URL

  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    ...(dbUrl ? { datasources: { db: { url: dbUrl } } } : {}),
  })
}

declare global {
  var prisma: undefined | ReturnType<typeof prismaClientSingleton>
  var __prismaClientStamp: string | undefined
}

type RuntimeDataModelClient = {
  _runtimeDataModel?: {
    models?: Record<string, { fields?: Record<string, unknown> }>
  }
  aiUsageLog?: unknown
  $disconnect?: () => Promise<void>
}

function clientLooksStale(client: RuntimeDataModelClient): boolean {
  if (typeof client.aiUsageLog === 'undefined') return true
  const refFields = client._runtimeDataModel?.models?.Reference?.fields
  // 旧 Client 无 doi：select/create 会报 Unknown field `doi`
  if (refFields && !('doi' in refFields)) return true
  return false
}

function getPrismaClient() {
  if (process.env.NODE_ENV !== 'production') {
    const stampMismatch = globalThis.__prismaClientStamp !== PRISMA_CLIENT_STAMP
    const stale =
      globalThis.prisma != null && clientLooksStale(globalThis.prisma as RuntimeDataModelClient)
    if (stampMismatch || stale) {
      const old = globalThis.prisma as RuntimeDataModelClient | undefined
      void old?.$disconnect?.().catch(() => {})
      globalThis.prisma = undefined
      globalThis.__prismaClientStamp = PRISMA_CLIENT_STAMP
    }
  }

  const client = globalThis.prisma ?? prismaClientSingleton()
  if (process.env.NODE_ENV !== 'production') globalThis.prisma = client
  return client
}

const prisma = getPrismaClient()

export default prisma
