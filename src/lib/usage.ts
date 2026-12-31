import { db } from "@/db";
import type { Plan } from "@/config/stripe";
import { UTApi } from "uploadthing/server";

/**
 * Al borrar un PDF su fila se queda vacía, sin nombre ni dirección, hasta que
 * acaba el mes. Así borrar y volver a subir no salta el límite mensual.
 */
export const DELETED = { name: "", url: "", key: "" };
export const visible = { url: { not: "" } };

export const startOfMonth = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const ago = (ms: number) => new Date(Date.now() - ms);

/** Deja hueco para lo que se esté subiendo a la vez. */
const FULL = 0.9;

/** Motivo por el que no se puede subir otro PDF, o null si se puede. */
export async function uploadProblem(userId: string, plan: Plan): Promise<string | null> {
  await db.file.deleteMany({ where: { userId, url: "", createdAt: { lt: startOfMonth() } } });

  const [month, stored] = await Promise.all([
    db.file.count({ where: { userId, createdAt: { gte: startOfMonth() } } }),
    db.file.count({ where: { userId, ...visible } }),
  ]);
  if (month >= plan.quota) return `Tu plan permite subir ${plan.quota} PDF al mes y ya los has usado`;
  if (stored >= plan.quota) return `Tu plan permite guardar ${plan.quota} PDF. Borra alguno para subir otro`;

  try {
    const { totalBytes, limitBytes } = await new UTApi().getUsageInfo();
    if (limitBytes > 0 && totalBytes > limitBytes * FULL) {
      console.error(`Almacenamiento casi lleno: ${totalBytes} de ${limitBytes} bytes`);
      return "Dash ha llegado a su límite de almacenamiento. Inténtalo más adelante";
    }
  } catch (error) {
    // Los límites por persona ya protegen; esto es la segunda barrera
    console.error("No se pudo consultar el almacenamiento", error);
  }
  return null;
}

const PER_MINUTE = 8;

/** Motivo por el que no se puede preguntar, o null si se puede. */
export async function questionProblem(userId: string, plan: Plan): Promise<string | null> {
  const count = (ms: number) =>
    db.message.count({ where: { userId, isUserMessage: true, createdAt: { gte: ago(ms) } } });
  const [minute, day] = await Promise.all([count(60_000), count(86_400_000)]);
  if (day >= plan.messagesPerDay) return `Tu plan permite ${plan.messagesPerDay} preguntas al día. Vuelve mañana`;
  if (minute >= PER_MINUTE) return "Vas muy rápido. Espera un minuto y vuelve a preguntar";
  return null;
}
