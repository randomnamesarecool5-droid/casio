export const MAX = 17;
export const canJoin = (members, chatCount, max = MAX) =>
  chatCount >= 3 ? 'Chat limit reached' : members.length >= Math.min(max, MAX) ? 'Group is full' : null;
export const canRemove = (group, actor, target) =>
  !!group && group.members.includes(actor) && group.members.includes(target) && (actor === target || actor === group.owner);
