import { createApiToken, listApiTokens, revokeApiToken } from "@/lib/api-tokens";
import { getDatabase } from "@/lib/db";
import { route } from "@/lib/http";

export function GET(request: Request) {
  return route(request, (userId) => listApiTokens(getDatabase(), userId));
}

export function POST(request: Request) {
  return route(request, async (userId) => createApiToken(getDatabase(), userId, await request.json()));
}

export function DELETE(request: Request) {
  return route(request, async (userId) => {
    const { id } = await request.json();
    return revokeApiToken(getDatabase(), userId, String(id ?? ""));
  });
}
