// 約束の強さと実行の条件を、作成したタスク（commitTasks が t.key を記録したもの）に書く。
export function commitStrength({db}, {conversation}, v) {
  return v.tasks.filter(t => t.key && t.strength).map(t => db.prepare(
    `UPDATE tasks SET strength=?,trigger_text=? WHERE conversation_id=? AND key=?`).bind(t.strength, t.triggerText, conversation, t.key));
}
