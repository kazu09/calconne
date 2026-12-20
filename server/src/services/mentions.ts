import type { RoomParticipantProfile, MentionGroup } from '../../../shared/types';
const MENTION_REGEX = /(?:^|\s)@([a-zA-Z0-9_-]{2,20})(?=$|[\s.,!?、。」）)\]])/g;

export function extractMentionHandles(text: string): Set<string> {
  const result = new Set<string>();
  for (const match of text.matchAll(MENTION_REGEX)) {
    if (match[1]) {
      result.add(match[1].toLowerCase());
    }
  }
  return result;
}

export function resolveMentions(
  mentionedHandles: Set<string>,
  senderId: string,
  isGroup: boolean,
  roomParticipants: RoomParticipantProfile[],
  mentionGroups: MentionGroup[]
) {
  const participants = new Set(roomParticipants.map((p) => p.id));
  const mentionTargets = new Map<string, string>();
  if (mentionedHandles.size > 0) {
    if (isGroup && mentionedHandles.has('all')) {
      for (const p of roomParticipants) {
        if (p.id !== senderId) {
          mentionTargets.set(p.id, '@all');
        }
      }
    }

    if (isGroup) {
      for (const group of mentionGroups) {
        if (mentionedHandles.has(group.handle.toLowerCase())) {
          for (const memberId of group.memberIds) {
            if (
              participants.has(memberId) &&
              memberId !== senderId &&
              !mentionTargets.has(memberId)
            ) {
              mentionTargets.set(memberId, `@${group.handle}`);
            }
          }
        }
      }
    }

    for (const p of roomParticipants) {
      if (p.id !== senderId && mentionedHandles.has(p.loginId.toLowerCase())) {
        mentionTargets.set(p.id, `@${p.loginId}`);
      }
    }
  }
  return mentionTargets;
}
