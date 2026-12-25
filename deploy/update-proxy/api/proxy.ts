export const config = {
  runtime: "edge",
};

const ALLOWED_PREFIXES = [
  "https://api.github.com/repos/wayner6/DoLaToDo/",
  "https://github.com/wayner6/DoLaToDo/",
];

function isAllowedTarget(target: string): boolean {
  return ALLOWED_PREFIXES.some((prefix) => target.startsWith(prefix));
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const rawPath = (url.searchParams.get("path") ?? "").trim();

  if (!rawPath) {
    return new Response(
      JSON.stringify({ ok: true, service: "DoLaToDo Update Proxy" }),
      {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "access-control-allow-origin": "*",
        },
      },
    );
  }

  // Some proxies/routers collapse "https://" into "https:/" in path params
  let target = rawPath.replace(/^https:\/([^/])/i, "https://$1");
  // Preserve any extra query parameters other than "path"
  const extraParams = new URLSearchParams(url.searchParams);
  extraParams.delete("path");
  const extraQuery = extraParams.toString();
  if (extraQuery) {
    target += (target.includes("?") ? "&" : "?") + extraQuery;
  }

  if (!isAllowedTarget(target)) {
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const upstreamHeaders = new Headers({
    "User-Agent": "DoLaToDo-Update-Proxy/1.0",
  });
  const accept = req.headers.get("accept");
  if (accept) upstreamHeaders.set("Accept", accept);
  const range = req.headers.get("range");
  if (range) upstreamHeaders.set("Range", range);

  const upstream = await fetch(target, {
    method: req.method,
    headers: upstreamHeaders,
    redirect: "follow",
  });

  const respHeaders = new Headers();
  for (const key of [
    "content-type",
    "content-length",
    "content-disposition",
    "content-range",
    "accept-ranges",
    "etag",
    "last-modified",
  ]) {
    const val = upstream.headers.get(key);
    if (val) respHeaders.set(key, val);
  }
  respHeaders.set("access-control-allow-origin", "*");

  if (target.startsWith("https://api.github.com/")) {
    respHeaders.set(
      "cache-control",
      "public, s-maxage=300, stale-while-revalidate=600",
    );
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });
}
