import type * as vscode from 'vscode';

export type ResultItem = vscode.QuickPickItem & { copy: string };

// Success producers never construct native picker items or add a prefix.
export type SuccessRow = { valueLabel: string; explanation: string; rawCopy: string; documentationDetail?: string };

export const displayText = (text: string): string => text
  .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, character => {
    const code = character.codePointAt(0)!;
    return code <= 0xffff ? `\\u${code.toString(16).padStart(4, "0")}` : `\\u{${code.toString(16)}}`;
  })
  .replace(/\$(?=\()/g, "\\u0024");

export const publishableResult = (row: SuccessRow, matchedInstanceName?: string): ResultItem => {
  const equation = "= " + displayText(row.explanation);
  return {
    ...(matchedInstanceName === undefined ? { label: row.valueLabel, description: equation } : {
      // Equal labels prevent native fuzzy ranking from moving a matching value ahead of earlier iterations.
      label: displayText(matchedInstanceName), description: `${row.valueLabel} ${equation}`, alwaysShow: true
    }),
    copy: row.rawCopy,
    ...(row.documentationDetail ? { detail: displayText(row.documentationDetail) } : {})
  };
};

