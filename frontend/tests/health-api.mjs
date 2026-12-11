import { createServer } from "node:http";

createServer((request, response) => {
  const routes = {
    "/api/v1/health": { status: "ok" },
    "/api/v1/workspace": { revision: 0, deliveries: [], vehicles: [], depots: [] },
    "/api/v1/runs": [],
  };
  if (request.method !== "GET" || !Object.hasOwn(routes, request.url)) {
    response.writeHead(404).end();
    return;
  }

  response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(routes[request.url]));
}).listen(15180, "127.0.0.1");
