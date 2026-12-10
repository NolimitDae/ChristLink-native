import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/**
 * Writes a CSV to the cache and opens the share sheet (Save to Files, Numbers, Sheets, Mail…).
 * The byte-order mark makes Excel read accents and emoji correctly. Web: lib/shareFile.web.ts.
 */
export async function shareCsv(fileName: string, csv: string, title: string): Promise<void> {
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.create();
  file.write(`﻿${csv}`);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: title });
}
