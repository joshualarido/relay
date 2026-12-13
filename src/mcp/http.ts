import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { AppDatabase } from "../lib/db";
import { ownerFromBearer } from "../lib/api-tokens";
import { createRelayMcpServer } from "./server";

/** Stateless Streamable HTTP MCP endpoint authenticated by a personal access token. */
export async function handleMcpRequest(db: AppDatabase, request: Request): Promise<Response> {
  const ownerId = ownerFromBearer(db, request.headers.get("authorization"));
  if (!ownerId) {
    return Response.json({ error: "Missing or invalid Relay access token. Create one in Relay Settings." }, {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="relay"', "Cache-Control": "no-store" },
    });
  }
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405, headers: { Allow: "POST" } });
  }
  const server = createRelayMcpServer({ db, resolveOwnerId: () => ownerId });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    void server.close();
  }
}
