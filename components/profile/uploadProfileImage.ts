import { updateProfile, uploadAvatar, uploadBanner } from '../../lib/api';
import type { FrameKind } from '../../lib/crop';
import type { FramedPhoto } from '../photo/usePhotoPicker';

/**
 * Picks and frames a photo (`pick` from usePhotoPicker), then saves it as the profile picture or cover. Returns false
 * when the person cancelled; throws with a readable message when the upload fails. Call refreshProfile() afterwards.
 */
export async function uploadProfileImage(
  kind: 'avatar' | 'banner',
  token: string,
  pick: (kind: FrameKind) => Promise<FramedPhoto | null>,
  onUploading?: () => void,
): Promise<boolean> {
  const img = await pick(kind);
  if (!img) return false;
  onUploading?.();
  const { url } = kind === 'banner' ? await uploadBanner(img.dataUrl, token, img.crop) : await uploadAvatar(img.dataUrl, token, img.crop);
  await updateProfile(kind === 'banner' ? { banner_url: url } : { avatar_url: url }, token);
  return true;
}
