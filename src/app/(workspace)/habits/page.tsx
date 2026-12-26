import { requireUserId } from "@/lib/auth";
import { getDatabase } from "@/lib/db";
import { getCachedPreferences } from "@/lib/request-data";
import { habitToday, listHabits } from "@/services/habits";
import { HabitsView } from "@/components/habits/habits-view";

export default async function HabitsPage() {
  const ownerId = await requireUserId(), db = getDatabase();
  return <HabitsView habits={listHabits(db, ownerId, true)} today={habitToday(db, ownerId)} weekStart={getCachedPreferences(ownerId).weekStart} />;
}
