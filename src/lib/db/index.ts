// Radia's typed data layer over supabase-js. Each function takes the client
// to use (`db`), so queries made with the logged-in client stay under
// row-level security. Errors are thrown as DbError.
export type { Author, Db, TableName, Row, Insert, Update } from "./types";
export { DbError, logError, orElse } from "./errors";
export { getProfile, updateProfile } from "./profiles";
export {
  countRevealedPicks,
  getPick,
  getPickFor,
  getPickOwner,
  getPost,
  listFeedPosts,
  listPicksForReveal,
  listPicksByUser,
} from "./picks";
export type { PostRow } from "./picks";
export { listComments, getComment, addComment, deleteComment } from "./comments";
export type { CommentRow, GifColumns, NewComment, RepliedRow } from "./comments";
export { likeComment, likeMixComment, likePick, listLikes, unlikeComment, unlikeMixComment, unlikePick } from "./likes";
export { listFriendIds } from "./friends";
export { listGoldenRecords } from "./golden-records";
export type { GoldenRecordRow } from "./golden-records";
export { getGroup, listGroupsOf, listGroupMemberIds } from "./groups";
export { callRpc } from "./rpc";
export {
  addMixComment,
  getCurrentMixPrompt,
  getMixAnswerOwner,
  getMixComment,
  getMyMixAnswer,
  likeMixAnswer,
  listMixAnswers,
  listMixComments,
  listMixLikes,
  listMixViewedIds,
  recordMixView,
  unlikeMixAnswer,
} from "./mix";
export type { MixAnswerRow, MixCommentRow, MixLikeRow } from "./mix";
