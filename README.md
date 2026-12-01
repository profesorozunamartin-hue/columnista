# COLUMNISTA — versión 1.0

Aplicación web privada de producción de columnas. Cada personaje comienza vacío: su formación intelectual se determina por las obras de su biblioteca. No hay perfiles, autores, orientaciones ni textos precargados. El resultado es únicamente el cuerpo editable de una columna de aproximadamente 500 palabras (objetivo 450–550), sin título ni firma.

## 1. Despliegue en Cloudflare Pages (GitHub)

1. Crear un repositorio nuevo llamado `columnista` (preferentemente privado). Descomprimir el ZIP y subir los archivos y carpetas **directamente a la raíz** del repositorio, incluidos `functions`, `lib`, `src`, `public`, `tests`, `index.html` y `package.json`. No subir una carpeta contenedora adicional.
2. En Cloudflare, Workers & Pages → Create → Pages → Connect to Git. Elegir el repositorio `columnista`.
3. Configuración del proyecto: rama `main` (o la rama real); framework preset `None`; Root directory: vacío (raíz); Build command: `npm run build`; Build output directory: `dist`. Cloudflare instala las dependencias declaradas en package.json antes de compilar. Node 22 recomendado (variable de entorno `NODE_VERSION=22` si hace falta).
4. Crear una base de datos D1 nueva llamada `columnista-db` en Storage & Databases → D1. En la configuración del proyecto Pages → Bindings, añadir una D1 database binding: nombre **`DB`**, base **`columnista-db`**. No usar una base de datos de otro proyecto.
5. Generar una clave en https://aistudio.google.com/apikey. En Pages → Settings → Variables and Secrets (Production) agregar **como secretos cifrados**:
   - `COLUMNISTA_PASSWORD`: contraseña propia, larga y única (mínimo 12 caracteres, preferentemente 20 o más).
   - `GEMINI_API_KEY`: clave de Google AI Studio.
   - Opcional: `GEMINI_MODEL` (variable de texto no secreta), por defecto `gemini-3.8-flash`. Si la cuenta no tiene acceso, indicar un modelo disponible en AI Studio que admita `generateContent`. No habilitar facturación si se busca evitar gastos; la disponibilidad y cuotas gratuitas dependen de Google.
6. Volver a desplegar después de añadir los bindings y secretos. Entrar al dominio que Cloudflare asigne al proyecto. En el primer inicio de sesión se crean automáticamente las tablas e índice de búsqueda. No hay SQL manual que ejecutar.

No compartir la contraseña ni la clave por chat ni subirlas a GitHub. La clave de Gemini permanece en Pages Functions. El sitio no se integra ni modifica repositorios, portales o automatizadores existentes. El usuario debe verificar el dominio asignado por Cloudflare: no se publica automáticamente con este ZIP.

## 2. Uso

- Crear un perfil con un nombre elegido por el administrador.
- Cargar sus libros uno por uno (PDF con texto seleccionable, TXT o Markdown). Introducir título y, si se desea, autor. Cada carga se fragmenta e indexa por separado.
- Introducir el tema y pulsar Generar columna. El programa recupera fragmentos relevantes por búsqueda léxica y pasajes representativos de la biblioteca del perfil seleccionado. Si no encuentra coincidencias, pide autorización para trabajar con pasajes representativos.
- Leer, editar y copiar el texto. Los resultados no se guardan automáticamente y se descartan al cambiar de perfil o cerrar la sesión; el administrador decide cómo conservarlos y publicarlos. Los perfiles y bibliotecas sí son persistentes y accesibles desde otros dispositivos con la contraseña.

## 3. Arquitectura y límites

- Vite + PDF.js (extracción en el navegador), Pages Functions, Cloudflare D1 con FTS5, Gemini mediante API. La base conserva texto fragmentado, título, autor y página PDF cuando corresponde, no el archivo PDF original. Máximo 40 MB de archivo y 2000 fragmentos por obra; dividir obras mayores. No incluye OCR ni soporte DOCX/EPUB en esta versión.
- Recuperación de texto por palabras clave (FTS5) y muestreo de pasajes. No es entrenamiento del modelo ni lectura exhaustiva de cada libro en cada consulta; la búsqueda puede omitir conceptos que no compartan términos con el tema. El contexto enviado está limitado a 32000 caracteres de pasajes. El texto generado exige revisión humana. La longitud es aproximada; si sale del intervalo, se intenta una segunda generación y se informa si sigue fuera del intervalo.
- Los fragmentos se conservan en D1; solo los seleccionados y el tema se envían al servicio de Gemini para generar. Consultar https://ai.google.dev/gemini-api/terms antes de enviar materiales confidenciales. La API gratuita tiene condiciones y cuotas propias; pueden cambiar. Revisar https://ai.google.dev/gemini-api/docs/pricing y las cuotas efectivas de la cuenta. D1 también tiene límites gratuitos de almacenamiento y lecturas/escrituras. No se asegura gratuidad ilimitada.
- Acceso de administrador por contraseña mediante HTTPS. La contraseña permanece en memoria del navegador durante la sesión, no en archivos locales; las solicitudes de API llevan autorización. No hay registro público ni otras cuentas. Para producción de mayor escala, añadir protección antiabuso, control de acceso adicional (por ejemplo, Cloudflare Access), backups de D1 y gestión de sesiones. No cargar materiales sensibles hasta verificar configuración y condiciones de los proveedores.

## 4. Validación

`npm test` (Node 22+) ejecuta pruebas de fragmentación, búsqueda, conteo, selección de pasajes y API con SQLite local y respuesta simulada de Gemini. `npm install` y `npm run build` compilan el frontend. La prueba de integración usa una adaptación SQLite, no D1 remoto. En el entorno de preparación, los cinco tests pasaron y se verificó la sintaxis JS. La instalación de dependencias no se pudo ejecutar por falta de acceso al registro npm; por ello el build, la extracción real PDF en navegador, el funcionamiento en Cloudflare y la generación real con una clave Gemini quedan pendientes de comprobación tras desplegar.

## Referencias técnicas

- https://developers.cloudflare.com/pages/functions/bindings/
- https://ai.google.dev/gemini-api/docs/generate-content
- https://ai.google.dev/gemini-api/docs/pricing
