import { vi } from "vitest";

/** Base de datos en memoria con lo justo de Prisma que usa la aplicación. */
type Row = Record<string, any>;
const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([k, w]) => {
    const v = row[k];
    if (w === null || typeof w !== "object" || w instanceof Date) return v === w;
    return Object.entries(w).every(([op, x]: [string, any]) =>
      op === "not" ? v !== x : op === "gte" ? v >= x : op === "lte" ? v <= x : op === "lt" ? v < x : false);
  });
const table = () => {
  const rows: Row[] = [];
  let id = 0;
  const find = (a: Row = {}) => rows.filter((r) => matches(r, a.where));
  return {
    rows,
    findFirst: async (a: Row) => find(a)[0] ?? null,
    findUnique: async (a: Row) => find(a)[0] ?? null,
    findMany: async (a: Row) => {
      const out = find(a);
      if (a.orderBy?.createdAt === "desc") out.sort((x, y) => y.createdAt - x.createdAt);
      return out.slice(0, a.take ?? Infinity);
    },
    count: async (a: Row) => find(a).length,
    create: async ({ data }: Row) => { const row = { id: `r${++id}`, createdAt: new Date(), updatedAt: new Date(), ...data }; rows.push(row); return row; },
    update: async ({ where, data }: Row) => { const r = find({ where })[0]; if (!r) throw new Error("no existe"); return Object.assign(r, data, { updatedAt: new Date() }); },
    updateMany: async ({ where, data }: Row) => { const r = find({ where }); r.forEach((x) => Object.assign(x, data)); return { count: r.length }; },
    deleteMany: async ({ where }: Row) => { const r = find({ where }); r.forEach((x) => rows.splice(rows.indexOf(x), 1)); return { count: r.length }; },
  };
};
export const db = { user: table(), file: table(), message: table(), $transaction: (all: Promise<unknown>[]) => Promise.all(all) };
export const session = { user: null as null | { id: string; email: string } };
export const storage = { deleted: [] as string[], usage: { totalBytes: 0, limitBytes: 2e9 } };
export const vectors = new Map<string, { page: number; text: string }[]>();
export const model = { fail: false, chunks: ["Hola", " mundo"], calls: [] as any[] };

export function reset() {
  for (const t of [db.user, db.file, db.message]) t.rows.length = 0;
  session.user = { id: "u1", email: "u1@ejemplo.com" };
  storage.deleted.length = 0;
  storage.usage = { totalBytes: 0, limitBytes: 2e9 };
  vectors.clear();
  Object.assign(model, { fail: false, chunks: ["Hola", " mundo"], calls: [] });
}

export const mocks = {
  db: () => ({ db }),
  kinde: () => ({ getKindeServerSession: () => ({ getUser: async () => session.user }) }),
  uploadthing: async (original: () => Promise<Record<string, unknown>>) => ({
    ...(await original()),
    UTApi: class {
      deleteFiles = async (k: string) => { storage.deleted.push(k); return { success: true }; };
      getUsageInfo = async () => storage.usage;
    },
  }),
  pinecone: () => ({
    saveChunks: async (id: string, c: { page: number; text: string }[]) => { vectors.set(id, c); },
    searchChunks: async (id: string, _: string, n: number) => (vectors.get(id) ?? []).slice(0, n),
    deleteChunks: async (id: string) => { vectors.delete(id); },
  }),
  ai: () => ({
    CHAT_MODEL: "prueba",
    ai: { chat: { completions: { create: async (a: any) => {
      model.calls.push(a);
      if (model.fail) throw new Error("sin cuota");
      return (async function* () { for (const c of model.chunks) yield { choices: [{ delta: { content: c } }] }; })();
    } } } },
  }),
};
vi.spyOn(console, "error").mockImplementation(() => {});
vi.spyOn(console, "warn").mockImplementation(() => {});

/** PDF válido mínimo, con una línea de texto por página. */
export function makePdf(pages: string[]): Uint8Array {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  for (const text of pages) {
    const n = objects.length + 1;
    const body = text ? `BT /F1 12 Tf 72 720 Td (${text}) Tj ET` : "";
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${n + 1} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}
