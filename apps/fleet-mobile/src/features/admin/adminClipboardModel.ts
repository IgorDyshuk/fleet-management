export type ClipboardWriteText = (text: string) => Promise<boolean | void>;

export type TemporaryPasswordCopyResult = 'copied' | 'failed' | 'missing';

export async function copyTemporaryPasswordWithSystemClipboard(
  temporaryPassword: string | null | undefined,
): Promise<TemporaryPasswordCopyResult> {
  return copyTemporaryPasswordToClipboard(temporaryPassword, async (text) => {
    const Clipboard = await import('expo-clipboard');
    return Clipboard.setStringAsync(text);
  });
}

export async function copyTemporaryPasswordToClipboard(
  temporaryPassword: string | null | undefined,
  writeText: ClipboardWriteText,
): Promise<TemporaryPasswordCopyResult> {
  if (typeof temporaryPassword !== 'string' || temporaryPassword.length === 0) {
    return 'missing';
  }

  try {
    const didCopy = await writeText(temporaryPassword);
    return didCopy === false ? 'failed' : 'copied';
  } catch {
    return 'failed';
  }
}
