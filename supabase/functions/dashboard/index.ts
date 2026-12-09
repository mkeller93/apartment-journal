import { html } from "./page.ts";

Deno.serve(request => {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    },
  });
});
