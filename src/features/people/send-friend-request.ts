import { unstable_rethrow } from "next/navigation";
import { changeFriendRequest, type FriendButtonState } from "@/features/people/actions";

// changeFriendRequest, for a button. If it never reaches Radia (no signal,
// say), the button goes back with a note. Otherwise React would replace the
// whole page with an error.
export async function sendFriendRequest(previous: FriendButtonState, formData: FormData): Promise<FriendButtonState> {
  try {
    return await changeFriendRequest(previous, formData);
  } catch (error) {
    // Being sent to log in isn't a failure.
    unstable_rethrow(error);
    return { relation: previous.relation, error: "That didn’t work. Please try again." };
  }
}
