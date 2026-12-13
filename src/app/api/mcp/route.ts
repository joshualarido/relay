import { getDatabase } from "@/lib/db";
import { handleMcpRequest } from "@/mcp/http";

export const dynamic = "force-dynamic";

const handle = (request: Request) => handleMcpRequest(getDatabase(), request);
export { handle as GET, handle as POST, handle as DELETE };
