import { getDatabase } from "@/lib/db";
import { route } from "@/lib/http";
import { createHabit, listHabits } from "@/services/habits";

export function GET(request: Request) {
  return route(request, (userId) => listHabits(getDatabase(), userId));
}
export function POST(request: Request) {
  return route(request, async (userId) => createHabit(getDatabase(), userId, await request.json()));
}
