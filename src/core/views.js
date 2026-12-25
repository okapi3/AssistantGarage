// 解析結果は「誰が誰に」という中立の形で保存し、利用者ごとの立場への変換はここで行う。
// 同じ会話を複数の利用者が見ても AI の呼び出しは 1 回で済む。
export const BALL_LABELS = {
  my_reply: '自分が返答する必要がある', waiting_reply: '相手からの返答を待っている',
  my_work: '自分が作業する必要がある', their_work: '相手が作業する予定',
  no_action: '対応不要', pending: '判断保留'
};
export const TASK_LABELS = {
  accepted_by_me: '自分が引き受けたタスク', requested_by_me: '自分が他人に依頼したタスク',
  requested_to_me: '他人から自分に依頼されたタスク', others: '他の参加者間のタスク'
};

export function ballFor(me, ball) {
  if (ball.kind === 'none') return 'no_action';
  if (ball.kind === 'unclear' || !ball.holder) return 'pending';
  const mine = ball.holder === me;
  if (ball.kind === 'reply') return mine ? 'my_reply' : 'waiting_reply';
  return mine ? 'my_work' : 'their_work';
}

export function taskFor(me, task) {
  const role = task.assignee === me
    ? (!task.requester || task.requester === me ? 'accepted_by_me' : 'requested_to_me')
    : task.requester === me ? 'requested_by_me' : 'others';
  const promise = !task.commitment ? null : task.trigger_text || task.triggerText ? 'conditional'
    : task.due_date || task.dueDate ? 'with_deadline' : 'without_deadline';
  return {role, promise};
}

export const REQUEST_LABELS = {
  awaiting_my_reply: '自分が返答する必要がある依頼', awaiting_their_reply: '相手の返答を待っている依頼',
  others: '他の参加者間の依頼', closed: '対応済みの依頼'
};
export function requestFor(me, request) {
  if (request.status !== 'awaiting_reply' && request.status !== 'received') return 'closed';
  if (request.addressee === me) return 'awaiting_my_reply';
  return request.requester === me ? 'awaiting_their_reply' : 'others';
}

// 未解決のタスク: 未完了に加え、担当者の作業は終わったが報告・確認が済んでいないもの（status=done でも残る）。
export const UNRESOLVED_TASK = `(status='open' OR (status='done' AND stage IN ('work_done','awaiting_review')))`;
export const isUnresolved = t => t.status === 'open' || (t.status === 'done' && ['work_done', 'awaiting_review'].includes(t.stage));

// タスクの段階を利用者の立場で読む。依頼者から見た「引き受け済み・着手」は報告待ち。
export const PROGRESS_LABELS = {
  doing: '作業中', awaiting_report: '報告待ち', awaiting_my_review: '自分の確認待ち',
  awaiting_their_review: '相手の確認待ち', work_done: '作業済み', completed: '完了', cancelled: '取消'
};
export function progressFor(me, task) {
  const stage = task.stage ?? (task.status === 'done' ? 'completed' : task.status === 'cancelled' ? 'cancelled' : 'accepted');
  const requester = task.requester && task.requester !== task.assignee && task.requester === me;
  if (stage === 'accepted' || stage === 'in_progress') return requester ? 'awaiting_report' : 'doing';
  if (stage === 'awaiting_review') return requester ? 'awaiting_my_review' : 'awaiting_their_review';
  return stage;
}
