import { z } from "zod";
import { getDatabase } from "@/lib/db";
import { route } from "@/lib/http";
import { confirmDeletion, previewDeletion } from "@/services/lifecycle";
import { AppError } from "@/lib/errors";

type Context = { params: Promise<{ habitId: string }> };
export function GET(request: Request, context: Context) {
  return route(request, async (userId) => previewDeletion(getDatabase(), userId, "habit", (await context.params).habitId));
}
export function POST(request: Request, context: Context) {
  return route(request, async (userId) => {
    const input = z.object({ id: z.string(), entityType: z.literal("habit") }).passthrough().parse(await request.json());
    if (input.id !== (await context.params).habitId) throw new AppError(400, "Deletion preview does not match this habit.");
    return confirmDeletion(getDatabase(), userId, input);
  });
}
