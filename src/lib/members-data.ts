import "server-only";
import { getSignedInUser } from "./auth/current-taster";
import { groupMembers, type Household, type MemberRow } from "./members";
import { getReadClient } from "./read-client";

/**
 * Everyone in the app, by household (member_directory(), migration 0021).
 * Empty when signed out or not a taster; null if the lookup failed.
 */
export async function getFamily(): Promise<Household[] | null> {
  const user = await getSignedInUser();
  if (!user?.taster) return [];
  const db = await getReadClient();
  const { data, error } = await db.rpc("member_directory");
  if (error) {
    console.error("members: lookup failed", error.message);
    return null;
  }
  return groupMembers((Array.isArray(data) ? data : []) as MemberRow[]);
}
