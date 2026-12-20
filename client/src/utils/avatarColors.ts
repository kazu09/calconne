import type { AvatarColor } from '../types/chat';

export interface AvatarColorPreset {
  id: AvatarColor;
  label: string;
  background: string;
  color: string;
}

export const AVATAR_COLOR_PRESETS: AvatarColorPreset[] = [
  {
    id: 'amber',
    label: 'ハニー',
    background: 'linear-gradient(135deg, #ffe066 0%, #ffa834 100%)',
    color: '#2b1c0e',
  },
  {
    id: 'coral',
    label: 'コーラル',
    background: 'linear-gradient(135deg, #ff8a65 0%, #f43f5e 100%)',
    color: '#ffffff',
  },
  {
    id: 'emerald',
    label: 'ミント',
    background: 'linear-gradient(135deg, #34d399 0%, #059669 100%)',
    color: '#ffffff',
  },
  {
    id: 'sky',
    label: 'スカイ',
    background: 'linear-gradient(135deg, #38bdf8 0%, #2563eb 100%)',
    color: '#ffffff',
  },
  {
    id: 'violet',
    label: 'ラベンダー',
    background: 'linear-gradient(135deg, #a78bfa 0%, #7c3aed 100%)',
    color: '#ffffff',
  },
  {
    id: 'slate',
    label: 'ココア',
    background: 'linear-gradient(135deg, #8d7b68 0%, #574a3c 100%)',
    color: '#ffffff',
  },
];

export function getAvatarStyle(color: AvatarColor | undefined): {
  background: string;
  color: string;
} {
  const preset = AVATAR_COLOR_PRESETS.find((item) => item.id === color) ?? AVATAR_COLOR_PRESETS[0];
  return {
    background: preset.background,
    color: preset.color,
  };
}
