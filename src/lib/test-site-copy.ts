import { Prisma, PrismaClient } from "@prisma/client";
import { isTestSite } from "./test-site";

/**
 * Test site → "Copy live data in": every table of the live database (LIVE_DATABASE_URL, only read) replaces the
 * test site's own. Logins, roles and settings come along, so everyone signs in to the test site with their live
 * password. Skipped: sign-in sessions, phones registered for notifications, Drive copy records and error logs.
 * Runs in the background; the page shows the progress.
 */
const SKIP = new Set(["Session", "PushSubscription", "FileCopy", "ErrorLog"]);
type Progress = { state: "idle" | "running" | "done" | "failed"; startedAt?: string; endedAt?: string; table?: string; tables: number; doneTables: number; rows: number; error?: string };
const g = globalThis as unknown as { amsTestCopy?: Progress };
export const copyProgress = (): Progress => g.amsTestCopy ?? { state: "idle", tables: 0, doneTables: 0, rows: 0 };

export function canCopyLive() {
  if (!isTestSite()) return "This only works on the test site (AMS_TEST_SITE=1).";
  if (!process.env.LIVE_DATABASE_URL) return "LIVE_DATABASE_URL isn't set on the test site.";
  if (process.env.LIVE_DATABASE_URL === process.env.DATABASE_URL) return "LIVE_DATABASE_URL is the test site's own database — refusing.";
  return null;
}

const delegate = (c: PrismaClient, model: string) => (c as unknown as Record<string, { findMany: (a: object) => Promise<object[]>; createMany: (a: object) => Promise<{ count: number }>; deleteMany: (a?: object) => Promise<unknown> }>)[model[0]!.toLowerCase() + model.slice(1)]!;

export async function copyLiveData() {
  const problem = canCopyLive();
  if (problem) throw new Error(problem);
  if (copyProgress().state === "running") return;
  const models = Prisma.dmmf.datamodel.models.map((m) => m.name).filter((m) => !SKIP.has(m));
  const p: Progress = g.amsTestCopy = { state: "running", startedAt: new Date().toISOString(), tables: models.length, doneTables: 0, rows: 0 };
  const live = new PrismaClient({ datasourceUrl: process.env.LIVE_DATABASE_URL });
  const test = new PrismaClient();
  const mysql = (process.env.DATABASE_URL ?? "").startsWith("mysql");
  try {
    // SQLite (local only) can switch the link checks off only outside a transaction; it has one connection.
    if (!mysql) await test.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
    for (const model of models) {
      p.table = model;
      await test.$transaction(async (tx) => {
        // Tables are copied one by one, so links between them are checked only at the end of the copy.
        if (mysql) await tx.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS=0");
        const t = delegate(tx as unknown as PrismaClient, model);
        await t.deleteMany({});
        for (let skip = 0; ; skip += 1000) {
          const rows = await delegate(live, model).findMany({ skip, take: 1000 });
          if (!rows.length) break;
          p.rows += (await t.createMany({ data: rows })).count;
          if (rows.length < 1000) break;
        }
        if (mysql) await tx.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS=1");
      }, { timeout: 15 * 60_000, maxWait: 60_000 });
      p.doneTables++;
    }
    p.state = "done";
  } catch (e) {
    p.state = "failed"; p.error = (e as Error).message.slice(0, 500);
  } finally {
    p.endedAt = new Date().toISOString(); p.table = undefined;
    await Promise.all([live.$disconnect(), test.$disconnect()]).catch(() => {});
    // Cached settings, sessions and stages belong to the old data.
    const { forget } = await import("./memo");
    for (const k of ["session:", "setting:", "leadStatus:", "pipelines", "fin:", "att:", "layout:"]) forget(k);
  }
}
