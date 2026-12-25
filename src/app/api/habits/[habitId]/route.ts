import { z } from "zod";
import { getDatabase } from "@/lib/db";
import { route } from "@/lib/http";
import { archiveHabit, getHabit, updateHabit } from "@/services/habits";

type Context = { params: Promise<{ habitId: string }> };
export function GET(request: Request, context: Context) {
  return route(request, async (userId) => getHabit(getDatabase(), userId, (await context.params).habitId));
}
export function PATCH(request: Request, context: Context) {
  return route(request, async (userId) => {
    const { expectedRevision, ...input } = z.object({ expectedRevision: z.number().int().positive() }).passthrough().parse(await request.json());
    const { habitId } = await context.params;
    return ("archived" in input ? archiveHabit : updateHabit)(getDatabase(), userId, habitId, expectedRevision, input);
  });
}
