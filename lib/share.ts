import { Share } from 'react-native';

/**
 * Shares a link once. Passing the address in the text and as `url` made iMessage show two previews; the text alone
 * works on iOS, Android and the web (navigator.share).
 */
export function shareLink(text: string, url: string): Promise<unknown> {
  return Share.share({ message: text ? `${text}\n${url}` : url });
}
