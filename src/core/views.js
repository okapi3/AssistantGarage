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
  const promise = task.commitment ? (task.due_date || task.dueDate ? 'with_deadline' : 'without_deadline') : null;
  return {role, promise};
}
