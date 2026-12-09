import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const [baseUrl, publishableKey] = process.argv.slice(2);
if (!baseUrl || !publishableKey) {
  throw Error("Usage: node build.mjs <supabase-url> <publishable-key>");
}
const parsed = new URL(baseUrl);
if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
  throw Error("Use the HTTPS origin of your Supabase project.");
}
if (!publishableKey.startsWith("sb_publishable_") || !/^sb_publishable_[\w-]+$/.test(publishableKey)) {
  throw Error("Use a Supabase publishable key.");
}
const [template, code] = await Promise.all(
  ["web/index.html", "web/app.js"].map(path => readFile(new URL(path, root), "utf8")),
);
const config = JSON.stringify({ url: parsed.origin, publishableKey });
const scripts = `<script>window.apartmentConfig = ${config};</script>\n<script type="module">\n${code}\n</script>`;
const html = template.replace("<!-- APP_SCRIPT -->", () => scripts);
await mkdir(new URL("dist/", root), { recursive: true });
await Promise.all([
  writeFile(new URL("dist/index.html", root), html),
  writeFile(new URL("supabase/functions/dashboard/page.ts", root), `export const html = ${JSON.stringify(html)};\n`),
]);
