import { fixDbUrl } from "./db-url.mjs";
import { PrismaClient } from "@prisma/client";
import { forget } from "./memo";
import { stampLeadWrite } from "./lead-hold-core";
import { RECYCLED, guardBigDelete, keepBeforeDelete } from "./recycle";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Writes to these models drop the matching in-process caches (lib/memo.ts).
const CACHE_PREFIX: Record<string, string> = {
  User: "session:", Department: "session:", UserRole: "session:", Role: "session:", Permission: "session:", UserPermission: "session:", FieldRule: "session:", Session: "session:", Branch: "session:",
  Setting: "setting:",
  DevHook: "devhook:",
  LayoutProfile: "layout:",
  Pipeline: "pipelines", Stage: "pipelines",
  LeadStatus: "leadStatus:",
  LeadField: "leadFields:", MktPost: "mktPosts:",
  FinEntry: "fin:",
  // Cached attendance summaries (HR dashboard month-wise absents) are rebuilt when any input changes.
  AttendancePunch: "att:", AttendanceDay: "att:", LeaveRequest: "att:", Holiday: "att:", RosterDay: "att:", Employee: "att:", Shift: "att:",
};
const READS = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy"]);

/**
 * MySQL on Hostinger caps connections per database user. Keep each server process to a modest (10; DB_CONNECTION_LIMIT overrides)
 * pool, and give up waiting after a while instead of hanging the page when the pool is busy.
 */
function datasourceUrl() {
  const url = fixDbUrl(process.env.DATABASE_URL ?? "");
  if (!url.startsWith("mysql://")) return undefined;
  // A password with | / # in it is encoded above; if the link is still unreadable, Prisma reports it clearly.
  let u: URL;
  try { u = new URL(url); } catch { return url; }
  if (!u.searchParams.has("connection_limit")) u.searchParams.set("connection_limit", process.env.DB_CONNECTION_LIMIT ?? "10");
  if (!u.searchParams.has("pool_timeout")) u.searchParams.set("pool_timeout", "20");
  if (!u.searchParams.has("connect_timeout")) u.searchParams.set("connect_timeout", "10");
  return u.toString();
}

const SIMULATE_DB_MS = Number(process.env.SIMULATE_DB_MS) || 0;

// Slow queries go to the server log ("[ams] slow query …"), so a slow page or save on the live site shows which
// table and which call it was (Hostinger → Node.js → Runtime logs; System health shows the slow pages).
const SLOW_QUERY_MS = Number(process.env.SLOW_QUERY_MS) || 1000;
async function timed<T>(model: string, operation: string, run: () => Promise<T>) {
  const t0 = Date.now();
  const r = await run();
  const ms = Date.now() - t0;
  if (ms >= SLOW_QUERY_MS) console.log(`[ams] slow query ${model}.${operation} ${ms} ms`);
  return r;
}

// The database can't be reached for a few seconds while the live site restarts after an update (System health
// showed "Can't reach database server" on /calls at 7:04 PM). Reads wait a moment and try again instead of failing
// the page; writes are never repeated.
const CONN_LOST = /P1001|P1002|P1017|Can't reach database server|Server has closed the connection|Connection lost/i;
async function withReadRetry<T>(operation: string, run: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await run(); } catch (e) {
      const err = e as { code?: string; message?: string };
      if (!READS.has(operation) || i >= 2 || !CONN_LOST.test(`${err?.code ?? ""} ${err?.message ?? ""}`)) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}

function createClient() {
  const base = new PrismaClient({ datasourceUrl: datasourceUrl() });
  const client = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          // Testing only: SIMULATE_DB_MS=30 adds that delay to every query, like a database on another server.
          if (SIMULATE_DB_MS) await new Promise((r) => setTimeout(r, SIMULATE_DB_MS));
          if (model === "Lead") await stampLeadWrite(base, operation, args as Parameters<typeof stampLeadWrite>[2]);
          // Recycle bin: keep a copy of important records (and what is deleted with them) before they go.
          if (operation === "deleteMany" && RECYCLED[model]) await guardBigDelete(base, model, args as { where?: unknown });
          if ((operation === "delete" || operation === "deleteMany") && RECYCLED[model]) await keepBeforeDelete(base, model, args as { where?: unknown });
          // Change log: keep the old values of edits to finance entries / leads (and bulk number changes) for undo.
          const changeLog = await import("./change-log");
          const before = changeLog.isLogged(model, operation) ? await changeLog.captureBefore(base, model, args as { where?: unknown; data?: Record<string, unknown> }) : null;
          // Lead history: created / assigned / stage changes, whatever made them (form, bulk, rotation, API, sync).
          const result = model === "Lead" && ["create", "update", "updateMany"].includes(operation)
            ? await (await import("./lead-events")).withLeadEvents(base, operation, args as Parameters<typeof import("./lead-events").withLeadEvents>[2], () => query(args))
            : await withReadRetry(operation, () => timed(model, operation, () => query(args)));
          if (before) await changeLog.saveChange(base, model, before);
          // Outbound webhooks (Settings → Developer resources), sent in the background.
          if ((model === "Lead" || model === "Activity" || model === "Deal") && (operation === "create" || operation === "update" || operation === "upsert")) {
            void import("./dev-events").then((m) => m.queueDevEvent(model, operation, args as { data?: Record<string, unknown> }, result)).catch(() => {});
          }
          const prefix = CACHE_PREFIX[model];
          if (prefix && !READS.has(operation)) forget(prefix);
          return result;
        },
      },
    },
  });
  // Same runtime API as PrismaClient; keep the plain type so helpers typed with PrismaClient accept it.
  return client as unknown as PrismaClient;
}

// One client (one connection pool) per server process, in production too: separate copies each opened their own
// pool and could use up the database's connection limit, making every page wait forever.
export const db = (globalForPrisma.prisma ??= createClient());
