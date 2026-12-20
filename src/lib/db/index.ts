// Radia's typed data layer over supabase-js. Each function takes the client
// to use (`db`), so queries made with the logged-in client stay under
// row-level security. Errors are thrown as DbError.
export type { Db, TableName, Row, Insert, Update } from "./types";
export { DbError } from "./errors";
export { getProfile, updateProfile } from "./profiles";
export { getPick, getPickFor, listPicksForReveal, listPicksByUser } from "./picks";
export { listComments, addComment, deleteComment } from "./comments";
export { likePick, unlikePick, listLikes } from "./likes";
export { listFriendIds } from "./friends";
export { getGroup, listGroupsOf, listGroupMemberIds } from "./groups";
export { callRpc } from "./rpc";
export {
  addMixComment,
  getCurrentMixPrompt,
  getMyMixAnswer,
  listMixAnswerers,
  listMixAnswers,
  listMixComments,
  listMixLikes,
  listMixViewedIds,
  recordMixView,
} from "./mix";
export type { MixAnswerer, MixAnswerRow, MixCommentRow, MixLikeRow } from "./mix";
