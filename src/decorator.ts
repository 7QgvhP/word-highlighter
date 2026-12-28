/*
 * エディタへの装飾の適用。
 * 装飾の種類（TextEditorDecorationType）は (文字色, 背景色) の組み合わせごとに共有し、
 * 使われなくなったものは破棄する。
 */
import * as vscode from 'vscode';
import { BG_ALPHA, toRgba } from './colors';
import {
  computeLineSegments,
  getClassifier,
  searchLineRanges,
  styleKey,
  type CompiledWord,
} from './matcher';

/** 編集・スクロールなどのときの再描画の待ち時間（ミリ秒） */
export const REFRESH_DELAY_MS = 150;

export class Decorator implements vscode.Disposable {
  /** 色の組み合わせのキー → 装飾の種類 */
  private readonly types = new Map<string, vscode.TextEditorDecorationType>();
  private words: readonly CompiledWord[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** 検索対象の単語を設定して、すぐに再描画する（空にすると、すべての装飾を解除する） */
  setWords(words: readonly CompiledWord[]): void {
    this.words = words;
    this.refreshNow();
  }

  /** 待ち時間の後に再描画する（待ち時間中に再度呼ばれたら、待ち直す） */
  scheduleRefresh(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refreshNow(), REFRESH_DELAY_MS);
  }

  /** 表示中のすべてのエディタを、すぐに再描画する */
  private refreshNow(): void {
    clearTimeout(this.timer);
    if (this.words.length === 0) {
      this.disposeTypes(new Set());
      return;
    }

    const editors = vscode.window.visibleTextEditors;
    const rangesPerEditor = editors.map((editor) => this.computeRanges(editor));
    const used = new Map(rangesPerEditor.flatMap((ranges) => [...ranges]));

    // 装飾の種類を、使う色の組み合わせにそろえてから、全エディタに適用する
    this.disposeTypes(used);
    for (const [key, { fg, bg }] of used) {
      if (!this.types.has(key)) {
        this.types.set(key, vscode.window.createTextEditorDecorationType({
          color: fg ?? undefined,
          backgroundColor: bg ? toRgba(bg, BG_ALPHA) : undefined,
          rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
        }));
      }
    }
    editors.forEach((editor, i) => {
      for (const [key, type] of this.types) {
        editor.setDecorations(type, rangesPerEditor[i].get(key)?.ranges ?? []);
      }
    });
  }

  /** 1つのエディタについて、色の組み合わせごとの範囲を求める */
  private computeRanges(editor: vscode.TextEditor): Map<string, StyledRanges> {
    const result = new Map<string, StyledRanges>();
    const document = editor.document;
    const separators = vscode.workspace
      .getConfiguration('editor', document)
      .get<string>('wordSeparators', '');
    const classifier = getClassifier(separators);

    for (const [startLine, endLine] of searchLineRanges(editor.visibleRanges, document.lineCount)) {
      for (let line = startLine; line <= endLine; line++) {
        const text = document.lineAt(line).text;
        for (const seg of computeLineSegments(this.words, text, classifier)) {
          const key = styleKey(seg.fg, seg.bg);
          let list = result.get(key);
          if (!list) {
            list = { fg: seg.fg, bg: seg.bg, ranges: [] };
            result.set(key, list);
          }
          list.ranges.push(new vscode.Range(line, seg.start, line, seg.end));
        }
      }
    }
    return result;
  }

  /** keep に含まれない装飾の種類を破棄する */
  private disposeTypes(keep: { has(key: string): boolean }): void {
    for (const [key, type] of this.types) {
      if (!keep.has(key)) {
        type.dispose();
        this.types.delete(key);
      }
    }
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.disposeTypes(new Set());
  }
}

/** 色の組み合わせを持つ範囲の一覧 */
type StyledRanges = { fg: string | null; bg: string | null; ranges: vscode.Range[] };
