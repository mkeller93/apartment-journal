import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const root = new URL("./", import.meta.url);

export async function build(baseUrl, publishableKey) {
  if (!baseUrl || !publishableKey) {
    throw Error("Usage: node build.mjs <supabase-url> <publishable-key>");
  }
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw Error("Use the HTTPS origin of your Supabase project.");
  }
  if (!/^sb_publishable_[\w-]+$/.test(publishableKey)) {
    throw Error("Use a Supabase publishable key.");
  }
  const sharedPath = "supabase/functions/climate/ventilation.mjs";
  const [template, code, ventilation] = await Promise.all(
    ["web/index.html", "web/app.js", sharedPath].map(path => readFile(new URL(path, root), "utf8")),
  );
  const sharedImport = `import { ventilationAdvice } from "../${sharedPath}";`;
  if (!code.includes(sharedImport)) throw Error("The ventilation module import could not be bundled.");
  const app = code.replace(sharedImport, () => ventilation);
  const config = JSON.stringify({ url: parsed.origin, publishableKey });
  const scripts = `<script>window.apartmentConfig = ${config};</script>\n<script type="module">\n${app}\n</script>`;
  const html = template.replace("<!-- APP_SCRIPT -->", () => scripts);
  await mkdir(new URL("dist/", root), { recursive: true });
  await Promise.all([
    writeFile(new URL("dist/index.html", root), html),
    writeFile(new URL("supabase/functions/dashboard/page.ts", root), `export const html = ${JSON.stringify(html)};\n`),
  ]);
}

if (typeof process !== "undefined" && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await build(...process.argv.slice(2));
}
