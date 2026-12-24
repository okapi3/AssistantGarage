// 管理者判定。D1 管理へ移行しても呼び出し側が変わらないよう、非同期でグループ ID も受け取る。
export async function isAdmin(env, gid, userId) {
  if (!userId) return false;
  const ids = (env.ADMIN_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
  return ids.includes(userId);
}
