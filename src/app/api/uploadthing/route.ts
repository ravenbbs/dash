import { createRouteHandler } from "uploadthing/next";

import { ourFileRouter } from "./core";

// Segundos que Vercel deja para procesar el PDF
export const maxDuration = 60;

// Export routes for Next App Router
export const { GET, POST } = createRouteHandler({
  router: ourFileRouter,
});
