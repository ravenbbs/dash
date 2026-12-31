# Dash:  SaaS Chat con PDF

Dash es una plataforma de chat SaaS que permite a los usuarios hacer preguntas a sus archivos PDF. Esta aplicación utiliza varias tecnologías modernas para brindar una experiencia de usuario fluida y segura.

## Tecnologías Utilizadas

- **Prisma - ORM**: Simplifica el trabajo y la interacción con bases de datos. Más información en [Prisma](https://www.prisma.io/).
- **NEON postgreSQL**: Proporciona hospedaje de bases de datos SQL con una arquitectura serverless y tolerante a fallos. Para más detalles, visita [NEON](https://neon.tech/).
- **Uploadthing**: Ofrece 2GB de espacio en la nube de forma gratuita para almacenamiento de archivos. Conoce más en [Uploadthing](https://uploadthing.com/).
- **shadcn/ui**: Biblioteca de componentes de interfaz de usuario para mejorar la apariencia y la usabilidad. Visita [shadcn/ui](https://ui.shadcn.com/) para más información.
- **Kinde**: Plataforma para autenticación segura y moderna. Descubre más en [Kinde](https://kinde.com/).
- **PINECONE**: Herramienta para la gestión de índices de bases de datos, brindando optimización de consultas. Accede a [Pinecone Console](https://www.pinecone.io/) para detalles.
- **Gemini API**: Responde las preguntas y busca dentro del PDF. Tiene un plan gratuito; la clave se crea en [Google AI Studio](https://aistudio.google.com/api-keys) y va en la variable `GEMINI_API_KEY`.
- **tRPC, NextJS, ReactJS, TypeScript, Tailwind**: Tecnologías de desarrollo utilizadas para la creación de la aplicación.

## Cómo funciona

1. El PDF se sube a Uploadthing. El servidor lo descarga, comprueba que es un PDF y cuenta sus páginas.
2. El texto se parte en fragmentos de unas 350 palabras. Gemini convierte cada uno en un vector, que se guarda en Pinecone.
3. Con cada pregunta se buscan los fragmentos más parecidos y Gemini responde a partir de ellos.

## Límites

Están todos en `src/config/stripe.ts`.

| | Gratuito | Premium |
| --- | --- | --- |
| PDF al mes, y guardados a la vez | 10 | 20 |
| Tamaño por archivo | 4 MB | 8 MB |
| Páginas por PDF | 5 | 25 |
| Preguntas al día | 30 | 100 |
| Fragmentos consultados por pregunta | 4 | 8 |

Además, nadie puede hacer más de 8 preguntas por minuto, y las subidas se detienen cuando el almacenamiento de Uploadthing llega al 90 %.

## Seguridad

- Cada consulta comprueba que el PDF pertenece a quien la hace, y cada PDF tiene su propio espacio en Pinecone.
- El tamaño, el tipo y las páginas se comprueban en el servidor, no solo en el navegador. Lo que se rechaza se borra.
- Borrar un PDF no devuelve la subida gastada ese mes.
- El contenido del PDF se trata como datos: el asistente no obedece órdenes escritas en él y el chat no muestra imágenes.
- Los avisos de Stripe se aceptan solo con su firma.

Lo que no cubre: quien tenga la dirección de un PDF en Uploadthing puede abrirlo, aunque no se puede adivinar. No es un sitio para documentos confidenciales.

## Pagos

Stripe está en modo de prueba. Para probar Premium, usa la tarjeta `4242 4242 4242 4242` con cualquier fecha futura y CVC.

El plan se activa al volver del pago. El webhook (`/api/webhooks/stripe`) mantiene al día renovaciones y cancelaciones, con los eventos `checkout.session.completed`, `invoice.payment_succeeded`, `customer.subscription.updated` y `customer.subscription.deleted`.

Para cobrar de verdad hacen falta una clave de producción, su webhook y el identificador del precio en `price.priceIds.production`.

## Desarrollo

Necesita Node 22 o superior.

```bash
cp .env.example .env   # y completa las claves
npm install
npx prisma db push     # solo la primera vez, crea las tablas
npm run dev
npm test
```

## URL del Proyecto

El proyecto Dash se encuentra alojado en la siguiente dirección: [https://dash-sass.vercel.app/](https://dash-sass.vercel.app/).
