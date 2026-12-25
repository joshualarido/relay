import { getDatabase } from "@/lib/db";
import { route } from "@/lib/http";
import { setHabitDone } from "@/services/habits";

export function PUT(request: Request, context: { params: Promise<{ habitId: string }> }) {
  return route(request, async (userId) => setHabitDone(getDatabase(), userId, (await context.params).habitId, await request.json()));
}
