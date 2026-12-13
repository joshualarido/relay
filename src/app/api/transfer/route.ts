import { getDatabase } from "@/lib/db";
import { route } from "@/lib/http";
import { exportWorkspace, importWorkspace } from "@/lib/transfer";

export function GET(request: Request) {
  return route(request, (userId) => exportWorkspace(getDatabase(), userId));
}

export function POST(request: Request) {
  return route(request, async (userId) => importWorkspace(getDatabase(), userId, await request.json()));
}
