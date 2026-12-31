import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, makePdf, mocks, model, reset, session, storage, vectors } from "./fake";

vi.mock("@/db", () => mocks.db());
vi.mock("@kinde-oss/kinde-auth-nextjs/server", () => mocks.kinde());
vi.mock("uploadthing/server", (original) => mocks.uploadthing(original as any));
vi.mock("@/lib/pinecone", () => mocks.pinecone());
vi.mock("@/lib/ai", () => mocks.ai());

const { FREE } = await import("@/config/stripe");
const { splitPages } = await import("@/lib/chunks");
const { download, readPdf } = await import("@/lib/pdf");
const { ourFileRouter } = await import("@/app/api/uploadthing/core");
const { startOfMonth } = await import("@/lib/usage");
const { appRouter } = await import("@/trpc");
const { POST: ask } = await import("@/app/api/message/route");

const authorize = (r: "freePlanUploader" | "premiumPlanUploader" = "freePlanUploader") => (ourFileRouter[r] as any)._def.middleware({ req: {}, input: undefined, files: [] });
const uploaded = (name = "a.pdf", key = `k${Math.random()}`) => (ourFileRouter.freePlanUploader as any).resolver({ metadata: { userId: "u1", slug: "free" }, file: { key, name, url: "" } });
const question = (message: unknown, fileId = "f1") => ask(new Request("http://x", { method: "POST", body: JSON.stringify({ fileId, message }) }));
const addFile = (data = {}) => db.file.create({ data: { id: "f1", userId: "u1", name: "a.pdf", url: "https://utfs.io/f/k1", key: "k1", uploadStatus: "SUCCESS", ...data } });

let served: Uint8Array;
const serve = (bytes: Uint8Array) => { served = bytes; };
const realFetch = globalThis.fetch;
let server: Server, base: string;
beforeAll(async () => {
  server = createServer((_, res) => { res.end(Buffer.from(served)); });
  await new Promise<void>((ok) => server.listen(0, ok));
  base = `http://localhost:${(server.address() as any).port}`;
  vi.stubGlobal("fetch", (_: string, init: RequestInit) => realFetch(base, init));
});
afterAll(() => { vi.unstubAllGlobals(); server.close(); });
beforeEach(async () => { reset(); await db.user.create({ data: { id: "u1", email: "u1@ejemplo.com" } }); });

describe("leer un PDF", () => {
  it("saca el texto de cada página", async () => {
    expect(await readPdf(makePdf(["Primera", "Segunda"]), 5)).toEqual(["Primera", "Segunda"]);
  });
  it.each([
    ["algo que no es un PDF", () => new TextEncoder().encode("<script>alert(1)</script>"), "no es un PDF"],
    ["un PDF dañado", () => new TextEncoder().encode("%PDF-1.7 basura"), "dañado"],
    ["demasiadas páginas", () => makePdf(Array(6).fill("x")), "6 páginas"],
    ["un PDF sin texto", () => makePdf(["", ""]), "escaneado"],
  ])("rechaza %s", async (_, make, why) => { await expect(readPdf(make(), 5)).rejects.toThrow(why); });
  it("corta la descarga al pasar del tamaño", async () => {
    serve(new Uint8Array(3_000_000));
    await expect(download("x", 1_000_000)).rejects.toThrow("pesa más");
  });
});

describe("fragmentos", () => {
  it("no pierde texto, no se queda en bucle y recuerda la página", () => {
    const long = Array.from({ length: 900 }, (_, i) => `palabra${i}`).join(" ");
    const chunks = splitPages(["", "corta", long]);
    expect(chunks[0]).toEqual({ page: 2, text: "corta" });
    expect(chunks.every((c) => c.text.length <= 2000)).toBe(true);
    for (let i = 0; i < 900; i++) expect(chunks.some((c) => c.page === 3 && c.text.includes(`palabra${i}`))).toBe(true);
    expect(splitPages(["x".repeat(50_000)]).length).toBeLessThan(40);
  });
});

describe("subidas", () => {
  it("exige sesión y plan", async () => {
    await expect(authorize("premiumPlanUploader")).rejects.toThrow("Premium");
    session.user = null;
    await expect(authorize()).rejects.toThrow("Inicia sesión");
  });
  it("respeta el límite mensual aunque se borren archivos", async () => {
    for (let i = 0; i < FREE.quota; i++) await addFile({ id: `f${i}`, key: `k${i}` });
    const api = appRouter.createCaller({});
    for (let i = 0; i < FREE.quota; i++) await api.deleteFile({ id: `f${i}` });
    expect(await api.getUserFiles()).toEqual([]);
    expect(storage.deleted.length).toBe(FREE.quota);
    expect(db.file.rows.every((r) => r.name === "" && r.key === "")).toBe(true);
    await expect(authorize()).rejects.toThrow("al mes");
  });
  it("limita también lo guardado de otros meses y limpia los huecos viejos", async () => {
    const old = new Date(startOfMonth().getTime() - 1000);
    await addFile({ id: "hueco", url: "", createdAt: old });
    await authorize();
    expect(db.file.rows.length).toBe(0);
    for (let i = 0; i < FREE.quota; i++) await addFile({ id: `f${i}`, createdAt: old });
    await expect(authorize()).rejects.toThrow("guardar");
  });
  it("se detiene antes de llenar el almacenamiento gratuito", async () => {
    storage.usage = { totalBytes: 1.9e9, limitBytes: 2e9 };
    await expect(authorize()).rejects.toThrow("almacenamiento");
  });
  it("prepara un PDF correcto", async () => {
    serve(makePdf(["Hola"]));
    await uploaded();
    expect(db.file.rows[0].uploadStatus).toBe("SUCCESS");
    expect(vectors.get(db.file.rows[0].id)).toEqual([{ page: 1, text: "Hola" }]);
  });
  it("borra del almacenamiento lo que rechaza", async () => {
    serve(makePdf(Array(9).fill("x")));
    await uploaded("grande.pdf", "clave");
    expect(db.file.rows[0].uploadStatus).toBe("FAILED");
    expect(storage.deleted).toEqual(["clave"]);
  });
  it("muchas subidas a la vez no saltan el límite", async () => {
    serve(makePdf(["x"]));
    for (let i = 0; i < FREE.quota + 3; i++) await uploaded(`${i}.pdf`);
    expect(db.file.rows.filter((r) => r.uploadStatus === "SUCCESS").length).toBeLessThanOrEqual(FREE.quota);
    expect(storage.deleted.length).toBeGreaterThanOrEqual(3);
  });
  it("un PDF atascado acaba como fallido", async () => {
    await addFile({ uploadStatus: "PROCESSING", updatedAt: new Date(Date.now() - 10 * 60_000) });
    expect(await appRouter.createCaller({}).getFileUploadStatus({ fileId: "f1" })).toEqual({ status: "FAILED" });
  });
});

describe("chat", () => {
  it("responde poco a poco y guarda los dos mensajes", async () => {
    await addFile();
    vectors.set("f1", [{ page: 3, text: "El precio es 10" }]);
    const res = await question("¿Cuánto cuesta?");
    expect(await res.text()).toBe("Hola mundo");
    expect(db.message.rows.map((m) => [m.isUserMessage, m.text])).toEqual([[true, "¿Cuánto cuesta?"], [false, "Hola mundo"]]);
    expect(JSON.stringify(model.calls[0].messages)).toContain('pagina=\\"3\\"');
  });
  it("no deja preguntar por el PDF de otra persona ni borrarlo", async () => {
    await addFile({ userId: "otra" });
    expect((await question("hola")).status).toBe(404);
    await expect(appRouter.createCaller({}).deleteFile({ id: "f1" })).rejects.toThrow("NOT_FOUND");
    await expect(appRouter.createCaller({}).getFileMessages({ fileId: "f1" })).rejects.toThrow("NOT_FOUND");
  });
  it("rechaza preguntas vacías, enormes o mal formadas", async () => {
    await addFile();
    for (const m of ["", "   ", "x".repeat(2001), 5, null]) expect((await question(m)).status).toBe(400);
    expect((await ask(new Request("http://x", { method: "POST", body: "{" }))).status).toBe(400);
    expect(model.calls.length).toBe(0);
  });
  it("frena a quien pregunta demasiado", async () => {
    await addFile();
    const ago = (s: number) => new Date(Date.now() - s * 1000);
    for (let i = 0; i < 8; i++) await db.message.create({ data: { userId: "u1", isUserMessage: true, createdAt: ago(5) } });
    expect((await question("otra")).status).toBe(429);
    db.message.rows.forEach((m) => { m.createdAt = ago(600); });
    expect((await question("otra")).status).toBe(200);
    for (let i = 0; i < FREE.messagesPerDay; i++) await db.message.create({ data: { userId: "u1", isUserMessage: true, createdAt: ago(3600) } });
    expect(await (await question("otra")).text()).toContain("al día");
  });
  it("si el modelo falla, avisa y no guarda la pregunta a medias", async () => {
    await addFile();
    model.fail = true;
    expect((await question("hola")).status).toBe(503);
    expect(db.message.rows.length).toBe(0);
  });
});
